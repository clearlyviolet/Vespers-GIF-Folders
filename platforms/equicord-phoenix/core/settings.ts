/** Portable settings schema and defensive normalization for Vesper. */
export type VesperLanguage = "en" | "pt";
export type VesperChatBarIcon = "gorilla" | "folder" | "gif";
export type VesperSendModifier = "ctrl" | "shift" | "alt";
export type VesperGridColumns = "3" | "4" | "5" | "6";
export type VesperCacheBudget = "500" | "1024" | "2048" | "4096" | "unlimited";

export interface VesperSettings {
    language: VesperLanguage;
    chatBarIcon: VesperChatBarIcon;
    enableCache: boolean;
    instantSendModifier: VesperSendModifier;
    gridColumns: VesperGridColumns;
    freeResize: boolean;
    freeResizeTileMin: number;
    enableUiAnimations: boolean;
    pauseGifPreviews: boolean;
    giphyApiKey: string;
    maxCacheSize: VesperCacheBudget;
}

export const DEFAULT_VESPER_SETTINGS: Readonly<VesperSettings> = Object.freeze({
    language: "en",
    chatBarIcon: "gorilla",
    enableCache: true,
    instantSendModifier: "ctrl",
    gridColumns: "3",
    freeResize: false,
    freeResizeTileMin: 80,
    enableUiAnimations: true,
    pauseGifPreviews: false,
    giphyApiKey: "",
    maxCacheSize: "2048"
});

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalize settings from an arbitrary host without trusting persisted values. */
export function normalizeVesperSettings(value: unknown): VesperSettings {
    const source = isRecord(value) ? value : {};
    const language: VesperLanguage = source.language === "pt" ? "pt" : "en";
    const chatBarIcon: VesperChatBarIcon =
        source.chatBarIcon === "folder" || source.chatBarIcon === "gif" ? source.chatBarIcon : "gorilla";
    const instantSendModifier: VesperSendModifier =
        source.instantSendModifier === "shift" || source.instantSendModifier === "alt"
            ? source.instantSendModifier
            : "ctrl";
    const gridColumns: VesperGridColumns =
        source.gridColumns === "4" || source.gridColumns === "5" || source.gridColumns === "6"
            ? source.gridColumns
            : "3";
    const maxCacheSize: VesperCacheBudget =
        source.maxCacheSize === "500" || source.maxCacheSize === "1024"
            || source.maxCacheSize === "4096" || source.maxCacheSize === "unlimited"
            ? source.maxCacheSize
            : "2048";
    const tileMin = typeof source.freeResizeTileMin === "number" && Number.isFinite(source.freeResizeTileMin)
        ? Math.min(200, Math.max(80, source.freeResizeTileMin))
        : 80;

    return {
        language,
        chatBarIcon,
        enableCache: typeof source.enableCache === "boolean" ? source.enableCache : true,
        instantSendModifier,
        gridColumns,
        freeResize: typeof source.freeResize === "boolean" ? source.freeResize : false,
        freeResizeTileMin: tileMin,
        enableUiAnimations: typeof source.enableUiAnimations === "boolean" ? source.enableUiAnimations : true,
        pauseGifPreviews: typeof source.pauseGifPreviews === "boolean" ? source.pauseGifPreviews : false,
        giphyApiKey: typeof source.giphyApiKey === "string" ? source.giphyApiKey.trim() : "",
        maxCacheSize
    };
}
