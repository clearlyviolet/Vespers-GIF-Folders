/**
 * Host-independent helpers for converting Vesper's historical data-URL cache.
 *
 * Decoding base64, creating Blobs, storage transactions, read-back verification,
 * scheduling, and deletion remain responsibilities of the host adapter.
 */

import type { VesperMediaCacheEntry } from "./media-cache";

export interface VesperLegacyDataUrl {
    mimeType: string;
    base64: string;
}

export interface VesperLegacyCacheMetadata {
    cachedAt?: unknown;
    loopsForever?: unknown;
}

export interface VesperLegacyCacheMetadataInput {
    legacy: unknown;
    size: number;
    mimeType: string;
    fallbackCachedAt: number;
    detectedLoopsForever?: boolean;
    src?: string;
}

/**
 * Split a base64 data URL without decoding it. The host performs the actual
 * decoding so it can use the runtime's supported APIs and enforce size limits.
 */
export function splitLegacyDataUrl(value: unknown): VesperLegacyDataUrl | null {
    if (typeof value !== "string") return null;

    const comma = value.indexOf(",");
    if (comma < 0) return null;

    const header = value.slice(0, comma);
    const match = /^data:(.*?);base64$/i.exec(header);
    if (!match) return null;

    const base64 = value.slice(comma + 1);
    if (!base64.trim()) return null;

    return {
        mimeType: match[1].trim() || "application/octet-stream",
        base64
    };
}

/** Normalize old metadata while preserving an explicit false loop flag. */
export function normalizeLegacyCacheMetadata(
    value: unknown,
    fallbackCachedAt: number
): { cachedAt: number; loopsForever?: boolean } {
    const legacy = typeof value === "object" && value !== null
        ? value as VesperLegacyCacheMetadata
        : {};

    const cachedAt = typeof legacy.cachedAt === "number" && Number.isFinite(legacy.cachedAt)
        ? legacy.cachedAt
        : Number.isFinite(fallbackCachedAt)
            ? fallbackCachedAt
            : 0;

    return {
        cachedAt,
        ...(typeof legacy.loopsForever === "boolean" ? { loopsForever: legacy.loopsForever } : {})
    };
}

/**
 * Build current-format metadata for a successfully decoded legacy payload.
 * Invalid sizes are rejected; the host still decides whether the payload is
 * within its configured per-file limit before writing it.
 */
export function createMigratedCacheMetadata(
    input: VesperLegacyCacheMetadataInput
): VesperMediaCacheEntry | null {
    if (!Number.isSafeInteger(input.size) || input.size <= 0) return null;

    const normalized = normalizeLegacyCacheMetadata(input.legacy, input.fallbackCachedAt);
    const mimeType = typeof input.mimeType === "string" && input.mimeType.trim()
        ? input.mimeType.trim()
        : "application/octet-stream";

    const loopsForever = normalized.loopsForever ?? input.detectedLoopsForever;

    return {
        cachedAt: normalized.cachedAt,
        size: input.size,
        mimeType,
        ...(typeof input.src === "string" ? { src: input.src } : {}),
        ...(typeof loopsForever === "boolean" ? { loopsForever } : {})
    };
}

/** A legacy URL key is usable only when the index resolved it unambiguously. */
export function resolveLegacyCacheSource(
    oldKey: string,
    sourceByOldKey: ReadonlyMap<string, string | null>
): string | null {
    const source = sourceByOldKey.get(oldKey);
    return typeof source === "string" && source.length > 0 ? source : null;
}

export interface VesperLegacyCacheDeletionGate {
    writeSucceeded: boolean;
    readbackVerified: boolean;
    migrationStillCurrent: boolean;
    libraryLoaded: boolean;
}

/**
 * Legacy bytes may be deleted only after a verified destination write and only
 * while the same migration run is current and the library has loaded safely.
 */
export function canDeleteLegacyCacheSource(gate: VesperLegacyCacheDeletionGate): boolean {
    return gate.writeSucceeded
        && gate.readbackVerified
        && gate.migrationStillCurrent
        && gate.libraryLoaded;
}
