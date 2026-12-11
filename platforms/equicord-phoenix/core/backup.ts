/**
 * Host-independent JSON backup construction.
 *
 * The shape intentionally matches the established Vesper v2 export format.
 * Media bytes are supplied by the host as an optional data URL; fetching,
 * Blob conversion, streaming, and file writing remain host responsibilities.
 */

import { hasShareUrlDuplicate, readImportedGif, type VesperGifEntry } from "./library";

export const VESPER_BACKUP_TYPE = "GifFoldersExport";
export const VESPER_BACKUP_VERSION = 2 as const;

export interface VesperBackupEntry {
    name: string;
    shareSrc: string;
    mediaSrc: string;
    addedAt: number;
    dataUrl?: string;
}

export interface VesperBackupEnvelope {
    type: typeof VESPER_BACKUP_TYPE;
    version: typeof VESPER_BACKUP_VERSION;
    exportedAt: number;
    folders: Record<string, VesperBackupEntry[]>;
}

/**
 * Convert an in-memory library entry to the public backup representation.
 * Internal IDs are intentionally omitted, matching the existing exporter.
 */
export function createVesperBackupEntry(
    entry: Pick<VesperGifEntry, "name" | "shareSrc" | "mediaSrc" | "addedAt">,
    dataUrl?: string
): VesperBackupEntry {
    return {
        name: entry.name,
        shareSrc: entry.shareSrc,
        mediaSrc: entry.mediaSrc,
        addedAt: entry.addedAt,
        ...(typeof dataUrl === "string" && dataUrl.startsWith("data:") ? { dataUrl } : {})
    };
}

/**
 * Build the v2 backup envelope without mutating the caller's folder map.
 * Folder and entry order are retained for deterministic exports.
 */
export function createVesperBackupEnvelope(
    folders: Readonly<Record<string, readonly VesperBackupEntry[]>>,
    exportedAt: number
): VesperBackupEnvelope {
    if (!Number.isFinite(exportedAt) || exportedAt < 0) {
        throw new RangeError("Backup export timestamp must be a finite non-negative number");
    }

    const copiedFolders = Object.fromEntries(
        Object.entries(folders).map(([name, entries]) => [name, entries.map(entry => ({ ...entry }))])
    ) as Record<string, VesperBackupEntry[]>;

    return {
        type: VESPER_BACKUP_TYPE,
        version: VESPER_BACKUP_VERSION,
        exportedAt,
        folders: copiedFolders
    };
}

export interface PlannedVesperBackupImport {
    entry: VesperGifEntry;
    /** Untrusted data URL candidate; the host must decode and size-check it before caching. */
    dataUrl?: string;
}

export interface VesperBackupFolderImportPlan {
    additions: PlannedVesperBackupImport[];
    skippedDuplicates: number;
}

/**
 * Plan one folder import without mutating the destination library.
 * This preserves the current importer behavior: duplicate share URLs are
 * skipped within the destination folder, IDs are regenerated, and addedAt is
 * assigned at import time rather than trusted from the backup.
 */
export function planVesperBackupFolderImport(
    existing: readonly VesperGifEntry[],
    rawEntries: readonly unknown[],
    createId: () => string,
    fallbackName: (shareSrc: string, mediaSrc: string) => string,
    now: () => number
): VesperBackupFolderImportPlan {
    const accepted: VesperGifEntry[] = [];
    const additions: PlannedVesperBackupImport[] = [];
    let skippedDuplicates = 0;

    for (const raw of rawEntries) {
        const imported = readImportedGif(raw, fallbackName);
        if (!imported) continue;

        if (hasShareUrlDuplicate([...existing, ...accepted], imported.shareSrc)) {
            skippedDuplicates++;
            continue;
        }

        const entry: VesperGifEntry = {
            id: createId(),
            shareSrc: imported.shareSrc,
            mediaSrc: imported.mediaSrc,
            name: imported.name,
            addedAt: now()
        };
        accepted.push(entry);
        additions.push({
            entry,
            ...(imported.dataUrl ? { dataUrl: imported.dataUrl } : {})
        });
    }

    return { additions, skippedDuplicates };
}
