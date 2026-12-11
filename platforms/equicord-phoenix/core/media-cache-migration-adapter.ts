/**
 * Concrete bridge from Vesper's host-neutral storage ports to the legacy-cache
 * migration runner. This is not a Phoenix adapter: it only uses Vesper-owned
 * interfaces and requires the host to supply data-URL decoding.
 */

import type { VesperKeyValueStore, VesperMediaStore } from "../adapter-contract";
import { VESPER_STORAGE_KEYS } from "./persistence";
import { inspectLegacyDataUrl, type VesperPendingLegacyCacheEntry } from "./media-cache-migration";
import { MAX_CACHED_MEDIA_BYTES } from "./media-cache";
import { runLegacyCacheMigration, type VesperLegacyCacheMigrationHost, type VesperLegacyCacheMigrationResult, type VesperLegacyCachePayload } from "./media-cache-migration-runner";

interface LegacyMetadata {
    cachedAt?: unknown;
    mimeType?: unknown;
    loopsForever?: unknown;
}

interface LegacyDataUrlRecord {
    dataUrl?: unknown;
    cachedAt?: unknown;
    loopsForever?: unknown;
}

export interface VesperLegacyMigrationPorts {
    storage: VesperKeyValueStore;
    media: VesperMediaStore;
    decodeDataUrl(value: string): Promise<Blob> | Blob;
    now(): number;
    isRunCurrent(): boolean;
    isLibraryLoaded(): boolean;
    detectLoopsForever?(blob: Blob, mimeType: string, src: string): Promise<boolean | undefined>;
    onProgress?(completed: number, total: number): void;
}

function asBlob(value: unknown, mimeType: string): Blob | null {
    if (typeof Blob !== "undefined" && value instanceof Blob) return value;
    if (value instanceof ArrayBuffer) return new Blob([value], { type: mimeType });
    if (ArrayBuffer.isView(value)) {
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        return new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType });
    }
    return null;
}

function recordKeys(item: VesperPendingLegacyCacheEntry): string[] {
    return item.kinds.flatMap(kind => kind === "v1"
        ? [
            VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + item.oldKey,
            VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + item.oldKey
        ]
        : [VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix + item.oldKey]);
}

async function readLegacyPayload(
    item: VesperPendingLegacyCacheEntry,
    storage: VesperKeyValueStore,
    decodeDataUrl: (value: string) => Promise<Blob> | Blob
): Promise<VesperLegacyCachePayload | null> {
    if (item.kinds.includes("v1")) {
        const metadataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix + item.oldKey;
        const dataKey = VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix + item.oldKey;
        const [rawMetadata, rawData] = await Promise.all([
            storage.get<LegacyMetadata>(metadataKey),
            storage.get<unknown>(dataKey)
        ]);
        const metadata = rawMetadata && typeof rawMetadata === "object" ? rawMetadata : {};
        const mimeType = typeof metadata.mimeType === "string" ? metadata.mimeType : "application/octet-stream";
        const blob = asBlob(rawData, mimeType);
        if (blob && blob.size > 0) {
            return {
                blob,
                mimeType,
                cachedAt: metadata.cachedAt,
                loopsForever: metadata.loopsForever
            };
        }
    }

    if (item.kinds.includes("dataurl")) {
        const raw = await storage.get<LegacyDataUrlRecord>(
            VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix + item.oldKey
        );
        if (typeof raw?.dataUrl !== "string") return null;
        const parsed = inspectLegacyDataUrl(raw.dataUrl, MAX_CACHED_MEDIA_BYTES);
        if (!parsed) return null;
        const blob = await decodeDataUrl(raw.dataUrl);
        if (!(blob instanceof Blob) || blob.size <= 0) return null;
        return {
            blob,
            mimeType: parsed.mimeType || "application/octet-stream",
            cachedAt: raw.cachedAt,
            loopsForever: raw.loopsForever
        };
    }

    return null;
}

async function blobsEqual(left: Blob, right: Blob): Promise<boolean> {
    if (left.size !== right.size || left.type !== right.type) return false;
    const [a, b] = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
    const x = new Uint8Array(a);
    const y = new Uint8Array(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
}

/**
 * Adapts planned legacy records to the sequential migration runner. The current
 * blob is written before metadata, read back byte-for-byte, and only then can
 * the runner remove old keys. Failed/partial writes are cleaned up best-effort.
 */
export function createVesperLegacyCacheMigration(
    items: readonly VesperPendingLegacyCacheEntry[],
    ports: VesperLegacyMigrationPorts
): {
    items: ReturnType<typeof createMigrationItems>;
    run(): Promise<VesperLegacyCacheMigrationResult>;
} {
    const migrationItems = createMigrationItems(items, ports.storage, ports.decodeDataUrl);
    const host: VesperLegacyCacheMigrationHost = {
        now: ports.now,
        isRunCurrent: ports.isRunCurrent,
        isLibraryLoaded: ports.isLibraryLoaded,
        detectLoopsForever: ports.detectLoopsForever,
        onProgress: ports.onProgress,
        writeCurrent: async (key, metadata, blob) => {
            const mediaKey = VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key;
            const metadataKey = VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix + key;
            const [existingBlob, existingMetadata] = await Promise.all([
                ports.media.get(mediaKey),
                ports.storage.get(metadataKey)
            ]);
            // Do not overwrite a current-format write that raced the migration.
            if (existingBlob || existingMetadata !== undefined) return false;
            try {
                await ports.media.set(mediaKey, blob);
                await ports.storage.set(metadataKey, metadata);
                const stored = await ports.media.get(mediaKey);
                if (!stored || !(await blobsEqual(blob, stored))) throw new Error("Cache read-back verification failed");
                return true;
            } catch {
                await Promise.allSettled([
                    ports.media.delete(mediaKey),
                    ports.storage.delete(metadataKey)
                ]);
                return false;
            }
        },
        deleteLegacy: async keys => {
            await Promise.all(keys.map(key => ports.storage.delete(key)));
        }
    };

    return {
        items: migrationItems,
        run: () => runLegacyCacheMigration(migrationItems, host)
    };
}

function createMigrationItems(
    pending: readonly VesperPendingLegacyCacheEntry[],
    storage: VesperKeyValueStore,
    decodeDataUrl: (value: string) => Promise<Blob> | Blob
) {
    return pending.map(item => ({
        key: item.key,
        src: item.src,
        legacyRecordKeys: recordKeys(item),
        read: () => readLegacyPayload(item, storage, decodeDataUrl)
    }));
}
