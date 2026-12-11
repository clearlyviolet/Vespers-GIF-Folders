import type { VesperManagerControllerPort } from "../adapter-contract";
import {
    createFolder,
    deleteFolder,
    moveEntries,
    moveEntry,
    orderedFolderNames,
    reorderEntry,
    reorderFolders,
    renameFolder,
    type VesperLibraryState
} from "./folders";
import type { VesperGifEntry } from "./library";
import type { VesperRuntime } from "./runtime";
import type { VesperSettings } from "./settings";

export type VesperManagerAction =
    | { type: "set-active-folder"; folder: string }
    | { type: "set-search"; query: string }
    | { type: "create-folder"; name: string }
    | { type: "rename-folder"; folder: string; newName: string }
    | { type: "delete-folder"; folder: string }
    | { type: "reorder-folders"; draggedFolder: string; targetFolder: string }
    | { type: "toggle-selection"; id: string }
    | { type: "clear-selection" }
    | { type: "move-selected"; folder: string }
    | { type: "delete-selected" }
    | { type: "move-entry"; id: string; folder: string }
    | { type: "reorder-entry"; id: string; targetId: string }
    | { type: "send-entry"; id: string }
    | { type: "import-native-favorites"; folder: string }
    | { type: "cache-entry"; id: string };

export interface VesperManagerSnapshot {
    started: boolean;
    folders: VesperLibraryState["folders"];
    order: string[];
    activeFolder: string | null;
    searchQuery: string;
    selectedIds: string[];
    visibleEntries: VesperGifEntry[];
    settings: VesperSettings;
    nativeFavoritesAvailable: boolean;
}

export class VesperManagerController implements VesperManagerControllerPort<VesperManagerSnapshot, VesperManagerAction> {
    private activeFolder: string | null = null;
    private searchQuery = "";
    private selectedIds = new Set<string>();
    private listeners = new Set<(snapshot: VesperManagerSnapshot) => void>();
    private runtimeDisposer: (() => void) | null = null;

    constructor(private readonly runtime: VesperRuntime) {}

    start(): void {
        if (this.runtimeDisposer) return;
        this.runtimeDisposer = this.runtime.subscribe(() => {
            const snapshot = this.runtime.snapshot();
            const order = snapshot.library ? orderedFolderNames(snapshot.library.folders, snapshot.library.order) : [];
            if (!this.activeFolder || !order.includes(this.activeFolder)) {
                this.activeFolder = order[0] ?? null;
                this.selectedIds.clear();
            }
            this.emit();
        });
        const snapshot = this.runtime.snapshot();
        const order = snapshot.library ? orderedFolderNames(snapshot.library.folders, snapshot.library.order) : [];
        this.activeFolder = order[0] ?? null;
        this.emit();
    }

    stop(): void {
        this.runtimeDisposer?.();
        this.runtimeDisposer = null;
        this.selectedIds.clear();
        this.activeFolder = null;
        this.searchQuery = "";
        this.listeners.clear();
    }

    getSnapshot(): VesperManagerSnapshot {
        const runtime = this.runtime.snapshot();
        const folders = runtime.library?.folders ?? Object.create(null) as VesperLibraryState["folders"];
        const order = runtime.library ? orderedFolderNames(folders, runtime.library.order) : [];
        const activeFolder = this.activeFolder && Object.prototype.hasOwnProperty.call(folders, this.activeFolder)
            ? this.activeFolder
            : order[0] ?? null;
        const entries = activeFolder ? folders[activeFolder] ?? [] : [];
        const query = this.searchQuery.trim().toLocaleLowerCase();
        const visibleEntries = query
            ? entries.filter(entry =>
                entry.name.toLocaleLowerCase().includes(query)
                || entry.shareSrc.toLocaleLowerCase().includes(query)
                || entry.mediaSrc.toLocaleLowerCase().includes(query))
            : entries.slice();

        return {
            started: runtime.started,
            folders,
            order,
            activeFolder,
            searchQuery: this.searchQuery,
            selectedIds: [...this.selectedIds],
            visibleEntries,
            settings: runtime.settings,
            nativeFavoritesAvailable: this.runtime.hasNativeFavorites(),
        };
    }

    subscribe(listener: (snapshot: VesperManagerSnapshot) => void): () => void {
        this.listeners.add(listener);
        listener(this.getSnapshot());
        return () => this.listeners.delete(listener);
    }

    async dispatch(action: VesperManagerAction): Promise<boolean> {
        if (!this.runtime.snapshot().started) return false;
        try {
            switch (action.type) {
                case "set-active-folder":
                    if (!this.runtime.snapshot().library?.folders[action.folder]) return false;
                    this.activeFolder = action.folder;
                    this.selectedIds.clear();
                    this.emit();
                    return true;
                case "set-search":
                    this.searchQuery = action.query;
                    this.emit();
                    return true;
                case "create-folder":
                    return this.createFolderAction(action.name);
                case "rename-folder":
                    return this.renameFolderAction(action.folder, action.newName);
                case "delete-folder":
                    return this.deleteFolderAction(action.folder);
                case "reorder-folders":
                    return this.reorderFoldersAction(action.draggedFolder, action.targetFolder);
                case "toggle-selection":
                    return this.toggleSelection(action.id);
                case "clear-selection":
                    this.selectedIds.clear();
                    this.emit();
                    return true;
                case "move-selected":
                    return this.moveSelected(action.folder);
                case "delete-selected":
                    return this.deleteSelected();
                case "move-entry":
                    return this.moveOne(action.id, action.folder);
                case "reorder-entry":
                    return this.reorderOne(action.id, action.targetId);
                case "send-entry":
                    return this.sendOne(action.id);
                case "cache-entry":
                    return this.cacheOne(action.id);
                case "import-native-favorites":
                    return (await this.runtime.importNativeFavorites(action.folder)).imported > 0;
            }
        } catch {
            return false;
        }
    }

    private async createFolderAction(name: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state) return false;
        const change = createFolder(state, name);
        if (!change.changed) return false;
        const saved = await this.runtime.saveLibraryState(change.state);
        if (saved) {
            this.activeFolder = name.trim();
            this.selectedIds.clear();
            this.emit();
        }
        return saved;
    }

    private async renameFolderAction(oldName: string, newName: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state) return false;
        const change = renameFolder(state, oldName, newName);
        if (!change.changed) return false;
        const wasActive = this.activeFolder === oldName;
        if (wasActive) this.activeFolder = newName.trim();
        const saved = await this.runtime.saveLibraryState(change.state);
        if (!saved && wasActive) this.activeFolder = oldName;
        if (saved) this.emit();
        return saved;
    }

    private async deleteFolderAction(name: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state || !Object.prototype.hasOwnProperty.call(state.folders, name)) return false;
        if (!await this.runtime.confirm("Delete the folder '" + name + "' and its saved entries?")) return false;
        const change = deleteFolder(state, name);
        const saved = await this.runtime.saveLibraryState(change.state);
        if (!saved) return false;
        for (const src of change.removedMedia) {
            const stillUsed = Object.values(change.state.folders).some(entries => entries.some(entry => entry.mediaSrc === src));
            if (!stillUsed) await this.runtime.mediaCache.removeBySrc(src).catch(() => {});
        }
        if (this.activeFolder === name) this.activeFolder = change.state.order[0] ?? null;
        this.selectedIds.clear();
        this.emit();
        return true;
    }

    private async reorderFoldersAction(dragged: string, target: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state) return false;
        const change = reorderFolders(state, dragged, target);
        if (!change.changed) return false;
        return this.runtime.saveLibraryState(change.state);
    }

    private toggleSelection(id: string): boolean {
        const entries = this.activeEntries();
        if (!entries.some(entry => entry.id === id)) return false;
        if (this.selectedIds.has(id)) this.selectedIds.delete(id);
        else this.selectedIds.add(id);
        this.emit();
        return true;
    }

    private async moveSelected(destination: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state || !this.activeFolder || !this.selectedIds.size) return false;
        const change = moveEntries(state, this.activeFolder, destination, this.selectedIds);
        if (!change.moved) return false;
        const saved = await this.runtime.saveLibraryState(change.state);
        if (saved) {
            this.selectedIds.clear();
            this.emit();
        }
        return saved;
    }

    private async deleteSelected(): Promise<boolean> {
        if (!this.activeFolder || !this.selectedIds.size) return false;
        const ids = [...this.selectedIds];
        if (!await this.runtime.confirm("Delete " + ids.length + " selected GIF(s)?")) return false;
        let removed = false;
        for (const id of ids) removed = await this.runtime.removeGif(this.activeFolder, id) || removed;
        this.selectedIds.clear();
        this.emit();
        return removed;
    }

    private async moveOne(id: string, destination: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state || !this.activeFolder) return false;
        const change = moveEntry(state, this.activeFolder, destination, id);
        if (!change.changed) return false;
        const saved = await this.runtime.saveLibraryState(change.state);
        if (saved) {
            this.selectedIds.delete(id);
            this.emit();
        }
        return saved;
    }

    private async reorderOne(id: string, targetId: string): Promise<boolean> {
        const state = this.libraryState();
        if (!state || !this.activeFolder) return false;
        const change = reorderEntry(state, this.activeFolder, id, targetId);
        if (!change.changed) return false;
        return this.runtime.saveLibraryState(change.state);
    }

    private async sendOne(id: string): Promise<boolean> {
        const entry = this.activeEntries().find(item => item.id === id);
        return entry ? this.runtime.sendGif(entry.shareSrc) : false;
    }

    private async cacheOne(id: string): Promise<boolean> {
        const entry = this.activeEntries().find(item => item.id === id);
        if (!entry) return false;
        const result = await this.runtime.cacheMedia(entry.mediaSrc);
        return result.ok;
    }

    private libraryState(): VesperLibraryState | null {
        return this.runtime.snapshot().library;
    }

    private activeEntries(): VesperGifEntry[] {
        const state = this.libraryState();
        return this.activeFolder && state ? state.folders[this.activeFolder] ?? [] : [];
    }

    private emit(): void {
        const snapshot = this.getSnapshot();
        for (const listener of this.listeners) {
            try {
                listener(snapshot);
            } catch {
                // One view subscriber must not break other subscribers.
            }
        }
    }
}
