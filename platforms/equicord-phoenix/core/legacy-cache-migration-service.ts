/**
 * Storage-backed orchestration for every historical media-cache format.
 * It plans only against a successfully loaded library and delegates byte
 * migration to the verified sequential adapters.
 */
import type { VesperKeyValueStore, VesperMediaStore } from "../adapter-contract";
import { hashMediaUrl, indexLegacyMediaUrls, isVesperMediaCacheEntry } from "./media-cache";
import {
    planLegacyBlobMigration,
    planLegacyCacheIndexMigration
} from "./media-cache-migration";
import type { VesperFolderMap } from "./library";
import { VESPER_STORAGE_KEYS } from "./persistence";
import {
    createVesperLegacyCacheMigration,
    type VesperLegacyMigrationPorts
} from "./media-cache-migration-adapter";
import { createVesperLegacyBlobCacheMigration } from "./media-cache-migration-blob-adapter";
import type { VesperLegacyCacheMigrationResult } from "./media-cache-migration-runner";

export interface VesperLegacyCacheMigrationServiceOptions {
    storage: VesperKeyValueStore;
    media: VesperMediaStore;
    folders: Readonly<VesperFolderMap>;
    now(): number;
    isRunCurrent(): boolean;
    isLibraryLoaded(): boolean;
    decodeDataUrl?(value: string): Promise<Blob> | Blob;
}

export interface VesperLegacyCacheMigrationServiceResult {
    skipped: boolean;
    indexMigration: VesperLegacyCacheMigrationResult | null;
    monolithicMigration: VesperLegacyCacheMigrationResult | null;
    redundantRecordsRemoved: number;
    cleanupFailed: number;
    unmatchedMonolithicRecords: number;
    alreadyConvertedMonolithicRecords: number;
}

function suffixes(keys: readonly string[], prefix: string): string[] {
    return keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)).filter(Boolean);
}

async function currentCacheKeys(
    storage: VesperKeyValueStore,
    media: VesperMediaStore
): Promise<Set<string>> {
    const metadataKeys = await storage.keys(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix);
    const result = new Set<string>();
    for (const storageKey of metadataKeys) {
        if (!storageKey.startsWith(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix)) continue;
        const key = storageKey.slice(VESPER_STORAGE_KEYS.mediaCacheMetadataPrefix.length);
        if (!key) continue;
        try {
            const [metadata, blob] = await Promise.all([
                storage.get<unknown>(storageKey),
                media.get(VESPER_STORAGE_KEYS.mediaCacheDataPrefix + key)
            ]);
            if (isVesperMediaCacheEntry(metadata) && blob && blob.size > 0 && blob.size === metadata.size) {
                result.add(key);
            }
        } catch {
            // An unreadable current record is not proof of a verified conversion.
        }
    }
    return result;
}

function decodeDataUrl(options: VesperLegacyCacheMigrationServiceOptions, value: string): Promise<Blob> | Blob {
    if (!options.decodeDataUrl) throw new Error("No host data-URL decoder was supplied.");
    return options.decodeDataUrl(value);
}

/** Run index-based migrations first, then the oldest monolithic record. */
export async function runVesperLegacyCacheMigrations(
    options: VesperLegacyCacheMigrationServiceOptions
): Promise<VesperLegacyCacheMigrationServiceResult> {
    const result: VesperLegacyCacheMigrationServiceResult = {
        skipped: false,
        indexMigration: null,
        monolithicMigration: null,
        redundantRecordsRemoved: 0,
        cleanupFailed: 0,
        unmatchedMonolithicRecords: 0,
        alreadyConvertedMonolithicRecords: 0
    };
    if (!options.isRunCurrent() || !options.isLibraryLoaded()) {
        result.skipped = true;
        return result;
    }

    const mediaUrls = Object.values(options.folders).flatMap(entries => entries.map(entry => entry.mediaSrc));
    const sourceByOldKey = indexLegacyMediaUrls(mediaUrls);
    const [metadataKeys, dataKeys, dataUrlKeys] = await Promise.all([
        options.storage.keys(VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix),
        options.storage.keys(VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix),
        options.storage.keys(VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix)
    ]);
    const beforeCurrentKeys = await currentCacheKeys(options.storage, options.media);
    const indexPlan = planLegacyCacheIndexMigration({
        metadataIds: suffixes(metadataKeys, VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix),
        dataIds: suffixes(dataKeys, VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix),
        dataUrlIds: suffixes(dataUrlKeys, VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix),
        sourceByOldKey,
        currentCacheKeys: beforeCurrentKeys,
        foldersLoaded: options.isLibraryLoaded(),
        metadataPrefix: VESPER_STORAGE_KEYS.mediaCacheLegacyMetadataPrefix,
        dataPrefix: VESPER_STORAGE_KEYS.mediaCacheLegacyDataPrefix,
        dataUrlPrefix: VESPER_STORAGE_KEYS.mediaCacheLegacyEntryPrefix,
        hashCurrent: hashMediaUrl
    });

    const ports: VesperLegacyMigrationPorts = {
        storage: options.storage,
        media: options.media,
        decodeDataUrl: value => decodeDataUrl(options, value),
        now: options.now,
        isRunCurrent: options.isRunCurrent,
        isLibraryLoaded: options.isLibraryLoaded
    };
    const indexMigration = createVesperLegacyCacheMigration(indexPlan.pending, ports);
    result.indexMigration = await indexMigration.run();
    result.cleanupFailed += result.indexMigration.cleanupFailed;

    if (options.isRunCurrent() && options.isLibraryLoaded()) {
        for (const key of new Set(indexPlan.removableRecordKeys)) {
            try {
                await options.storage.delete(key);
                result.redundantRecordsRemoved++;
            } catch {
                result.cleanupFailed++;
            }
        }
    } else {
        result.skipped = true;
        return result;
    }

    if (result.indexMigration.writeFailed || result.indexMigration.stoppedBecause !== null) {
        result.skipped = true;
        return result;
    }

    const monolithic = await options.storage.get<unknown>(VESPER_STORAGE_KEYS.mediaCacheLegacyBlob);
    if (!isRecord(monolithic)) return result;

    const afterIndexCurrentKeys = await currentCacheKeys(options.storage, options.media);
    const blobPlan = planLegacyBlobMigration(monolithic, sourceByOldKey, afterIndexCurrentKeys);
    result.unmatchedMonolithicRecords = blobPlan.skippedUnmatchedOrAmbiguous.length;
    result.alreadyConvertedMonolithicRecords = blobPlan.skippedAlreadyConverted.length;
    const blobMigration = createVesperLegacyBlobCacheMigration(blobPlan.candidates, ports);
    result.monolithicMigration = await blobMigration.run();
    result.cleanupFailed += result.monolithicMigration.cleanupFailed;
    return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
