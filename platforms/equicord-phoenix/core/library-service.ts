/**
 * Host-neutral persistence service for Vesper's saved GIF folders.
 *
 * Preserves the established current/v2/v1 storage keys and migration precedence.
 * The host owns storage implementation, UI notifications, and ID/name generation.
 */
import type { VesperKeyValueStore } from "../adapter-contract";
import { orderedFolderNames, type VesperLibraryState } from "./folders";
import { isRecord, readImportedGif, type VesperFolderMap, type VesperGifEntry } from "./library";
import { selectVesperLibrarySource, VESPER_STORAGE_KEYS, type VesperLibrarySource } from "./persistence";

export interface VesperLibraryServiceOptions {
    storage: VesperKeyValueStore;
    createId(): string;
    fallbackName(shareSrc: string, mediaSrc: string): string;
    now(): number;
    defaultFolders?: readonly string[];
}

export interface VesperLibraryLoadResult {
    state: VesperLibraryState;
    source: VesperLibrarySource;
    loaded: boolean;
    migrated: boolean;
    persisted: boolean;
    orderReadFailed: boolean;
}

export interface VesperLibrarySaveResult {
    saved: boolean;
    rollbackFailed: boolean;
}

const DEFAULT_FOLDERS = ["Favorites 1", "Favorites 2"] as const;

export class VesperLibraryService {
    private mutationTail: Promise<void> = Promise.resolve();

    constructor(private readonly options: VesperLibraryServiceOptions) {}

    async load(): Promise<VesperLibraryLoadResult> {
        let current: unknown;
        let legacyV2: unknown;
        let legacyV1: unknown;
        try {
            current = await this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.library);
            if (!current) {
                legacyV2 = await this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.legacyLibraryV2);
                if (!legacyV2 || !isRecord(legacyV2) || Object.keys(legacyV2).length === 0) {
                    legacyV1 = await this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.legacyLibraryV1);
                }
            }
        } catch {
            return {
                state: createDefaultState(this.options.defaultFolders ?? DEFAULT_FOLDERS),
                source: "defaults",
                loaded: false,
                migrated: false,
                persisted: false,
                orderReadFailed: false
            };
        }

        const source = selectVesperLibrarySource(current, legacyV2, legacyV1);
        let folders = source === "current"
            ? normalizeCurrentFolders(current, this.options)
            : source === "legacy-v2"
                ? normalizeCurrentFolders(legacyV2, this.options)
                : source === "legacy-v1"
                    ? normalizeOldestFolders(legacyV1, this.options)
                    : createDefaultFolders(this.options.defaultFolders ?? DEFAULT_FOLDERS);

        if (Object.keys(folders).length === 0) {
            folders = createDefaultFolders(this.options.defaultFolders ?? DEFAULT_FOLDERS);
        }

        let storedOrder: unknown;
        let orderReadFailed = false;
        try {
            storedOrder = await this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.folderOrder);
        } catch {
            orderReadFailed = true;
        }
        const order = Array.isArray(storedOrder)
            ? orderedFolderNames(folders, [...new Set(storedOrder.filter((name): name is string => typeof name === "string"))])
            : Object.keys(folders);
        const state = { folders, order };
        const migrated = source === "legacy-v2" || source === "legacy-v1" || source === "defaults";
        let persisted = source === "current";
        if (migrated) {
            const result = await this.save(state);
            persisted = result.saved;
        }

        return { state, source, loaded: true, migrated, persisted, orderReadFailed };
    }

    /** Persist folders and order together, verifying both keys and rolling back partial writes. */
    async save(state: VesperLibraryState): Promise<VesperLibrarySaveResult> {
        return this.enqueue(async () => {
            const normalized: VesperLibraryState = {
                folders: cloneFolderMap(state.folders),
                order: orderedFolderNames(state.folders, [...new Set(state.order)])
            };
            let previousFolders: unknown;
            let previousOrder: unknown;
            try {
                [previousFolders, previousOrder] = await Promise.all([
                    this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.library),
                    this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.folderOrder)
                ]);
            } catch {
                return { saved: false, rollbackFailed: false };
            }

            try {
                await this.options.storage.set(VESPER_STORAGE_KEYS.library, normalized.folders);
                await this.options.storage.set(VESPER_STORAGE_KEYS.folderOrder, normalized.order);
                const [savedFolders, savedOrder] = await Promise.all([
                    this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.library),
                    this.options.storage.get<unknown>(VESPER_STORAGE_KEYS.folderOrder)
                ]);
                if (!sameJson(savedFolders, normalized.folders) || !sameJson(savedOrder, normalized.order)) {
                    throw new Error("Library read-back verification failed");
                }
                return { saved: true, rollbackFailed: false };
            } catch {
                const rollback = await Promise.allSettled([
                    previousFolders === undefined
                        ? this.options.storage.delete(VESPER_STORAGE_KEYS.library)
                        : this.options.storage.set(VESPER_STORAGE_KEYS.library, previousFolders),
                    previousOrder === undefined
                        ? this.options.storage.delete(VESPER_STORAGE_KEYS.folderOrder)
                        : this.options.storage.set(VESPER_STORAGE_KEYS.folderOrder, previousOrder)
                ]);
                return { saved: false, rollbackFailed: rollback.some(item => item.status === "rejected") };
            }
        });
    }

    private enqueue<T>(operation: () => Promise<T>): Promise<T> {
        const next = this.mutationTail.then(operation, operation);
        this.mutationTail = next.then(() => undefined, () => undefined);
        return next;
    }
}

function normalizeCurrentFolders(value: unknown, options: VesperLibraryServiceOptions): VesperFolderMap {
    const folders: VesperFolderMap = Object.create(null);
    if (!isRecord(value)) return folders;
    for (const [folder, rawEntries] of Object.entries(value)) {
        if (!Array.isArray(rawEntries)) continue;
        const entries: VesperGifEntry[] = [];
        for (const raw of rawEntries) {
            const imported = readImportedGif(raw, options.fallbackName);
            if (!imported) continue;
            const record = isRecord(raw) ? raw : {};
            entries.push({
                id: typeof record.id === "string" && record.id ? record.id : options.createId(),
                shareSrc: imported.shareSrc,
                mediaSrc: imported.mediaSrc,
                name: imported.name,
                addedAt: typeof record.addedAt === "number" && Number.isFinite(record.addedAt)
                    ? record.addedAt
                    : options.now()
            });
        }
        folders[folder] = entries;
    }
    return folders;
}

function normalizeOldestFolders(value: unknown, options: VesperLibraryServiceOptions): VesperFolderMap {
    const folders: VesperFolderMap = Object.create(null);
    if (!isRecord(value)) return folders;
    for (const [folder, rawUrls] of Object.entries(value)) {
        if (!Array.isArray(rawUrls)) continue;
        folders[folder] = rawUrls
            .filter((url): url is string => typeof url === "string" && url.length > 0)
            .map(url => ({
                id: options.createId(),
                shareSrc: url,
                mediaSrc: url,
                name: options.fallbackName(url, url),
                addedAt: options.now()
            }));
    }
    return folders;
}

function createDefaultFolders(names: readonly string[]): VesperFolderMap {
    const folders: VesperFolderMap = Object.create(null);
    for (const name of names) if (name.trim()) folders[name] = [];
    return folders;
}

function createDefaultState(names: readonly string[]): VesperLibraryState {
    const folders = createDefaultFolders(names);
    return { folders, order: Object.keys(folders) };
}

function cloneFolderMap(folders: VesperFolderMap): VesperFolderMap {
    const clone: VesperFolderMap = Object.create(null);
    for (const [name, entries] of Object.entries(folders)) clone[name] = entries.map(entry => ({ ...entry }));
    return clone;
}

function sameJson(left: unknown, right: unknown): boolean {
    try {
        return JSON.stringify(left) === JSON.stringify(right);
    } catch {
        return false;
    }
}
