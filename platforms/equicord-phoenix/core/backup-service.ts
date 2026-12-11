/**
 * Host-neutral backup workflows connecting streaming JSON, library persistence,
 * media cache, and the Vesper-owned file adapter.
 */
import type { VesperFileAdapter } from "../adapter-contract";
import { planVesperBackupStreamImport } from "./backup-stream-import";
import { createVesperBackupJsonStream, type VesperBackupExportStats } from "./backup-stream-export";
import { inspectLegacyDataUrl } from "./media-cache-migration";
import { MAX_CACHED_MEDIA_BYTES } from "./media-cache";
import { orderedFolderNames, type VesperLibraryState } from "./folders";
import type { VesperFolderMap } from "./library";
import { VesperLibraryService } from "./library-service";
import { VesperMediaCacheService } from "./media-cache-service";

export interface VesperBackupServiceOptions {
    files: VesperFileAdapter;
    library: VesperLibraryService;
    createId(): string;
    fallbackName(shareSrc: string, mediaSrc: string): string;
    now(): number;
    mediaCache?: VesperMediaCacheService;
    decodeDataUrl?(value: string): Promise<Blob>;
    onExportProgress?(done: number, total: number): void;
}

export interface VesperBackupExportResult {
    saved: boolean;
    cancelled: boolean;
    stats: VesperBackupExportStats;
    streamed: boolean;
}

export interface VesperBackupImportResult {
    cancelled: boolean;
    complete: boolean;
    filesRead: number;
    foldersAdded: number;
    imported: number;
    skippedDuplicates: number;
    cachedMedia: number;
    skippedMedia: number;
    saveFailed: boolean;
    errors: unknown[];
}

/** Coordinates the portable backup workflows; the host supplies file and storage ports. */
export class VesperBackupService {
    constructor(private readonly options: VesperBackupServiceOptions) {}

    async export(includeMedia = true): Promise<VesperBackupExportResult> {
        const emptyStats: VesperBackupExportStats = { embedded: 0, linkOnly: 0, total: 0 };
        const target = await this.options.files.selectExportTarget();
        if (!target) return { saved: false, cancelled: true, stats: emptyStats, streamed: false };

        const loaded = await this.options.library.load();
        if (!loaded.loaded) return { saved: false, cancelled: false, stats: emptyStats, streamed: false };

        const folders: VesperFolderMap = Object.create(null);
        for (const name of orderedFolderNames(loaded.state.folders, loaded.state.order)) {
            folders[name] = loaded.state.folders[name];
        }
        const backup = createVesperBackupJsonStream({
            folders,
            exportedAt: this.options.now(),
            getDataUrl: includeMedia ? entry => this.readMediaAsDataUrl(entry.mediaSrc) : undefined,
            onProgress: this.options.onExportProgress
        });
        const encoder = new TextEncoder();
        const encoded = encodeJsonChunks(backup.chunks, encoder);
        let streamed = false;
        if (this.options.files.writeExportStream) {
            await this.options.files.writeExportStream(target, "Vespers-GIF-Folders-Backup.json", encoded);
            streamed = true;
        } else {
            const chunks: ArrayBuffer[] = [];
            for await (const chunk of encoded) chunks.push(chunk.slice().buffer as ArrayBuffer);
            await this.options.files.writeExport(
                target,
                "Vespers-GIF-Folders-Backup.json",
                new Blob(chunks, { type: "application/json" })
            );
        }
        return { saved: true, cancelled: false, stats: backup.getStats(), streamed };
    }

    async import(): Promise<VesperBackupImportResult> {
        const result: VesperBackupImportResult = {
            cancelled: false,
            complete: true,
            filesRead: 0,
            foldersAdded: 0,
            imported: 0,
            skippedDuplicates: 0,
            cachedMedia: 0,
            skippedMedia: 0,
            saveFailed: false,
            errors: []
        };
        const selection = await this.options.files.selectFiles(["application/json", ".json"]);
        if (!selection) return { ...result, cancelled: true };

        const loaded = await this.options.library.load();
        if (!loaded.loaded) {
            result.complete = false;
            result.errors.push(new Error("Could not load the existing Vesper library"));
            return result;
        }
        let state = loaded.state;

        try {
            for await (const file of this.options.files.readImport(selection)) {
                result.filesRead++;
                const plan = await planVesperBackupStreamImport(file.data.stream(), {
                    existingFolders: state.folders,
                    createId: this.options.createId,
                    fallbackName: this.options.fallbackName,
                    now: this.options.now
                });
                result.skippedDuplicates += plan.skippedDuplicates;
                if (!plan.complete) {
                    result.complete = false;
                    if (plan.error !== undefined) result.errors.push(plan.error);
                }

                const next = mergeImportPlan(state, plan.folders);
                const folderDelta = Object.keys(next.folders).length - Object.keys(state.folders).length;
                if (plan.folderCount > 0 || plan.importedCount > 0) {
                    const saved = await this.options.library.save(next);
                    if (!saved.saved) {
                        result.saveFailed = true;
                        result.complete = false;
                        result.errors.push(new Error("Could not persist imported Vesper folders"));
                        break;
                    }
                    state = next;
                    result.foldersAdded += Math.max(0, folderDelta);
                    result.imported += plan.importedCount;
                    for (const entries of Object.values(plan.folders)) {
                        for (const item of entries) {
                            if (!item.dataUrl) continue;
                            if (await this.cacheEmbeddedMedia(item.entry.mediaSrc, item.dataUrl)) result.cachedMedia++;
                            else result.skippedMedia++;
                        }
                    }
                }
                if (!plan.complete) break;
            }
        } catch (error) {
            result.complete = false;
            result.errors.push(error);
        }
        return result;
    }

    private async readMediaAsDataUrl(src: string): Promise<string | undefined> {
        if (!this.options.mediaCache) return undefined;
        let cached = await this.options.mediaCache.get(src);
        if (!cached) {
            await this.options.mediaCache.fetchAndPut(src);
            cached = await this.options.mediaCache.get(src);
        }
        if (!cached) return undefined;
        const bytes = new Uint8Array(await cached.blob.arrayBuffer());
        return "data:" + cached.metadata.mimeType + ";base64," + bytesToBase64(bytes);
    }

    private async cacheEmbeddedMedia(src: string, dataUrl: string): Promise<boolean> {
        if (!this.options.mediaCache || !this.options.decodeDataUrl) return false;
        const inspected = inspectLegacyDataUrl(dataUrl, MAX_CACHED_MEDIA_BYTES);
        if (!inspected) return false;
        try {
            const blob = await this.options.decodeDataUrl(dataUrl);
            if (!(blob instanceof Blob) || blob.size !== inspected.decodedSize || blob.size <= 0) return false;
            const stored = await this.options.mediaCache.put(src, blob, {
                mimeType: inspected.mimeType,
                pinned: true
            });
            return stored.ok;
        } catch {
            return false;
        }
    }
}

function mergeImportPlan(
    current: VesperLibraryState,
    additions: Readonly<Record<string, readonly { entry: import("./library").VesperGifEntry }[]>>
): VesperLibraryState {
    const folders: VesperFolderMap = Object.create(null);
    for (const [name, entries] of Object.entries(current.folders)) folders[name] = entries.slice();
    for (const [name, planned] of Object.entries(additions)) {
        if (!Object.prototype.hasOwnProperty.call(folders, name)) folders[name] = [];
        folders[name].push(...planned.map(item => item.entry));
    }
    return { folders, order: orderedFolderNames(folders, current.order) };
}

async function* encodeJsonChunks(
    chunks: AsyncIterable<string>,
    encoder: TextEncoder
): AsyncGenerator<Uint8Array, void, void> {
    for await (const chunk of chunks) yield encoder.encode(chunk);
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 8192;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
}
