/**
 * Host-neutral execution policy for migrating one legacy cache record at a time.
 * The host supplies storage reads/writes and must report a write as successful
 * only after reading the destination back and verifying its bytes.
 */

import {
    canDeleteLegacyCacheSource,
    createMigratedCacheMetadata
} from "./media-cache-migration";
import type { VesperMediaCacheEntry } from "./media-cache";

export interface VesperLegacyCachePayload {
    blob: Blob;
    mimeType: string;
    cachedAt?: unknown;
    loopsForever?: unknown;
}

export interface VesperLegacyCacheMigrationItem {
    key: string;
    src: string;
    legacyRecordKeys: readonly string[];
    read(): Promise<VesperLegacyCachePayload | null | "error">;
}

export interface VesperLegacyCacheMigrationHost {
    now(): number;
    isRunCurrent(): boolean;
    isLibraryLoaded(): boolean;
    /** Must write the blob and metadata, read the blob back, and verify its size/content. */
    writeCurrent(key: string, metadata: VesperMediaCacheEntry, blob: Blob): Promise<boolean>;
    deleteLegacy(keys: readonly string[]): Promise<void>;
    detectLoopsForever?(blob: Blob, mimeType: string, src: string): Promise<boolean | undefined>;
    onProgress?(completed: number, total: number): void;
}

export interface VesperLegacyCacheMigrationResult {
    migrated: number;
    unreadable: number;
    writeFailed: boolean;
    cleanupFailed: number;
    cleanupDeferred: number;
    processed: number;
    total: number;
    stoppedBecause: "stale-run" | "write-failed" | null;
}

/**
 * Migrate candidates sequentially to keep peak memory predictable. Read errors
 * and malformed/missing records are left untouched and do not block other files.
 * A destination write failure stops the run, preserving every remaining source.
 * Old records are deleted only after a verified write while the same run is
 * active and the library has loaded successfully.
 */
export async function runLegacyCacheMigration(
    items: readonly VesperLegacyCacheMigrationItem[],
    host: VesperLegacyCacheMigrationHost
): Promise<VesperLegacyCacheMigrationResult> {
    const result: VesperLegacyCacheMigrationResult = {
        migrated: 0,
        unreadable: 0,
        writeFailed: false,
        cleanupFailed: 0,
        cleanupDeferred: 0,
        processed: 0,
        total: items.length,
        stoppedBecause: null
    };

    for (const item of items) {
        if (!host.isRunCurrent()) {
            result.stoppedBecause = "stale-run";
            break;
        }

        let old: VesperLegacyCachePayload | null | "error";
        try {
            old = await item.read();
        } catch {
            old = "error";
        }

        if (old === "error" || !old || !(old.blob instanceof Blob) || old.blob.size <= 0) {
            result.unreadable++;
            result.processed++;
            host.onProgress?.(result.processed, result.total);
            continue;
        }

        let detectedLoopsForever: boolean | undefined;
        if (typeof old.loopsForever !== "boolean"
            && (old.mimeType === "image/gif" || old.mimeType === "image/webp")) {
            try {
                detectedLoopsForever = await host.detectLoopsForever?.(old.blob, old.mimeType, item.src);
            } catch {
                detectedLoopsForever = undefined;
            }
        }

        const metadata = createMigratedCacheMetadata({
            legacy: old,
            size: old.blob.size,
            mimeType: old.mimeType,
            fallbackCachedAt: host.now(),
            detectedLoopsForever,
            src: item.src
        });
        if (!metadata) {
            result.unreadable++;
            result.processed++;
            host.onProgress?.(result.processed, result.total);
            continue;
        }

        let written = false;
        try {
            written = await host.writeCurrent(item.key, metadata, old.blob);
        } catch {
            written = false;
        }
        if (!written) {
            result.writeFailed = true;
            result.stoppedBecause = "write-failed";
            break;
        }

        result.migrated++;
        if (canDeleteLegacyCacheSource({
            writeSucceeded: true,
            readbackVerified: true,
            migrationStillCurrent: host.isRunCurrent(),
            libraryLoaded: host.isLibraryLoaded()
        })) {
            try {
                await host.deleteLegacy(item.legacyRecordKeys);
            } catch {
                result.cleanupFailed++;
            }
        } else {
            result.cleanupDeferred++;
        }

        result.processed++;
        host.onProgress?.(result.processed, result.total);
    }

    return result;
}
