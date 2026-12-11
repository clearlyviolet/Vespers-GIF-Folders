/**
 * Vesper's host-neutral runtime coordinator.
 *
 * A concrete Phoenix plugin entry point should create this coordinator from
 * verified Phoenix adapters and delegate lifecycle/UI events to it.
 */
import type { VesperHostAdapter, VesperMessageContext } from "../adapter-contract";
import type { VesperGifEntry } from "./library";
import { hasShareUrlDuplicate } from "./library";
import type { VesperLibraryState } from "./folders";
import { orderedFolderNames } from "./folders";
import { VesperLibraryService } from "./library-service";
import { VesperMediaCacheService } from "./media-cache-service";
import { VesperBackupService, type VesperBackupExportResult, type VesperBackupImportResult } from "./backup-service";
import { VesperGiphyService, type VesperGiphyResult } from "./giphy-service";
import type { VesperGiphyGif, VesperGiphyPage } from "./giphy";
import { DEFAULT_VESPER_SETTINGS, normalizeVesperSettings, type VesperSettings } from "./settings";
import { runVesperLegacyCacheMigrations, type VesperLegacyCacheMigrationServiceResult } from "./legacy-cache-migration-service";
import { VesperManagerController } from "./manager-controller";

export interface VesperRuntimeOptions {
    host: VesperHostAdapter<VesperSettings>;
    createId(): string;
    fallbackName(shareSrc: string, mediaSrc: string): string;
    now(): number;
    decodeDataUrl?(value: string): Promise<Blob>;
    refreshMediaUrl?(src: string): Promise<string | null>;
}

export interface VesperRuntimeSnapshot {
    started: boolean;
    settings: VesperSettings;
    library: VesperLibraryState | null;
}

export interface VesperNativeFavoriteImportResult {
    available: boolean;
    complete: boolean;
    imported: number;
    skipped: number;
    failed: number;
}

export type VesperSaveGifResult =
    | { saved: true; entry: VesperGifEntry; cacheAttempted: boolean }
    | { saved: false; reason: "not-started" | "library-not-loaded" | "folder-missing" | "duplicate" | "persistence-failed" | "invalid-media" };

export class VesperRuntime {
    readonly library: VesperLibraryService;
    readonly mediaCache: VesperMediaCacheService;
    readonly backup: VesperBackupService;
    readonly giphy: VesperGiphyService;
    readonly manager: VesperManagerController;
    private listeners = new Set<(snapshot: VesperRuntimeSnapshot) => void>();

    private settings: VesperSettings = { ...DEFAULT_VESPER_SETTINGS };
    private libraryState: VesperLibraryState | null = null;
    private settingsDisposer: (() => void) | null = null;
    private shortcutDisposer: (() => void) | null = null;
    private chatBarDisposer: (() => void) | null = null;
    private messageDisposer: (() => void) | null = null;
    private started = false;

    constructor(private readonly options: VesperRuntimeOptions) {
        const host = options.host;
        this.library = new VesperLibraryService({
            storage: host.storage,
            createId: options.createId,
            fallbackName: options.fallbackName,
            now: options.now
        });
        const runtime = this;
        this.mediaCache = new VesperMediaCacheService({
            storage: host.storage,
            media: host.media,
            http: host.http,
            now: options.now,
            get budgetMiB() { return runtime.settings.maxCacheSize; },
            refreshUrl: options.refreshMediaUrl
        });
        this.backup = new VesperBackupService({
            files: host.files,
            library: this.library,
            mediaCache: this.mediaCache,
            createId: options.createId,
            fallbackName: options.fallbackName,
            now: options.now,
            decodeDataUrl: options.decodeDataUrl
        });
        this.manager = new VesperManagerController(this);
        this.giphy = new VesperGiphyService({
            http: host.http,
            storage: host.storage,
            discord: host.discord,
            now: options.now
        });
    }

    async start(): Promise<VesperRuntimeSnapshot> {
        if (this.started) return this.snapshot();
        try {
            this.settings = normalizeVesperSettings(this.options.host.settings.read());
        } catch {
            this.settings = { ...DEFAULT_VESPER_SETTINGS };
        }
        this.started = true;

        try {
            this.settingsDisposer = this.options.host.settings.subscribe(next => {
            const previousBudget = this.settings.maxCacheSize;
            const previousIcon = this.settings.chatBarIcon;
            this.settings = normalizeVesperSettings(next);
            if (previousIcon !== this.settings.chatBarIcon) this.registerChatBarButton();
            this.emit();
            if (previousBudget !== this.settings.maxCacheSize) {
                void this.mediaCache.applyBudget().then(result => {
                    if (result.failed > 0) this.notify("Some cached files could not be removed.", "warning");
                }).catch(() => this.notify("Could not apply the new cache budget.", "warning"));
            }
        });
        } catch {
            this.notify("Vesper could not subscribe to settings changes.", "warning");
        }

        try {
            const loaded = await this.library.load();
            if (loaded.loaded) {
                this.libraryState = loaded.state;
                if (loaded.migrated && !loaded.persisted) {
                    this.notify("Your existing GIF library was loaded, but its migration could not be saved yet.", "warning");
                }
            } else {
                this.notify("Vesper could not read its saved library. Existing data was left untouched.", "error");
            }
        } catch {
            this.notify("Vesper could not initialize its saved library.", "error");
        }

        try {
        this.manager.start();
        this.emit();
            this.shortcutDisposer = this.options.host.ui.registerShortcut("Alt+G", () => this.openManager());
        } catch {
            this.notify("The Alt+G shortcut could not be registered by this host.", "warning");
        }
        try {
            this.messageDisposer = this.options.host.messages.registerMessageContextMenu(context => {
                const folder = this.manager.getSnapshot().activeFolder ?? this.libraryState?.order[0];
                if (folder) void this.saveMessageToFolder(context, folder).then(result => {
                    if (result.saved) this.notify("GIF saved to " + folder + ".", "success");
                    else if (result.reason === "duplicate") this.notify("This GIF is already saved in that folder.", "info");
                    else if (!result.saved) this.notify("Could not save this message as a GIF.", "warning");
                }).catch(() => {});
            });
        } catch {
            this.notify("The message context-menu action could not be registered by this host.", "warning");
        }
        this.registerChatBarButton();
        void this.migrateLegacyCache();
        return this.snapshot();
    }

    stop(): void {
        this.manager.stop();
        try { this.settingsDisposer?.(); } catch {}
        this.settingsDisposer = null;
        try { this.shortcutDisposer?.(); } catch {}
        try { this.chatBarDisposer?.(); } catch {}
        this.chatBarDisposer = null;
        try { this.messageDisposer?.(); } catch {}
        this.messageDisposer = null;
        this.shortcutDisposer = null;
        if (this.started) {
            try {
                this.options.host.ui.closeManager();
            } catch {
                // Host shutdown must continue even if a UI surface is already gone.
            }
        }
        this.libraryState = null;
        this.started = false;
        this.emit();
    }

    /** Migrate legacy cache records after the library has loaded safely. */
    async migrateLegacyCache(): Promise<VesperLegacyCacheMigrationServiceResult | null> {
        if (!this.started || !this.libraryState) return null;
        try {
            const result = await runVesperLegacyCacheMigrations({
                storage: this.options.host.storage,
                media: this.options.host.media,
                folders: this.libraryState.folders,
                now: this.options.now,
                isRunCurrent: () => this.started,
                isLibraryLoaded: () => this.libraryState !== null,
                decodeDataUrl: this.options.decodeDataUrl
            });
            const index = result.indexMigration;
            const monolithic = result.monolithicMigration;
            if (result.cleanupFailed > 0 || index?.writeFailed || monolithic?.writeFailed) {
                this.notify("Some cached media could not be migrated. The original records were retained for another attempt.", "warning");
            }
            return result;
        } catch {
            this.notify("Legacy media-cache migration could not be completed. The original records were left in place.", "warning");
            return null;
        }
    }

    snapshot(): VesperRuntimeSnapshot {
        return {
            started: this.started,
            settings: { ...this.settings },
            library: this.libraryState ? {
                folders: cloneFolders(this.libraryState.folders),
                order: this.libraryState.order.slice()
            } : null
        };
    }

    subscribe(listener: (snapshot: VesperRuntimeSnapshot) => void): () => void {
        this.listeners.add(listener);
        listener(this.snapshot());
        return () => this.listeners.delete(listener);
    }

    async confirm(message: string): Promise<boolean> {
        return this.options.host.ui.confirm(message);
    }

    private emit(): void {
        const snapshot = this.snapshot();
        for (const listener of this.listeners) {
            try {
                listener(snapshot);
            } catch {
                // Keep the runtime alive if a view subscriber fails.
            }
        }
    }

    openManager(): boolean {
        if (!this.started) return false;
        this.options.host.ui.openManager(this.manager);
        return true;
    }

    closeManager(): void {
        if (this.started) this.options.host.ui.closeManager();
    }

    async updateSettings(patch: Partial<VesperSettings>): Promise<VesperSettings> {
        await this.options.host.settings.update(patch);
        this.settings = normalizeVesperSettings(this.options.host.settings.read());
        this.emit();
        return { ...this.settings };
    }

    async saveLibraryState(state: VesperLibraryState): Promise<boolean> {
        if (!this.started || !this.libraryState) return false;
        const next = { folders: cloneFolders(state.folders), order: orderedFolderNames(state.folders, [...new Set(state.order)]) };
        const result = await this.library.save(next);
        if (!result.saved) {
            this.notify("Could not save your GIF library. The previous saved version was preserved.", "error");
            return false;
        }
        this.libraryState = next;
        this.emit();
        return true;
    }

    async saveGif(
        folderName: string,
        input: Pick<VesperGifEntry, "shareSrc" | "mediaSrc" | "name">
    ): Promise<VesperSaveGifResult> {
        if (!this.started) return { saved: false, reason: "not-started" };
        if (!this.libraryState) return { saved: false, reason: "library-not-loaded" };
        if (!isHttpUrl(input.shareSrc) || !isHttpUrl(input.mediaSrc)) return { saved: false, reason: "invalid-media" };
        const existing = this.libraryState.folders[folderName];
        if (!existing) return { saved: false, reason: "folder-missing" };
        if (hasShareUrlDuplicate(existing, input.shareSrc)) return { saved: false, reason: "duplicate" };

        const entry: VesperGifEntry = {
            id: this.options.createId(),
            shareSrc: input.shareSrc,
            mediaSrc: input.mediaSrc,
            name: input.name.trim() || this.options.fallbackName(input.shareSrc, input.mediaSrc),
            addedAt: this.options.now()
        };
        const folders = cloneFolders(this.libraryState.folders);
        folders[folderName].push(entry);
        const next = { folders, order: this.libraryState.order.slice() };
        if (!await this.saveLibraryState(next)) return { saved: false, reason: "persistence-failed" };

        if (this.settings.enableCache) void this.cacheMedia(entry.mediaSrc).catch(() => {});
        return { saved: true, entry, cacheAttempted: this.settings.enableCache };
    }

    async removeGif(folderName: string, entryId: string): Promise<boolean> {
        if (!this.started || !this.libraryState) return false;
        const existing = this.libraryState.folders[folderName];
        if (!existing) return false;
        const removed = existing.find(entry => entry.id === entryId);
        if (!removed) return false;
        const folders = cloneFolders(this.libraryState.folders);
        folders[folderName] = folders[folderName].filter(entry => entry.id !== entryId);
        if (!await this.saveLibraryState({ folders, order: this.libraryState.order.slice() })) return false;
        const stillUsed = Object.values(folders).some(entries => entries.some(entry => entry.mediaSrc === removed.mediaSrc));
        if (!stillUsed) await this.mediaCache.removeBySrc(removed.mediaSrc).catch(() => {});
        return true;
    }

    async saveMessageToFolder(context: VesperMessageContext, folderName: string): Promise<VesperSaveGifResult> {
        if (!isHttpUrl(context.shareUrl) || !isHttpUrl(context.mediaUrl)) {
            return { saved: false, reason: "invalid-media" };
        }
        const name = context.displayName?.trim() || this.options.fallbackName(context.shareUrl, context.mediaUrl);
        return this.saveGif(folderName, {
            shareSrc: context.shareUrl,
            mediaSrc: context.mediaUrl,
            name
        });
    }

    hasNativeFavorites(): boolean {
        return typeof this.options.host.messages.readNativeFavorites === "function";
    }

    async importNativeFavorites(folderName: string): Promise<VesperNativeFavoriteImportResult> {
        const reader = this.options.host.messages.readNativeFavorites;
        if (!reader) return { available: false, complete: false, imported: 0, skipped: 0, failed: 0 };
        if (!this.started || !this.libraryState || !this.libraryState.folders[folderName]) {
            return { available: true, complete: false, imported: 0, skipped: 0, failed: 1 };
        }

        const state = this.libraryState;
        const existing = state.folders[folderName];
        const additions: VesperGifEntry[] = [];
        let skipped = 0;
        let failed = 0;
        let complete = true;
        try {
            for await (const context of reader.call(this.options.host.messages)) {
                if (!isHttpUrl(context.shareUrl) || !isHttpUrl(context.mediaUrl)) {
                    skipped++;
                    continue;
                }
                if (hasShareUrlDuplicate([...existing, ...additions], context.shareUrl)) {
                    skipped++;
                    continue;
                }
                additions.push({
                    id: this.options.createId(),
                    shareSrc: context.shareUrl,
                    mediaSrc: context.mediaUrl,
                    name: context.displayName?.trim() || this.options.fallbackName(context.shareUrl, context.mediaUrl),
                    addedAt: this.options.now()
                });
            }
        } catch {
            complete = false;
            failed++;
        }

        if (additions.length > 0) {
            const folders = cloneFolders(state.folders);
            folders[folderName].push(...additions);
            if (!await this.saveLibraryState({ folders, order: state.order.slice() })) {
                return { available: true, complete: false, imported: 0, skipped, failed: failed + additions.length };
            }
            if (this.settings.enableCache) {
                for (const entry of additions) void this.cacheMedia(entry.mediaSrc).catch(() => {});
            }
        }
        if (additions.length > 0) this.notify("Imported " + additions.length + " native GIF favorite(s).", "success");
        if (!complete || failed > 0) this.notify("The native favorites import was interrupted; imported entries were kept.", "warning");
        return { available: true, complete, imported: additions.length, skipped, failed };
    }

    async cacheMedia(src: string) {
        if (!this.started || !this.settings.enableCache) {
            return { ok: false as const, reason: "fetch-unavailable" as const };
        }
        return this.mediaCache.fetchAndPut(src);
    }

    async sendGif(shareUrl: string, channelId?: string): Promise<boolean> {
        if (!this.started || !isHttpUrl(shareUrl)) return false;
        const channel = channelId ?? this.options.host.discord.getActiveChannelId();
        if (!channel) return false;
        try {
            await this.options.host.discord.sendMediaLink(channel, shareUrl);
            return true;
        } catch {
            this.notify("Could not send this GIF to Discord.", "error");
            return false;
        }
    }

    async searchGiphy(query: string, offset = 0): Promise<VesperGiphyResult<VesperGiphyPage>> {
        if (!this.started) return { ok: false, error: { code: "fetch-unavailable", message: "Vesper is not running." } };
        return this.giphy.search(this.settings.giphyApiKey, query, offset, this.settings.language);
    }

    async sendGiphy(gif: VesperGiphyGif, channelId?: string): Promise<VesperGiphyResult<void>> {
        if (!this.started) return { ok: false, error: { code: "send-failed", message: "Vesper is not running." } };
        return this.giphy.sendToChat(gif, channelId);
    }

    async exportBackup(includeMedia = true): Promise<VesperBackupExportResult> {
        if (!this.started) {
            return { saved: false, cancelled: false, stats: { embedded: 0, linkOnly: 0, total: 0 }, streamed: false };
        }
        return this.backup.export(includeMedia);
    }

    async importBackup(): Promise<VesperBackupImportResult> {
        if (!this.started) {
            return {
                cancelled: false, complete: false, filesRead: 0, foldersAdded: 0,
                imported: 0, skippedDuplicates: 0, cachedMedia: 0, skippedMedia: 0,
                saveFailed: false, errors: [new Error("Vesper is not running.")]
            };
        }
        const result = await this.backup.import();
        if (result.imported > 0 || result.foldersAdded > 0) {
            const loaded = await this.library.load();
            if (loaded.loaded) this.libraryState = loaded.state;
        }
        return result;
    }

    private registerChatBarButton(): void {
        try { this.chatBarDisposer?.(); } catch {}
        this.chatBarDisposer = null;
        try {
            this.chatBarDisposer = this.options.host.ui.registerChatBarButton?.(
                () => this.openManager(),
                this.settings.chatBarIcon
            ) ?? null;
        } catch {
            this.notify("The Vesper chat-bar button could not be registered by this host.", "warning");
        }
    }

    private notify(message: string, kind: "info" | "success" | "warning" | "error" = "info"): void {
        try { this.options.host.ui.notify(message, kind); } catch {}
    }
}

function cloneFolders(folders: VesperLibraryState["folders"]): VesperLibraryState["folders"] {
    const clone: VesperLibraryState["folders"] = Object.create(null);
    for (const [name, entries] of Object.entries(folders)) clone[name] = entries.map(entry => ({ ...entry }));
    return clone;
}

function isHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch {
        return false;
    }
}
