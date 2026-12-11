import { createVesperBackupEntry } from "./backup";
import type { VesperGifEntry } from "./library";

type ExportableEntry = Pick<VesperGifEntry, "name" | "shareSrc" | "mediaSrc" | "addedAt">;

export interface VesperBackupExportStats {
    embedded: number;
    linkOnly: number;
    total: number;
}

export interface VesperBackupStreamExportOptions {
    folders: Readonly<Record<string, readonly ExportableEntry[]>>;
    exportedAt: number;
    /** Host callback for reading cached bytes and converting them to a data URL. */
    getDataUrl?: (entry: ExportableEntry) => Promise<string | undefined>;
    onProgress?: (done: number, total: number) => void;
    onComplete?: (stats: VesperBackupExportStats) => void;
}

export interface VesperBackupJsonStream {
    /** Consume once with for-await; each chunk is a valid JSON fragment. */
    chunks: AsyncGenerator<string, void, void>;
    /** Stats update as chunks are consumed. */
    getStats: () => VesperBackupExportStats;
}

/**
 * Create a streaming v2 backup serializer.
 *
 * Only one entry is serialized at a time. The host owns cache reads, data-URL
 * conversion, file writing, and any Blob/stream bridge needed by its runtime.
 */
export function createVesperBackupJsonStream(
    options: VesperBackupStreamExportOptions
): VesperBackupJsonStream {
    if (!Number.isFinite(options.exportedAt) || options.exportedAt < 0) {
        throw new RangeError("Backup export timestamp must be a finite non-negative number");
    }

    const total = Object.values(options.folders).reduce((sum, entries) => sum + entries.length, 0);
    const stats: VesperBackupExportStats = { embedded: 0, linkOnly: 0, total };

    async function* generate(): AsyncGenerator<string, void, void> {
        yield '{"type":"GifFoldersExport","version":2,"exportedAt":' + options.exportedAt + ',"folders":{';
        let firstFolder = true;
        let done = 0;

        for (const [folderName, entries] of Object.entries(options.folders)) {
            yield (firstFolder ? "" : ",") + JSON.stringify(folderName) + ":[";
            firstFolder = false;

            let firstEntry = true;
            for (const entry of entries) {
                const candidate = await options.getDataUrl?.(entry);
                const dataUrl = typeof candidate === "string" && candidate.startsWith("data:")
                    ? candidate
                    : undefined;
                const backupEntry = createVesperBackupEntry(entry, dataUrl);

                if (dataUrl) stats.embedded++;
                else stats.linkOnly++;

                yield (firstEntry ? "" : ",") + JSON.stringify(backupEntry);
                firstEntry = false;
                done++;
                options.onProgress?.(done, total);
            }

            yield "]";
        }

        yield "}}";
        options.onComplete?.({ ...stats });
    }

    return {
        chunks: generate(),
        getStats: () => ({ ...stats })
    };
}
