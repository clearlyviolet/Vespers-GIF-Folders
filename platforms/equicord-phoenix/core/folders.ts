/**
 * Pure folder and entry operations shared by Vesper host adapters.
 * Functions return new values and never persist, notify, or mutate caller state.
 */

import type { VesperFolderMap, VesperGifEntry } from "./library";

export interface VesperLibraryState {
    folders: VesperFolderMap;
    order: string[];
}

export interface VesperLibraryChange {
    state: VesperLibraryState;
    changed: boolean;
}

export function orderedFolderNames(folders: VesperFolderMap, order: readonly string[]): string[] {
    const existing = Object.keys(folders);
    const existingSet = new Set(existing);
    const result = order.filter(name => existingSet.has(name));
    const orderedSet = new Set(result);
    for (const name of existing) if (!orderedSet.has(name)) result.push(name);
    return result;
}

export function createFolder(state: VesperLibraryState, rawName: string): VesperLibraryChange {
    const name = rawName.trim();
    if (!name || Object.prototype.hasOwnProperty.call(state.folders, name)) {
        return { state, changed: false };
    }
    return {
        state: {
            folders: { ...state.folders, [name]: [] },
            order: orderedFolderNames(state.folders, state.order).concat(name)
        },
        changed: true
    };
}

export function renameFolder(
    state: VesperLibraryState,
    oldName: string,
    rawNewName: string
): VesperLibraryChange {
    const newName = rawNewName.trim();
    if (!newName || !Object.prototype.hasOwnProperty.call(state.folders, oldName)
        || Object.prototype.hasOwnProperty.call(state.folders, newName)) {
        return { state, changed: false };
    }

    const folders = { ...state.folders };
    folders[newName] = folders[oldName];
    delete folders[oldName];

    return {
        state: {
            folders,
            order: orderedFolderNames(state.folders, state.order)
                .map(name => name === oldName ? newName : name)
        },
        changed: true
    };
}

export function deleteFolder(state: VesperLibraryState, name: string): {
    state: VesperLibraryState;
    removedMedia: string[];
} {
    const removedMedia = (state.folders[name] ?? []).map(entry => entry.mediaSrc);
    if (!Object.prototype.hasOwnProperty.call(state.folders, name)) {
        return { state, removedMedia };
    }
    const folders = { ...state.folders };
    delete folders[name];
    return {
        state: {
            folders,
            order: orderedFolderNames(folders, state.order).filter(folder => folder !== name)
        },
        removedMedia
    };
}

export function reorderFolders(
    state: VesperLibraryState,
    draggedName: string,
    targetName: string
): VesperLibraryChange {
    if (draggedName === targetName
        || !Object.prototype.hasOwnProperty.call(state.folders, draggedName)
        || !Object.prototype.hasOwnProperty.call(state.folders, targetName)) {
        return { state, changed: false };
    }
    const order = orderedFolderNames(state.folders, state.order);
    const from = order.indexOf(draggedName);
    const to = order.indexOf(targetName);
    if (from < 0 || to < 0) return { state, changed: false };
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    return { state: { folders: state.folders, order }, changed: true };
}

export function moveEntry(
    state: VesperLibraryState,
    fromFolder: string,
    toFolder: string,
    id: string
): VesperLibraryChange {
    const source = state.folders[fromFolder];
    if (!source || fromFolder === toFolder) return { state, changed: false };
    const index = source.findIndex(entry => entry.id === id);
    if (index < 0) return { state, changed: false };
    const entry = source[index];
    const destination = state.folders[toFolder] ?? [];
    if (destination.some(existing => existing.shareSrc === entry.shareSrc)) {
        return { state, changed: false };
    }

    const folders = { ...state.folders };
    folders[fromFolder] = source.filter((_, i) => i !== index);
    folders[toFolder] = [entry, ...destination];
    return { state: { folders, order: state.order }, changed: true };
}

export function moveEntries(
    state: VesperLibraryState,
    fromFolder: string,
    toFolder: string,
    ids: readonly string[]
): { state: VesperLibraryState; moved: number; skipped: number } {
    const source = state.folders[fromFolder];
    const destination = state.folders[toFolder];
    if (!source || !destination || fromFolder === toFolder) {
        return { state, moved: 0, skipped: ids.length };
    }

    const moving: VesperGifEntry[] = [];
    const skippedIds = new Set<string>();
    for (const id of ids) {
        const entry = source.find(candidate => candidate.id === id);
        if (!entry) {
            skippedIds.add(id);
            continue;
        }
        if (destination.some(existing => existing.shareSrc === entry.shareSrc)
            || moving.some(existing => existing.shareSrc === entry.shareSrc)) {
            skippedIds.add(id);
            continue;
        }
        moving.push(entry);
    }

    if (moving.length === 0) {
        return { state, moved: 0, skipped: skippedIds.size };
    }

    const movedIds = new Set(moving.map(entry => entry.id));
    const folders = { ...state.folders };
    folders[fromFolder] = source.filter(entry => !movedIds.has(entry.id));
    folders[toFolder] = [...moving, ...destination];
    return {
        state: { folders, order: state.order },
        moved: moving.length,
        skipped: skippedIds.size
    };
}

export function reorderEntry(
    state: VesperLibraryState,
    folder: string,
    draggedId: string,
    targetId: string
): VesperLibraryChange {
    const entries = state.folders[folder];
    if (!entries || draggedId === targetId) return { state, changed: false };
    const from = entries.findIndex(entry => entry.id === draggedId);
    const to = entries.findIndex(entry => entry.id === targetId);
    if (from < 0 || to < 0) return { state, changed: false };
    const reordered = entries.slice();
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    return {
        state: { folders: { ...state.folders, [folder]: reordered }, order: state.order },
        changed: true
    };
}
