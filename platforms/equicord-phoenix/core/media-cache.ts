/**
 * Host-independent media-cache metadata and eviction helpers.
 *
 * Binary storage, URL fetching, object URLs, and persistence belong to the host.
 * This module only handles deterministic keys, metadata validation, budgets,
 * and eviction decisions.
 */

export interface VesperMediaCacheEntry {
    cachedAt: number;
    size: number;
    mimeType: string;
    src?: string;
    pinned?: true;
    loopsForever?: boolean;
}

export type VesperMediaCache = Record<string, VesperMediaCacheEntry>;

export interface VesperCacheBudgetResult {
    budgetBytes: number;
    totalBytes: number;
    evictedKeys: string[];
    remainingBytes: number;
}

export const DEFAULT_MAX_TOTAL_CACHE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_CACHED_MEDIA_BYTES = 20 * 1024 * 1024;

/** Matches the current Vesper v2 media-cache key algorithm. */
export function hashMediaUrl(url: string): string {
    let a = 5381;
    let b = 0x811c9dc5;
    for (let i = 0; i < url.length; i++) {
        const c = url.charCodeAt(i);
        a = ((a << 5) + a + c) | 0;
        b = Math.imul(b ^ c, 0x01000193);
    }
    return (a >>> 0).toString(36) + "_" + (b >>> 0).toString(36);
}

/** Previous 32-bit key, retained only to locate records during legacy migration. */
export function hashLegacyMediaUrl(url: string): string {
    let hash = 5381;
    for (let i = 0; i < url.length; i++) {
        hash = ((hash << 5) + hash + url.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(36);
}

/** Defensive parser for the user-configurable total cache budget in MiB. */
export function parseCacheBudget(value: unknown): number {
    if (value === "unlimited") return Number.POSITIVE_INFINITY;
    const megabytes = typeof value === "number" ? value : Number(value);
    return Number.isFinite(megabytes) && megabytes > 0
        ? megabytes * 1024 * 1024
        : DEFAULT_MAX_TOTAL_CACHE_BYTES;
}

export function isVesperMediaCacheEntry(value: unknown): value is VesperMediaCacheEntry {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const entry = value as Record<string, unknown>;
    return Number.isFinite(entry.cachedAt)
        && typeof entry.cachedAt === "number"
        && Number.isFinite(entry.size)
        && typeof entry.size === "number"
        && entry.size >= 0
        && typeof entry.mimeType === "string"
        && (entry.src === undefined || typeof entry.src === "string")
        && (entry.pinned === undefined || entry.pinned === true)
        && (entry.loopsForever === undefined || typeof entry.loopsForever === "boolean");
}

/**
 * Decide which ordinary cache entries should be evicted to fit incoming bytes.
 * Plugin-created/pinned files are intentionally excluded from the budget and
 * never returned for eviction. The input map is not mutated.
 */
export function planMediaCacheEviction(
    cache: VesperMediaCache,
    budgetBytes: number,
    incomingBytes = 0
): VesperCacheBudgetResult {
    const safeBudget = budgetBytes === Number.POSITIVE_INFINITY
        ? budgetBytes
        : Number.isFinite(budgetBytes) && budgetBytes >= 0
            ? budgetBytes
            : DEFAULT_MAX_TOTAL_CACHE_BYTES;
    const safeIncoming = Number.isFinite(incomingBytes) && incomingBytes > 0 ? incomingBytes : 0;

    let totalBytes = Object.values(cache).reduce(
        (sum, entry) => sum + (entry.pinned ? 0 : Math.max(0, entry.size)),
        safeIncoming
    );
    const initialTotal = totalBytes;
    if (totalBytes <= safeBudget) {
        return { budgetBytes: safeBudget, totalBytes: initialTotal, evictedKeys: [], remainingBytes: totalBytes };
    }

    const oldestFirst = Object.keys(cache)
        .filter(key => !cache[key].pinned)
        .sort((a, b) => cache[a].cachedAt - cache[b].cachedAt);
    const evictedKeys: string[] = [];

    for (const key of oldestFirst) {
        if (totalBytes <= safeBudget) break;
        totalBytes -= Math.max(0, cache[key].size);
        evictedKeys.push(key);
    }

    return {
        budgetBytes: safeBudget,
        totalBytes: initialTotal,
        evictedKeys,
        remainingBytes: totalBytes
    };
}

/** Find a unique legacy URL for a 32-bit key; null means missing or ambiguous. */
export function indexLegacyMediaUrls(urls: Iterable<string>): Map<string, string | null> {
    const result = new Map<string, string | null>();
    for (const url of urls) {
        const key = hashLegacyMediaUrl(url);
        const previous = result.get(key);
        result.set(key, previous === undefined || previous === url ? url : null);
    }
    return result;
}
