/**
 * Host-neutral media-cache service.
 *
 * It owns cache policy and record consistency; the host still supplies storage,
 * networking, object URLs, scheduling, and UI lifecycle.
 */
import type { VesperHttpAdapter, VesperKeyValueStore, VesperMediaStore } from "../adapter-contract";
import {
    hashMediaUrl,
    isVesperMediaCacheEntry,
    MAX_CACHED_MEDIA_BYTES,
    parseCacheBudget,
    planMediaCacheEviction,
    type VesperMediaCache,
    type VesperMediaCacheEntry
} from "./media-cache";
import { VESPER_STORAGE_KEYS } from "./persistence";

export interface VesperMediaCacheServiceOptions {
    storage: VesperKeyValueStore;
    media: VesperMediaStore;
    now(): number;
    /** Same user setting as the existing edition, expressed in MiB or "unlimited". */
    budgetMiB?: unknown;
    http?: VesperHttpAdapter;
    refreshUrl?(src: string): Promise<string | null>;
    detectLoopsForever?(blob: Blob, mimeType: string, src: string): Promise<boolean | undefined> | boolean | undefined;
}

export interface VesperMediaCacheListItem {
    key: string;
    metadata: VesperMediaCacheEntry;
}

export type VesperMediaCacheWriteResult =
    | { ok: true; key: string; metadata: VesperMediaCacheEntry; evicted: number; evictionFailures: number }
    | { ok: false; reason: "invalid-url" | "invalid-media" | "too-large" | "budget-exceeded" | "write-failed"; rollbackFailed?: boolean };

export type VesperMediaCacheFetchResult =
    | { ok: true; key: string; metadata: VesperMediaCacheEntry; evicted: number; evictionFailures: number }
    | { ok: false; reason: "invalid-url" | "fetch-unavailable" | "fetch-failed" | "http-error" | "invalid-media" | "too-large" | "budget-exceeded" | "write-failed"; status?: number };

export interface VesperMediaCacheRemovalResult {
    removed: number;
    failed: number;
}

export class VesperMediaCacheService {
    private readonly touched = new Set<string>();
    private mutationTail: Promise<void> = Promise.resolve();

    constructor(private readonly options: VesperMediaCacheServiceOptions) {}

    keyFor(src: string): string {
        return hashMediaUrl(src);
    }

    async list(): Promise<VesperMediaCacheListItem[]> {
        const keys = await this.options.storage.keys(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix);
        const result: VesperMediaCacheListItem[] = [];
        for (const storageKey of keys) {
            if (!storageKey.startsWith(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix)) continue;
            const key = storageKey.slice(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix.length);
            if (!key) continue;
            const metadata = await this.options.storage.get<unknown>(storageKey);
            if (isVesperMediaCacheEntry(metadata)) result.push({ key, metadata });
        }
        return result;
    }

    /** Read on demand. A missing file removes only its stale metadata; read errors preserve both records. */
    async get(src: string): Promise<{ key: string; blob: Blob; metadata: VesperMediaCacheEntry } | null> {
        if (!isHttpUrl(src)) return null;
        const key = this.keyFor(src);
        const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + key;
        const metadata = await this.options.storage.get<unknown>(metadataKey);
        if (!isVesperMediaCacheEntry(metadata)) return null;
        if (metadata.src !== undefined && metadata.src !== src) return null;

        let blob: Blob | undefined;
        try {
            blob = await this.options.media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key);
        } catch {
            return null;
        }
        if (!blob || blob.size <= 0 || blob.size !== metadata.size) {
            if (!blob) {
                this.touched.delete(key);
                await this.options.storage.delete(metadataKey).catch(() => {});
            }
            return null;
        }
        if (blob.type !== metadata.mimeType) blob = blob.slice(0, blob.size, metadata.mimeType);

        if (!metadata.pinned && !this.touched.has(key)) {
            this.touched.add(key);
            const touched = await this.enqueue(async () => {
                const latest = await this.options.storage.get<unknown>(metadataKey);
                if (!isVesperMediaCacheEntry(latest) || latest.src !== metadata.src || latest.size !== metadata.size) {
                    return metadata;
                }
                const next = { ...latest, cachedAt: this.options.now() };
                await this.options.storage.set(metadataKey, next);
                return next;
            }).catch(() => metadata);
            return { key, blob, metadata: touched };
        }
        return { key, blob, metadata };
    }

    /** Store a verified copy, then apply the total cache budget without evicting pinned entries. */
    /** Download remote media through the injected host transport, optionally refreshing an expired CDN URL once. */
    async fetchAndPut(src: string): Promise<VesperMediaCacheFetchResult> {
        if (!isHttpUrl(src)) return { ok: false, reason: "invalid-url" };
        if (!this.options.http) return { ok: false, reason: "fetch-unavailable" };

        let response;
        try {
            response = await this.options.http.get(src, { maxBytes: MAX_CACHED_MEDIA_BYTES, timeoutMs: 20_000 });
        } catch {
            return { ok: false, reason: "fetch-failed" };
        }
        if (response.status < 200 || response.status >= 300) {
            let refreshed: string | null = null;
            try {
                refreshed = await this.options.refreshUrl?.(src) ?? null;
            } catch {
                refreshed = null;
            }
            if (!refreshed || refreshed === src || !isHttpUrl(refreshed)) {
                return { ok: false, reason: "http-error", status: response.status };
            }
            try {
                response = await this.options.http.get(refreshed, { maxBytes: MAX_CACHED_MEDIA_BYTES, timeoutMs: 20_000 });
            } catch {
                return { ok: false, reason: "fetch-failed" };
            }
            if (response.status < 200 || response.status >= 300) {
                return { ok: false, reason: "http-error", status: response.status };
            }
        }

        if (!(response.body instanceof Blob) || response.body.size <= 0) return { ok: false, reason: "invalid-media" };
        if (response.body.size > MAX_CACHED_MEDIA_BYTES) return { ok: false, reason: "too-large" };
        const declaredType = response.contentType?.split(";")[0]?.trim().toLowerCase();
        const mimeType = declaredType && declaredType !== "application/octet-stream"
            ? declaredType
            : response.body.type || inferMimeType(src) || "application/octet-stream";
        if (mimeType.startsWith("text/") || mimeType === "application/json" || mimeType === "application/xml") {
            return { ok: false, reason: "invalid-media" };
        }
        let loopsForever: boolean | undefined;
        try {
            loopsForever = await this.options.detectLoopsForever?.(response.body, mimeType, src);
        } catch {
            loopsForever = undefined;
        }
        return this.put(src, response.body, { mimeType, loopsForever });
    }

    async put(
        src: string,
        blob: Blob,
        options: { mimeType?: string; loopsForever?: boolean; pinned?: boolean } = {}
    ): Promise<VesperMediaCacheWriteResult> {
        return this.enqueue(async () => {
            if (!isHttpUrl(src)) return { ok: false, reason: "invalid-url" };
            if (!(blob instanceof Blob) || blob.size <= 0) return { ok: false, reason: "invalid-media" };
            if (blob.size > MAX_CACHED_MEDIA_BYTES) return { ok: false, reason: "too-large" };
            const mimeType = options.mimeType || blob.type || "application/octet-stream";
            if (typeof mimeType !== "string" || !mimeType.trim()) return { ok: false, reason: "invalid-media" };

            const key = this.keyFor(src);
            const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + key;
            const mediaKey = VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key;
            const currentItems = await this.list();
            const current: VesperMediaCache = Object.create(null);
            for (const item of currentItems) {
                if (item.key !== key) current[item.key] = item.metadata;
            }

            const existingMetadata = currentItems.find(item => item.key === key)?.metadata;
            const pinned = options.pinned === true || (options.pinned !== false && existingMetadata?.pinned === true);
            const budget = parseCacheBudget(this.options.budgetMiB);
            const plan = planMediaCacheEviction(current, budget, pinned ? 0 : blob.size);
            if (!pinned && plan.remainingBytes > budget) {
                return { ok: false, reason: "budget-exceeded" };
            }

            let previousBlob: Blob | undefined;
            let previousMetadata: unknown;
            try {
                [previousBlob, previousMetadata] = await Promise.all([
                    this.options.media.get(mediaKey),
                    this.options.storage.get<unknown>(metadataKey)
                ]);
            } catch {
                return { ok: false, reason: "write-failed" };
            }

            const storedBlob = blob.type === mimeType ? blob : blob.slice(0, blob.size, mimeType);
            const metadata: VesperMediaCacheEntry = {
                cachedAt: this.options.now(),
                size: storedBlob.size,
                mimeType,
                src,
                ...(options.loopsForever === undefined ? {} : { loopsForever: options.loopsForever }),
                ...(pinned ? { pinned: true as const } : {})
            };

            try {
                await this.options.media.set(mediaKey, storedBlob);
                const stored = await this.options.media.get(mediaKey);
                if (!stored || !(await blobsEqual(storedBlob, stored))) throw new Error("Media read-back mismatch");
                await this.options.storage.set(metadataKey, metadata);
                const storedMetadata = await this.options.storage.get<unknown>(metadataKey);
                if (!isVesperMediaCacheEntry(storedMetadata)
                    || storedMetadata.size !== metadata.size
                    || storedMetadata.src !== src) throw new Error("Metadata read-back mismatch");
            } catch {
                const rollback = await Promise.allSettled([
                    previousBlob ? this.options.media.set(mediaKey, previousBlob) : this.options.media.delete(mediaKey),
                    previousMetadata === undefined
                        ? this.options.storage.delete(metadataKey)
                        : this.options.storage.set(metadataKey, previousMetadata)
                ]);
                this.touched.delete(key);
                return {
                    ok: false,
                    reason: "write-failed",
                    rollbackFailed: rollback.some(item => item.status === "rejected")
                };
            }

            this.touched.delete(key);
            const removal = await this.removeKeys(plan.evictedKeys);
            return {
                ok: true,
                key,
                metadata,
                evicted: removal.removed,
                evictionFailures: removal.failed
            };
        });
    }

    async removeBySrc(src: string): Promise<boolean> {
        if (!isHttpUrl(src)) return false;
        const key = this.keyFor(src);
        const result = await this.enqueue(() => this.removeKeys([key]));
        return result.removed === 1;
    }

    async clearUnpinned(): Promise<VesperMediaCacheRemovalResult> {
        return this.enqueue(async () => {
            const items = await this.list();
            return this.removeKeys(items.filter(item => !item.metadata.pinned).map(item => item.key));
        });
    }

    async applyBudget(): Promise<VesperMediaCacheRemovalResult> {
        return this.enqueue(async () => {
            const items = await this.list();
            const cache: VesperMediaCache = Object.create(null);
            for (const item of items) cache[item.key] = item.metadata;
            const plan = planMediaCacheEviction(cache, parseCacheBudget(this.options.budgetMiB));
            return this.removeKeys(plan.evictedKeys);
        });
    }

    private async removeKeys(keys: readonly string[]): Promise<VesperMediaCacheRemovalResult> {
        const result = { removed: 0, failed: 0 };
        for (const key of keys) {
            const mediaKey = VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key;
            const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + key;
            try {
                await this.options.media.delete(mediaKey);
                await this.options.storage.delete(metadataKey);
                this.touched.delete(key);
                result.removed++;
            } catch {
                result.failed++;
            }
        }
        return result;
    }

    private enqueue<T>(operation: () => Promise<T>): Promise<T> {
        const next = this.mutationTail.then(operation, operation);
        this.mutationTail = next.then(() => undefined, () => undefined);
        return next;
    }
}


function inferMimeType(src: string): string | null {
    try {
        const path = new URL(src).pathname.toLowerCase();
        const extension = path.split(".").pop() ?? "";
        const types: Record<string, string> = {
            gif: "image/gif",
            webp: "image/webp",
            png: "image/png",
            jpg: "image/jpeg",
            jpeg: "image/jpeg",
            mp4: "video/mp4",
            m4v: "video/x-m4v",
            mov: "video/quicktime",
            webm: "video/webm",
            avi: "video/x-msvideo",
            mkv: "video/x-matroska"
        };
        return types[extension] ?? null;
    } catch {
        return null;
    }
}
function isHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch {
        return false;
    }
}

async function blobsEqual(left: Blob, right: Blob): Promise<boolean> {
    if (left.size !== right.size || left.type !== right.type) return false;
    const [leftBytes, rightBytes] = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
    const a = new Uint8Array(leftBytes);
    const b = new Uint8Array(rightBytes);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}
