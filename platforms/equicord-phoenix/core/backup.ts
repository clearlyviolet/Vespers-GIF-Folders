/**
 * Host-independent JSON backup construction.
 *
 * The shape intentionally matches the established Vesper v2 export format.
 * Media bytes are supplied by the host as an optional data URL; fetching,
 * Blob conversion, streaming, and file writing remain host responsibilities.
 */

import type { VesperGifEntry } from "./library";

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

    const copiedFolders: Record<string, VesperBackupEntry[]> = {};
    for (const [name, entries] of Object.entries(folders)) {
        copiedFolders[name] = entries.map(entry => ({ ...entry }));
    }

    return {
        type: VESPER_BACKUP_TYPE,
        version: VESPER_BACKUP_VERSION,
        exportedAt,
        folders: copiedFolders
    };
}
