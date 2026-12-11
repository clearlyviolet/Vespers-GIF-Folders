/**
 * Vesper-owned host boundary for the Equicord Phoenix port.
 *
 * These interfaces describe what Vesper needs, not what Phoenix currently
 * exposes. A concrete implementation must only be written after matching each
 * operation to a verified public Phoenix/Equicord API.
 *
 * Keep this file free of imports from Vencord, Equicord Legacy, Electron, and
 * Discord's private runtime modules.
 */

export interface VesperKeyValueStore {
    get<T>(key: string): Promise<T | undefined>;
    set<T>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<void>;
    keys(prefix?: string): Promise<string[]>;
}

export interface VesperMediaStore {
    get(key: string): Promise<Blob | undefined>;
    set(key: string, media: Blob): Promise<void>;
    delete(key: string): Promise<void>;
}

export interface VesperFileSelection {
    /** User-selected files. The implementation must not expose arbitrary paths unless the host explicitly supports them. */
    readonly files: readonly File[];
}

export interface VesperFileExportTarget {
    /** Opaque destination handle returned by a host-mediated folder picker. */
    readonly handle: unknown;
}

export interface VesperFileAdapter {
    selectFiles(accept?: readonly string[]): Promise<VesperFileSelection | null>;
    selectExportTarget(): Promise<VesperFileExportTarget | null>;
    writeExport(target: VesperFileExportTarget, relativePath: string, data: Blob): Promise<void>;
    /** Optional streaming path for large exports; the host must clean up partial output if the stream fails. */
    writeExportStream?(target: VesperFileExportTarget, relativePath: string, chunks: AsyncIterable<Uint8Array>): Promise<void>;
    readImport(selection: VesperFileSelection): AsyncIterable<{ readonly name: string; readonly data: Blob }>;
}

export interface VesperHttpResponse {
    readonly status: number;
    readonly contentType: string | null;
    readonly body: Blob;
}

export interface VesperHttpAdapter {
    get(url: string, options?: { readonly maxBytes?: number; readonly timeoutMs?: number }): Promise<VesperHttpResponse>;
}

export interface VesperMessageContext {
    readonly messageId: string;
    readonly channelId: string;
    readonly shareUrl: string;
    readonly mediaUrl: string;
    readonly displayName?: string;
}

export interface VesperMessageAdapter {
    /** Register a host-native message context-menu item and pass normalized message media to the callback. */
    registerMessageContextMenu(handler: (context: VesperMessageContext) => void): () => void;
    /** Optional import of Discord's native saved-GIF/favorites collection, if Phoenix exposes it publicly. */
    readNativeFavorites?(): AsyncIterable<VesperMessageContext>;
}

export interface VesperDiscordAdapter {
    getActiveChannelId(): string | null;
    sendMediaLink(channelId: string, shareUrl: string): Promise<void>;
    /** Optional: Phoenix may not expose reply state through a supported public API. */
    getReplyContext?(): { readonly messageId: string; readonly channelId: string } | null;
}

export interface VesperManagerControllerPort<TSnapshot = unknown, TAction = unknown> {
    getSnapshot(): TSnapshot;
    subscribe(listener: (snapshot: TSnapshot) => void): () => void;
    dispatch(action: TAction): Promise<boolean>;
}

export interface VesperUiAdapter {
    openManager(controller: VesperManagerControllerPort<any, any>): void;
    closeManager(): void;
    notify(message: string, kind?: "info" | "success" | "warning" | "error"): void;
    confirm(message: string): Promise<boolean>;
    registerChatBarButton?(callback: () => void, icon: "gorilla" | "folder" | "gif"): () => void;
    registerShortcut(shortcut: string, callback: () => void): () => void;
}

export interface VesperSettingsAdapter<TSettings extends object> {
    read(): TSettings;
    subscribe(listener: (settings: TSettings) => void): () => void;
    update(patch: Partial<TSettings>): Promise<void>;
}

export interface VesperHostAdapter<TSettings extends object> {
    readonly storage: VesperKeyValueStore;
    readonly media: VesperMediaStore;
    readonly files: VesperFileAdapter;
    readonly http: VesperHttpAdapter;
    readonly discord: VesperDiscordAdapter;
    readonly messages: VesperMessageAdapter;
    readonly ui: VesperUiAdapter;
    readonly settings: VesperSettingsAdapter<TSettings>;
}

/**
 * Security invariants for concrete adapters:
 *
 * - Only allow http(s) for remote media requests.
 * - Enforce response byte and timeout limits in the host implementation.
 * - Treat import names as untrusted; reject absolute paths and traversal.
 * - Never delete saved library entries as a side effect of media-cache eviction.
 * - Release listeners, modal state, and generated object URLs on plugin stop.
 * - Do not silently emulate optional capabilities using private Discord modules.
 */
