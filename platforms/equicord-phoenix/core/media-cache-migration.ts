/**
 * Host-independent helpers for converting Vesper's historical data-URL cache.
 *
 * Decoding base64, creating Blobs, storage transactions, read-back verification,
 * scheduling, and deletion remain responsibilities of the host adapter.
 */

import { hashMediaUrl, type VesperMediaCacheEntry } from "./media-cache";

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


export type VesperLegacyCacheKind = "v1" | "dataurl";

export interface VesperPendingLegacyCacheEntry {
    oldKey: string;
    kinds: VesperLegacyCacheKind[];
    key: string;
    src: string;
}

export interface VesperLegacyCacheIndexInput {
    metadataIds: readonly string[];
    dataIds: readonly string[];
    dataUrlIds: readonly string[];
    sourceByOldKey: ReadonlyMap<string, string | null>;
    currentCacheKeys: ReadonlySet<string>;
    foldersLoaded: boolean;
    metadataPrefix: string;
    dataPrefix: string;
    dataUrlPrefix: string;
    hashCurrent: (src: string) => string;
}

export interface VesperLegacyCacheIndexPlan {
    pending: VesperPendingLegacyCacheEntry[];
    removableRecordKeys: string[];
    orphanedV1Ids: string[];
}

/**
 * Reproduces the legacy loader's index reconciliation without storage I/O.
 * A v1 metadata/data pair is usable only when both halves exist. Old hashes
 * must resolve to exactly one saved media URL; ambiguous hashes are never
 * assigned to an arbitrary entry. Unreferenced records are retained until the
 * library itself has loaded successfully, while already-converted copies may
 * always have their redundant legacy records removed.
 */
export function planLegacyCacheIndexMigration(
    input: VesperLegacyCacheIndexInput
): VesperLegacyCacheIndexPlan {
    const metadataIds = new Set(input.metadataIds);
    const dataIds = new Set(input.dataIds);
    const oldKinds = new Map<string, VesperLegacyCacheKind[]>();

    for (const id of metadataIds) {
        if (dataIds.has(id)) oldKinds.set(id, ["v1"]);
    }
    for (const id of input.dataUrlIds) {
        oldKinds.set(id, [...(oldKinds.get(id) ?? []), "dataurl"]);
    }

    const orphanedV1Ids = [...new Set([...metadataIds, ...dataIds])]
        .filter(id => !oldKinds.get(id)?.includes("v1"));
    const pending: VesperPendingLegacyCacheEntry[] = [];
    const removableRecordKeys: string[] = [];

    for (const [oldKey, kinds] of oldKinds) {
        const source = resolveLegacyCacheSource(oldKey, input.sourceByOldKey);
        const oldRecords = kinds.flatMap(kind => kind === "v1"
            ? [input.metadataPrefix + oldKey, input.dataPrefix + oldKey]
            : [input.dataUrlPrefix + oldKey]);

        if (!source) {
            if (input.foldersLoaded) removableRecordKeys.push(...oldRecords);
            continue;
        }

        const key = hashMediaUrl(source);
        if (input.currentCacheKeys.has(key)) {
            removableRecordKeys.push(...oldRecords);
            continue;
        }

        pending.push({ oldKey, kinds: [...kinds], key, src: source });
    }

    if (input.foldersLoaded) {
        for (const id of orphanedV1Ids) {
            removableRecordKeys.push(input.metadataPrefix + id, input.dataPrefix + id);
        }
    }

    return {
        pending,
        removableRecordKeys: [...new Set(removableRecordKeys)],
        orphanedV1Ids
    };
}
