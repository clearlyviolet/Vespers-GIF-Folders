/**
 * Host-independent Vesper library primitives.
 *
 * This module is intentionally free of Discord, React, Electron, browser storage,
 * and Phoenix imports. It captures the portable data contract shared by every
 * Vesper edition and is the first reusable core extracted for the Phoenix port.
 */

export interface VesperGifEntry {
    id: string;
    shareSrc: string;
    mediaSrc: string;
    name: string;
    addedAt: number;
}

export type VesperFolderMap = Record<string, VesperGifEntry[]>;

export interface ImportedVesperGif {
    shareSrc: string;
    mediaSrc: string;
    name: string;
    dataUrl?: string;
}

export interface VesperBackupInspection {
    /** The backup's optional format discriminator. Older exports may omit it. */
    type?: string;
    /** The backup's optional format version. Older exports may omit it. */
    version?: number;
    /** Folder names whose values are arrays and can be imported. */
    folderNames: string[];
    /** Total number of raw entries in importable folders. */
    entryCount: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read the fields used by the importer while preserving compatibility with
 * older backups, where originalSrc or src represented the share URL.
 *
 * fallbackName is supplied by the host because filename derivation may use
 * that edition's URL helpers. The parser itself remains deterministic.
 */
export function readImportedGif(
    value: unknown,
    fallbackName: (shareSrc: string, mediaSrc: string) => string
): ImportedVesperGif | null {
    if (!isRecord(value)) return null;

    const shareSrc =
        typeof value.shareSrc === "string" && value.shareSrc.length > 0 ? value.shareSrc :
        typeof value.originalSrc === "string" && value.originalSrc.length > 0 ? value.originalSrc :
        typeof value.src === "string" && value.src.length > 0 ? value.src :
        null;

    if (!shareSrc) return null;

    const mediaSrc = typeof value.mediaSrc === "string" && value.mediaSrc.length > 0
        ? value.mediaSrc
        : shareSrc;
    const name = typeof value.name === "string" && value.name.length > 0
        ? value.name
        : fallbackName(shareSrc, mediaSrc);

    return {
        shareSrc,
        mediaSrc,
        name,
        ...(typeof value.dataUrl === "string" && value.dataUrl.startsWith("data:")
            ? { dataUrl: value.dataUrl }
            : {})
    };
}

/**
 * Inspect a JSON backup without mutating a library. The current importer is
 * intentionally tolerant of older exports and unknown top-level properties,
 * so type and version are informational rather than hard requirements.
 */
export function inspectVesperBackup(value: unknown): VesperBackupInspection | null {
    if (!isRecord(value) || !isRecord(value.folders)) return null;

    const folderNames: string[] = [];
    let entryCount = 0;

    for (const [name, entries] of Object.entries(value.folders)) {
        if (!Array.isArray(entries)) continue;
        folderNames.push(name);
        entryCount += entries.length;
    }

    return {
        ...(typeof value.type === "string" ? { type: value.type } : {}),
        ...(typeof value.version === "number" && Number.isFinite(value.version)
            ? { version: value.version }
            : {}),
        folderNames,
        entryCount
    };
}

/** JSON backup import historically deduplicates by share URL within a folder. */
export function hasShareUrlDuplicate(
    entries: readonly Pick<VesperGifEntry, "shareSrc">[],
    shareSrc: string
): boolean {
    return entries.some(entry => entry.shareSrc === shareSrc);
}

/** Discord-favorites import also checks the playable media URL. */
export function hasMediaOrShareDuplicate(
    entries: readonly Pick<VesperGifEntry, "shareSrc" | "mediaSrc">[],
    shareSrc: string,
    mediaSrc: string
): boolean {
    return entries.some(entry => entry.shareSrc === shareSrc || entry.mediaSrc === mediaSrc);
}
