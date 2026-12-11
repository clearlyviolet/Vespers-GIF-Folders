/**
 * Adapter for Vesper's oldest monolithic media-cache record.
 * The shared source key is removed only after the complete planned run succeeds.
 */
import { inspectLegacyDataUrl, type VesperLegacyBlobCandidate } from "./media-cache-migration";
import { MAX_CACHED_MEDIA_BYTES } from "./media-cache";
import { VESPER_STORAGE_KEYS } from "./persistence";
import {
    runLegacyCacheMigration,
    type VesperLegacyCacheMigrationHost,
    type VesperLegacyCacheMigrationItem,
    type VesperLegacyCacheMigrationResult
} from "./media-cache-migration-runner";
import type { VesperLegacyMigrationPorts } from "./media-cache-migration-adapter";

interface LegacyMonolithicEntry {
    dataUrl?: unknown;
    cachedAt?: unknown;
    loopsForever?: unknown;
}

/** Migrate oldest-format candidates while preserving the single legacy source on partial failure. */
export function createVesperLegacyBlobCacheMigration(
    candidates: readonly VesperLegacyBlobCandidate[],
    ports: VesperLegacyMigrationPorts
): { run(): Promise<VesperLegacyCacheMigrationResult> } {
    const items: VesperLegacyCacheMigrationItem[] = candidates.map(candidate => ({
        key: candidate.key,
        src: candidate.src,
        legacyRecordKeys: [],
        read: async () => {
            const raw = candidate.value as LegacyMonolithicEntry | null;
            if (!raw || typeof raw !== "object" || typeof raw.dataUrl !== "string") return null;
            const parsed = inspectLegacyDataUrl(raw.dataUrl, MAX_CACHED_MEDIA_BYTES);
            if (!parsed) return null;
            const blob = await ports.decodeDataUrl(raw.dataUrl);
            if (!(blob instanceof Blob) || blob.size <= 0 || blob.size !== parsed.decodedSize) return null;
            return { blob, mimeType: parsed.mimeType, cachedAt: raw.cachedAt, loopsForever: raw.loopsForever };
        }
    }));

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
            if (existingBlob || existingMetadata !== undefined) return false;
            try {
                await ports.media.set(mediaKey, blob);
                await ports.storage.set(metadataKey, metadata);
                const stored = await ports.media.get(mediaKey);
                if (!stored || !(await blobsEqual(blob, stored))) throw new Error("Cache read-back verification failed");
                return true;
            } catch {
                await Promise.allSettled([ports.media.delete(mediaKey), ports.storage.delete(metadataKey)]);
                return false;
            }
        },
        deleteLegacy: async () => {}
    };

    return {
        run: async () => {
            const result = await runLegacyCacheMigration(items, host);
            if (result.stoppedBecause === null
                && !result.writeFailed
                && result.unreadable === 0
                && ports.isRunCurrent()
                && ports.isLibraryLoaded()) {
                try {
                    await ports.storage.delete(VESPER_STORAGE_KEYS.mediaCacheLegacyBlob);
                } catch {
                    result.cleanupFailed++;
                }
            } else if (result.stoppedBecause === "stale-run"
                || (result.total === 0 && !ports.isLibraryLoaded())
                || result.unreadable > 0) {
                result.cleanupDeferred++;
            }
            return result;
        }
    };
}

async function blobsEqual(left: Blob, right: Blob): Promise<boolean> {
    if (left.size !== right.size || left.type !== right.type) return false;
    const [a, b] = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
    const x = new Uint8Array(a);
    const y = new Uint8Array(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
}
