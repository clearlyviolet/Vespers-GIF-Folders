import type { PlannedVesperBackupImport } from "./backup";
import { readImportedGif, type VesperGifEntry } from "./library";
import { readVesperBackupStream } from "./backup-stream";

export interface VesperBackupStreamImportPlan {
    /** Importable folders, including empty folders, in first-seen order. */
    folders: Record<string, PlannedVesperBackupImport[]>;
    folderCount: number;
    entryCount: number;
    importedCount: number;
    skippedDuplicates: number;
    /** False when parsing or planning stopped after a partial import. */
    complete: boolean;
    /** The failure that stopped planning; accepted entries remain available in folders. */
    error?: unknown;
}

export interface VesperBackupStreamImportOptions {
    existingFolders: Readonly<Record<string, readonly VesperGifEntry[]>>;
    createId: () => string;
    fallbackName: (shareSrc: string, mediaSrc: string) => string;
    now: () => number;
}

function getExistingFolder(
    folders: Readonly<Record<string, readonly VesperGifEntry[]>>,
    name: string
): readonly VesperGifEntry[] {
    return Object.prototype.hasOwnProperty.call(folders, name) ? folders[name] : [];
}

/**
 * Build a non-mutating import plan directly from a backup stream.
 *
 * Raw entries are normalized and checked one at a time. The final plan contains
 * accepted entries because the host must eventually commit them, but the parser
 * never materializes the backup's raw folder arrays or full JSON document.
 * If parsing fails late, the returned plan exposes already accepted entries and
 * an error so the host can preserve the legacy partial-import behavior.
 */
export async function planVesperBackupStreamImport(
    stream: ReadableStream<Uint8Array>,
    options: VesperBackupStreamImportOptions
): Promise<VesperBackupStreamImportPlan> {
    const folders = new Map<string, PlannedVesperBackupImport[]>();
    const seenShareUrls = new Map<string, Set<string>>();
    let folderCount = 0;
    let entryCount = 0;
    let skippedDuplicates = 0;
    let complete = true;
    let error: unknown;

    try {
        await readVesperBackupStream(stream, {
            onFolder(name) {
                folderCount++;
                if (!folders.has(name)) folders.set(name, []);
                if (!seenShareUrls.has(name)) {
                    seenShareUrls.set(name, new Set(getExistingFolder(options.existingFolders, name).map(entry => entry.shareSrc)));
                }
            },
            onEntry(folderName, rawEntry) {
                entryCount++;
                const additions = folders.get(folderName);
                const seen = seenShareUrls.get(folderName);
                if (!additions || !seen) throw new Error("Backup entry arrived before its folder");

                const imported = readImportedGif(rawEntry, options.fallbackName);
                if (!imported) return;
                if (seen.has(imported.shareSrc)) {
                    skippedDuplicates++;
                    return;
                }

                seen.add(imported.shareSrc);
                const entry: VesperGifEntry = {
                    id: options.createId(),
                    shareSrc: imported.shareSrc,
                    mediaSrc: imported.mediaSrc,
                    name: imported.name,
                    addedAt: options.now()
                };
                additions.push({
                    entry,
                    ...(imported.dataUrl ? { dataUrl: imported.dataUrl } : {})
                });
            }
        });
    } catch (caught) {
        complete = false;
        error = caught;
    }

    return {
        folders: Object.fromEntries(folders),
        folderCount,
        entryCount,
        importedCount: [...folders.values()].reduce((total, entries) => total + entries.length, 0),
        skippedDuplicates,
        complete,
        ...(error !== undefined ? { error } : {})
    };
}
