/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-nocheck
/*
 * Vesper GIF Folders native integration.
 * The validated runtime is bundled as a first-party Kittycord plugin.
 * DataStore uses the same VencordData database and preserves all existing keys.
 */
import { ChatBarButton } from "@api/ChatButtons";
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { getCurrentChannel, insertTextIntoChatInputBox, sendMessage } from "@utils/discord";
import { ModalCloseButton, ModalContent, ModalHeader, ModalRoot, openModal } from "@utils/modal";
import definePlugin, { OptionType, StartAt } from "@utils/types";
import { findByPropsLazy } from "@webpack";
import { ContextMenuApi, FluxDispatcher, Menu, React, RestAPI, showToast, Slider } from "@webpack/common";

const Util = {
    getCurrentChannel,
    insertTextIntoChatInputBox,
    sendMessage,
    ModalCloseButton,
    ModalContent,
    ModalHeader,
    ModalRoot,
    openModal
};
const PendingReplyModule = findByPropsLazy("getPendingReply");

function getReact() {
    if (!React) throw new Error("Kittycord React is not ready yet.");
    return React;
}
function h(...args) {
    return getReact().createElement(...args);
}

const DATA_KEY = "GifFolders_data_v3";
const DATA_KEY_V2 = "GifFolders_data_v2";
const OLD_DATA_KEY = "GifFolders_data";
const FOLDER_ORDER_KEY = "GifFolders_folder_order_v1";
const MEDIA_CACHE_KEY = "GifFolders_media_cache_v2";
const LEGACY_MEDIA_PREFIX = "GifFolders_media_cache_entry_v1:";
const OLD_META_PREFIX = "GifFolders_media_meta_v1:";
const OLD_DATA_PREFIX = "GifFolders_media_data_v1:";
const MEDIA_META_PREFIX = "GifFolders_media_meta_v2:";
const MEDIA_DATA_PREFIX = "GifFolders_media_data_v2:";
const MAX_CACHE_BYTES = 20 * 1024 * 1024;
const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
const SETTINGS_KEY = "GifFolders_settings_v1";
const REMEMBERED_FOLDER_KEY = "GifFolders_remembered_folder_v1";
const REMEMBERED_WIDTH_KEY = "GifFolders_remembered_width_v1";
const REMEMBERED_HEIGHT_KEY = "GifFolders_remembered_height_v1";
const REMEMBERED_GRID_CONTENT_HEIGHT_KEY = "GifFolders_remembered_grid_content_height_v1";
const CHROME_OVERHEAD_PX = 350;
const TILE_MIN_PX = 80;
const GRID_DEFAULT_MAX_HEIGHT_PX = 420;
const GRID_MIN_MAX_HEIGHT_PX = 170;
const LOCAL_SRC_PREFIX = "gif-folders-local://";
const EMPTY_PREVIEW_SRC = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
const UserSettingsProtoStore = findByPropsLazy("updateAsync", "getCurrentValue");
const DEFAULT_FOLDERS = ["Favorites 1", "Favorites 2"];

// The Kittycord-specific GIPHY application key is a public client identifier,
// not a server secret. Requests are sent directly from the desktop client.
const BUILT_IN_GIPHY_API_KEY = "HsfDbPQeSmHd7w9ERQ7Pwn8v4qi0PL5Z";
const DEFAULT_SETTINGS = Object.freeze({
    language: "en",
    chatBarIcon: "gorilla",
    enableCache: true,
    instantSendModifier: "ctrl",
    gridColumns: "3",
    freeResize: false,
    freeResizeTileMin: 80,
    enableUiAnimations: true,
    pauseGifPreviews: false,
    maxCacheSize: "2048",
    giphyApiKey: ""
});
const TEXT_COLOR = "var(--text-default, var(--header-primary, #f2f3f5))";
const GRID_COLUMN_OPTIONS = ["3", "4", "5", "6"];
const CACHE_SIZE_OPTIONS = ["500", "1024", "2048", "4096", "unlimited"];

let folders = {};
let folderOrder = [];
let settings = Object.assign({}, DEFAULT_SETTINGS);
let cacheStatsSnapshot = null;
let consecutiveFetchFailures = 0;
let fetchCircuitOpen = false;
const FETCH_FAILURE_THRESHOLD = 5;
const inFlightFetches = new Map();
const pendingRefreshes = [];
let refreshFlushTimer = null;
const REFRESH_BATCH_DELAY_MS = 250;
const REFRESH_BATCH_MAX = 25;
const MAX_MEMORY_CACHE_BYTES = 128 * 1024 * 1024;
const mediaMetaCache = new Map();
const blobCache = new Map();
const touchedCacheThisSession = new Set();
let blobCacheBytes = 0;
let cacheMetadataLoaded = false;
let cacheMetadataLoadPromise = null;
const pendingLegacy = new Map();
const legacySources = new Map();
const legacyInFlight = new Map();
let legacyMigrationRunning = false;
let migrationBroken = false;
let rememberedFolder = "";
let rememberedWidth = 0;
let rememberedHeight = 0;
let rememberedGridContentHeight = 0;
let ready = false;
let managerOpen = false;
let managerClose = null;
let managerRefresh = null;
let keyListener = null;
const activeDownloadUrls = new Set();
const RESTART_INTERVAL_MS = 4000;
const MAX_DECODED_FRAMES = 300;
const MAX_SEARCH_RESULTS = 60;
const sharedVisibilityObservers = new WeakMap();
const brokenTileRetries = new Map();
const blobReadInFlight = new Map();
let retryAllInProgress = false;
const RETRY_ALL_BATCH_SIZE = 4;

function makeId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function oldHashUrl(url) {
    let hash = 5381;
    for (let i = 0; i < url.length; i++) hash = ((hash << 5) + hash + url.charCodeAt(i)) | 0;
    return (hash >>> 0).toString(36);
}

function hashUrl(url) {
    let a = 5381;
    let b = 0x811c9dc5;
    for (let i = 0; i < url.length; i++) {
        const c = url.charCodeAt(i);
        a = ((a << 5) + a + c) | 0;
        b = Math.imul(b ^ c, 0x01000193);
    }
    return (a >>> 0).toString(36) + "_" + (b >>> 0).toString(36);
}

function cleanFolderName(value) {
    return String(value || "").trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 48);
}

function tr(english, portuguese) {
    return settings.language === "pt" ? portuguese : english;
}

function normalizeSettings(raw) {
    const value = Object.assign({}, DEFAULT_SETTINGS, raw && typeof raw === "object" ? raw : {});
    if (!["en", "pt"].includes(value.language)) value.language = DEFAULT_SETTINGS.language;
    if (!["gorilla", "folder", "gif"].includes(value.chatBarIcon)) value.chatBarIcon = DEFAULT_SETTINGS.chatBarIcon;
    if (!["ctrl", "shift", "alt"].includes(value.instantSendModifier)) value.instantSendModifier = DEFAULT_SETTINGS.instantSendModifier;
    if (!GRID_COLUMN_OPTIONS.includes(String(value.gridColumns))) value.gridColumns = DEFAULT_SETTINGS.gridColumns;
    if (![80, 100, 120, 140, 160, 180, 200].includes(Number(value.freeResizeTileMin))) value.freeResizeTileMin = DEFAULT_SETTINGS.freeResizeTileMin;
    if (!CACHE_SIZE_OPTIONS.includes(String(value.maxCacheSize))) value.maxCacheSize = DEFAULT_SETTINGS.maxCacheSize;
    value.giphyApiKey = typeof value.giphyApiKey === "string" ? value.giphyApiKey.slice(0, 256) : "";
    for (const key of ["enableCache", "freeResize", "enableUiAnimations", "pauseGifPreviews"]) value[key] = Boolean(value[key]);
    return value;
}

async function saveSettings() {
    const persistedSettings = Object.assign({}, settings);
    delete persistedSettings.giphyApiKey;
    await DataStore.set(SETTINGS_KEY, persistedSettings);
    if (managerRefresh) managerRefresh();
}

function setSetting(key, value, syncNative = true) {
    settings = normalizeSettings(Object.assign({}, settings, { [key]: value }));
    void saveSettings();
    if (key === "giphyApiKey" && syncNative && nativeSettings.pluginName) {
        const nativeKey = nativeSettings.store.giphyApiKey;
        if (nativeKey !== settings.giphyApiKey) nativeSettings.store.giphyApiKey = settings.giphyApiKey;
    }
    if (key === "maxCacheSize") {
        void applyCacheBudget().then(async () => {
            cacheStatsSnapshot = await getMediaCacheStats();
            if (managerRefresh) managerRefresh();
        });
    }
}

const nativeSettings = definePluginSettings({
    giphyApiKey: {
        type: OptionType.STRING,
        displayName: "GIPHY API Key Override (optional)",
        description: "Optional override for the built-in Vesper key. Leave empty to use Vesper's included GIPHY key.",
        placeholder: "Optional: paste your own GIPHY API key",
        default: "",
        componentProps: { type: "password", autoComplete: "off", spellCheck: false },
        onChange(value) {
            if (ready) setSetting("giphyApiKey", value, false);
        }
    }
});

function getMaxTotalCacheBytes() {
    if (settings.maxCacheSize === "unlimited") return Number.POSITIVE_INFINITY;
    return Math.max(1, Number(settings.maxCacheSize) || 2048) * 1024 * 1024;
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(mb >= 100 ? 0 : 1) + " MB";
}

function isLocalSrc(src) {
    return typeof src === "string" && src.startsWith(LOCAL_SRC_PREFIX);
}

function defaultNameFromUrl(url) {
    try {
        const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
        return name && name.length < 80 ? name : "GIF";
    } catch {
        return "GIF";
    }
}

function isDiscordAttachmentUrl(url) {
    try {
        const parsed = new URL(url);
        return /(^|\.)discordapp\.(?:com|net)$/i.test(parsed.hostname) && parsed.pathname.includes("/attachments/");
    } catch {
        return false;
    }
}

function isDiscordCdnUrl(url) {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return /(^|\.)discordapp\.(?:com|net)$/i.test(host);
    } catch {
        return false;
    }
}

async function flushRefreshBatch() {
    refreshFlushTimer = null;
    const batch = pendingRefreshes.splice(0);
    if (!batch.length) return;
    for (let index = 0; index < batch.length; index += REFRESH_BATCH_MAX) {
        const chunk = batch.slice(index, index + REFRESH_BATCH_MAX);
        try {
            const response = await RestAPI.post({
                url: "/attachments/refresh-urls",
                body: { attachment_urls: chunk.map(item => item.url) }
            });
            const records = response && response.body && Array.isArray(response.body.refreshed_urls)
                ? response.body.refreshed_urls : [];
            const byOriginal = new Map(records.map(item => [item.original, item.refreshed]));
            for (const item of chunk) item.resolve(byOriginal.get(item.url) || null);
        } catch (error) {
            console.warn("[Vesper GIF Folders] Couldn't refresh expired Discord attachment URLs:", error);
            for (const item of chunk) item.resolve(null);
        }
    }
}

const refreshInFlight = new Map();

function refreshAttachmentUrl(url) {
    if (!isDiscordCdnUrl(url)) return Promise.resolve(null);
    const existing = refreshInFlight.get(url);
    if (existing) return existing;
    const promise = new Promise(resolve => {
        pendingRefreshes.push({
            url,
            resolve: fresh => {
                refreshInFlight.delete(url);
                resolve(fresh);
            }
        });
        if (!refreshFlushTimer) refreshFlushTimer = setTimeout(flushRefreshBatch, REFRESH_BATCH_DELAY_MS);
    });
    refreshInFlight.set(url, promise);
    return promise;
}
function getFolderNames() {
    const names = Object.keys(folders);
    const seen = new Set();
    const ordered = folderOrder.filter(name => names.includes(name) && !seen.has(name) && seen.add(name));
    for (const name of names) if (!seen.has(name)) ordered.push(name);
    folderOrder = ordered;
    return ordered;
}

async function persist() {
    await DataStore.set(DATA_KEY, folders);
    folderOrder = getFolderNames();
    await DataStore.set(FOLDER_ORDER_KEY, folderOrder);
}

function normalizeEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const shareSrc = raw.shareSrc || raw.originalSrc || raw.src;
    let mediaSrc = raw.mediaSrc || raw.src || shareSrc;
    if (typeof shareSrc !== "string" || (!/^https?:\/\//i.test(shareSrc) && !isLocalSrc(shareSrc))) return null;

    // Older Kittycord saves preferred Discord's media proxy URL. When that URL
    // lacks animated=true, Discord may serve a static WebP rendition of a GIF.
    // Point those legacy entries back at the original attachment URL; a verified
    // animated variant is kept untouched.
    if (typeof mediaSrc === "string" && isDiscordAttachmentUrl(shareSrc)) {
        try {
            const original = new URL(shareSrc);
            const media = new URL(mediaSrc);
            const originalIsAnimation = /\.(gif|webp)$/i.test(original.pathname);
            const proxyIsTranscoded = /(^|\.)media\.discordapp\.net$/i.test(media.hostname) || media.searchParams.get("format") === "webp";
            const proxyIsMarkedAnimated = media.searchParams.get("animated") === "true";
            if (originalIsAnimation && proxyIsTranscoded && !proxyIsMarkedAnimated) mediaSrc = shareSrc;
        } catch {
            // Keep the stored value if either URL is malformed.
        }
    }

    return {
        id: typeof raw.id === "string" && raw.id ? raw.id : makeId(),
        shareSrc,
        mediaSrc: typeof mediaSrc === "string" && (/^https?:\/\//i.test(mediaSrc) || isLocalSrc(mediaSrc)) ? mediaSrc : shareSrc,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 100) : defaultNameFromUrl(shareSrc),
        addedAt: typeof raw.addedAt === "number" ? raw.addedAt : Date.now(),
        contentType: typeof raw.contentType === "string" ? raw.contentType : ""
    };
}

async function loadFolders() {
    settings = normalizeSettings(await DataStore.get(SETTINGS_KEY));
    await loadCacheMetadata();
    rememberedFolder = String(await DataStore.get(REMEMBERED_FOLDER_KEY) || "");
    rememberedWidth = Math.max(0, Number(await DataStore.get(REMEMBERED_WIDTH_KEY)) || 0);
    rememberedHeight = Math.max(0, Number(await DataStore.get(REMEMBERED_HEIGHT_KEY)) || 0);
    rememberedGridContentHeight = Math.max(0, Number(await DataStore.get(REMEMBERED_GRID_CONTENT_HEIGHT_KEY)) || 0);
    await DataStore.set(SETTINGS_KEY, settings);
    let stored = await DataStore.get(DATA_KEY);
    if (!stored) {
        const v2 = await DataStore.get(DATA_KEY_V2);
        if (v2 && typeof v2 === "object") {
            stored = {};
            for (const [name, items] of Object.entries(v2)) stored[name] = Array.isArray(items) ? items.map(normalizeEntry).filter(Boolean) : [];
        } else {
            const v1 = await DataStore.get(OLD_DATA_KEY);
            if (v1 && typeof v1 === "object") {
                stored = {};
                for (const [name, urls] of Object.entries(v1)) stored[name] = Array.isArray(urls) ? urls.map(url => normalizeEntry({ shareSrc: url, mediaSrc: url })).filter(Boolean) : [];
            }
        }
    }

    folders = {};
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        for (const [rawName, items] of Object.entries(stored)) {
            const name = cleanFolderName(rawName);
            if (name) folders[name] = Array.isArray(items) ? items.map(normalizeEntry).filter(Boolean) : [];
        }
    }
    if (!Object.keys(folders).length) for (const name of DEFAULT_FOLDERS) folders[name] = [];

    const order = await DataStore.get(FOLDER_ORDER_KEY);
    folderOrder = Array.isArray(order) ? order.filter(name => typeof name === "string" && Object.hasOwn(folders, name)) : [];
    getFolderNames();
    await persist();
    await applyCacheBudget();
    cacheStatsSnapshot = await getMediaCacheStats();
    void runLegacyMigration();
}

function toast(text, variant = "default") {
    try { showToast({ text, variant }); }
    catch (error) { console.warn("[Vesper GIF Folders] Toast failed:", error); }
}

function isDirectMediaUrl(url) {
    if (!url) return false;
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if ((host === "tenor.com" && parsed.pathname.startsWith("/view/")) || (host === "giphy.com" && parsed.pathname.startsWith("/gifs/"))) return false;
        if (/\.(gif|webp|png|jpe?g|mp4|webm|mov|m4v|avi|mkv)$/i.test(parsed.pathname)) return true;
        if (parsed.searchParams.get("format") === "gif") return true;
        return /(^|\.)discordapp\.(?:com|net)$/i.test(host) && parsed.pathname.includes("/attachments/");
    } catch {
        return /\.(gif|webp|png|jpe?g|mp4|webm|mov|m4v|avi|mkv)(?:[?#]|$)/i.test(url);
    }
}

function preferDomVariant(domSrc, baseUrl) {
    if (!domSrc || !baseUrl) return null;
    try {
        const dom = new URL(domSrc);
        const base = new URL(baseUrl);
        if (dom.origin === base.origin && dom.pathname === base.pathname && isDirectMediaUrl(domSrc)) return domSrc;
    } catch {
        // A malformed or relative source is not a richer media URL.
    }
    return null;
}

function resolveFromMessageEmbeds(props, hint) {
    const message = props && props.message;
    if (!message) return null;

    const domSrc = props.itemSrc || props.src;
    const attachments = message.attachments || [];
    const attachment = attachments.find(item =>
        [item.url, item.proxy_url].includes(domSrc) || (hint && [item.url, item.proxy_url].includes(hint))
    ) || (attachments.length === 1 ? attachments[0] : undefined);

    if (attachment) {
        const originalUrl = attachment.url || null;
        const richer = preferDomVariant(domSrc, originalUrl);
        if (richer) return richer;
        if (isDirectMediaUrl(originalUrl)) return originalUrl;
        if (attachment.proxy_url && isDirectMediaUrl(attachment.proxy_url)) return attachment.proxy_url;
    }

    const embeds = message.embeds || [];
    let embed = embeds.find(item =>
        item.url === hint || item.url === domSrc ||
        [item.video, item.image, item.thumbnail].some(media => media && [media.url, media.proxyURL, media.proxy_url].some(url => url === domSrc || url === hint))
    );
    if (!embed) embed = embeds.find(item => item.type === "gifv" || item.type === "image") || (embeds.length === 1 ? embeds[0] : undefined);

    const media = embed && (embed.video || embed.image || embed.thumbnail);
    const mediaUrl = media && (media.proxyURL || media.proxy_url || media.url);
    return mediaUrl ? (preferDomVariant(domSrc, mediaUrl) || mediaUrl) : null;
}

function resolveShareUrl(props) {
    const links = [props && props.itemHref, props && props.href].filter(value => typeof value === "string" && value.length);
    if (links.length) return links[0];

    const embeds = props && props.message && props.message.embeds || [];
    if (embeds.length === 1 && typeof embeds[0].url === "string" && embeds[0].url) return embeds[0].url;

    const sources = [props && props.itemSrc, props && props.src].filter(value => typeof value === "string" && value.length);
    return sources[0] || null;
}

function resolveMediaUrl(props, shareUrl) {
    const fromMessage = resolveFromMessageEmbeds(props, shareUrl);
    if (fromMessage) return fromMessage;

    const values = [props && props.itemSrc, props && props.itemOriginal, props && props.original, props && props.itemHref, props && props.src, props && props.href]
        .filter(value => typeof value === "string" && value.length);
    const unique = [...new Set(values)];
    return unique.find(isDirectMediaUrl) || shareUrl || unique[0] || null;
}

function candidatesFromProps(props) {
    const found = [];
    const message = props && props.message;
    const domSrc = props && (props.itemSrc || props.src);
    const linkHint = props && (props.itemHref || props.href);

    if (message) {
        const attachments = message.attachments || [];
        const matchingAttachment = attachments.find(item =>
            [item.url, item.proxy_url].includes(domSrc) || (linkHint && [item.url, item.proxy_url].includes(linkHint))
        );
        const attachmentList = matchingAttachment ? [matchingAttachment] : attachments;

        for (const attachment of attachmentList) {
            const shareSrc = attachment.url || attachment.proxy_url;
            const mediaSrc = (matchingAttachment ? resolveMediaUrl(props, shareSrc) : null) || attachment.url || attachment.proxy_url;
            const contentType = attachment.content_type || "";
            if (shareSrc && mediaSrc && (/^(image|video)\//i.test(contentType) || isDirectMediaUrl(shareSrc) || isDirectMediaUrl(mediaSrc))) {
                found.push({ shareSrc, mediaSrc, contentType, name: attachment.filename || defaultNameFromUrl(shareSrc) });
            }
        }

        const embeds = message.embeds || [];
        const matchingEmbed = embeds.find(item =>
            item.url === linkHint || item.url === domSrc ||
            [item.video, item.image, item.thumbnail].some(media => media && [media.url, media.proxyURL, media.proxy_url].some(url => url === domSrc || url === linkHint))
        );
        const embedList = matchingEmbed ? [matchingEmbed] : embeds;
        for (const embed of embedList) {
            const media = embed.video || embed.image || embed.thumbnail;
            const mediaSrc = media && ((matchingEmbed ? resolveMediaUrl(props, embed.url || linkHint) : null) || media.proxyURL || media.proxy_url || media.url);
            const shareSrc = embed.url || (media && (media.url || media.proxyURL || media.proxy_url));
            if (shareSrc && mediaSrc && (embed.type === "gifv" || embed.type === "image" || isDirectMediaUrl(mediaSrc))) {
                found.push({ shareSrc, mediaSrc, contentType: embed.video ? "video/*" : "image/*", name: defaultNameFromUrl(mediaSrc) });
            }
        }
    }

    if (!found.length || (!message && (domSrc || linkHint))) {
        const shareSrc = resolveShareUrl(props);
        const mediaSrc = resolveMediaUrl(props, shareSrc);
        if (shareSrc && mediaSrc && /^https?:\/\//i.test(mediaSrc)) {
            found.push({
                shareSrc,
                mediaSrc,
                contentType: /\.(mp4|webm|mov)(?:[?#]|$)/i.test(mediaSrc) ? "video/*" : "image/*",
                name: defaultNameFromUrl(mediaSrc)
            });
        }
    }

    const seen = new Set();
    return found.filter(item => {
        if (!/^https?:\/\//i.test(item.shareSrc) || !/^https?:\/\//i.test(item.mediaSrc)) return false;
        const key = item.shareSrc + "|" + item.mediaSrc;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function dataKey(url) { return MEDIA_DATA_PREFIX + hashUrl(url); }
function metaKey(url) { return MEDIA_META_PREFIX + hashUrl(url); }

async function loadCacheMetadata(force = false) {
    if (cacheMetadataLoaded && !force) return mediaMetaCache;
    if (cacheMetadataLoadPromise && !force) return cacheMetadataLoadPromise;
    cacheMetadataLoadPromise = (async () => {
        try {
            const allKeys = (await DataStore.keys()).filter(key => typeof key === "string");
            const keys = allKeys.filter(key => key.startsWith(MEDIA_META_PREFIX));
            const dataKeys = new Set(allKeys.filter(key => key.startsWith(MEDIA_DATA_PREFIX)).map(key => key.slice(MEDIA_DATA_PREFIX.length)));
            const metaIds = new Set(keys.map(key => key.slice(MEDIA_META_PREFIX.length)));
            const incomplete = [];
            for (const key of keys) if (!dataKeys.has(key.slice(MEDIA_META_PREFIX.length))) incomplete.push(key);
            for (const id of dataKeys) if (!metaIds.has(id)) incomplete.push(MEDIA_DATA_PREFIX + id);
            if (incomplete.length) await DataStore.delMany(incomplete);
            const validKeys = keys.filter(key => dataKeys.has(key.slice(MEDIA_META_PREFIX.length)));
            const values = typeof DataStore.getMany === "function"
                ? await DataStore.getMany(validKeys)
                : await Promise.all(validKeys.map(key => DataStore.get(key)));
            mediaMetaCache.clear();
            for (let i = 0; i < validKeys.length; i++) {
                const key = validKeys[i];
                const meta = values[i];
                if (meta && typeof meta.size === "number") {
                    mediaMetaCache.set(key.slice(MEDIA_META_PREFIX.length), meta);
                }
            }
            cacheMetadataLoaded = true;
        } catch (error) {
            console.warn("[Vesper GIF Folders] Cache index couldn't be loaded:", error);
        } finally {
            cacheMetadataLoadPromise = null;
        }
        cacheStatsSnapshot = getCacheStatsFromMemory();
        return mediaMetaCache;
    })();
    return cacheMetadataLoadPromise;
}

function base64ToBytes(base64) {
    const native = Uint8Array.fromBase64;
    if (typeof native === "function") return native.call(Uint8Array, base64);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
}
function parseLegacyDataUrl(dataUrl) {
    if (typeof dataUrl !== "string") return null;
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return null;
    const match = /^data:([^;,]+)?;base64$/i.exec(dataUrl.slice(0, comma));
    if (!match) return null;
    try {
        const encoded = dataUrl.slice(comma + 1);
        const bytes = base64ToBytes(encoded);
        return { blob: new Blob([bytes], { type: match[1] || "application/octet-stream" }), mimeType: match[1] || "application/octet-stream" };
    } catch {
        return null;
    }
}

function toLegacyBlob(value, mimeType = "application/octet-stream") {
    if (value instanceof Blob) return value;
    if (value instanceof ArrayBuffer) return new Blob([value], { type: mimeType });
    if (ArrayBuffer.isView(value)) return new Blob([value], { type: mimeType });
    return null;
}

function oldRecordKeys(source) {
    const keys = [];
    if (source.kinds.includes("v1")) keys.push(OLD_META_PREFIX + source.oldKey, OLD_DATA_PREFIX + source.oldKey);
    if (source.kinds.includes("dataurl")) keys.push(LEGACY_MEDIA_PREFIX + source.oldKey);
    return keys;
}

async function prepareLegacySources() {
    try {
        const allKeys = await DataStore.keys();
        const sourceByOldKey = new Map();
        for (const list of Object.values(folders)) {
            for (const entry of list || []) {
                const src = entry.mediaSrc;
                if (!src || isLocalSrc(src)) continue;
                const oldKey = oldHashUrl(src);
                const previous = sourceByOldKey.get(oldKey);
                sourceByOldKey.set(oldKey, previous === undefined || previous === src ? src : null);
            }
        }

        const v1Keys = new Set();
        const dataUrlKeys = new Set();
        for (const key of allKeys) {
            if (typeof key !== "string") continue;
            if (key.startsWith(OLD_META_PREFIX)) v1Keys.add(key.slice(OLD_META_PREFIX.length));
            else if (key.startsWith(OLD_DATA_PREFIX)) v1Keys.add(key.slice(OLD_DATA_PREFIX.length));
            else if (key.startsWith(LEGACY_MEDIA_PREFIX)) dataUrlKeys.add(key.slice(LEGACY_MEDIA_PREFIX.length));
        }

        const oldIds = new Set([...v1Keys, ...dataUrlKeys]);
        for (const oldKey of oldIds) {
            const src = sourceByOldKey.get(oldKey);
            if (!src) continue;
            const kinds = [];
            if (v1Keys.has(oldKey)) kinds.push("v1");
            if (dataUrlKeys.has(oldKey)) kinds.push("dataurl");
            const key = hashUrl(src);
            if (!mediaMetaCache.has(key)) pendingLegacy.set(key, { oldKey, src, kinds });
        }
        return { hasLegacyBlob: allKeys.includes(MEDIA_CACHE_KEY), sourceByOldKey };
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't inspect legacy media cache:", error);
        return { hasLegacyBlob: false, sourceByOldKey: new Map() };
    }
}

async function readOldCopy(source) {
    try {
        if (source.kinds.includes("v1")) {
            let meta;
            let data;
            if (typeof DataStore.getMany === "function") {
                [meta, data] = await DataStore.getMany([OLD_META_PREFIX + source.oldKey, OLD_DATA_PREFIX + source.oldKey]);
            } else {
                meta = await DataStore.get(OLD_META_PREFIX + source.oldKey);
                data = await DataStore.get(OLD_DATA_PREFIX + source.oldKey);
            }
            const mimeType = meta && typeof meta.mimeType === "string" ? meta.mimeType : "application/octet-stream";
            const blob = toLegacyBlob(data, mimeType);
            if (blob && blob.size) {
                return {
                    blob,
                    mimeType: blob.type || mimeType,
                    cachedAt: meta && typeof meta.cachedAt === "number" ? meta.cachedAt : undefined,
                    loopsForever: meta && typeof meta.loopsForever === "boolean" ? meta.loopsForever : undefined
                };
            }
        }
        if (source.kinds.includes("dataurl")) {
            const old = await DataStore.get(LEGACY_MEDIA_PREFIX + source.oldKey);
            const parsed = parseLegacyDataUrl(old && old.dataUrl);
            if (parsed) {
                return {
                    blob: parsed.blob,
                    mimeType: parsed.mimeType,
                    cachedAt: old && typeof old.cachedAt === "number" ? old.cachedAt : undefined,
                    loopsForever: old && typeof old.loopsForever === "boolean" ? old.loopsForever : undefined
                };
            }
        }
        return null;
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read old cached media:", source.oldKey, error);
        return "error";
    }
}

async function migrateLegacyEntry(key) {
    if (legacyInFlight.has(key)) return legacyInFlight.get(key);
    const promise = legacyMigrationSlots(async () => {
        const source = pendingLegacy.get(key) || legacySources.get(key);
        if (!source) return;
        if (mediaMetaCache.has(key)) {
            pendingLegacy.delete(key);
            await DataStore.delMany(oldRecordKeys(source)).catch(() => {});
            return;
        }
        const old = await readOldCopy(source);
        if (old === "error") return;
        if (!old || !old.blob) {
            pendingLegacy.delete(key);
            return;
        }
        let { loopsForever } = old;
        if (loopsForever === undefined && (old.mimeType === "image/gif" || old.mimeType === "image/webp")) {
            loopsForever = await detectLoopsForever(old.blob, source.src);
        }
        const meta = {
            cachedAt: old.cachedAt || Date.now(),
            size: old.blob.size,
            mimeType: old.mimeType || old.blob.type || "application/octet-stream",
            src: source.src,
            loopsForever,
            pinned: false
        };
        try {
            const storedBlob = await writeCacheEntry(key, meta, old.blob);
            if (!storedBlob) throw new Error("New cache media could not be verified.");
            mediaMetaCache.set(key, meta);
            storeMemoryBlob(key, storedBlob);
            pendingLegacy.delete(key);
            legacySources.delete(key);
            await DataStore.delMany(oldRecordKeys(source));
        } catch (error) {
            migrationBroken = true;
            legacySources.set(key, source);
            pendingLegacy.delete(key);
            console.warn("[Vesper GIF Folders] Legacy cache conversion paused; old data was kept:", error);
        }
    }).finally(() => legacyInFlight.delete(key));
    legacyInFlight.set(key, promise);
    return promise;
}

async function migrateLegacyBlobObject(sourceByOldKey) {
    let all;
    try {
        all = await DataStore.get(MEDIA_CACHE_KEY);
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read the oldest cache format:", error);
        return 0;
    }
    if (!all || typeof all !== "object") return 0;
    let converted = 0;
    let allConverted = true;
    for (const [oldKey, record] of Object.entries(all)) {
        const src = sourceByOldKey.get(oldKey);
        if (!src) { allConverted = false; continue; }
        const key = hashUrl(src);
        if (mediaMetaCache.has(key)) continue;
        const parsed = parseLegacyDataUrl(record && record.dataUrl);
        if (!parsed) { allConverted = false; continue; }
        const loopsForever = typeof record.loopsForever === "boolean"
            ? record.loopsForever
            : await detectLoopsForever(parsed.blob, src);
        const meta = {
            cachedAt: typeof record.cachedAt === "number" ? record.cachedAt : Date.now(),
            size: parsed.blob.size,
            mimeType: parsed.mimeType,
            src,
            loopsForever,
            pinned: false
        };
        try {
            const storedBlob = await writeCacheEntry(key, meta, parsed.blob);
            if (!storedBlob) throw new Error("Converted cached media could not be verified.");
            mediaMetaCache.set(key, meta);
            storeMemoryBlob(key, storedBlob);
            converted++;
        } catch (error) {
            allConverted = false;
            migrationBroken = true;
            console.warn("[Vesper GIF Folders] Old cache object conversion stopped; source data retained:", error);
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (allConverted && !migrationBroken) {
        await DataStore.del(MEDIA_CACHE_KEY).catch(() => {});
    }
    return converted;
}

async function runLegacyMigration() {
    if (legacyMigrationRunning || migrationBroken) return;
    legacyMigrationRunning = true;
    try {
        const prepared = await prepareLegacySources();
        const entries = [...pendingLegacy.keys()];
        if (entries.length >= 20) toast(tr("Updating old media cache in the background…", "Atualizando o cache antigo em segundo plano…"), "default");
        for (let i = 0; i < entries.length; i++) {
            if (migrationBroken) break;
            await migrateLegacyEntry(entries[i]);
            if ((i + 1) % 3 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (prepared.hasLegacyBlob && !migrationBroken) {
            await migrateLegacyBlobObject(prepared.sourceByOldKey);
        }
        await applyCacheBudget();
        cacheStatsSnapshot = await getMediaCacheStats();
        if (managerRefresh) managerRefresh();
        if (entries.length) toast(tr("Old media cache migration finished.", "Migração do cache antigo concluída."), "success");
    } finally {
        legacyMigrationRunning = false;
    }
}

function getCacheStatsFromMemory() {
    let bytes = 0;
    let count = 0;
    let pinnedBytes = 0;
    for (const meta of mediaMetaCache.values()) {
        if (!meta || typeof meta.size !== "number") continue;
        count++;
        bytes += Math.max(0, meta.size);
        if (meta.pinned) pinnedBytes += Math.max(0, meta.size);
    }
    return { bytes, count, pinnedBytes };
}

function storedMeta(meta) {
    const output = {
        cachedAt: Number(meta.cachedAt) || Date.now(),
        size: Math.max(0, Number(meta.size) || 0),
        mimeType: String(meta.mimeType || "application/octet-stream")
    };
    if (meta.loopsForever !== undefined) output.loopsForever = !!meta.loopsForever;
    if (meta.src) output.src = meta.src;
    if (meta.pinned) output.pinned = true;
    return output;
}

let storeFilesAsBuffers = false;

function toCachedBlob(value, mimeType = "application/octet-stream") {
    if (value instanceof Blob) return value.type ? value : new Blob([value], { type: mimeType });
    if (value instanceof ArrayBuffer) return new Blob([value], { type: mimeType });
    if (ArrayBuffer.isView(value)) return new Blob([value], { type: mimeType });
    return null;
}

async function writeCacheEntry(hash, meta, blob) {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const payload = storeFilesAsBuffers ? await blob.arrayBuffer() : blob;
            await DataStore.setMany([
                [MEDIA_DATA_PREFIX + hash, payload],
                [MEDIA_META_PREFIX + hash, storedMeta(meta)]
            ]);
        } catch (error) {
            if (!storeFilesAsBuffers && error && error.name === "DataCloneError") {
                storeFilesAsBuffers = true;
                console.info("[Vesper GIF Folders] This storage backend cannot clone Blob values; cached media will be stored as ArrayBuffers.");
                continue;
            }
            console.warn("[Vesper GIF Folders] Couldn't persist cached media:", error);
            return null;
        }

        try {
            const savedValue = await DataStore.get(MEDIA_DATA_PREFIX + hash);
            const savedBlob = toCachedBlob(savedValue, meta.mimeType);
            if (savedBlob && savedBlob.size === meta.size) {
                await savedBlob.slice(0, Math.min(16, savedBlob.size)).arrayBuffer();
                return storeFilesAsBuffers ? blob : savedBlob;
            }
        } catch (error) {
            console.warn("[Vesper GIF Folders] Cached media failed read-back verification:", error);
            return null;
        }
        console.warn("[Vesper GIF Folders] Cached media did not match its expected size after writing.");
        return null;
    }
    return null;
}
function peekMemoryBlob(hash) {
    const blob = blobCache.get(hash);
    if (!blob) return null;
    blobCache.delete(hash);
    blobCache.set(hash, blob);
    const meta = mediaMetaCache.get(hash);
    if (meta && !meta.pinned) {
        meta.cachedAt = Date.now();
        if (!touchedCacheThisSession.has(hash)) {
            touchedCacheThisSession.add(hash);
            void DataStore.set(MEDIA_META_PREFIX + hash, storedMeta(meta)).catch(() => {});
        }
    }
    return blob;
}

function storeMemoryBlob(hash, blob) {
    if (!(blob instanceof Blob) || !blob.size || blob.size > MAX_MEMORY_CACHE_BYTES) return blob;
    const existing = blobCache.get(hash);
    if (existing) blobCacheBytes -= existing.size;
    blobCache.delete(hash);
    blobCache.set(hash, blob);
    blobCacheBytes += blob.size;
    while (blobCacheBytes > MAX_MEMORY_CACHE_BYTES && blobCache.size) {
        const oldestKey = blobCache.keys().next().value;
        const oldest = blobCache.get(oldestKey);
        blobCache.delete(oldestKey);
        if (oldest) blobCacheBytes -= oldest.size;
    }
    return blob;
}

function dropMemoryBlob(hash) {
    const existing = blobCache.get(hash);
    if (existing) {
        blobCacheBytes -= existing.size;
        blobCache.delete(hash);
    }
}

async function readCachedBlobUnshared(url) {
    try {
        await loadCacheMetadata();
        const hash = hashUrl(url);
        const hot = peekMemoryBlob(hash);
        if (hot) return hot;
        if (pendingLegacy.has(hash)) await migrateLegacyEntry(hash);
        const value = await DataStore.get(dataKey(url));
        let blob = null;
        if (value instanceof Blob) blob = value;
        else if (value instanceof ArrayBuffer) blob = new Blob([value]);
        else if (ArrayBuffer.isView(value)) blob = new Blob([value]);
        if (!blob) {
            const oldSource = legacySources.get(hash);
            if (oldSource) {
                const legacy = await readOldCopy(oldSource);
                if (legacy && legacy !== "error" && legacy.blob) return storeMemoryBlob(hash, legacy.blob);
            }
            const staleMeta = mediaMetaCache.get(hash);
            if (staleMeta && !staleMeta.pinned) {
                mediaMetaCache.delete(hash);
                touchedCacheThisSession.delete(hash);
                await DataStore.del(MEDIA_META_PREFIX + hash).catch(() => {});
            }
            return null;
        }

        const meta = mediaMetaCache.get(hash);
        if (meta && !meta.pinned) {
            meta.cachedAt = Date.now();
            if (!touchedCacheThisSession.has(hash)) {
                touchedCacheThisSession.add(hash);
                void DataStore.set(MEDIA_META_PREFIX + hash, storedMeta(meta)).catch(() => {});
            }
        }
        return storeMemoryBlob(hash, blob);
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read cached media:", error);
    }
    return null;
}

function readCachedBlob(url) {
    const hash = hashUrl(url);
    const hot = peekMemoryBlob(hash);
    if (hot) return Promise.resolve(hot);
    const existing = blobReadInFlight.get(hash);
    if (existing) return existing;
    const promise = readCachedBlobUnshared(url).finally(() => blobReadInFlight.delete(hash));
    blobReadInFlight.set(hash, promise);
    return promise;
}
async function getMediaCacheStats() {
    await loadCacheMetadata();
    return getCacheStatsFromMemory();
}

async function applyCacheBudget() {
    try {
        await loadCacheMetadata();
        const budget = getMaxTotalCacheBytes();
        if (!Number.isFinite(budget)) return;
        const records = [];
        let total = 0;
        for (const [hash, meta] of mediaMetaCache) {
            if (!meta || typeof meta.size !== "number") continue;
            const size = Math.max(0, meta.size);
            if (!meta.pinned) {
                total += size;
                records.push({ hash, size, cachedAt: Number(meta.cachedAt) || 0 });
            }
        }
        records.sort((a, b) => a.cachedAt - b.cachedAt);
        const remove = [];
        for (const record of records) {
            if (total <= budget) break;
            remove.push(record);
            total -= record.size;
        }
        if (remove.length) {
            await DataStore.delMany(remove.flatMap(record => [
                MEDIA_META_PREFIX + record.hash,
                MEDIA_DATA_PREFIX + record.hash
            ]));
            for (const record of remove) {
                mediaMetaCache.delete(record.hash);
                dropMemoryBlob(record.hash);
                touchedCacheThisSession.delete(record.hash);
            }
        }
        cacheStatsSnapshot = getCacheStatsFromMemory();
    } catch (error) {
        console.warn("[Vesper GIF Folders] Cache budget enforcement failed:", error);
    }
}

async function clearMediaCache() {
    try {
        await loadCacheMetadata();
        const removableHashes = [...mediaMetaCache].filter(([, meta]) => !meta || !meta.pinned).map(([hash]) => hash);
        const keep = new Set(mediaMetaCache.keys());
        const allKeys = await DataStore.keys();
        const orphanDataKeys = allKeys.filter(key =>
            typeof key === "string" && key.startsWith(MEDIA_DATA_PREFIX) &&
            !keep.has(key.slice(MEDIA_DATA_PREFIX.length))
        );
        const removable = removableHashes.flatMap(hash => [MEDIA_META_PREFIX + hash, MEDIA_DATA_PREFIX + hash]).concat(orphanDataKeys);
        if (removable.length) await DataStore.delMany(removable);
        for (const hash of removableHashes) {
            mediaMetaCache.delete(hash);
            dropMemoryBlob(hash);
            touchedCacheThisSession.delete(hash);
        }
        cacheStatsSnapshot = getCacheStatsFromMemory();
        if (managerRefresh) managerRefresh();
        toast(tr("Local cache cleared. Imported and compressed copies were kept.", "Cache local limpo. Cópias importadas e comprimidas foram mantidas."), "success");
    } catch (error) {
        console.error("[Vesper GIF Folders] Failed to clear cache:", error);
        toast(tr("Couldn't clear the local cache.", "Não foi possível limpar o cache local."), "critical");
    }
}

function getMediaCacheSizeLabel() {
    // The label is refreshed by the manager; metadata is maintained in IndexedDB.
    if (cacheStatsSnapshot) return formatBytes(Math.max(0, cacheStatsSnapshot.bytes - cacheStatsSnapshot.pinnedBytes)) + " / " + (settings.maxCacheSize === "unlimited" ? "Unlimited" : formatBytes(getMaxTotalCacheBytes()));
    return "checking…";
}

function detectLoopsForever(blob, url) {
    const mime = (blob.type || "").toLowerCase();
    if (mime.startsWith("video/") || /\.(mp4|webm|mov|m4v|avi|mkv)(?:[?#]|$)/i.test(url)) return true;
    if (mime !== "image/gif" && mime !== "image/webp" && !/\.(gif|webp)(?:[?#]|$)/i.test(url)) return true;
    try {
        const bytes = blob instanceof ArrayBuffer ? blob : null;
        const bufferPromise = bytes ? Promise.resolve(bytes) : blob.arrayBuffer();
        return bufferPromise.then(buffer => {
            if (mime === "image/gif" || /\.gif(?:[?#]|$)/i.test(url)) return getGifLoopCount(buffer) === 0;
            const loops = getWebpLoopCount(buffer);
            return loops === 0 || loops == null;
        });
    } catch {
        return false;
    }
}

async function downloadCacheBlob(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(url, { credentials: "omit", signal: controller.signal, referrerPolicy: "no-referrer" });
        if (!response.ok) return null;
        const length = Number(response.headers.get("content-length") || 0);
        if (length > MAX_CACHE_BYTES) return null;
        const blob = await response.blob();
        if (!blob.size || blob.size > MAX_CACHE_BYTES) return null;
        return blob;
    } finally {
        clearTimeout(timeout);
    }
}

async function refreshEntryMediaUrl(oldUrl, freshUrl) {
    if (!freshUrl || oldUrl === freshUrl) return;
    let changed = false;
    for (const list of Object.values(folders)) {
        for (const item of list || []) {
            if (item.mediaSrc === oldUrl) {
                item.mediaSrc = freshUrl;
                changed = true;
            }
            if (item.shareSrc === oldUrl) {
                item.shareSrc = freshUrl;
                changed = true;
            }
        }
    }
    if (changed) {
        await persist();
        if (managerRefresh) managerRefresh();
    }
}
function createLimiter(max) {
    let active = 0;
    const waiting = [];
    return async function run(fn) {
        if (active >= max) await new Promise(resolve => waiting.push(resolve));
        active++;
        try {
            return await fn();
        } finally {
            active--;
            waiting.shift()?.();
        }
    };
}
const cacheDownloadSlots = createLimiter(4);
const legacyMigrationSlots = createLimiter(3);
async function cacheMedia(entry, bypassCircuit = false) {
    if (!settings.enableCache || isLocalSrc(entry.mediaSrc)) return false;
    if (fetchCircuitOpen && !bypassCircuit) return false;
    await loadCacheMetadata();
    const hash = hashUrl(entry.mediaSrc);
    if (mediaMetaCache.has(hash)) return true;
    const inFlight = inFlightFetches.get(hash);
    if (inFlight) return inFlight;

    const promise = cacheDownloadSlots(async () => {
        let sourceUrl = entry.mediaSrc;
        try {
            let blob = null;
            try {
                blob = await downloadCacheBlob(sourceUrl);
            } catch (error) {
                console.warn("[Vesper GIF Folders] Cache fetch failed:", sourceUrl, error);
            }

            if (!blob && isDiscordCdnUrl(sourceUrl)) {
                const fresh = await refreshAttachmentUrl(sourceUrl);
                if (fresh) {
                    await refreshEntryMediaUrl(sourceUrl, fresh);
                    sourceUrl = fresh;
                    blob = await downloadCacheBlob(sourceUrl).catch(() => null);
                }
            }

            if (!blob && entry.shareSrc && entry.shareSrc !== sourceUrl && isDiscordCdnUrl(entry.shareSrc)) {
                const fresh = await refreshAttachmentUrl(entry.shareSrc);
                if (fresh) {
                    await refreshEntryMediaUrl(entry.mediaSrc, fresh);
                    sourceUrl = fresh;
                    blob = await downloadCacheBlob(sourceUrl).catch(() => null);
                }
            }

            if (!blob) {
                consecutiveFetchFailures++;
                if (!fetchCircuitOpen && consecutiveFetchFailures >= FETCH_FAILURE_THRESHOLD) {
                    fetchCircuitOpen = true;
                    console.warn("[Vesper GIF Folders] Local media caching appears blocked by this client's network policy. Previews will continue using live URLs; cache retries are paused for this session.");
                }
                return false;
            }

            consecutiveFetchFailures = 0;
            const mimeType = blob.type || entry.contentType || "application/octet-stream";
            const storedBlob = blob.type ? blob : new Blob([blob], { type: mimeType });
            const loopsForever = await detectLoopsForever(storedBlob, sourceUrl);
            const meta = { cachedAt: Date.now(), size: storedBlob.size, mimeType, src: sourceUrl, loopsForever, pinned: false };
            const newHash = hashUrl(sourceUrl);
            const persistedBlob = await writeCacheEntry(newHash, meta, storedBlob);
            if (!persistedBlob) throw new Error("Cached media could not be verified after writing.");
            mediaMetaCache.set(newHash, meta);
            storeMemoryBlob(newHash, persistedBlob);
            await applyCacheBudget();
            cacheStatsSnapshot = getCacheStatsFromMemory();
            if (managerRefresh) managerRefresh();
            return true;
        } catch (error) {
            consecutiveFetchFailures++;
            if (!fetchCircuitOpen && consecutiveFetchFailures >= FETCH_FAILURE_THRESHOLD) {
                fetchCircuitOpen = true;
                console.warn("[Vesper GIF Folders] Local media caching paused after repeated failures:", error);
            }
            return false;
        } finally {
            inFlightFetches.delete(hash);
        }

    });
    inFlightFetches.set(hash, promise);
    return promise;
}

async function deleteCacheIfUnused(mediaSrc) {
    const hash = hashUrl(mediaSrc);
    const stillUsed = Object.values(folders).some(items => items.some(entry => hashUrl(entry.mediaSrc) === hash));
    const meta = mediaMetaCache.get(hash);
    if (!stillUsed && (isLocalSrc(mediaSrc) || !(meta && meta.pinned))) {
        await DataStore.delMany([MEDIA_DATA_PREFIX + hash, MEDIA_META_PREFIX + hash]).catch(() => {});
        mediaMetaCache.delete(hash);
        dropMemoryBlob(hash);
        touchedCacheThisSession.delete(hash);
        cacheStatsSnapshot = getCacheStatsFromMemory();
    }
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error || new Error("Could not read media"));
        reader.readAsDataURL(blob);
    });
}

function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    activeDownloadUrls.add(url);
    if (activeDownloadUrls.size === 1) {
        window.addEventListener("pagehide", () => {
            for (const activeUrl of activeDownloadUrls) URL.revokeObjectURL(activeUrl);
            activeDownloadUrls.clear();
        }, { once: true });
    }
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}

const EXPORT_BATCH_SIZE = 8;

async function exportLibrary() {
    const parts = [];
    const folderNames = getFolderNames();
    const timestamp = Date.now();
    let embedded = 0;
    let linkOnly = 0;
    let processed = 0;

    // Build the same version-2 JSON structure incrementally. This avoids holding
    // a second object tree for the entire media library before JSON.stringify().
    parts.push('{"type":"GifFoldersExport","version":2,"exportedAt":' + timestamp + ',"folders":{');

    for (let folderIndex = 0; folderIndex < folderNames.length; folderIndex++) {
        const name = folderNames[folderIndex];
        if (folderIndex > 0) parts.push(",");
        parts.push(JSON.stringify(name) + ":[");
        const entries = folders[name] || [];

        for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
            if (entryIndex > 0) parts.push(",");
            const entry = entries[entryIndex];
            const item = {
                name: entry.name,
                shareSrc: entry.shareSrc,
                mediaSrc: entry.mediaSrc,
                addedAt: entry.addedAt
            };

            let blob = await readCachedBlob(entry.mediaSrc);
            if (!blob && !isLocalSrc(entry.mediaSrc)) {
                await cacheMedia(entry);
                blob = await readCachedBlob(entry.mediaSrc);
            }

            if (blob && blob.size > 0 && blob.size <= MAX_CACHE_BYTES) {
                item.dataUrl = await blobToDataUrl(blob);
                embedded++;
            } else {
                linkOnly++;
            }

            parts.push(JSON.stringify(item));
            if (++processed % EXPORT_BATCH_SIZE === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
        parts.push("]");
    }

    parts.push("}}");
    const date = new Date().toISOString().slice(0, 10);
    const backup = new Blob(parts, { type: "application/json" });
    downloadBlob("Vespers-GIF-Folders-Backup-" + date + ".giffolders.json", backup);
    toast("Backup created: " + embedded + " media file(s) embedded, " + linkOnly + " link-only item(s).", "success");
}
class JsonFileStreamReader {
    constructor(stream) {
        this.reader = stream.getReader();
        this.decoder = new TextDecoder();
        this.buffer = "";
        this.offset = 0;
        this.finished = false;
    }

    async fill() {
        while (this.offset >= this.buffer.length && !this.finished) {
            const result = await this.reader.read();
            this.buffer = this.decoder.decode(result.value, { stream: !result.done });
            this.offset = 0;
            this.finished = result.done;
        }
        return this.offset < this.buffer.length;
    }

    async skipWhitespace() {
        while (await this.fill()) {
            if (!/\s/.test(this.buffer[this.offset])) return;
            this.offset++;
        }
    }

    async peek() {
        await this.skipWhitespace();
        return await this.fill() ? this.buffer[this.offset] : "";
    }

    async expect(expected) {
        const actual = await this.peek();
        if (actual !== expected) throw new Error("Expected " + expected + " but found " + (actual || "end of file"));
        this.offset++;
    }

    async readValueRaw() {
        await this.skipWhitespace();
        if (!(await this.fill())) throw new Error("Unexpected end of JSON file");
        const first = this.buffer[this.offset];
        if (first === '"') return this.readStringRaw();
        if (first === "{" || first === "[") return this.readCompositeRaw();
        return this.readPrimitiveRaw();
    }

    async readStringRaw() {
        const parts = ['"'];
        this.offset++;
        let escaped = false;
        while (await this.fill()) {
            const start = this.offset;
            let index = start;
            while (index < this.buffer.length) {
                const char = this.buffer[index];
                if (escaped) escaped = false;
                else if (char === "\\") escaped = true;
                else if (char === '"') {
                    parts.push(this.buffer.slice(start, index + 1));
                    this.offset = index + 1;
                    return parts.join("");
                }
                index++;
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }
        throw new Error("Unterminated JSON string");
    }

    async readCompositeRaw() {
        const parts = [];
        const stack = [];
        let inString = false;
        let escaped = false;
        while (await this.fill()) {
            const start = this.offset;
            let index = start;
            while (index < this.buffer.length) {
                const char = this.buffer[index];
                if (inString) {
                    if (escaped) escaped = false;
                    else if (char === "\\") escaped = true;
                    else if (char === '"') inString = false;
                } else if (char === '"') {
                    inString = true;
                } else if (char === "{") {
                    stack.push("}");
                } else if (char === "[") {
                    stack.push("]");
                } else if (char === "}" || char === "]") {
                    if (stack.pop() !== char) throw new Error("Mismatched JSON brackets");
                    if (stack.length === 0) {
                        parts.push(this.buffer.slice(start, index + 1));
                        this.offset = index + 1;
                        return parts.join("");
                    }
                }
                index++;
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }
        throw new Error("Unterminated JSON object or array");
    }

    async readPrimitiveRaw() {
        const parts = [];
        while (await this.fill()) {
            const start = this.offset;
            let index = start;
            while (index < this.buffer.length) {
                const char = this.buffer[index];
                if (char === "," || char === "]" || char === "}" || char === " " || char === "\t" || char === "\r" || char === "\n") break;
                index++;
            }
            if (index < this.buffer.length) {
                parts.push(this.buffer.slice(start, index));
                this.offset = index;
                return parts.join("");
            }
            parts.push(this.buffer.slice(start));
            this.offset = this.buffer.length;
        }
        return parts.join("");
    }

    async cancel() {
        try { await this.reader.cancel(); } catch { /* already completed or errored */ }
    }
}
async function importBackup(file) {
    if (file.size > MAX_IMPORT_BYTES) throw new Error("Backup exceeds the 200 MB import limit.");
    if (!file || typeof file.stream !== "function") throw new Error("This client cannot stream the selected backup file.");

    const reader = new JsonFileStreamReader(file.stream());
    let added = 0;
    let embedded = 0;
    let touchedFolders = 0;
    let foundFolders = false;
    let foundType = false;
    let typeValue = "";

    try {
        await reader.expect("{");
        let firstProperty = true;
        while (await reader.peek() !== "}") {
            if (!firstProperty) await reader.expect(",");
            firstProperty = false;
            const property = JSON.parse(await reader.readValueRaw());
            if (typeof property !== "string") throw new Error("Invalid backup property name");
            await reader.expect(":");

            if (property === "type") {
                if (foundType) throw new Error("Duplicate backup type property");
                foundType = true;
                typeValue = JSON.parse(await reader.readValueRaw());
                continue;
            }

            if (property !== "folders") {
                await reader.readValueRaw();
                continue;
            }
            if (foundFolders) throw new Error("Duplicate folders property");
            foundFolders = true;

            await reader.expect("{");
            let firstFolder = true;
            while (await reader.peek() !== "}") {
                if (!firstFolder) await reader.expect(",");
                firstFolder = false;
                const rawName = JSON.parse(await reader.readValueRaw());
                if (typeof rawName !== "string") throw new Error("Invalid folder name");
                await reader.expect(":");

                if (await reader.peek() !== "[") {
                    await reader.readValueRaw();
                    continue;
                }

                await reader.expect("[");
                const name = cleanFolderName(rawName);
                if (name && !folders[name]) folders[name] = [];
                if (name) touchedFolders++;

                let firstEntry = true;
                while (await reader.peek() !== "]") {
                    if (!firstEntry) await reader.expect(",");
                    firstEntry = false;

                    const raw = JSON.parse(await reader.readValueRaw());
                    if (!name || !raw || typeof raw !== "object") continue;

                    const entry = normalizeEntry(raw);
                    if (!entry || folders[name].some(existing => existing.shareSrc === entry.shareSrc)) continue;

                    folders[name].push(entry);
                    added++;

                    if (typeof raw.dataUrl === "string" && raw.dataUrl.startsWith("data:")) {
                        try {
                            const parsed = parseLegacyDataUrl(raw.dataUrl);
                            if (parsed && parsed.blob.size && parsed.blob.size <= MAX_CACHE_BYTES) {
                                const hash = hashUrl(entry.mediaSrc);
                                if (!mediaMetaCache.has(hash)) {
                                    const mimeType = parsed.mimeType || parsed.blob.type || "application/octet-stream";
                                    const loopsForever = await detectLoopsForever(parsed.blob, entry.mediaSrc);
                                    const meta = {
                                        cachedAt: Date.now(),
                                        size: parsed.blob.size,
                                        mimeType,
                                        src: entry.mediaSrc,
                                        loopsForever,
                                        pinned: true
                                    };
                                    const storedBlob = await writeCacheEntry(hash, meta, parsed.blob);
                                    if (storedBlob) {
                                        mediaMetaCache.set(hash, meta);
                                        storeMemoryBlob(hash, storedBlob);
                                        embedded++;
                                    }
                                }
                            }
                        } catch (error) {
                            console.warn("[Vesper GIF Folders] Couldn't restore embedded media:", error);
                        }
                    }

                    if (added % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
                }
                await reader.expect("]");
            }
            await reader.expect("}");
        }
        await reader.expect("}");
        if (await reader.peek() !== "") throw new Error("Unexpected content after JSON export");
        if (!foundFolders || !foundType || typeValue !== "GifFoldersExport") {
            throw new Error("This file is not a GIF Folders backup.");
        }

        await persist();
        await applyCacheBudget();
        cacheStatsSnapshot = getCacheStatsFromMemory();
        toast("Imported " + added + " item(s); restored " + embedded + " embedded media file(s).", "success");
        if (managerRefresh) managerRefresh();
    } catch (error) {
        console.error("[Vesper GIF Folders] Backup import failed:", error);
        if (added > 0 || touchedFolders > 0) await persist();
        throw error;
    } finally {
        await reader.cancel();
    }
}
async function saveMediaToFolder(folder, candidate) {
    if (!ready) return toast(tr("GIF Folders is still loading.", "GIF Folders ainda está carregando."), "warning");
    if (!folders[folder]) folders[folder] = [];
    if (folders[folder].some(entry => entry.shareSrc === candidate.shareSrc)) return toast(tr("Already saved in ", "Já está salvo em ") + folder + ".", "default");

    const entry = {
        id: makeId(),
        shareSrc: candidate.shareSrc,
        mediaSrc: candidate.mediaSrc || candidate.shareSrc,
        name: candidate.name || defaultNameFromUrl(candidate.shareSrc),
        addedAt: Date.now(),
        contentType: candidate.contentType || ""
    };
    folders[folder].unshift(entry);
    await persist();
    toast(tr("Saved to ", "Salvo em ") + folder + ".", "success");
    void cacheMedia(entry);
    if (managerRefresh) managerRefresh();
}

function findEntry(folder, id) {
    return (folders[folder] || []).find(entry => entry.id === id);
}

async function removeMultipleGifsFromFolder(folder, ids) {
    const entries = folders[folder];
    if (!entries || !ids || !ids.size) return 0;
    const removed = entries.filter(entry => ids.has(entry.id));
    if (!removed.length) return 0;
    folders[folder] = entries.filter(entry => !ids.has(entry.id));
    await persist();
    for (const entry of removed) await deleteCacheIfUnused(entry.mediaSrc);
    return removed.length;
}

async function renameGifEntry(folder, id, newName) {
    const entry = findEntry(folder, id);
    const name = String(newName || "").trim().slice(0, 100);
    if (!entry || !name) return false;
    entry.name = name;
    await persist();
    return true;
}

async function moveGifToFolder(fromFolder, toFolder, id) {
    const source = folders[fromFolder];
    if (!source || !folders[toFolder] || fromFolder === toFolder) return false;
    const index = source.findIndex(entry => entry.id === id);
    if (index < 0) return false;
    const entry = source[index];
    if (folders[toFolder].some(item => item.shareSrc === entry.shareSrc)) {
        toast(tr("Already in ", "Já está em ") + toFolder + ".", "default");
        return false;
    }
    source.splice(index, 1);
    folders[toFolder].unshift(entry);
    await persist();
    return true;
}

async function moveMultipleGifs(fromFolder, toFolder, ids) {
    const source = folders[fromFolder];
    const destination = folders[toFolder];
    if (!source || !destination || fromFolder === toFolder) return { moved: 0, skipped: ids ? ids.size : 0 };
    const moving = [];
    let skipped = 0;
    for (const id of ids) {
        const index = source.findIndex(entry => entry.id === id);
        if (index < 0) { skipped++; continue; }
        const entry = source[index];
        if (destination.some(item => item.shareSrc === entry.shareSrc) || moving.some(item => item.shareSrc === entry.shareSrc)) {
            skipped++;
            continue;
        }
        moving.push(entry);
    }
    if (moving.length) {
        const movedIds = new Set(moving.map(entry => entry.id));
        folders[fromFolder] = source.filter(entry => !movedIds.has(entry.id));
        destination.unshift(...moving);
        await persist();
    }
    return { moved: moving.length, skipped };
}

async function reorderGifInFolder(folder, draggedId, targetId) {
    const list = folders[folder];
    if (!list || draggedId === targetId) return;
    const from = list.findIndex(entry => entry.id === draggedId);
    const to = list.findIndex(entry => entry.id === targetId);
    if (from < 0 || to < 0) return;
    const [entry] = list.splice(from, 1);
    list.splice(to, 0, entry);
    await persist();
}

async function reorderFolder(draggedName, targetName) {
    if (draggedName === targetName || !folders[draggedName] || !folders[targetName]) return;
    const names = getFolderNames();
    const from = names.indexOf(draggedName);
    const to = names.indexOf(targetName);
    if (from < 0 || to < 0) return;
    const [name] = names.splice(from, 1);
    names.splice(to, 0, name);
    folderOrder = names;
    await persist();
}

async function moveGifToFront(folder, id) {
    const list = folders[folder];
    const index = list ? list.findIndex(entry => entry.id === id) : -1;
    if (index <= 0) return;
    const [entry] = list.splice(index, 1);
    list.unshift(entry);
    await persist();
}

async function moveGifToBack(folder, id) {
    const list = folders[folder];
    const index = list ? list.findIndex(entry => entry.id === id) : -1;
    if (index < 0 || index === list.length - 1) return;
    const [entry] = list.splice(index, 1);
    list.push(entry);
    await persist();
}

function searchAllFolders(query) {
    const text = String(query || "").trim().toLowerCase();
    if (!text) return [];
    const results = [];
    for (const folder of getFolderNames()) {
        for (const entry of folders[folder] || []) {
            if (entry.name.toLowerCase().includes(text) || entry.shareSrc.toLowerCase().includes(text)) results.push({ folder, entry });
        }
    }
    return results;
}

async function findDuplicateIds(folder) {
    const list = folders[folder] || [];
    const seenUrls = new Set();
    const seenHashes = new Map();
    const visualSignatures = [];
    const duplicates = new Set();
    const cryptoApi = typeof window !== "undefined" ? window.crypto : null;

    async function makeVisualSignature(blob) {
        const Decoder = typeof window !== "undefined" ? window.ImageDecoder : null;
        if (!Decoder || !/^image\/(gif|webp|png|jpeg|avif)/i.test(blob.type || "")) return null;
        let decoder = null;
        try {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            decoder = new Decoder({ data: bytes, type: blob.type || "image/gif" });
            await decoder.tracks.ready;
            const frameCount = Math.max(1, Number(decoder.tracks.selectedTrack && decoder.tracks.selectedTrack.frameCount) || 1);
            const sampleCount = Math.min(5, frameCount);
            const canvas = document.createElement("canvas");
            canvas.width = 9;
            canvas.height = 8;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) return null;
            const frames = [];
            let aspect = 1;
            for (let sample = 0; sample < sampleCount; sample++) {
                const frameIndex = sampleCount === 1 ? 0 : Math.round(sample * (frameCount - 1) / (sampleCount - 1));
                const decoded = await decoder.decode({ frameIndex });
                const frame = decoded.image;
                try {
                    aspect = frame.displayWidth / Math.max(1, frame.displayHeight);
                    context.clearRect(0, 0, 9, 8);
                    context.drawImage(frame, 0, 0, 9, 8);
                    const pixels = context.getImageData(0, 0, 9, 8).data;
                    const luminance = [];
                    for (let y = 0; y < 8; y++) {
                        for (let x = 0; x < 9; x++) {
                            const offset = (y * 9 + x) * 4;
                            const alpha = pixels[offset + 3] / 255;
                            const red = pixels[offset] * alpha + 255 * (1 - alpha);
                            const green = pixels[offset + 1] * alpha + 255 * (1 - alpha);
                            const blue = pixels[offset + 2] * alpha + 255 * (1 - alpha);
                            luminance.push(0.299 * red + 0.587 * green + 0.114 * blue);
                        }
                    }
                    let hash = "";
                    for (let y = 0; y < 8; y++) {
                        for (let x = 0; x < 8; x++) hash += luminance[y * 9 + x] > luminance[y * 9 + x + 1] ? "1" : "0";
                    }
                    frames.push(hash);
                } finally {
                    frame.close();
                }
            }
            return { frames, aspect, animated: frameCount > 1 };
        } catch (error) {
            console.warn("[Vesper GIF Folders] Couldn't fingerprint media for duplicate detection:", error);
            return null;
        } finally {
            try { if (decoder) decoder.close(); } catch {}
        }
    }

    function visualMatches(a, b) {
        if (a.animated !== b.animated || a.frames.length !== b.frames.length) return false;
        if (Math.abs(a.aspect - b.aspect) / Math.max(a.aspect, b.aspect) > 0.06) return false;
        for (let i = 0; i < a.frames.length; i++) {
            let distance = 0;
            for (let bit = 0; bit < 64; bit++) if (a.frames[i][bit] !== b.frames[i][bit]) distance++;
            if (distance > 5) return false;
        }
        return true;
    }

    let checked = 0;
    for (const entry of list) {
        const identities = [entry.shareSrc, entry.mediaSrc].filter(Boolean).map(value => {
            try {
                const url = new URL(value);
                url.hash = "";
                url.hostname = url.hostname.toLowerCase();
                return url.href.toLowerCase();
            } catch {
                return String(value).trim().toLowerCase();
            }
        });
        const duplicateUrl = identities.some(url => seenUrls.has(url));
        identities.forEach(url => seenUrls.add(url));

        let blob = await readCachedBlob(entry.mediaSrc);
        if (!blob && settings.enableCache && !isLocalSrc(entry.mediaSrc)) {
            await cacheMedia(entry);
            blob = await readCachedBlob(entry.mediaSrc);
        }

        let duplicateBytes = false;
        if (blob && blob.size <= MAX_CACHE_BYTES && cryptoApi && cryptoApi.subtle) {
            const digest = await cryptoApi.subtle.digest("SHA-256", await blob.arrayBuffer());
            const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
            duplicateBytes = seenHashes.has(hash);
            if (!duplicateBytes) seenHashes.set(hash, entry.id);
            const signature = await makeVisualSignature(blob);
            if (signature) visualSignatures.push({ id: entry.id, ...signature });
        }
        if (duplicateUrl || duplicateBytes) duplicates.add(entry.id);
        checked++;
        if (checked % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }

    for (let i = 0; i < visualSignatures.length; i++) {
        for (let j = i + 1; j < visualSignatures.length; j++) {
            if (visualMatches(visualSignatures[i], visualSignatures[j])) duplicates.add(visualSignatures[j].id);
        }
        if (i % 12 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    return duplicates;
}

function getImportedMediaMimeType(fileName, bytes) {
    const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
    if (!ext || !bytes || bytes.length < 4) return null;
    const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
    const has = (...values) => values.every((value, index) => bytes[index] === value);
    switch (ext) {
        case "gif": return ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a" ? "image/gif" : null;
        case "webp": return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP" ? "image/webp" : null;
        case "png": return bytes.length >= 8 && has(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? "image/png" : null;
        case "jpg":
        case "jpeg": return has(0xff, 0xd8, 0xff) ? "image/jpeg" : null;
        case "mp4": return bytes.length >= 12 && ascii(4, 4) === "ftyp" ? "video/mp4" : null;
        case "m4v": return bytes.length >= 12 && ascii(4, 4) === "ftyp" ? "video/x-m4v" : null;
        case "mov": return bytes.length >= 12 && ascii(4, 4) === "ftyp" ? "video/quicktime" : null;
        case "webm": return has(0x1a, 0x45, 0xdf, 0xa3) ? "video/webm" : null;
        case "mkv": return has(0x1a, 0x45, 0xdf, 0xa3) ? "video/x-matroska" : null;
        case "avi": return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "AVI " ? "video/x-msvideo" : null;
        default: return null;
    }
}
const MEDIA_EXT_RE = /\.(gif|webp|png|jpe?g|mp4|webm|mov|m4v|avi|mkv)$/i;

async function importMediaFiles(files, folderNameOrResolver) {
    let added = 0;
    let skipped = 0;
    for (const file of Array.from(files || [])) {
        if (!MEDIA_EXT_RE.test(file.name) || !file.size || file.size > MAX_CACHE_BYTES) { skipped++; continue; }
        const requestedFolder = typeof folderNameOrResolver === "function" ? folderNameOrResolver(file) : folderNameOrResolver;
        const folder = cleanFolderName(requestedFolder);
        if (!folder) { skipped++; continue; }
        if (!folders[folder]) folders[folder] = [];
        const duplicateName = folders[folder].some(entry => entry.name.toLowerCase() === file.name.toLowerCase());
        if (duplicateName) { skipped++; continue; }
        const id = makeId();
        const localSrc = LOCAL_SRC_PREFIX + id;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const detectedMimeType = getImportedMediaMimeType(file.name, bytes);
        if (!detectedMimeType) { skipped++; continue; }
        const blob = new Blob([bytes], { type: detectedMimeType });
        const mimeType = detectedMimeType;
        const meta = { cachedAt: Date.now(), size: blob.size, mimeType, src: localSrc, pinned: true, loopsForever: await detectLoopsForever(blob, localSrc) };
        const key = hashUrl(localSrc);
        const storedBlob = await writeCacheEntry(key, meta, blob);
        if (!storedBlob) { skipped++; continue; }
        mediaMetaCache.set(key, meta);
        storeMemoryBlob(key, storedBlob);
        folders[folder].push({
            id, shareSrc: localSrc, mediaSrc: localSrc,
            name: String(file.name).slice(0, 100), addedAt: Date.now(),
            contentType: blob.type || "application/octet-stream"
        });
        added++;
    }
    if (added) await persist();
    cacheStatsSnapshot = await getMediaCacheStats();
    toast(tr("Imported ", "Importado(s) ") + added + tr(" media file(s)", " arquivo(s) de mídia") + (skipped ? tr(" · skipped ", " · ignorado(s) ") + skipped : ""), added ? "success" : "default");
    if (managerRefresh) managerRefresh();
    return added;
}

async function exportFolderToJson(folderName) {
    const name = folderName;
    const entries = folders[name] || [];
    if (!entries.length) return toast(tr("This folder is empty.", "Esta pasta está vazia."), "default");

    const parts = [];
    let embedded = 0;
    let linkOnly = 0;
    parts.push('{"type":"GifFoldersExport","version":2,"exportedAt":' + Date.now() + ',"folders":{' + JSON.stringify(name) + ":[");

    for (let index = 0; index < entries.length; index++) {
        if (index > 0) parts.push(",");
        const entry = entries[index];
        const item = { name: entry.name, shareSrc: entry.shareSrc, mediaSrc: entry.mediaSrc, addedAt: entry.addedAt };
        let blob = await readCachedBlob(entry.mediaSrc);
        if (!blob && !isLocalSrc(entry.mediaSrc) && settings.enableCache) {
            await cacheMedia(entry);
            blob = await readCachedBlob(entry.mediaSrc);
        }
        if (blob && blob.size > 0 && blob.size <= MAX_CACHE_BYTES) {
            item.dataUrl = await blobToDataUrl(blob);
            embedded++;
        } else {
            linkOnly++;
        }
        parts.push(JSON.stringify(item));
        if ((index + 1) % EXPORT_BATCH_SIZE === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }

    parts.push("]}}");
    const date = new Date().toISOString().slice(0, 10);
    const backup = new Blob(parts, { type: "application/json" });
    downloadBlob("Vespers-GIF-Folders-" + name.replace(/[^a-z0-9_-]/gi, "_") + "-" + date + ".giffolders.json", backup);
    toast(tr("Folder export created: ", "Exportação da pasta criada: ") + embedded + "/" + entries.length + tr(" media embedded.", " mídias incorporadas.") + (linkOnly ? " " + linkOnly + tr(" link-only.", " somente com link.") : ""), "success");
}
function sanitizeExportName(name) {
    let cleaned = String(name || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim()
        .replace(/[. ]+$/, "")
        .slice(0, 200);
    if (!cleaned || /^\.+$/.test(cleaned)) return "unnamed";
    if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(cleaned)) cleaned = "_" + cleaned;
    return cleaned;
}

function dedupeExportName(name, used) {
    if (!used.has(name.toLowerCase())) return name;
    const dotIndex = name.lastIndexOf(".");
    const base = dotIndex > 0 ? name.slice(0, dotIndex) : name;
    const extension = dotIndex > 0 ? name.slice(dotIndex) : "";
    let index = 2;
    let candidate = base + " (" + index + ")" + extension;
    while (used.has(candidate.toLowerCase())) {
        index++;
        candidate = base + " (" + index + ")" + extension;
    }
    return candidate;
}
async function exportAllMedia() {
    const folderNames = getFolderNames();
    const entries = folderNames.flatMap(folder => (folders[folder] || []).map(entry => ({ folder, entry })));
    if (!entries.length) return toast(tr("No media saved yet.", "Nenhuma mídia salva ainda."), "default");

    let directory = null;
    if (typeof window.showDirectoryPicker === "function") {
        try { directory = await window.showDirectoryPicker({ mode: "readwrite" }); }
        catch (error) { if (error && error.name === "AbortError") return; }
    }

    const usedFolderNames = new Set();
    const directoryNameFor = {};
    const usedFileNamesPerFolder = new Map();
    for (const folder of folderNames) {
        const safeFolder = dedupeExportName(sanitizeExportName(folder), usedFolderNames);
        directoryNameFor[folder] = safeFolder;
        usedFolderNames.add(safeFolder.toLowerCase());
        usedFileNamesPerFolder.set(folder, new Set());
    }

    let written = 0;
    let skipped = 0;
    let processed = 0;
    for (const { folder, entry } of entries) {
        try {
            let blob = await readCachedBlob(entry.mediaSrc);
            if (!blob && !isLocalSrc(entry.mediaSrc)) {
                await cacheMedia(entry);
                blob = await readCachedBlob(entry.mediaSrc);
            }
            if (!blob) { skipped++; continue; }

            const rawName = entry.name || defaultNameFromUrl(entry.mediaSrc) || "media";
            const safeName = sanitizeExportName(rawName);
            const usedNames = usedFileNamesPerFolder.get(folder);
            const filename = dedupeExportName(safeName, usedNames);
            usedNames.add(filename.toLowerCase());

            if (directory) {
                const folderHandle = await directory.getDirectoryHandle(directoryNameFor[folder], { create: true });
                const fileHandle = await folderHandle.getFileHandle(filename, { create: true });
                const writable = await fileHandle.createWritable();
                try {
                    await writable.write(blob);
                    await writable.close();
                } catch (error) {
                    try { await writable.abort(); } catch { /* the writer may already be closed */ }
                    throw error;
                }
            } else {
                downloadBlob(directoryNameFor[folder] + "-" + filename, blob);
                await new Promise(resolve => setTimeout(resolve, 80));
            }
            written++;
        } catch (error) {
            skipped++;
            console.warn("[Vesper GIF Folders] Media export failed:", entry.name, error);
        } finally {
            if (++processed % EXPORT_BATCH_SIZE === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
    }
    toast(tr("Exported ", "Exportadas ") + written + tr(" media file(s)", " mídias") + (skipped ? " · " + skipped + tr(" skipped", " ignoradas") : ""), written ? "success" : "warning");
}
async function importDiscordFavoriteGifs(folderName) {
    if (!folderName) return toast(tr("Create a folder before importing Discord favorites.", "Crie uma pasta antes de importar favoritos do Discord."), "critical");

    let favorites;
    let current = null;
    try {
        // Keep the lazy module at plugin scope, matching Vencord/Equicord.
        // Calling the method with the store as its receiver preserves store context.
        const getCurrentValue = UserSettingsProtoStore && UserSettingsProtoStore.getCurrentValue;
        current = typeof getCurrentValue === "function"
            ? getCurrentValue.call(UserSettingsProtoStore)
            : null;
        favorites = current && current.favoriteGifs && current.favoriteGifs.gifs;

        console.info("[Vesper GIF Folders] Discord favorites lookup:", {
            storeMethodFound: typeof getCurrentValue === "function",
            currentLoaded: !!current,
            favoriteGifsPresent: !!(current && current.favoriteGifs),
            gifsPresent: !!favorites,
            favoriteCount: favorites && typeof favorites === "object" ? Object.keys(favorites).length : null
        });
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read Discord favorites:", error);
    }

    if (!favorites || typeof favorites !== "object" || Array.isArray(favorites)) {
        return toast(tr(
            "Discord favorites are not available in this session yet. Open the Discord GIF picker, wait for Favorites to load, then try again.",
            "Os favoritos do Discord ainda não estão disponíveis nesta sessão. Abra o seletor de GIFs do Discord, aguarde os Favoritos carregarem e tente novamente."
        ), "warning");
    }

    let imported = 0;
    let skippedDuplicates = 0;
    let skippedUnsupported = 0;
    const ordered = Object.entries(favorites).sort((a, b) => (Number(b[1]?.order) || 0) - (Number(a[1]?.order) || 0));
    if (!folders[folderName]) folders[folderName] = [];

    for (const [shareSrc, favorite] of ordered) {
        const mediaSrc = favorite && favorite.src;
        if (typeof shareSrc !== "string" || !(shareSrc.toLowerCase().startsWith("http://") || shareSrc.toLowerCase().startsWith("https://"))
            || typeof mediaSrc !== "string" || !(mediaSrc.toLowerCase().startsWith("http://") || mediaSrc.toLowerCase().startsWith("https://"))) {
            skippedUnsupported++;
            continue;
        }

        if (folders[folderName].some(entry => entry.shareSrc === shareSrc || entry.mediaSrc === mediaSrc)) {
            skippedDuplicates++;
            continue;
        }

        const entry = { id: makeId(), shareSrc, mediaSrc, name: defaultNameFromUrl(shareSrc), addedAt: Date.now(), contentType: "image/*" };
        folders[folderName].push(entry);
        imported++;
        void cacheMedia(entry);
    }

    if (imported) await persist();

    const skipped = skippedDuplicates + skippedUnsupported;
    const detail = skipped
        ? " · " + skipped + tr(" skipped (", " ignorados (") +
            skippedDuplicates + tr(" duplicates, ", " duplicados, ") +
            skippedUnsupported + tr(" unsupported entries)", " registros incompatíveis)")
        : "";

    toast(imported
        ? tr("Imported ", "Importados ") + imported + tr(" Discord favorite(s)", " favorito(s) do Discord") + detail
        : ordered.length === 0
            ? tr("Discord returned no favorite GIFs.", "O Discord não retornou GIFs favoritos.")
            : tr("No importable Discord favorites found", "Nenhum favorito do Discord pôde ser importado") + detail,
    imported ? "success" : "warning");

    if (managerRefresh) managerRefresh();
}
function foldersContaining(shareSrc) {
    return getFolderNames().filter(name => (folders[name] || []).some(entry => entry.shareSrc === shareSrc));
}

function FolderNameModal({ modalProps, title, subtitle, initialValue, placeholder, submitLabel, onSubmit }) {
    const React = getReact();
    const [value, setValue] = React.useState(initialValue || "");
    const [error, setError] = React.useState("");
    const [busy, setBusy] = React.useState(false);

    async function submit() {
        if (busy) return;
        const name = cleanFolderName(value);
        if (!name) {
            setError(tr("Enter a folder name.", "Digite um nome para a pasta."));
            return;
        }

        setBusy(true);
        setError("");
        try {
            const result = await onSubmit(name);
            if (result !== false) modalProps.onClose();
        } catch (cause) {
            setError(cause && cause.message
                ? cause.message
                : tr("The folder could not be saved. Please try again.", "Não foi possível salvar a pasta. Tente novamente."));
        } finally {
            setBusy(false);
        }
    }

    return h(Util.ModalRoot, Object.assign({}, modalProps, { size: "small" }),
        h(Util.ModalHeader, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" } },
                h("strong", null, title),
                h(Util.ModalCloseButton, { onClick: modalProps.onClose })
            )
        ),
        h(Util.ModalContent, { style: { color: TEXT_COLOR, padding: 12, display: "flex", flexDirection: "column", gap: 12 } },
            subtitle ? h("div", { style: { fontSize: 12, opacity: 0.75 } }, subtitle) : null,
            h("input", {
                type: "text",
                value,
                placeholder: placeholder || tr("e.g. Reaction GIFs", "ex.: GIFs de reação"),
                maxLength: 48,
                autoFocus: true,
                disabled: busy,
                onChange: event => { setValue(event.target.value); if (error) setError(""); },
                onKeyDown: event => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        void submit();
                    }
                },
                style: inputStyle({ width: "100%", boxSizing: "border-box" })
            }),
            error ? h("div", { role: "alert", style: { color: "var(--status-danger)", fontSize: 12 } }, error) : null,
            h("div", { style: { display: "flex", justifyContent: "flex-end", gap: 8 } },
                h("button", { style: buttonStyle(), disabled: busy, onClick: modalProps.onClose }, tr("Cancel", "Cancelar")),
                h("button", {
                    style: buttonStyle({ background: "var(--brand-500)", color: "white" }),
                    disabled: busy || !String(value).trim(),
                    onClick: () => void submit()
                }, busy ? tr("Saving…", "Salvando…") : (submitLabel || tr("Create", "Criar")))
            )
        )
    );
}

function openFolderNameModal(options) {
    try {
        Util.openModal(props => h(FolderNameModal, Object.assign({ modalProps: props }, options)));
    } catch (error) {
        console.error("[Vesper GIF Folders] Couldn't open folder name modal:", error);
        toast(tr("Couldn't open the folder dialog. Check the console.", "Não foi possível abrir a janela da pasta. Consulte o console."), "critical");
    }
}
function createFolderAndSaveMedia(candidate) {
    openFolderNameModal({
        title: tr("New folder", "Nova pasta"),
        subtitle: tr("Create a folder and save this media into it.", "Crie uma pasta e salve esta mídia nela."),
        onSubmit: async name => {
            if (folders[name]) throw new Error(tr("A folder with that name already exists.", "Já existe uma pasta com esse nome."));
            const previousOrder = folderOrder.slice();
            folders[name] = [];
            folderOrder = getFolderNames();
            try {
                await persist();
                await saveMediaToFolder(name, candidate);
            } catch (error) {
                delete folders[name];
                folderOrder = previousOrder;
                throw error;
            }
        }
    });
}

async function deleteSavedMediaFromFolder(folder, shareSrc) {
    const ids = new Set((folders[folder] || []).filter(entry => entry.shareSrc === shareSrc).map(entry => entry.id));
    if (!ids.size) return;
    const removed = await removeMultipleGifsFromFolder(folder, ids);
    if (removed) toast(tr("Removed from ", "Removido de ") + folder + ".", "success");
    if (managerRefresh) managerRefresh();
}

function addContextMenuItems(children, props) {
    if (!ready || !Array.isArray(children) || !Menu || !Menu.MenuItem) return;
    const candidates = candidatesFromProps(props);
    if (!candidates.length) return;

    const candidateMenus = candidates.length === 1
        ? getFolderNames().map(folder => h(Menu.MenuItem, {
            key: folder,
            id: "vesper-save-" + folder.replace(/[^a-z0-9]/gi, "-"),
            label: foldersContaining(candidates[0].shareSrc).includes(folder) ? "✓ " + folder : folder,
            action: () => void saveMediaToFolder(folder, candidates[0])
        }))
        : candidates.map((candidate, index) => h(Menu.MenuItem, {
            key: index,
            id: "vesper-candidate-" + index,
            label: candidate.name || ("Media " + (index + 1))
        }, getFolderNames().map(folder => h(Menu.MenuItem, {
            key: folder,
            id: "vesper-candidate-" + index + "-" + folder.replace(/[^a-z0-9]/gi, "-"),
            label: foldersContaining(candidate.shareSrc).includes(folder) ? "✓ " + folder : folder,
            action: () => void saveMediaToFolder(folder, candidate)
        }))));

    for (let index = 0; index < candidates.length; index++) {
        const candidate = candidates[index];
        const savedIn = foldersContaining(candidate.shareSrc);
        children.push(h(Menu.MenuItem, {
            key: "vesper-gif-folders-save-" + index,
            id: "vesper-gif-folders-save-" + index,
            label: candidates.length === 1 ? "Save GIF to" : candidate.name || ("Save media " + (index + 1)),
            icon: undefined
        }, ...(candidates.length === 1 ? candidateMenus : candidateMenus[index].props.children || []),
            h(Menu.MenuSeparator, null),
            h(Menu.MenuItem, {
                id: "vesper-gif-folders-new",
                label: tr("New Folder…", "Nova pasta…"),
                action: () => void createFolderAndSaveMedia(candidate)
            })
        ));
        if (savedIn.length === 1) {
            children.push(h(Menu.MenuItem, {
                id: "vesper-gif-folders-delete-" + index,
                label: tr("Delete this GIF from ", "Excluir este GIF de ") + savedIn[0],
                color: "danger",
                action: () => {
                    if (window.confirm(tr("Remove this GIF from ", "Remover este GIF de ") + savedIn[0] + "?")) {
                        void deleteSavedMediaFromFolder(savedIn[0], candidate.shareSrc);
                    }
                }
            }));
        } else if (savedIn.length > 1) {
            children.push(h(Menu.MenuItem, {
                id: "vesper-gif-folders-delete-" + index,
                label: tr("Delete this GIF from…", "Excluir este GIF de…"),
                color: "danger"
            }, ...savedIn.map(folder => h(Menu.MenuItem, {
                key: folder,
                id: "vesper-gif-folders-delete-" + index + "-" + folder.replace(/[^a-z0-9]/gi, "-"),
                label: folder,
                color: "danger",
                action: () => {
                    if (window.confirm(tr("Remove this GIF from ", "Remover este GIF de ") + folder + "?")) {
                        void deleteSavedMediaFromFolder(folder, candidate.shareSrc);
                    }
                }
            }))));
        }
    }
}

function buttonStyle(extra) {
    const style = {
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: "8px 11px",
        background: "var(--background-secondary)",
        color: TEXT_COLOR,
        cursor: "pointer",
        fontSize: 12,
        fontWeight: 600
    };
    // Do not let undefined conditional overrides erase the default button theme.
    if (extra) {
        for (const [key, value] of Object.entries(extra)) {
            if (value !== undefined) style[key] = value;
        }
    }
    return style;
}

function inputStyle(extra) {
    return Object.assign({
        minWidth: 0,
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: "9px 11px",
        background: "var(--background-secondary)",
        color: TEXT_COLOR,
        fontSize: 13
    }, extra || {});
}

function uploadFilename(entry, blob) {
    let filename = "";
    try { filename = decodeURIComponent(new URL(entry.mediaSrc).pathname.split("/").pop() || ""); }
    catch {}
    const extensions = {
        "image/gif": "gif", "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg",
        "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov"
    };
    const extension = extensions[(blob.type || "").toLowerCase()];
    if (extension) filename = "vesper-media." + extension;
    else if (!/\.(gif|webp|png|jpe?g|mp4|webm|mov)$/i.test(filename)) filename = "vesper-media.bin";
    return filename.replace(/[^a-z0-9._-]/gi, "_").slice(0, 120) || "vesper-media.bin";
}

function isAnimatedSafeUpload(entry, blob, sourceUrl) {
    if (isLocalSrc(entry.shareSrc)) return true;
    if ((blob.type || "").toLowerCase() !== "image/webp") return true;
    try {
        const source = new URL(sourceUrl || entry.mediaSrc);
        const original = new URL(entry.shareSrc);
        const preview = new URL(entry.mediaSrc);
        const originalIsWebp = /\.webp$/i.test(original.pathname);
        const sourceIsAnimated = source.searchParams.get("animated") === "true";
        const previewIsAnimated = preview.searchParams.get("animated") === "true";
        const sourceIsOriginal = source.origin === original.origin && source.pathname === original.pathname;
        return originalIsWebp || sourceIsAnimated || (!sourceIsOriginal && previewIsAnimated);
    } catch {
        return false;
    }
}

async function sendAsFreshAttachment(channelId, entry, replyReference = null, allowedMentions = null) {
    try {
        const local = isLocalSrc(entry.shareSrc);
        const hash = hashUrl(entry.mediaSrc);
        // A visible tile usually already has its Blob in the hot LRU. Check that
        // synchronously before touching IndexedDB or starting any network request.
        let blob = peekMemoryBlob(hash);
        if (!blob) blob = await readCachedBlob(entry.mediaSrc);

        if (blob && !isAnimatedSafeUpload(entry, blob, entry.mediaSrc)) blob = null;

        if (!blob) {
            // A cache miss must never hold the click hostage while a large GIF is
            // downloaded. Warm the cache in the background for the next click;
            // the current send falls back to the original URL immediately.
            if (!local && isDiscordAttachmentUrl(entry.shareSrc) && settings.enableCache) {
                void cacheMedia(entry, true).catch(error => {
                    console.warn("[Vesper GIF Folders] Background cache warm-up after send miss failed:", error);
                });
            }
            return false;
        }

        if (!blob.size || blob.size > MAX_CACHE_BYTES) return false;
        const filename = uploadFilename(entry, blob);
        const payload = { content: "", attachments: [{ id: "0", filename }] };
        if (replyReference) {
            payload.message_reference = replyReference;
            payload.allowed_mentions = allowedMentions || { parse: ["users", "roles", "everyone"], replied_user: false };
        }
        const formData = new FormData();
        formData.append("payload_json", JSON.stringify(payload));
        formData.append("files[0]", blob, filename);
        await RestAPI.post({ url: "/channels/" + channelId + "/messages", body: formData });
        return true;
    } catch (error) {
        console.warn("[Vesper GIF Folders] Cached attachment upload failed; falling back to its link:", error);
        return false;
    }
}
async function sendEntry(entry, clickEvent, onClose) {
    const channel = Util.getCurrentChannel();
    if (!channel || !channel.id) {
        toast(tr("Couldn't find the current channel.", "Não foi possível encontrar o canal atual."), "critical");
        return;
    }

    const keepManagerOpen = isInstantSendClick(clickEvent);
    let pendingReply = null;
    try {
        pendingReply = PendingReplyModule?.getPendingReply?.(channel.id) || null;
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read pending reply state; sending normally:", error);
    }

    const replyReference = pendingReply && pendingReply.message && pendingReply.message.id ? {
        message_id: pendingReply.message.id,
        channel_id: pendingReply.message.channel_id || channel.id
    } : null;
    const replyGuildId = pendingReply && pendingReply.message && pendingReply.message.guild_id || channel.guild_id;
    if (replyReference && replyGuildId) replyReference.guild_id = replyGuildId;
    const allowedMentions = { parse: ["users", "roles", "everyone"], replied_user: !!(pendingReply && pendingReply.shouldMention) };

    function clearPendingReply() {
        if (!replyReference || !FluxDispatcher || typeof FluxDispatcher.dispatch !== "function") return;
        try {
            FluxDispatcher.dispatch({ type: "DELETE_PENDING_REPLY", channelId: channel.id });
        } catch (error) {
            console.warn("[Vesper GIF Folders] Couldn't clear pending reply state:", error);
        }
    }

    async function sendAsLink() {
        if (replyReference) {
            await RestAPI.post({
                url: "/channels/" + channel.id + "/messages",
                body: {
                    content: entry.shareSrc,
                    message_reference: replyReference,
                    allowed_mentions: allowedMentions
                }
            });
        } else {
            await Util.sendMessage(channel.id, { content: entry.shareSrc });
        }
    }

    // Start network work immediately, but don't await it in the click handler.
    // For remote Discord attachments, a hot cached Blob is uploaded directly.
    // A cache miss sends the original link now and warms the cache for later.
    // Local-only media has no usable public URL, so it still requires its Blob.
    const sendTask = (async () => {
        const local = isLocalSrc(entry.shareSrc);
        const discordAttachment = isDiscordAttachmentUrl(entry.shareSrc);
        let uploaded = false;

        if (local || discordAttachment) {
            uploaded = await sendAsFreshAttachment(channel.id, entry, replyReference, allowedMentions);
        }

        if (!uploaded) {
            if (local) throw new Error("The local media file is missing from the cache.");
            await sendAsLink();
        }

        if (uploaded || replyReference) clearPendingReply();
    })();

    if (!keepManagerOpen && typeof onClose === "function") onClose();

    void sendTask.catch(error => {
        console.error("[Vesper GIF Folders] Couldn't send media:", error);
        toast(tr("Couldn't send media to chat. Check the Kittycord console.", "Não foi possível enviar a mídia. Consulte o console do Kittycord."), "critical");
    });
}
function isInstantSendClick(event) {
    if (!event) return false;
    switch (settings.instantSendModifier) {
        case "shift": return !!event.shiftKey;
        case "alt": return !!event.altKey;
        case "ctrl":
        default:
            return typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || "") ? !!event.metaKey : !!event.ctrlKey;
    }
}

function openMediaContextMenu(event, entry, folder) {
    event.preventDefault();
    event.stopPropagation();
    if (!ContextMenuApi || !Menu || !Menu.MenuItem) return;
    const otherFolders = getFolderNames().filter(name => name !== folder);
    const alreadyIn = otherFolders.filter(name => (folders[name] || []).some(item => item.shareSrc === entry.shareSrc));
    ContextMenuApi.openContextMenu(event, () => h(Menu.Menu, {
        navId: "vesper-gif-folders-tile-menu",
        onClose: () => ContextMenuApi.closeContextMenu(),
        "aria-label": tr("Saved media actions", "Ações da mídia salva")
    },
        !isLocalSrc(entry.shareSrc) ? h(Menu.MenuItem, {
            id: "vesper-gif-folders-insert",
            label: tr("Insert into Chat Box", "Inserir na caixa de mensagem"),
            action: () => {
                Util.insertTextIntoChatInputBox(entry.shareSrc + " ");
                toast(tr("Link inserted into chat box.", "Link inserido na caixa de mensagem."), "success");
            }
        }) : null,
        !isLocalSrc(entry.shareSrc) ? h(Menu.MenuItem, {
            id: "vesper-gif-folders-copy",
            label: tr("Copy Link", "Copiar link"),
            action: () => {
                navigator.clipboard?.writeText(entry.shareSrc);
                toast(tr("Link copied.", "Link copiado."), "success");
            }
        }) : null,
        h(Menu.MenuItem, { id: "vesper-gif-folders-rename", label: tr("Rename", "Renomear"), action: () => {
            const name = window.prompt(tr("Rename saved media", "Renomear mídia salva"), entry.name);
            if (name && name.trim()) void renameGifEntry(folder, entry.id, name).then(() => managerRefresh && managerRefresh());
        } }),
        h(Menu.MenuItem, { id: "vesper-gif-folders-compress", label: tr("Make Smaller Copy…", "Criar cópia menor…"), action: () => openCompressModal(folder, entry) }),
        h(Menu.MenuItem, { id: "vesper-gif-folders-move", label: tr("Move to Folder", "Mover para pasta") },
            otherFolders.length
                ? otherFolders.map(name => h(Menu.MenuItem, {
                    key: name,
                    id: "vesper-gif-folders-move-" + name,
                    label: alreadyIn.includes(name) ? "✓ " + name : name,
                    action: () => void moveGifToFolder(folder, name, entry.id).then(() => managerRefresh && managerRefresh())
                }))
                : h(Menu.MenuItem, { id: "vesper-gif-folders-no-destination", label: tr("No other folders", "Nenhuma outra pasta"), disabled: true })
        ),
        h(Menu.MenuItem, { id: "vesper-gif-folders-first", label: tr("Move to First", "Mover para o início"), action: () => void moveGifToFront(folder, entry.id).then(() => managerRefresh && managerRefresh()) }),
        h(Menu.MenuItem, { id: "vesper-gif-folders-last", label: tr("Move to Last", "Mover para o fim"), action: () => void moveGifToBack(folder, entry.id).then(() => managerRefresh && managerRefresh()) }),
        h(Menu.MenuItem, { id: "vesper-gif-folders-remove", label: tr("Remove from Folder", "Remover da pasta"), color: "danger", action: () => {
            if (!window.confirm(tr("Remove this media from the folder?", "Remover esta mídia da pasta?"))) return;
            void removeMultipleGifsFromFolder(folder, new Set([entry.id])).then(() => managerRefresh && managerRefresh());
        } })
    ));
}

const logger = {
    info: (...args) => console.info("[Vesper GIF Folders]", ...args),
    warn: (...args) => console.warn("[Vesper GIF Folders]", ...args),
    error: (...args) => console.error("[Vesper GIF Folders]", ...args)
};

function formatMB(bytes) {
    const mb = Number(bytes || 0) / (1024 * 1024);
    return mb >= 10 ? mb.toFixed(0) + " MB" : mb >= 0.1 ? mb.toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}
"use strict";
function getGifLoopCount(buffer) {
    try {
        const bytes = new Uint8Array(buffer);
        if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46)
            return null; // "GIF"
        let i = 6;
        const packed = bytes[i + 4];
        const gctFlag = (packed & 0x80) !== 0;
        const gctSize = gctFlag ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
        i += 7 + gctSize;
        const scanLimit = Math.min(bytes.length, i + 2000);
        while (i < scanLimit) {
            if (bytes[i] !== 0x21)
                break; // hit an image frame (or the end) - no loop extension appears after this
            const label = bytes[i + 1];
            if (label === 0xFF) {
                const size = bytes[i + 2];
                if (size === 11) {
                    let id = "";
                    for (let k = 0; k < 11; k++)
                        id += String.fromCharCode(bytes[i + 3 + k]);
                    if (id === "NETSCAPE2.0") {
                        const sub = i + 3 + 11;
                        if (bytes[sub] === 3 && bytes[sub + 1] === 1) {
                            return bytes[sub + 2] | (bytes[sub + 3] << 8);
                        }
                    }
                }
                i += 3 + size;
                while (i < bytes.length && bytes[i] !== 0)
                    i += 1 + bytes[i];
                i += 1;
            }
            else if (label === 0xF9) {
                const size = bytes[i + 2];
                i += 3 + size + 1;
            }
            else {
                i += 2;
                while (i < bytes.length && bytes[i] !== 0)
                    i += 1 + bytes[i];
                i += 1;
            }
        }
        return null;
    }
    catch {
        return null;
    }
}
// Same idea as getGifLoopCount above, but for animated WebP's RIFF/ANIM container
// instead of GIF89a's NETSCAPE2.0 extension - Discord's CDN transcodes a lot of GIFs
// to animated WebP, and those inherit the exact same "stops after N loops, freezes
// on the last frame" behavior via the ANIM chunk's own loop-count field. Per the
// WebP spec ANIM must appear before any actual frame (ANMF) data, so this never
// needs to touch pixel data - just the leading chunk headers.
// Returns null when there's no ANIM chunk at all (a static WebP, or something
// malformed) - deliberately distinct from 0, which means "animated, loops forever".
function getWebpLoopCount(buffer) {
    try {
        const bytes = new Uint8Array(buffer);
        if (bytes.length < 12)
            return null;
        const tag4 = o => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
        if (tag4(0) !== "RIFF" || tag4(8) !== "WEBP")
            return null;
        let i = 12;
        // ANIM always comes before any actual frame data, but it can still be preceded
        // by sizeable metadata chunks (e.g. an embedded ICC color profile can be several
        // KB), so scan generously rather than assuming ANIM lands in the first 4KB.
        const scanLimit = Math.min(bytes.length, 262144);
        while (i + 8 <= scanLimit) {
            const tag = tag4(i);
            const size = (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
            const dataStart = i + 8;
            if (tag === "ANIM") {
                if (dataStart + 6 > bytes.length)
                    return null;
                // 4 bytes background color, then a 2-byte loop count (LE); 0 = forever.
                return bytes[dataStart + 4] | (bytes[dataStart + 5] << 8);
            }
            i = dataStart + size + (size % 2); // chunks are padded to an even length
        }
        return null;
    }
    catch {
        return null;
    }
}
/**
 * native.ts's exports are only reachable from here via Vencord's own IPC bridge, at
 * VencordNative.pluginHelpers.GifFolders - a dynamic, per-plugin key Vencord's
 * ambient types have no way to know about in advance, hence the one remaining `any`
 * in getNativeApi() below. The bridge also strips the (event) parameter every
 * native.ts export takes, since that's supplied by the bridge itself, never by
 * callers here - this interface reflects the shape actually callable from this
 * side, not native.ts's own function signatures. Every field is optional since the
 * whole object is undefined outright in the web/browser build (no main process for
 * native.ts to run in at all), and callers already check for that.
 */
class ByteWriter {
    chunks = [];
    buf = new Uint8Array(1 << 16);
    pos = 0;
    written = 0;
    byte(b) {
        if (this.pos === this.buf.length)
            this.flush();
        this.buf[this.pos++] = b;
    }
    word(w) {
        this.byte(w & 255);
        this.byte((w >> 8) & 255);
    }
    bytes(arr) {
        for (let i = 0; i < arr.length; i++)
            this.byte(arr[i]);
    }
    get size() {
        return this.written + this.pos;
    }
    flush() {
        if (this.pos === 0)
            return;
        this.chunks.push(this.buf.slice(0, this.pos));
        this.written += this.pos;
        this.pos = 0;
    }
    toBlob(type) {
        this.flush();
        return new Blob(this.chunks, { type });
    }
}
// LZW dictionary: (prefix code * 256 + next index) -> code. Stamped with a generation
// number so resetting it (every 4096 codes) doesn't mean clearing a million entries.
const lzwStamp = new Int32Array(4096 * 256);
const lzwCode = new Int16Array(4096 * 256);
let lzwGeneration = 0;
/** Palette index 255 is always the transparent one (also used to skip unchanged pixels) */
const TRANSPARENT_INDEX = 255;
/**
 * Writes palette indices as a GIF image data block (LZW, 8-bit minimum code size).
 * With `lossy`, `pixels` is updated in place to the values actually written.
 */
function writeLzw(w, pixels, lossy) {
    const minCodeSize = 8;
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let next = endCode + 1;
    const block = new Uint8Array(255);
    let blockLen = 0;
    let acc = 0;
    let accBits = 0;
    const pushByte = b => {
        block[blockLen++] = b;
        if (blockLen === 255) {
            w.byte(255);
            w.bytes(block);
            blockLen = 0;
        }
    };
    const emit = code => {
        acc |= code << accBits;
        accBits += codeSize;
        while (accBits >= 8) {
            pushByte(acc & 255);
            acc >>>= 8;
            accBits -= 8;
        }
    };
    const reset = () => {
        if (++lzwGeneration === 0x7fffffff) {
            lzwStamp.fill(0);
            lzwGeneration = 1;
        }
        codeSize = minCodeSize + 1;
        next = endCode + 1;
    };
    // Lossy swaps: only looked at when the plain next pixel would end the string
    const rgba = lossy?.rgba, shown = lossy?.shown ?? null, palette = lossy?.palette;
    const limit = lossy?.limit ?? 0, neighbors = lossy?.neighbors ?? null;
    const rectWidth = lossy?.rectWidth ?? 1, frameWidth = lossy?.frameWidth ?? 0;
    const x0 = lossy?.x0 ?? 0, y0 = lossy?.y0 ?? 0;
    const T = TRANSPARENT_INDEX;
    const substitute = (i, k, base) => {
        const fi = (y0 + ((i / rectWidth) | 0)) * frameWidth + x0 + (i % rectWidth);
        const s = shown ? shown[fi] : T;
        const p = fi * 4;
        const opaque = rgba[p + 3] >= 128;
        const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
        if (k === T) {
            // "Keep" shows s - drawing s itself looks exactly the same
            if (s === T)
                return -1;
            if (lzwStamp[base + s] === lzwGeneration)
                return s;
            if (limit > 0 && neighbors && opaque) {
                for (const a of neighbors[s]) {
                    if (lzwStamp[base + a] !== lzwGeneration)
                        continue;
                    const dr = r - palette[a * 3], dg = g - palette[a * 3 + 1], db = b - palette[a * 3 + 2];
                    if (dr * dr * 2 + dg * dg * 4 + db * db * 3 <= limit)
                        return a;
                }
            }
            return -1;
        }
        if (!opaque)
            return -1;
        if (s !== T && lzwStamp[base + T] === lzwGeneration) {
            if (s === k)
                return T;
            if (limit > 0) {
                const dr = r - palette[s * 3], dg = g - palette[s * 3 + 1], db = b - palette[s * 3 + 2];
                if (dr * dr * 2 + dg * dg * 4 + db * db * 3 <= limit)
                    return T;
            }
        }
        if (limit > 0 && neighbors) {
            for (const a of neighbors[k]) {
                if (lzwStamp[base + a] !== lzwGeneration)
                    continue;
                const dr = r - palette[a * 3], dg = g - palette[a * 3 + 1], db = b - palette[a * 3 + 2];
                if (dr * dr * 2 + dg * dg * 4 + db * db * 3 <= limit)
                    return a;
            }
        }
        return -1;
    };
    w.byte(minCodeSize);
    reset();
    emit(clearCode);
    let prefix = pixels[0];
    for (let i = 1; i < pixels.length; i++) {
        const k = pixels[i];
        const base = prefix * 256;
        const slot = base + k;
        if (lzwStamp[slot] === lzwGeneration) {
            prefix = lzwCode[slot];
            continue;
        }
        if (lossy) {
            const alt = substitute(i, k, base);
            if (alt >= 0) {
                pixels[i] = alt;
                prefix = lzwCode[base + alt];
                continue;
            }
        }
        emit(prefix);
        if (next < 4096) {
            lzwStamp[slot] = lzwGeneration;
            lzwCode[slot] = next++;
            // The decoder adds its matching entry one code later - this keeps the
            // code width switching at exactly the same point on both sides
            if (next > (1 << codeSize) && codeSize < 12)
                codeSize++;
        }
        else {
            emit(clearCode);
            reset();
        }
        prefix = k;
    }
    emit(prefix);
    if (next === (1 << codeSize) && codeSize < 12)
        codeSize++;
    emit(endCode);
    while (accBits > 0) {
        pushByte(acc & 255);
        acc >>>= 8;
        accBits -= 8;
    }
    if (blockLen > 0) {
        w.byte(blockLen);
        w.bytes(block.subarray(0, blockLen));
    }
    w.byte(0);
}
/** For each palette color, the other colors within `radius` (weighted distance), nearest first */
function paletteNeighbors(palette, radius) {
    const n = palette.length / 3;
    const lists = [];
    for (let c = 0; c < n; c++) {
        const near = [];
        for (let a = 0; a < n; a++) {
            if (a === c)
                continue;
            const dr = palette[c * 3] - palette[a * 3], dg = palette[c * 3 + 1] - palette[a * 3 + 1], db = palette[c * 3 + 2] - palette[a * 3 + 2];
            const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
            if (d <= radius)
                near.push([d, a]);
        }
        near.sort((x, y) => x[0] - y[0]);
        lists.push(Uint8Array.from(near.slice(0, 24).map(x => x[1])));
    }
    while (lists.length < 256)
        lists.push(new Uint8Array(0));
    return lists;
}
/**
 * Median-cut palette from a 15-bit color histogram. Each palette color is the average
 * of the real pixel colors that fell into its box, so flat colors come out exact.
 */
function buildPalette(counts, sums, maxColors) {
    const colors = [];
    for (let c = 0; c < 32768; c++)
        if (counts[c] > 0)
            colors.push(c);
    const channel = (c, ch) => (c >> (10 - ch * 5)) & 31;
    let boxes = colors.length > 0 ? [colors] : [];
    while (boxes.length < maxColors) {
        let bestIndex = -1, bestScore = 0, bestChannel = 0;
        boxes.forEach((box, index) => {
            if (box.length < 2)
                return;
            let total = 0;
            const lo = [31, 31, 31], hi = [0, 0, 0];
            for (const c of box) {
                total += counts[c];
                for (let ch = 0; ch < 3; ch++) {
                    const v = channel(c, ch);
                    if (v < lo[ch])
                        lo[ch] = v;
                    if (v > hi[ch])
                        hi[ch] = v;
                }
            }
            const ranges = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
            const ch = ranges.indexOf(Math.max(...ranges));
            const score = ranges[ch] * Math.sqrt(total);
            if (score > bestScore) {
                bestScore = score;
                bestIndex = index;
                bestChannel = ch;
            }
        });
        if (bestIndex < 0)
            break;
        const box = boxes[bestIndex].sort((x, y) => channel(x, bestChannel) - channel(y, bestChannel));
        let half = 0, running = 0;
        for (const c of box)
            half += counts[c];
        half /= 2;
        let cut = 1;
        for (let i = 0; i < box.length - 1; i++) {
            running += counts[box[i]];
            if (running >= half) {
                cut = i + 1;
                break;
            }
        }
        boxes = [...boxes.slice(0, bestIndex), box.slice(0, cut), box.slice(cut), ...boxes.slice(bestIndex + 1)];
    }
    const palette = new Uint8Array(boxes.length * 3);
    boxes.forEach((box, i) => {
        let n = 0, r = 0, g = 0, b = 0;
        for (const c of box) {
            n += counts[c];
            r += sums[c * 3];
            g += sums[c * 3 + 1];
            b += sums[c * 3 + 2];
        }
        palette[i * 3] = Math.round(r / n);
        palette[i * 3 + 1] = Math.round(g / n);
        palette[i * 3 + 2] = Math.round(b / n);
    });
    return palette;
}
/** Reads frame `index` scaled to w×h as RGBA pixels, plus its duration in microseconds */
async function readScaledFrame(decoder, index, ctx, w, h) {
    const { image } = await decoder.decode({ frameIndex: index });
    try {
        const bitmap = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return { rgba: ctx.getImageData(0, 0, w, h).data, duration: image.duration };
    }
    finally {
        image.close();
    }
}
const yieldToDiscord = () => new Promise(resolve => setTimeout(resolve, 0));
/**
 * Encodes an animated (or single-frame) image as a GIF at w×h, keeping every
 * `frameStep`-th frame (skipped frames' time is added to the kept one).
 * loopCount: 0 = forever, n = that many times, null = play once (as in the original).
 * `size` is the file's size - or, when it stopped early, a rough guess of what it would have been.
 */
async function encodeGif(decoder, frameCount, w, h, frameStep, loopCount, onFrame, options = {}) {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const kept = [];
    for (let i = 0; i < frameCount; i += frameStep)
        kept.push(i);
    // Pass 1: palette from a sample of frames, and whether anything is see-through
    const counts = new Float64Array(32768);
    const sums = new Float64Array(32768 * 3);
    let transparentPixels = 0, sampledPixels = 0;
    const sampleCount = Math.min(options.paletteFrames ?? 16, kept.length);
    for (let s = 0; s < sampleCount; s++) {
        const { rgba } = await readScaledFrame(decoder, kept[Math.floor(s * kept.length / sampleCount)], ctx, w, h);
        for (let p = 0; p < rgba.length; p += 4) {
            sampledPixels++;
            if (rgba[p + 3] < 128) {
                transparentPixels++;
                continue;
            }
            const c = ((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3);
            counts[c]++;
            sums[c * 3] += rgba[p];
            sums[c * 3 + 1] += rgba[p + 1];
            sums[c * 3 + 2] += rgba[p + 2];
        }
        await yieldToDiscord();
    }
    const palette = buildPalette(counts, sums, 255);
    const transparent = TRANSPARENT_INDEX;
    const hasAlpha = transparentPixels > sampledPixels * 0.001;
    const fine = !!options.fineColors;
    const lut = new Int16Array(fine ? 1 << 18 : 32768).fill(-1);
    const nearest = (r, g, b) => {
        let best = 0, bestDist = Infinity;
        for (let i = 0; i < palette.length; i += 3) {
            const dr = r - palette[i], dg = g - palette[i + 1], db = b - palette[i + 2];
            const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
            if (d < bestDist) {
                bestDist = d;
                best = i / 3;
            }
        }
        return best;
    };
    // Per-channel errors -> the weighted distance used everywhere here (weights 2+4+3)
    const lossyLimit = 9 * (options.lossy ?? 0) ** 2;
    const thresholdLimit = 9 * (options.threshold ?? 0) ** 2;
    const lossy = {
        rgba: new Uint8ClampedArray(0), frameWidth: w, x0: 0, y0: 0, rectWidth: w, shown: null, palette,
        limit: lossyLimit, neighbors: lossyLimit > 0 ? paletteNeighbors(palette, lossyLimit * 4) : null
    };
    const out = new ByteWriter();
    out.bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // "GIF89a"
    out.word(w);
    out.word(h);
    out.byte(0xf7); // global color table, 8 bits per channel, 256 entries
    out.byte(0);
    out.byte(0);
    const table = new Uint8Array(768);
    table.set(palette);
    out.bytes(table);
    if (loopCount !== null) {
        out.bytes([0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01]); // NETSCAPE2.0
        out.word(Math.min(loopCount, 65535));
        out.byte(0);
    }
    // Pass 2: every kept frame. Opaque animations only store the rectangle that
    // changed since the previous frame, with unchanged pixels left transparent - the
    // same trick most GIF optimizers use. Animations with see-through pixels store
    // whole frames (each replaces the last), since "unchanged" can't be told apart
    // from "now transparent" there. `shown` is what's on screen after each frame.
    let shown = null;
    const current = new Uint8Array(w * h);
    const draw = new Uint8Array(w * h);
    for (let k = 0; k < kept.length; k++) {
        const { rgba, duration } = await readScaledFrame(decoder, kept[k], ctx, w, h);
        // A kept frame also covers the frames skipped after it (assumed equally long)
        const span = Math.min(frameStep, frameCount - kept[k]);
        const delay = Math.max(2, Math.round((duration ?? 100000) * span / 10000));
        for (let p = 0, i = 0; p < rgba.length; p += 4, i++) {
            if (rgba[p + 3] < 128) {
                current[i] = transparent;
                continue;
            }
            const c = fine
                ? ((rgba[p] >> 2) << 12) | ((rgba[p + 1] >> 2) << 6) | (rgba[p + 2] >> 2)
                : ((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3);
            let idx = lut[c];
            if (idx < 0)
                idx = lut[c] = nearest(rgba[p], rgba[p + 1], rgba[p + 2]);
            current[i] = idx;
        }
        let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
        let pixels = current;
        const delta = !!shown && !hasAlpha;
        if (delta) {
            const on = shown;
            x0 = w;
            y0 = h;
            x1 = -1;
            y1 = -1;
            for (let y = 0, i = 0; y < h; y++) {
                for (let x = 0; x < w; x++, i++) {
                    const c = current[i], s = on[i];
                    let changed = c !== transparent && c !== s;
                    if (changed && thresholdLimit > 0 && s !== transparent) {
                        const p = i * 4;
                        const dr = rgba[p] - palette[s * 3], dg = rgba[p + 1] - palette[s * 3 + 1], db = rgba[p + 2] - palette[s * 3 + 2];
                        if (dr * dr * 2 + dg * dg * 4 + db * db * 3 <= thresholdLimit)
                            changed = false;
                    }
                    draw[i] = changed ? c : transparent;
                    if (changed) {
                        if (x < x0)
                            x0 = x;
                        if (x > x1)
                            x1 = x;
                        if (y < y0)
                            y0 = y;
                        if (y > y1)
                            y1 = y;
                    }
                }
            }
            if (x1 < 0) {
                x0 = 0;
                y0 = 0;
                x1 = 0;
                y1 = 0;
            } // nothing changed: one see-through pixel
            const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
            pixels = new Uint8Array(rw * rh);
            for (let y = 0; y < rh; y++)
                pixels.set(draw.subarray((y + y0) * w + x0, (y + y0) * w + x0 + rw), y * rw);
        }
        const rw = x1 - x0 + 1;
        // Graphic control: disposal 1 (keep) for opaque deltas, 2 (clear) for see-through frames
        out.bytes([0x21, 0xf9, 0x04, (hasAlpha ? 2 : 1) << 2 | 1]);
        out.word(delay);
        out.byte(transparent);
        out.byte(0);
        out.byte(0x2c);
        out.word(x0);
        out.word(y0);
        out.word(rw);
        out.word(y1 - y0 + 1);
        out.byte(0);
        lossy.rgba = rgba;
        lossy.x0 = x0;
        lossy.y0 = y0;
        lossy.rectWidth = rw;
        lossy.shown = delta ? shown : null;
        writeLzw(out, pixels, lossy);
        if (!delta) {
            if (!hasAlpha)
                shown = new Uint8Array(pixels);
        }
        else {
            const on = shown;
            for (let j = 0, y = y0; y <= y1; y++) {
                for (let x = x0, i = y * w + x0; x <= x1; x++, i++, j++) {
                    if (pixels[j] !== transparent)
                        on[i] = pixels[j];
                }
            }
        }
        onFrame?.(k + 1, kept.length);
        if (options.abortAbove && out.size > options.abortAbove) {
            return { blob: null, size: Math.round(out.size * kept.length / (k + 1)) };
        }
        await yieldToDiscord();
    }
    out.byte(0x3b);
    if (options.abortAbove && out.size > options.abortAbove)
        return { blob: null, size: out.size };
    const blob = out.toBlob("image/gif");
    return { blob, size: blob.size };
}
/**
 * How close an image is to the original, as PSNR in dB (higher = closer; ~40+ looks
 * identical). Both are RGBA at the same size; see-through pixels are compared by
 * their visible (alpha-weighted) color plus the alpha itself.
 */
function imageError(a, b) {
    let sum = 0;
    for (let p = 0; p < a.length; p += 4) {
        const aa = a[p + 3], ba = b[p + 3];
        if (aa === 255 && ba === 255) {
            const d0 = a[p] - b[p], d1 = a[p + 1] - b[p + 1], d2 = a[p + 2] - b[p + 2];
            sum += d0 * d0 + d1 * d1 + d2 * d2;
        }
        else {
            for (let c = 0; c < 3; c++) {
                const d = (a[p + c] * aa - b[p + c] * ba) / 255;
                sum += d * d;
            }
            sum += (aa - ba) * (aa - ba);
        }
    }
    return { sum, count: a.length / 4 * 3 };
}
const toPsnr = (sum, count) => 10 * Math.log10(255 * 255 / Math.max(1e-6, sum / count));
/** Picture size used to compare results with the original (full size, up to about 0.6 megapixels) */
function scoringSize(width, height) {
    const s = Math.min(1, Math.sqrt(600000 / (width * height)));
    return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}
/**
 * "Best quality" for animations: instead of only shrinking the picture, it tries
 * stronger and stronger lossy-GIF settings, finds the largest size that fits with
 * each, scores every result against the original frames (at the original size, so
 * blur from shrinking counts against it), and keeps the one closest to the original.
 */
async function smallerGifBest(decoder, frameCount, width, height, loopCount, originalSize, targetBytes, onProgress) {
    const ImageDecoderCtor = window.ImageDecoder;
    const sizeFor = scale => [Math.max(16, Math.round(width * scale)), Math.max(16, Math.round(height * scale))];
    const baseStep = Math.max(1, Math.ceil(frameCount / 600));
    // Reference frames from the original, at the size results are compared at
    const [sw, sh] = scoringSize(width, height);
    const scoreCanvas = new OffscreenCanvas(sw, sh);
    const scoreCtx = scoreCanvas.getContext("2d", { willReadFrequently: true });
    const refCache = new Map();
    const reference = async index => {
        let ref = refCache.get(index);
        if (!ref)
            refCache.set(index, ref = new Uint8ClampedArray((await readScaledFrame(decoder, index, scoreCtx, sw, sh)).rgba));
        return ref;
    };
    const score = async (blob, frameStep) => {
        const out = new ImageDecoderCtor({ data: new Uint8Array(await blob.arrayBuffer()), type: "image/gif" });
        try {
            await out.tracks.ready;
            const n = Math.ceil(frameCount / frameStep);
            let sum = 0, count = 0;
            for (const k of new Set([0, Math.floor(n / 3), Math.floor(n * 2 / 3), n - 1])) {
                const { rgba } = await readScaledFrame(out, k, scoreCtx, sw, sh);
                const e = imageError(await reference(k * frameStep), rgba);
                sum += e.sum;
                count += e.count;
            }
            return toPsnr(sum, count);
        }
        finally {
            out.close();
        }
    };
    // One knob for both lossy settings (per-channel color error): lossy LZW = q,
    // "counts as unchanged" = 0.6 q. Measured on a 26 MB cartoon GIF at full size:
    // q 12 -> 57% of the size, q 20 -> 25%, q 40 -> 8%.
    const settings = q => ({ lossy: q, threshold: q * 0.6, fineColors: true, abortAbove: targetBytes });
    const qMax = 48;
    let tries = 0;
    const maxTries = 16;
    const encode = async (q, scale, frameStep) => {
        const [w, h] = sizeFor(scale);
        tries++;
        return encodeGif(decoder, frameCount, w, h, frameStep, loopCount, (done, total) => onProgress?.(`Best quality: try ${tries} (${scale >= 1 ? "full size" : `${w}\u00d7${h}`}, strength ${Math.round(q)}) - frame ${done} of ${total}`), settings(q));
    };
    /** The gentlest setting that fits at this size (log-size interpolation, up to 5 encodes) */
    const gentlestFit = async (scale, frameStep) => {
        let lo = -1, loSize = 0; // strongest known too big
        let hi = -1, hiSize = 0, hiBlob = null; // gentlest known to fit
        // File size falls roughly exponentially with q (about 6% per step)
        let q = Math.min(qMax, Math.max(0, Math.log(originalSize / targetBytes) / 0.06));
        for (let attempt = 0; attempt < 5 && tries < maxTries; attempt++) {
            const result = await encode(q, scale, frameStep);
            if (result.blob) {
                hi = q;
                hiSize = result.size;
                hiBlob = result.blob;
            }
            else {
                lo = q;
                loSize = result.size;
            }
            if (hi >= 0 && (hi === 0 || (lo >= 0 && hi - lo <= 1.5)))
                break;
            if (lo >= qMax)
                break; // even the strongest setting doesn't fit here
            let next;
            if (lo >= 0 && hi >= 0) {
                const t = Math.log(loSize / targetBytes) / Math.log(loSize / hiSize);
                next = lo + (hi - lo) * Math.min(0.85, Math.max(0.15, t));
            }
            else if (hi >= 0) {
                next = Math.max(0, hi - Math.log(targetBytes / hiSize) / 0.06 - 1);
                if (next >= hi - 0.5)
                    break; // just fits already
            }
            else {
                next = Math.min(qMax, lo + Math.log(loSize / targetBytes) / 0.06 + 1);
            }
            q = next;
        }
        return hiBlob ? { blob: hiBlob, q: hi, scale } : null;
    };
    /** The largest size that fits with this setting (up to 3 encodes) */
    const largestFit = async (q, frameStep, start) => {
        let fit = null;
        let tooBig = Infinity;
        let scale = Math.min(1, start);
        for (let attempt = 0; attempt < 3 && tries < maxTries; attempt++) {
            const result = await encode(q, scale, frameStep);
            let next;
            if (result.blob) {
                if (!fit || scale > fit.scale)
                    fit = { blob: result.blob, scale, q };
                if (scale >= 1)
                    break;
                next = Math.min(1, scale * Math.sqrt(targetBytes / result.size) * 0.985);
                if (tooBig < Infinity)
                    next = Math.min(next, (scale + tooBig) / 2);
                if (next < scale * 1.03)
                    break; // already within ~3% of the best size
            }
            else {
                tooBig = Math.min(tooBig, scale);
                next = scale * Math.sqrt(targetBytes / result.size) * 0.97;
                if (fit)
                    next = Math.max(next, (fit.scale + scale) / 2);
                if (fit && next < fit.scale * 1.03)
                    break;
            }
            if (next < 0.06)
                break;
            scale = next;
        }
        return fit;
    };
    // 1. Full size, with the gentlest lossy setting that fits. Shrinking the picture
    //    blurs every edge, which costs far more quality than lossy compression does.
    const candidates = [];
    const addCandidate = async fit => {
        if (!fit)
            return;
        onProgress?.("Best quality: comparing with the original…");
        candidates.push({ ...fit, psnr: await score(fit.blob, baseStep) });
    };
    const full = await gentlestFit(1, baseStep);
    await addCandidate(full);
    // Full size with no lossy setting at all: nothing to compare against
    if (full && full.q === 0)
        return full.blob;
    // Fast mode's way (no lossy settings, just smaller) is always in the running too, so
    // best quality never comes out worse than fast - noisy, photo-like GIFs can favor it
    await addCandidate(await largestFit(0, baseStep, Math.sqrt(targetBytes / originalSize)));
    // 2. When that takes a strong setting (or nothing fits), also try a smaller
    //    picture with a gentler setting, and keep whichever looks closer
    if (!full || full.q > 24) {
        const gentler = full ? full.q / 2 : qMax / 2;
        await addCandidate(await largestFit(gentler, baseStep, Math.sqrt(targetBytes / originalSize) * 1.6));
        if (!full)
            await addCandidate(await largestFit(qMax, baseStep, Math.sqrt(targetBytes / originalSize) * 2.2));
    }
    if (candidates.length === 0)
        return null;
    let best = candidates.reduce((a, b) => (b.psnr > a.psnr ? b : a));
    // Last resort, as in fast mode: when it still has to shrink a lot, every other
    // frame at a noticeably bigger size can look better than every frame tiny
    if (best.scale < 0.4 && frameCount >= 8 && tries < maxTries) {
        const fit = await largestFit(best.q, baseStep * 2, Math.min(1, best.scale * 1.4));
        if (fit && fit.scale >= best.scale * 1.3)
            best = { ...fit, psnr: best.psnr };
    }
    logger.info(`Best-quality GIF: ${tries} encodes, picked ${Math.round(best.scale * 100)}% size at strength ${Math.round(best.q)} (${candidates.map(c => `${Math.round(c.scale * 100)}%/q${Math.round(c.q)}: ${c.psnr.toFixed(1)} dB`).join(", ")})`);
    return best.blob;
}
/**
 * "Best quality" for still images: the highest WebP quality that fits at full size,
 * then at a few smaller sizes, keeping whichever is closest to the original.
 */
async function smallerStillBest(image, width, height, targetBytes, onProgress) {
    const [sw, sh] = scoringSize(width, height);
    const scoreCanvas = new OffscreenCanvas(sw, sh);
    const scoreCtx = scoreCanvas.getContext("2d", { willReadFrequently: true });
    const refBitmap = await createImageBitmap(image, { resizeWidth: sw, resizeHeight: sh, resizeQuality: "high" });
    scoreCtx.drawImage(refBitmap, 0, 0);
    refBitmap.close();
    const reference = new Uint8ClampedArray(scoreCtx.getImageData(0, 0, sw, sh).data);
    const candidates = [];
    let scale = 1;
    for (let round = 0; round < 5; round++) {
        const w = Math.max(16, Math.round(width * scale)), h = Math.max(16, Math.round(height * scale));
        onProgress?.(`Best quality: trying ${w}×${h}…`);
        const canvas = new OffscreenCanvas(w, h);
        const bitmap = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        bitmap.close();
        const encode = quality => canvas.convertToBlob({ type: "image/webp", quality });
        // Highest quality that fits at this size (binary search)
        let fit = null, fitQuality = 0;
        const top = await encode(1);
        if (top.size <= targetBytes) {
            fit = top;
            fitQuality = 1;
        }
        else {
            const bottom = await encode(0.3);
            if (bottom.size <= targetBytes) {
                fit = bottom;
                fitQuality = 0.3;
                let lo = 0.3, hi = 1;
                for (let i = 0; i < 6; i++) {
                    const q = (lo + hi) / 2;
                    const out = await encode(q);
                    if (out.size <= targetBytes) {
                        fit = out;
                        fitQuality = q;
                        lo = q;
                    }
                    else
                        hi = q;
                }
            }
        }
        if (fit) {
            const shown = await createImageBitmap(fit, { resizeWidth: sw, resizeHeight: sh, resizeQuality: "high" });
            scoreCtx.clearRect(0, 0, sw, sh);
            scoreCtx.drawImage(shown, 0, 0);
            shown.close();
            const e = imageError(reference, scoreCtx.getImageData(0, 0, sw, sh).data);
            candidates.push({ blob: fit, psnr: toPsnr(e.sum, e.count) });
            if (fitQuality >= 0.85)
                break; // good quality at this size - smaller can only look worse
        }
        scale *= 0.8;
    }
    if (candidates.length === 0)
        return null;
    return candidates.reduce((a, b) => (b.psnr > a.psnr ? b : a)).blob;
}
/**
 * Makes a smaller version of a GIF, image or video, aiming for at most targetBytes.
 * Animated input (or any GIF) comes out as a GIF; still images as WebP; videos as WebM.
 * "best" tries many settings and keeps the closest to the original (much slower).
 * Returns null if it can't be made smaller than the original.
 */
async function createSmallerFile(blob, mimeType, targetBytes, onProgress, mode = "fast") {
    if (mimeType.startsWith("video/")) {
        return mode === "best" ? createSmallerVideoBest(blob, targetBytes, onProgress) : createSmallerVideo(blob, targetBytes, onProgress);
    }
    const ImageDecoderCtor = window.ImageDecoder;
    if (!ImageDecoderCtor)
        throw new Error("This Discord version can't decode images for compression");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const decoder = new ImageDecoderCtor({ data: bytes, type: mimeType });
    try {
        await decoder.tracks.ready;
        const frameCount = Math.max(1, decoder.tracks.selectedTrack?.frameCount ?? 1);
        const first = (await decoder.decode({ frameIndex: 0 })).image;
        const width = first.displayWidth ?? 0, height = first.displayHeight ?? 0;
        first.close();
        if (!width || !height)
            return null;
        const sizeFor = scale => [Math.max(16, Math.round(width * scale)), Math.max(16, Math.round(height * scale))];
        let scale = Math.min(1, Math.max(0.12, Math.sqrt(targetBytes / blob.size)));
        let best = null;
        let smallest = null;
        if (frameCount === 1 && mimeType !== "image/gif") {
            // Still image: WebP keeps transparency and compresses far better than GIF,
            // so try full size first and only shrink if that isn't small enough
            const { image } = await decoder.decode({ frameIndex: 0 });
            scale = 1;
            try {
                if (mode === "best") {
                    best = await smallerStillBest(image, width, height, targetBytes, onProgress);
                }
                // Fast mode, or nothing fit in best mode: the quick search (keeps the smallest it got)
                for (let attempt = 0; attempt < 6 && !best; attempt++) {
                    const [w, h] = sizeFor(scale);
                    const canvas = new OffscreenCanvas(w, h);
                    const bitmap = await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
                    canvas.getContext("2d").drawImage(bitmap, 0, 0);
                    bitmap.close();
                    const out = await canvas.convertToBlob({ type: "image/webp", quality: attempt === 0 ? 0.9 : 0.8 });
                    if (!smallest || out.size < smallest.size)
                        smallest = out;
                    if (out.size <= targetBytes)
                        break;
                    scale = scale * Math.sqrt(targetBytes / out.size) * 0.95;
                    if (scale < 0.05)
                        break;
                }
                best ??= smallest;
            }
            finally {
                image.close();
            }
        }
        else {
            let loopCount = 0;
            try {
                loopCount = mimeType === "image/gif" ? getGifLoopCount(bytes.buffer) : mimeType === "image/webp" ? getWebpLoopCount(bytes.buffer) : 0;
            }
            catch {
                loopCount = 0;
            }
            if (mode === "best")
                best = await smallerGifBest(decoder, frameCount, width, height, loopCount, blob.size, targetBytes, onProgress);
            let frameStep = Math.max(1, Math.ceil(frameCount / 600));
            for (let attempt = 0; attempt < 5 && !best; attempt++) {
                const [w, h] = sizeFor(scale);
                const { blob: out } = await encodeGif(decoder, frameCount, w, h, frameStep, loopCount, (done, total) => onProgress?.(`Pass ${attempt + 1}: frame ${done} of ${total} (${w}\u00d7${h})`));
                if (!out)
                    break;
                if (!smallest || out.size < smallest.size)
                    smallest = out;
                if (out.size <= targetBytes)
                    break;
                let next = scale * Math.sqrt(targetBytes / out.size) * 0.95;
                // Below about half size, dropping every other frame keeps more detail
                if (next < 0.5 && frameStep === 1 && frameCount >= 8) {
                    frameStep = 2;
                    next = Math.min(1, next * 1.35);
                }
                if (next < 0.08)
                    break;
                scale = next;
            }
            best ??= smallest;
        }
        if (!best || best.size >= blob.size)
            return null;
        return { blob: best, reachedTarget: best.size <= targetBytes };
    }
    finally {
        decoder.close();
    }
}
/**
 * Videos are re-encoded by playing them (silently) into a MediaRecorder at a bitrate
 * worked out from the target size - browsers can encode video, but only in real time,
 * so this takes as long as the video itself. Output is WebM (VP9 or VP8 + Opus), which
 * Discord plays inline. The resolution is lowered to suit the bitrate.
 */
async function createSmallerVideo(blob, targetBytes, onProgress) {
    const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
    if (!mimeType)
        throw new Error("This Discord version can't record video");
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.src = url;
    video.playsInline = true;
    video.preload = "auto";
    let audioContext = null;
    try {
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = () => resolve();
            video.onerror = () => reject(new Error("This video format can't be played here, so it can't be compressed"));
        });
        const { duration } = video;
        if (!Number.isFinite(duration) || duration <= 0)
            throw new Error("Couldn't read this video's length");
        const srcW = video.videoWidth, srcH = video.videoHeight;
        if (!srcW || !srcH)
            throw new Error("Couldn't read this video's size");
        // Bitrate budget: ~92% of the target (container overhead + encoder overshoot)
        const totalBps = targetBytes * 8 * 0.92 / duration;
        const audioBps = Math.max(24000, Math.min(96000, totalBps * 0.12));
        const videoBps = Math.max(60000, totalBps - audioBps);
        const fps = 30;
        // About 0.08 bits per pixel per frame keeps VP8/VP9 looking decent
        const scale = Math.min(1, Math.sqrt(videoBps / (fps * 0.08) / (srcW * srcH)));
        const w = Math.max(64, Math.round(srcW * scale / 2) * 2);
        const h = Math.max(64, Math.round(srcH * scale / 2) * 2);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        // The video's sound goes into the recording only, never to the speakers
        audioContext = new AudioContext();
        await audioContext.resume();
        const destination = audioContext.createMediaStreamDestination();
        audioContext.createMediaElementSource(video).connect(destination);
        const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...destination.stream.getAudioTracks()]);
        const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.round(videoBps), audioBitsPerSecond: Math.round(audioBps) });
        const chunks = [];
        recorder.ondataavailable = e => { if (e.data.size > 0)
            chunks.push(e.data); };
        const stopped = new Promise(resolve => { recorder.onstop = () => resolve(); });
        let finished = false;
        const drawFrame = () => {
            if (finished)
                return;
            ctx.drawImage(video, 0, 0, w, h);
            video.requestVideoFrameCallback(drawFrame);
        };
        video.requestVideoFrameCallback(drawFrame);
        video.ontimeupdate = () => onProgress?.(`Re-encoding video: ${Math.floor(video.currentTime)}s of ${Math.round(duration)}s (${w}×${h}) - keep Discord open`);
        recorder.start(1000);
        const ended = new Promise((resolve, reject) => {
            video.onended = () => resolve();
            video.onerror = () => reject(new Error("The video stopped playing partway"));
        });
        await video.play();
        await ended;
        finished = true;
        recorder.stop();
        await stopped;
        stream.getTracks().forEach(t => t.stop());
        const recorded = new Blob(chunks, { type: "video/webm" });
        const out = await addWebmDuration(recorded, duration * 1000);
        if (out.size >= blob.size)
            return null;
        return { blob: out, reachedTarget: out.size <= targetBytes };
    }
    finally {
        video.ontimeupdate = null;
        video.onerror = null;
        video.pause();
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
        void audioContext?.close();
    }
}
const copyChunk = (chunk, key = chunk.type === "key") => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    return { data, timestampUs: chunk.timestamp, key };
};
/** The whole sound track as Opus packets, or null when the file has no sound */
async function encodeOpusTrack(blob, bitrate) {
    const wc = window;
    let buffer;
    try {
        // Decoding through an offline context resamples to 48 kHz (Opus' native rate) and never plays anything
        buffer = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    }
    catch {
        return null;
    }
    if (!buffer.length)
        return null;
    const channels = Math.min(2, buffer.numberOfChannels);
    const config = { codec: "opus", sampleRate: 48000, numberOfChannels: channels, bitrate: Math.round(bitrate) };
    if (!(await wc.AudioEncoder.isConfigSupported(config)).supported)
        throw new Error("unsupported");
    const packets = [];
    let description = null;
    let failure = null;
    const encoder = new wc.AudioEncoder({
        output: (chunk, meta) => {
            packets.push(copyChunk(chunk, true));
            const d = meta?.decoderConfig?.description;
            if (d && !description)
                description = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
        },
        error: e => { failure = e; }
    });
    encoder.configure(config);
    const step = 48000; // one second at a time
    for (let offset = 0; offset < buffer.length && !failure; offset += step) {
        const n = Math.min(step, buffer.length - offset);
        const data = new Float32Array(n * channels);
        for (let c = 0; c < channels; c++)
            data.set(buffer.getChannelData(c).subarray(offset, offset + n), c * n);
        const audioData = new wc.AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round(offset / 48 * 1000), data });
        encoder.encode(audioData);
        audioData.close();
        if (offset % (step * 10) === 0)
            await yieldToDiscord();
    }
    await encoder.flush();
    encoder.close();
    if (failure)
        throw failure;
    // The Opus header WebM needs (the encoder normally provides it; built by hand otherwise)
    let head = description ?? new Uint8Array(0);
    if (head.length < 19 || String.fromCharCode(...head.subarray(0, 8)) !== "OpusHead") {
        head = new Uint8Array(19);
        head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, channels]);
        const view = new DataView(head.buffer);
        view.setUint16(10, 312, true); // pre-skip: libopus' usual encoder delay at 48 kHz
        view.setUint32(12, 48000, true);
    }
    return { packets, channels, head };
}
/** Plays the video once (muted) and encodes every frame it shows */
async function encodeVideoPass(video, w, h, codec, bitrate, onTime) {
    const wc = window;
    const packets = [];
    let failure = null;
    const encoder = new wc.VideoEncoder({ output: chunk => packets.push(copyChunk(chunk)), error: e => { failure = e; } });
    encoder.configure({ codec, width: w, height: h, bitrate: Math.round(bitrate), bitrateMode: "variable", latencyMode: "quality", framerate: 30 });
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (video.currentTime !== 0) {
        await new Promise(resolve => {
            video.onseeked = () => resolve();
            video.currentTime = 0;
        });
        video.onseeked = null;
    }
    let lastTimestamp = -1, lastKey = -Infinity, ended = false, waiting = false;
    try {
        // The frame already on screen before playback starts never gets a frame
        // callback, so the very first frame is encoded by hand
        if (video.readyState < 2) {
            await new Promise(resolve => {
                video.onloadeddata = () => resolve();
            });
            video.onloadeddata = null;
        }
        {
            ctx.drawImage(video, 0, 0, w, h);
            const timestamp = Math.round(video.currentTime * 1e6);
            const frame = new wc.VideoFrame(canvas, { timestamp });
            encoder.encode(frame, { keyFrame: true });
            frame.close();
            lastTimestamp = timestamp;
            lastKey = timestamp;
        }
        await new Promise((resolve, reject) => {
            const onFrame = (_now, meta) => {
                if (ended)
                    return;
                if (failure) {
                    reject(failure);
                    return;
                }
                const timestamp = Math.round(meta.mediaTime * 1e6);
                if (timestamp > lastTimestamp) {
                    ctx.drawImage(video, 0, 0, w, h);
                    const frame = new wc.VideoFrame(canvas, { timestamp });
                    const keyFrame = timestamp - lastKey >= 2e6; // a keyframe every ~2s keeps seeking quick
                    if (keyFrame)
                        lastKey = timestamp;
                    encoder.encode(frame, { keyFrame });
                    frame.close();
                    lastTimestamp = timestamp;
                    onTime(meta.mediaTime);
                }
                // The encoder is slower than playback: pause until it catches up, so no frame is skipped
                if (encoder.encodeQueueSize > 4 && !video.paused && !waiting) {
                    waiting = true;
                    video.pause();
                    const resume = () => {
                        if (failure) {
                            reject(failure);
                            return;
                        }
                        if (encoder.encodeQueueSize > 1) {
                            setTimeout(resume, 10);
                            return;
                        }
                        waiting = false;
                        video.play().catch(reject);
                    };
                    setTimeout(resume, 10);
                }
                video.requestVideoFrameCallback(onFrame);
            };
            video.requestVideoFrameCallback(onFrame);
            video.onended = () => {
                ended = true;
                // The last frame can end playback before its frame callback runs
                const timestamp = Math.round(video.currentTime * 1e6);
                if (timestamp > lastTimestamp + 1000 && !failure) {
                    try {
                        ctx.drawImage(video, 0, 0, w, h);
                        const frame = new wc.VideoFrame(canvas, { timestamp });
                        encoder.encode(frame, { keyFrame: false });
                        frame.close();
                    }
                    catch { /* the end of the video simply stays on the frame before */ }
                }
                resolve();
            };
            video.onerror = () => reject(new Error("The video stopped playing partway"));
            video.play().catch(reject);
        });
        await encoder.flush();
    }
    finally {
        ended = true;
        video.onended = null;
        video.onerror = null;
        try {
            encoder.close();
        }
        catch { /* already closed after an error */ }
    }
    if (failure)
        throw failure;
    return packets;
}
/** Writes VP9/VP8 (+ Opus) packets as a WebM file, with duration and seek points */
function muxWebm(options) {
    const idBytes = id => {
        const out = [];
        for (let v = id; v > 0; v = Math.floor(v / 256))
            out.unshift(v & 255);
        return out;
    };
    const sizeBytes = (n, fixed) => {
        let len = fixed ?? 1;
        if (!fixed)
            while (len < 8 && n >= 2 ** (7 * len) - 1)
                len++;
        const out = new Uint8Array(len);
        for (let i = len - 1, v = n; i >= 0; i--, v = Math.floor(v / 256))
            out[i] = v % 256;
        out[0] |= 0x80 >> (len - 1);
        return out;
    };
    const el = (id, children, fixedSize) => {
        const parts = [];
        let size = 0;
        for (const c of children) {
            if (c instanceof Uint8Array) {
                parts.push(c);
                size += c.length;
            }
            else {
                for (const p of c.parts)
                    parts.push(p);
                size += c.size;
            }
        }
        const head = new Uint8Array([...idBytes(id), ...sizeBytes(size, fixedSize)]);
        return { parts: [head, ...parts], size: head.length + size };
    };
    const uint = (id, value, fixedLength) => {
        const b = [];
        for (let v = value; v > 0 || b.length === 0; v = Math.floor(v / 256))
            b.unshift(v % 256);
        while (fixedLength && b.length < fixedLength)
            b.unshift(0);
        return el(id, [Uint8Array.from(b)]);
    };
    const float = (id, value) => {
        const b = new Uint8Array(8);
        new DataView(b.buffer).setFloat64(0, value);
        return el(id, [b]);
    };
    const str = (id, value) => el(id, [new TextEncoder().encode(value)]);
    const { width, height, codecId, video, audio } = options;
    const header = el(0x1a45dfa3, [uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), str(0x4282, "webm"), uint(0x4287, 4), uint(0x4285, 2)]);
    // Packets of both tracks in time order
    const blocks = [
        ...video.map(p => ({ ...p, track: 1, ms: Math.max(0, Math.round(p.timestampUs / 1000)) })),
        ...(audio?.packets ?? []).map(p => ({ ...p, track: 2, ms: Math.max(0, Math.round(p.timestampUs / 1000)) }))
    ].sort((a, b) => a.ms - b.ms || a.track - b.track);
    const lastMs = blocks.length ? blocks[blocks.length - 1].ms : 0;
    const durationMs = Math.max(options.durationMs, lastMs);
    const info = el(0x1549a966, [uint(0x2ad7b1, 1000000), str(0x4d80, "GIF Folders"), str(0x5741, "GIF Folders"), float(0x4489, durationMs)]);
    const trackEntries = [el(0xae, [uint(0xd7, 1), uint(0x73c5, 1), uint(0x83, 1), uint(0x9c, 0), str(0x86, codecId), el(0xe0, [uint(0xb0, width), uint(0xba, height)])])];
    if (audio) {
        const preSkip = audio.head[10] | (audio.head[11] << 8);
        trackEntries.push(el(0xae, [
            uint(0xd7, 2), uint(0x73c5, 2), uint(0x83, 2), uint(0x9c, 0), str(0x86, "A_OPUS"), el(0x63a2, [audio.head]),
            uint(0x56aa, Math.round(preSkip * 1e9 / 48000)), uint(0x56bb, 80000000), el(0xe1, [float(0xb5, 48000), uint(0x9f, audio.channels)])
        ]));
    }
    const tracks = el(0x1654ae6b, trackEntries);
    // Clusters: a new one at every video keyframe (so seeking can jump straight to it)
    const clusters = [];
    const clusterStarts = [];
    let current = [], clusterMs = 0;
    const closeCluster = () => {
        if (current.length)
            clusters.push(el(0x1f43b675, [uint(0xe7, clusterMs), ...current]));
        current = [];
    };
    for (const b of blocks) {
        const videoKey = b.track === 1 && b.key;
        if (current.length === 0 || videoKey || b.ms - clusterMs > 30000) {
            closeCluster();
            clusterMs = b.ms;
            if (videoKey)
                clusterStarts.push({ ms: b.ms, index: clusters.length });
        }
        const rel = b.ms - clusterMs;
        current.push(el(0xa3, [new Uint8Array([0x80 | b.track, (rel >> 8) & 255, rel & 255, b.key ? 0x80 : 0]), b.data]));
    }
    closeCluster();
    // Positions are measured from the start of the Segment's contents
    const seekEntry = (id, position) => el(0x4dbb, [el(0x53ab, [Uint8Array.from(idBytes(id))]), uint(0x53ac, position, 8)]);
    const seekHeadSize = el(0x114d9b74, [seekEntry(0x1549a966, 0), seekEntry(0x1654ae6b, 0), seekEntry(0x1c53bb6b, 0)]).size;
    const clustersStart = seekHeadSize + info.size + tracks.size;
    const clusterPositions = [];
    let position = clustersStart;
    for (const c of clusters) {
        clusterPositions.push(position);
        position += c.size;
    }
    const cues = el(0x1c53bb6b, clusterStarts.map(c => el(0xbb, [uint(0xb3, c.ms), el(0xb7, [uint(0xf7, 1), uint(0xf1, clusterPositions[c.index])])])));
    const seekHead = el(0x114d9b74, [seekEntry(0x1549a966, seekHeadSize), seekEntry(0x1654ae6b, seekHeadSize + info.size), seekEntry(0x1c53bb6b, position)]);
    const segment = el(0x18538067, [seekHead, info, tracks, ...clusters, cues], 8);
    return new Blob([...header.parts, ...segment.parts], { type: "video/webm" });
}
/**
 * "Best quality" video. Plays the video (muted) through WebCodecs' quality-tuned
 * encoder, up to 3 times, adjusting the bitrate so the file comes out just under the
 * size asked for. Falls back to the fast way if this Discord version can't do it.
 */
async function createSmallerVideoBest(blob, targetBytes, onProgress) {
    const result = await videoBestAttempt(blob, targetBytes, onProgress);
    if (result !== "fallback")
        return result;
    logger.info("Best-quality video encoding isn't available for this file - using the fast way");
    return createSmallerVideo(blob, targetBytes, onProgress);
}
async function videoBestAttempt(blob, targetBytes, onProgress) {
    const wc = window;
    if (!wc.VideoEncoder || !wc.VideoFrame || !wc.AudioEncoder || !wc.AudioData)
        return "fallback";
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    try {
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = () => resolve();
            video.onerror = () => reject(new Error("This video format can't be played here, so it can't be compressed"));
        });
        video.onerror = null;
        const { duration } = video;
        if (!Number.isFinite(duration) || duration <= 0)
            throw new Error("Couldn't read this video's length");
        const srcW = video.videoWidth, srcH = video.videoHeight;
        if (!srcW || !srcH)
            throw new Error("Couldn't read this video's size");
        if (duration > 20 * 60)
            return "fallback";
        onProgress?.("Best quality: encoding the sound…");
        const totalBps = targetBytes * 8 / duration;
        let audio = null;
        try {
            audio = await encodeOpusTrack(blob, Math.max(32000, Math.min(128000, totalBps * 0.1)));
        }
        catch {
            return "fallback";
        }
        const audioBytes = audio ? audio.packets.reduce((n, p) => n + p.data.length, 0) : 0;
        // Container overhead: a few bytes per packet plus headers and seek points
        const overhead = 8192 + (audio?.packets.length ?? 0) * 8 + duration * 60 * 8;
        const videoBudget = Math.max(targetBytes * 0.15, targetBytes * 0.985 - audioBytes - overhead);
        let bitrate = Math.max(50000, videoBudget * 8 / duration);
        // VP9 in quality mode holds up at fewer bits per pixel than the real-time recorder
        const scale = Math.min(1, Math.sqrt(bitrate / (30 * 0.05) / (srcW * srcH)));
        const w = Math.max(64, Math.round(srcW * scale / 2) * 2);
        const h = Math.max(64, Math.round(srcH * scale / 2) * 2);
        let codec = null;
        for (const [c, id] of [["vp09.00.41.08", "V_VP9"], ["vp09.00.51.08", "V_VP9"], ["vp8", "V_VP8"]]) {
            try {
                const support = await wc.VideoEncoder.isConfigSupported({ codec: c, width: w, height: h, bitrate: Math.round(bitrate), bitrateMode: "variable", latencyMode: "quality", framerate: 30 });
                if (support.supported) {
                    codec = { codec: c, id };
                    break;
                }
            }
            catch { /* try the next one */ }
        }
        if (!codec)
            return "fallback";
        const maxPasses = duration > 90 ? 2 : 3;
        let fitting = null, smallest = null;
        let passes = 0;
        // Why the current pass is running, shown in the progress text
        let reason = maxPasses > 1 ? "another pass only if this one isn't within 90-100% of the size picked" : "";
        for (let pass = 0; pass < maxPasses; pass++) {
            passes = pass + 1;
            const why = reason;
            const packets = await encodeVideoPass(video, w, h, codec.codec, bitrate, t => onProgress?.(`Best quality, pass ${pass + 1}: ${Math.floor(t)}s of ${Math.round(duration)}s (${w}\u00d7${h})${why ? ` - ${why}` : ""}. Keep Discord open.`));
            if (packets.length === 0)
                throw new Error("The video didn't play, so it couldn't be compressed");
            // Sound that couldn't be decoded separately must not just go missing
            if (pass === 0 && !audio && (video.webkitAudioDecodedByteCount ?? 0) > 0)
                return "fallback";
            const file = muxWebm({ width: w, height: h, codecId: codec.id, video: packets, audio, durationMs: duration * 1000 });
            if (!smallest || file.size < smallest.size)
                smallest = file;
            if (file.size <= targetBytes && (!fitting || file.size > fitting.size))
                fitting = file;
            // Within 90-100% of the target: as good as it gets, no more passes needed
            if (file.size <= targetBytes && file.size >= targetBytes * 0.9)
                break;
            reason = file.size > targetBytes
                ? `pass ${pass + 1} came out ${Math.round(file.size / targetBytes * 100)}% of the size picked - too big, so trying again a bit smaller`
                : `pass ${pass + 1} came out only ${Math.floor(file.size / targetBytes * 100)}% of the size picked - trying again with more quality`;
            const videoBytes = packets.reduce((n, p) => n + p.data.length, 0);
            bitrate = Math.max(30000, bitrate * (videoBudget / videoBytes) * (file.size > targetBytes ? 0.96 : 0.98));
        }
        const out = fitting ?? smallest;
        if (out.size >= blob.size)
            return null;
        const detail = passes === 1 ? "1 pass - it landed right on target, so no more were needed" : `${passes} passes to get close to the target`;
        return { blob: out, reachedTarget: out.size <= targetBytes, detail };
    }
    finally {
        video.onloadedmetadata = null;
        video.onerror = null;
        video.onended = null;
        video.pause();
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}
/**
 * Browser-recorded WebM files don't say how long they are (they're written while
 * recording), which leaves players without a working seek bar. This adds the
 * Duration element to the file's Segment Info.
 */
async function addWebmDuration(blob, durationMs) {
    try {
        const b = new Uint8Array(await blob.arrayBuffer());
        const vintLen = first => { let len = 1, mask = 0x80; while (len <= 8 && !(first & mask)) {
            len++;
            mask >>= 1;
        } return len; };
        const readSize = pos => {
            const len = vintLen(b[pos]);
            let value = b[pos] & ((0x80 >> (len - 1)) - 1);
            let allOnes = value === (0x80 >> (len - 1)) - 1;
            for (let i = 1; i < len; i++) {
                value = value * 256 + b[pos + i];
                if (b[pos + i] !== 0xff)
                    allOnes = false;
            }
            return { len, value: allOnes ? -1 : value };
        };
        const readId = pos => {
            const len = vintLen(b[pos]);
            let id = 0;
            for (let i = 0; i < len; i++)
                id = id * 256 + b[pos + i];
            return { len, id };
        };
        let pos = 0;
        // EBML header
        let el = readId(pos);
        if (el.id !== 0x1a45dfa3)
            return blob;
        let size = readSize(pos + el.len);
        pos += el.len + size.len + size.value;
        // Segment
        el = readId(pos);
        if (el.id !== 0x18538067)
            return blob;
        size = readSize(pos + el.len);
        const segmentStart = pos + el.len + size.len;
        // Find Info among the first Segment children
        let p = segmentStart;
        for (let guard = 0; guard < 16 && p < b.length; guard++) {
            const child = readId(p);
            const childSize = readSize(p + child.len);
            const contentStart = p + child.len + childSize.len;
            if (child.id === 0x1549a966 && childSize.value >= 0) {
                const contentEnd = contentStart + childSize.value;
                // Already has a Duration?
                for (let q = contentStart; q < contentEnd;) {
                    const inner = readId(q);
                    const innerSize = readSize(q + inner.len);
                    if (inner.id === 0x4489)
                        return blob;
                    q += inner.len + innerSize.len + innerSize.value;
                }
                const duration = new Uint8Array(11);
                duration.set([0x44, 0x89, 0x88]);
                new DataView(duration.buffer).setFloat64(3, durationMs);
                const newSize = childSize.value + duration.length;
                const sizeBytes = new Uint8Array(8);
                sizeBytes[0] = 0x01;
                for (let i = 7, v = newSize; i >= 1; i--, v = Math.floor(v / 256))
                    sizeBytes[i] = v & 255;
                return new Blob([
                    b.subarray(0, p + child.len),
                    sizeBytes,
                    b.subarray(contentStart, contentEnd),
                    duration,
                    b.subarray(contentEnd)
                ], { type: blob.type });
            }
            if (childSize.value < 0)
                break; // unknown-size child (a Cluster) - Info would have come before it
            p = contentStart + childSize.value;
        }
        return blob;
    }
    catch {
        return blob;
    }
}

const MAX_BYTES_FOR_COMPRESSION = 200 * 1024 * 1024;

async function loadForCompression(entry) {
    let blob = await readCachedBlob(entry.mediaSrc);
    if (blob) {
        const meta = await DataStore.get(metaKey(entry.mediaSrc));
        return { blob, mimeType: (meta && meta.mimeType) || blob.type || entry.contentType || "application/octet-stream" };
    }
    if (isLocalSrc(entry.mediaSrc)) return null;

    const urls = [...new Set([entry.shareSrc, entry.mediaSrc].filter(Boolean))];
    for (const url of urls) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30000);
        try {
            const response = await fetch(url, { credentials: "omit", signal: controller.signal });
            if (!response.ok) continue;
            const length = Number(response.headers.get("content-length") || 0);
            if (length > MAX_BYTES_FOR_COMPRESSION) continue;
            blob = await response.blob();
            if (!blob.size || blob.size > MAX_BYTES_FOR_COMPRESSION) continue;
            let mimeType = blob.type || entry.contentType || "";
            if (!mimeType.startsWith("image/") && !mimeType.startsWith("video/")) {
                const extension = (new URL(url)).pathname.split(".").pop().toLowerCase();
                const map = { gif: "image/gif", webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", mkv: "video/x-matroska", avi: "video/x-msvideo" };
                mimeType = map[extension] || mimeType || "application/octet-stream";
            }
            return { blob: blob.type === mimeType ? blob : new Blob([blob], { type: mimeType }), mimeType };
        } catch (error) {
            if (url === entry.shareSrc && isDiscordAttachmentUrl(url)) {
                try {
                    const refreshed = await RestAPI.post({
                        url: "/attachments/refresh-urls",
                        body: { attachment_urls: [url] }
                    });
                    const item = refreshed && refreshed.body && refreshed.body.refreshed_urls && refreshed.body.refreshed_urls.find(value => value.original === url);
                    if (item && item.refreshed) urls.push(item.refreshed);
                } catch (refreshError) {
                    console.warn("[Vesper GIF Folders] Couldn't refresh attachment URL for compression:", refreshError);
                }
            }
        } finally {
            clearTimeout(timeout);
        }
    }
    return null;
}

let compressionRunning = false;
let lastCompressMode = "fast";

async function makeSmallerCopy(folder, entry, fraction, onProgress, mode) {
    if (compressionRunning) return { ok: false, message: tr("A compression job is already running. Wait for it to finish.", "Já existe uma compressão em andamento. Aguarde terminar.") };
    compressionRunning = true;
    try {
        onProgress && onProgress(tr("Loading the file…", "Carregando o arquivo…"));
        const source = await loadForCompression(entry);
        if (!source) return { ok: false, message: tr("Couldn't load this file to make a smaller copy. Check the original link or try saving it again.", "Não foi possível carregar este arquivo para criar uma cópia menor. Verifique o link original ou tente salvá-lo novamente.") };
        const { blob, mimeType } = source;
        if (!mimeType.startsWith("image/") && !mimeType.startsWith("video/")) return { ok: false, message: tr("This file type can't be compressed.", "Este tipo de arquivo não pode ser comprimido.") };
        const started = Date.now();
        const result = await createSmallerFile(blob, mimeType, Math.floor(blob.size * fraction), onProgress, mode || "fast");
        logger.info("Smaller copy (" + (mode || "fast") + ") took " + ((Date.now() - started) / 1000).toFixed(1) + "s: " + blob.size + " -> " + (result && result.blob ? result.blob.size : "none") + " bytes");
        if (!result || !result.blob || result.blob.size >= blob.size) return { ok: false, message: tr("Couldn't make this media any smaller.", "Não foi possível reduzir mais esta mídia.") };

        onProgress && onProgress(tr("Saving the smaller copy…", "Salvando a cópia menor…"));
        const output = result.blob;
        const ext = output.type === "image/webp" ? "webp" : output.type === "image/gif" ? "gif" : output.type.startsWith("video/") ? "webm" : "bin";
        const base = (entry.name || "media").replace(/\.(gif|webp|png|jpe?g|avif|mp4|mov|webm|m4v|mkv|avi)$/i, "").trim() || "media";
        const newId = makeId();
        const localSrc = LOCAL_SRC_PREFIX + newId + "/" + encodeURIComponent(base.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80)) + "." + ext;
        const meta = {
            cachedAt: Date.now(), size: output.size, mimeType: output.type || mimeType,
            src: localSrc, pinned: true, loopsForever: output.type === "image/gif" ? getGifLoopCount(await output.arrayBuffer()) === 0 : output.type === "image/webp" ? getWebpLoopCount(await output.arrayBuffer()) === 0 : undefined
        };
        const key = hashUrl(localSrc);
        const storedBlob = await writeCacheEntry(key, meta, output);
        if (!storedBlob) throw new Error("The smaller copy could not be verified after saving.");
        mediaMetaCache.set(key, meta);
        storeMemoryBlob(key, storedBlob);
        const list = folders[folder] || (folders[folder] = []);
        const index = list.findIndex(item => item.id === entry.id);
        list.splice(index < 0 ? 0 : index + 1, 0, {
            id: makeId(), shareSrc: localSrc, mediaSrc: localSrc,
            name: base + " (" + formatMB(output.size) + ")",
            addedAt: Date.now(), contentType: output.type || mimeType
        });
        await persist();
        cacheStatsSnapshot = await getMediaCacheStats();
        if (managerRefresh) managerRefresh();
        return {
            ok: true,
            message: tr("Smaller copy added: ", "Cópia menor adicionada: ") + formatMB(blob.size) + " → " + formatMB(output.size) + (result.reachedTarget ? "" : tr(" (smallest available result)", " (menor resultado possível)")) + (result.detail ? " · " + result.detail : "")
        };
    } catch (error) {
        logger.error("Making a smaller copy failed", error);
        return { ok: false, message: error && error.message ? error.message : tr("Couldn't make a smaller copy. Check the console.", "Não foi possível criar uma cópia menor. Consulte o console.") };
    } finally {
        compressionRunning = false;
    }
}

function CompressModal({ modalProps, folder, entry }) {
    const React = getReact();
    const [percent, setPercent] = React.useState(50);
    const [mode, setMode] = React.useState(lastCompressMode);
    const [running, setRunning] = React.useState(false);
    const [status, setStatus] = React.useState("");
    const [size, setSize] = React.useState(0);

    React.useEffect(() => {
        let cancelled = false;
        readCachedBlob(entry.mediaSrc).then(blob => { if (!cancelled && blob) setSize(blob.size); });
        return () => { cancelled = true; };
    }, [entry.id, entry.mediaSrc]);

    async function run() {
        setRunning(true);
        setStatus(tr("Starting…", "Iniciando…"));
        lastCompressMode = mode;
        const result = await makeSmallerCopy(folder, entry, percent / 100, text => setStatus(text), mode);
        setRunning(false);
        if (result.ok) {
            toast(result.message, "success");
            modalProps.onClose();
        } else {
            setStatus(result.message);
        }
    }

    const rootStyle = { color: TEXT_COLOR, padding: 8, display: "flex", flexDirection: "column", gap: 12 };
    return h(Util.ModalRoot, Object.assign({}, modalProps, { size: "medium" }),
        h(Util.ModalHeader, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" } },
                h("strong", null, tr("Make Smaller Copy", "Criar cópia menor")),
                h(Util.ModalCloseButton, { onClick: modalProps.onClose })
            )
        ),
        h(Util.ModalContent, { style: rootStyle },
            h("div", { style: { fontSize: 12, opacity: 0.75 } }, '"' + entry.name + '"' + (size ? " · " + formatMB(size) : "")),
            h("strong", { style: { color: TEXT_COLOR } }, tr("New size: about ", "Novo tamanho: cerca de ") + percent + "%" + (size ? " (≈" + formatMB(size * percent / 100) + ")" : "")),
            h("input", { type: "range", min: 10, max: 90, step: 1, value: percent, disabled: running, onChange: event => setPercent(Math.round(Number(event.target.value))) }),
            h("div", { style: { display: "flex", gap: 8 } },
                h("button", { style: buttonStyle({ flex: 1, background: mode === "fast" ? "var(--brand-500)" : undefined, color: mode === "fast" ? "white" : TEXT_COLOR }), disabled: running, onClick: () => setMode("fast") }, tr("Fast", "Rápido")),
                h("button", { style: buttonStyle({ flex: 1, background: mode === "best" ? "var(--brand-500)" : undefined, color: mode === "best" ? "white" : TEXT_COLOR }), disabled: running, onClick: () => setMode("best") }, tr("Best quality (slower)", "Melhor qualidade (mais lento)"))
            ),
            !running ? h("div", { style: { fontSize: 11, opacity: 0.7 } }, mode === "fast" ? tr("Fast re-encoding. Animated GIFs stay animated; videos become WebM.", "Reencode rápido. GIFs animados continuam animados; vídeos viram WebM.") : tr("Tries several encodings and keeps the closest result to the original. This can take much longer.", "Testa várias codificações e mantém o resultado mais próximo do original. Pode demorar mais.")) : null,
            h("button", { style: buttonStyle({ background: "var(--brand-500)", color: "white" }), disabled: running, onClick: () => void run() }, running ? tr("Compressing… Keep Kittycord open", "Comprimindo… Mantenha o Kittycord aberto") : tr("Create smaller copy", "Criar cópia menor")),
            status ? h("div", { style: { fontSize: 11, opacity: 0.8, whiteSpace: "pre-wrap" } }, status) : null
        )
    );
}

function openCompressModal(folder, entry) {
    Util.openModal(props => h(CompressModal, { modalProps: props, folder, entry }));
}
function SettingsContextMenu() {
    const radio = (group, id, label, checked, action, disabled) => h(Menu.MenuRadioItem, {
        key: id, id, group, label, checked, disabled, action
    });
    const checkbox = (id, label, checked, action) => h(Menu.MenuCheckboxItem, {
        id, label, checked, action
    });
    const sizes = [
        ["500", "500 MB"], ["1024", "1 GB"], ["2048", "2 GB"],
        ["4096", "4 GB"], ["unlimited", tr("Unlimited", "Ilimitado")]
    ];
    const columns = GRID_COLUMN_OPTIONS;

    return h(Menu.Menu, {
        navId: "vesper-gif-folders-settings-menu",
        "aria-label": "Vesper's GIF Folders Settings",
        onClose: () => ContextMenuApi.closeContextMenu()
    },
        h(Menu.MenuGroup, { label: tr("Language", "Idioma") },
            radio("gif-folders-language", "gif-folders-language-en", "English (ENG)", settings.language === "en", () => setSetting("language", "en")),
            radio("gif-folders-language", "gif-folders-language-pt", "Português (PT-BR)", settings.language === "pt", () => setSetting("language", "pt"))
        ),
        h(Menu.MenuSeparator, null),
        h(Menu.MenuGroup, { label: tr("Chat Bar Icon", "Ícone da barra de mensagem") },
            radio("gif-folders-chat-bar-icon", "gif-folders-chat-bar-icon-gorilla", tr("Gorilla 🦍 (banana 🍌 on hover)", "Gorila 🦍 (banana 🍌 ao passar)"), settings.chatBarIcon === "gorilla", () => setSetting("chatBarIcon", "gorilla")),
            radio("gif-folders-chat-bar-icon", "gif-folders-chat-bar-icon-folder", tr("Folder (classic)", "Pasta (clássico)"), settings.chatBarIcon === "folder", () => setSetting("chatBarIcon", "folder")),
            radio("gif-folders-chat-bar-icon", "gif-folders-chat-bar-icon-gif", '"GIF" text', settings.chatBarIcon === "gif", () => setSetting("chatBarIcon", "gif"))
        ),
        h(Menu.MenuSeparator, null),
        h(Menu.MenuGroup, { label: tr("Instant-Send Hotkey", "Atalho de envio instantâneo") },
            radio("gif-folders-instant-send", "gif-folders-instant-send-ctrl", tr("Hold Ctrl / Cmd + Click", "Segure Ctrl / Cmd + clique"), settings.instantSendModifier === "ctrl", () => setSetting("instantSendModifier", "ctrl")),
            radio("gif-folders-instant-send", "gif-folders-instant-send-shift", tr("Hold Shift + Click", "Segure Shift + clique"), settings.instantSendModifier === "shift", () => setSetting("instantSendModifier", "shift")),
            radio("gif-folders-instant-send", "gif-folders-instant-send-alt", tr("Hold Alt + Click", "Segure Alt + clique"), settings.instantSendModifier === "alt", () => setSetting("instantSendModifier", "alt"))
        ),
        h(Menu.MenuSeparator, null),
        h(Menu.MenuGroup, { label: tr("Appearance & Performance", "Aparência e desempenho") },
            checkbox("gif-folders-ui-animations", tr("Interface animations", "Animações da interface"), settings.enableUiAnimations, () => setSetting("enableUiAnimations", !settings.enableUiAnimations)),
            checkbox("gif-folders-pause-previews", tr("Pause GIF previews", "Pausar prévias de GIFs"), settings.pauseGifPreviews, () => setSetting("pauseGifPreviews", !settings.pauseGifPreviews))
        ),
        h(Menu.MenuSeparator, null),
        h(Menu.MenuGroup, { label: tr("Window Width", "Largura da janela") },
            checkbox("gif-folders-free-resize", tr("Free Resize", "Redimensionamento livre"), settings.freeResize, () => setSetting("freeResize", !settings.freeResize)),
            h(Menu.MenuControlItem, {
                id: "gif-folders-free-resize-tile-min",
                label: tr("Minimum GIF Size", "Tamanho mínimo do GIF") + " (" + settings.freeResizeTileMin + "px)",
                disabled: !settings.freeResize,
                control: (controlProps, ref) => h(Slider, Object.assign({}, controlProps, {
                    ref,
                    disabled: !settings.freeResize,
                    initialValue: settings.freeResizeTileMin,
                    minValue: 80,
                    maxValue: 200,
                    markers: [80, 100, 120, 140, 160, 180, 200],
                    stickToMarkers: false,
                    onValueChange: value => setSetting("freeResizeTileMin", Math.round(Number(value))),
                    onValueRender: value => Math.round(Number(value)) + "px"
                }))
            })
        ),
        h(Menu.MenuGroup, { label: tr("GIFs Per Row", "GIFs por linha") },
            ...columns.map(value => radio("gif-folders-grid-columns", "gif-folders-grid-columns-" + value, tr(value + " per row", value + " por linha"), settings.gridColumns === value, () => setSetting("gridColumns", value), settings.freeResize))
        ),
        h(Menu.MenuSeparator, null),
        checkbox("gif-folders-toggle-cache",
            tr("Cache GIFs Locally", "Armazenar GIFs em cache") + " (" + getMediaCacheSizeLabel() + ")",
            settings.enableCache,
            () => {
                const next = !settings.enableCache;
                setSetting("enableCache", next);
                if (!next && cacheStatsSnapshot && cacheStatsSnapshot.bytes > 0) {
                    toast(tr("Cache disabled. Use Clear cache to free existing space.", "Cache desativado. Use Limpar cache para liberar espaço existente."), "default");
                }
            }
        ),
        settings.enableCache
            ? h(Menu.MenuGroup, { label: tr("Local Cache Size Limit", "Limite do cache local") },
                ...sizes.map(([value, label]) => radio("gif-folders-max-cache-size", "gif-folders-max-cache-size-" + value, label, settings.maxCacheSize === value, () => setSetting("maxCacheSize", value)))
            )
            : null,
        h(Menu.MenuSeparator, null),
        h(Menu.MenuItem, {
            id: "gif-folders-clear-cache",
            label: tr("Clear cache", "Limpar cache") + " · " + getMediaCacheSizeLabel(),
            color: "danger",
            action: () => void clearMediaCache()
        })
    );
}

function openSettingsMenu(event) {
    if (event) {
        event.preventDefault?.();
        event.stopPropagation?.();
    }
    if (!ContextMenuApi || !Menu || !Menu.Menu || !Menu.MenuGroup || !Menu.MenuItem || !Menu.MenuSeparator || !Menu.MenuRadioItem || !Menu.MenuCheckboxItem || !Menu.MenuControlItem || !Slider) {
        if (managerRefresh) managerRefresh();
        return;
    }
    ContextMenuApi.openContextMenu(event, () => h(SettingsContextMenu, null));
}

function SettingsPanel({ onBack }) {
    const select = (label, key, options, disabled) => h("label", { style: { display: "flex", flexDirection: "column", gap: 5, minWidth: 180, flex: "1 1 180px", opacity: disabled ? 0.5 : 1 } },
        h("span", { style: { fontSize: 12, fontWeight: 700, color: TEXT_COLOR } }, label),
        h("select", { value: String(settings[key]), disabled: !!disabled, onChange: event => setSetting(key, event.target.value), style: inputStyle({ width: "100%" }) },
            options.map(option => h("option", { key: option.value, value: option.value }, option.label))
        )
    );
    const toggle = (label, key, description) => h("label", { style: { display: "flex", alignItems: "flex-start", gap: 9, padding: "8px 0", cursor: "pointer" } },
        h("input", { type: "checkbox", checked: !!settings[key], onChange: event => setSetting(key, event.target.checked), style: { marginTop: 3 } }),
        h("span", { style: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 } },
            h("span", { style: { fontSize: 13, fontWeight: 650, color: TEXT_COLOR } }, label),
            description ? h("span", { style: { fontSize: 11, opacity: 0.65 } }, description) : null
        )
    );

    return h("section", { style: { display: "flex", flexDirection: "column", gap: 12, padding: 12, border: "1px solid var(--border-subtle)", borderRadius: 10, background: "var(--background-secondary)" } },
        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 } },
            h("strong", { style: { color: TEXT_COLOR, fontSize: 16 } }, tr("Vesper's GIF Folders Settings", "Configurações de GIF Folders")),
            h("button", { style: buttonStyle(), onClick: onBack }, tr("Back to library", "Voltar à biblioteca"))
        ),
        h("div", { style: { display: "flex", flexWrap: "wrap", gap: 10 } },
            select(tr("Language", "Idioma"), "language", [{ value: "en", label: "English (ENG)" }, { value: "pt", label: "Português (PT-BR)" }]),
            select(tr("Chat Bar Icon", "Ícone da barra de mensagem"), "chatBarIcon", [
                { value: "gorilla", label: tr("Gorilla (banana on hover)", "Gorila (banana ao passar)") },
                { value: "folder", label: tr("Folder (classic)", "Pasta (clássico)") },
                { value: "gif", label: "\"GIF\" text" }
            ]),
            select(tr("Instant-Send Hotkey", "Atalho de envio instantâneo"), "instantSendModifier", [
                { value: "ctrl", label: tr("Ctrl / Cmd + Click", "Ctrl / Cmd + clique") },
                { value: "shift", label: "Shift + Click" },
                { value: "alt", label: "Alt + Click" }
            ])
        ),
        h("div", { style: { borderTop: "1px solid var(--border-subtle)", paddingTop: 8 } },
            h("strong", { style: { color: TEXT_COLOR, fontSize: 13 } }, tr("Appearance & Performance", "Aparência e desempenho")),
            toggle(tr("Interface animations", "Animações da interface"), "enableUiAnimations", tr("Use subtle transitions in the manager.", "Use transições sutis no gerenciador.")),
            toggle(tr("Pause GIF previews", "Pausar prévias de GIFs"), "pauseGifPreviews", tr("Reduce animated decoding while browsing.", "Reduz a decodificação de animações durante a navegação."))
        ),
        h("div", { style: { borderTop: "1px solid var(--border-subtle)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 7 } },
            h("strong", { style: { color: TEXT_COLOR, fontSize: 13 } }, "GIPHY Search"),
            h("label", { style: { display: "flex", flexDirection: "column", gap: 5 } },
                h("span", { style: { fontSize: 12, fontWeight: 650, color: TEXT_COLOR } }, tr("GIPHY API Key Override (optional)", "Substituição da chave GIPHY (opcional)")),
                h("input", { type: "password", value: settings.giphyApiKey || "", placeholder: tr("Leave blank to use Vesper's built-in key", "Deixe vazio para usar a chave integrada do Vesper"), onChange: event => setSetting("giphyApiKey", event.target.value), autoComplete: "off", spellCheck: false, style: inputStyle({ width: "100%" }) })
            ),
            h("a", { href: "https://developers.giphy.com/dashboard/", target: "_blank", rel: "noreferrer", style: { color: "var(--text-link)", fontSize: 11 } }, tr("Get your own GIPHY API key (optional)", "Obter sua própria chave GIPHY (opcional)")),
            h("span", { style: { fontSize: 11, opacity: 0.65 } }, tr("Vesper includes a built-in key for Kittycord. Leave this field empty for automatic setup. Search results are not stored in your Vesper library.", "O Vesper já inclui uma chave para o Kittycord. Deixe este campo vazio para configuração automática. Os resultados não são armazenados na biblioteca do Vesper."))
        ),
        h("div", { style: { borderTop: "1px solid var(--border-subtle)", paddingTop: 8 } },
            h("strong", { style: { color: TEXT_COLOR, fontSize: 13 } }, tr("Window Width", "Largura da janela")),
            toggle(tr("Free Resize", "Redimensionamento livre"), "freeResize", tr("Let the window width decide how many GIFs fit in each row.", "Deixa a largura da janela definir quantos GIFs cabem em cada linha.")),
            select(tr("GIFs Per Row", "GIFs por linha"), "gridColumns", GRID_COLUMN_OPTIONS.map(value => ({ value, label: tr(value + " per row", value + " por linha") })), settings.freeResize),
            h("label", { style: { display: "flex", flexDirection: "column", gap: 5, opacity: settings.freeResize ? 1 : 0.5 } },
                h("span", { style: { fontSize: 12, fontWeight: 700, color: TEXT_COLOR } }, tr("Minimum GIF Size", "Tamanho mínimo do GIF") + " (" + settings.freeResizeTileMin + "px)"),
                h("input", { type: "range", min: 80, max: 200, step: 1, value: settings.freeResizeTileMin, disabled: !settings.freeResize, onChange: event => setSetting("freeResizeTileMin", Math.round(Number(event.target.value))) })
            )
        ),
        h("div", { style: { borderTop: "1px solid var(--border-subtle)", paddingTop: 8 } },
            h("strong", { style: { color: TEXT_COLOR, fontSize: 13 } }, tr("Local Cache", "Cache local")),
            toggle(tr("Cache GIFs Locally", "Armazenar GIFs em cache"), "enableCache", tr("Cached media loads faster and can survive expired links.", "Mídias em cache carregam mais rápido e podem sobreviver a links expirados.")),
            select(tr("Local Cache Size Limit", "Limite do cache local"), "maxCacheSize", [
                { value: "500", label: "500 MB" },
                { value: "1024", label: "1 GB" },
                { value: "2048", label: "2 GB" },
                { value: "4096", label: "4 GB" },
                { value: "unlimited", label: tr("Unlimited", "Ilimitado") }
            ], !settings.enableCache),
            h("div", { style: { fontSize: 11, opacity: 0.7 } }, tr("Cache size: ", "Tamanho do cache: ") + getMediaCacheSizeLabel() + tr(". Each cached file is limited to 20 MB.", ". Cada arquivo em cache tem limite de 20 MB.")),
            h("button", { style: buttonStyle({ color: "var(--status-danger)" }), onClick: () => void clearMediaCache() }, tr("Clear cache", "Limpar cache"))
        )
    );
}

async function createStaticMediaPreview(blob) {
    const mimeType = (blob.type || "").toLowerCase();
    if (mimeType !== "image/gif" && mimeType !== "image/webp") return null;
    let decoder = null;
    let bitmap = null;
    try {
        const canvas = document.createElement("canvas");
        const Decoder = typeof window !== "undefined" ? window.ImageDecoder : null;
        if (Decoder) {
            decoder = new Decoder({ data: new Uint8Array(await blob.arrayBuffer()), type: mimeType });
            await decoder.tracks.ready;
            const decoded = await decoder.decode({ frameIndex: 0 });
            const frame = decoded.image;
            canvas.width = Math.max(1, frame.displayWidth || frame.codedWidth);
            canvas.height = Math.max(1, frame.displayHeight || frame.codedHeight);
            const context = canvas.getContext("2d");
            if (!context) return null;
            context.drawImage(frame, 0, 0, canvas.width, canvas.height);
            frame.close();
        } else {
            bitmap = await createImageBitmap(blob);
            canvas.width = Math.max(1, bitmap.width);
            canvas.height = Math.max(1, bitmap.height);
            const context = canvas.getContext("2d");
            if (!context) return null;
            context.drawImage(bitmap, 0, 0);
        }
        return await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    } catch (error) {
        console.warn("[Vesper GIF Folders] Static preview decoder unavailable:", error);
        return null;
    } finally {
        try { if (decoder) decoder.close(); } catch {}
        try { if (bitmap) bitmap.close(); } catch {}
    }
}

function minWidthForColumns(columns, tileSize = TILE_MIN_PX) {
    const count = Math.max(1, Number(columns) || 1);
    return count * tileSize + (count - 1) * 10 + 32 + CHROME_OVERHEAD_PX;
}

function findModalDialogElement() {
    if (typeof document === "undefined" || typeof document.querySelector !== "function") return null;
    const root = document.querySelector(".vesper-gif-folders-modal-root");
    if (!root) return null;
    if (root.getAttribute && (root.getAttribute("role") === "dialog" || root.getAttribute("role") === "alertdialog")) return root;
    if (root.closest) {
        const dialog = root.closest('[role="dialog"], [role="alertdialog"]');
        if (dialog) return dialog;
    }
    if (root.querySelector) {
        const nested = root.querySelector('[role="dialog"], [role="alertdialog"], [class*="size-lg"]');
        if (nested) return nested;
    }
    return root;
}

function observeTileVisibility(root, element, onChange) {
    if (typeof IntersectionObserver === "undefined") {
        onChange(true);
        return () => {};
    }

    let shared = sharedVisibilityObservers.get(root);
    if (!shared) {
        const callbacks = new Map();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
        }, { root, rootMargin: "300px" });
        shared = { observer, callbacks };
        sharedVisibilityObservers.set(root, shared);
    }

    shared.callbacks.set(element, onChange);
    shared.observer.observe(element);
    return () => {
        shared.callbacks.delete(element);
        shared.observer.unobserve(element);
        if (shared.callbacks.size === 0) {
            shared.observer.disconnect();
            sharedVisibilityObservers.delete(root);
        }
    };
}

function coverCrop(sourceWidth, sourceHeight, box) {
    if (!sourceWidth || !sourceHeight || sourceWidth <= 0 || sourceHeight <= 0 || !box?.w || !box?.h) return null;
    const boxRatio = box.w / box.h;
    let sourceCropWidth = sourceWidth;
    let sourceCropHeight = sourceHeight;
    if (sourceWidth / sourceHeight > boxRatio) sourceCropWidth = Math.max(1, Math.round(sourceHeight * boxRatio));
    else sourceCropHeight = Math.max(1, Math.round(sourceWidth / boxRatio));
    const sourceX = Math.floor((sourceWidth - sourceCropWidth) / 2);
    const sourceY = Math.floor((sourceHeight - sourceCropHeight) / 2);
    const scale = Math.min(1, box.w / sourceCropWidth);
    return {
        sx: sourceX, sy: sourceY, sw: sourceCropWidth, sh: sourceCropHeight,
        rw: Math.max(1, Math.round(sourceCropWidth * scale)),
        rh: Math.max(1, Math.round(sourceCropHeight * scale))
    };
}

function AnimatedCanvasImage({ label, blob, mimeType, onClick, onLoad, onError, paused, style }) {
    const React = getReact();
    const canvasRef = React.useRef(null);
    const callbacksRef = React.useRef({ onLoad, onError });
    callbacksRef.current = { onLoad, onError };
    const [targetBox, setTargetBox] = React.useState(null);

    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        let current = null;
        let growTimer = null;
        const measure = () => {
            const dpr = window.devicePixelRatio || 1;
            const width = Math.ceil(canvas.clientWidth * dpr);
            const height = Math.ceil(canvas.clientHeight * dpr);
            return width > 0 && height > 0 ? { w: width, h: height } : null;
        };
        const apply = box => {
            current = box;
            setTargetBox(box);
        };
        const initial = measure();
        if (initial) apply(initial);

        const ResizeObserverCtor = typeof window !== "undefined" ? window.ResizeObserver : null;
        if (!ResizeObserverCtor) return;
        const observer = new ResizeObserverCtor(() => {
            const box = measure();
            if (!box) return;
            if (!current) {
                apply(box);
                return;
            }
            if (box.w <= current.w * 1.25 && box.h <= current.h * 1.25) return;
            if (growTimer) clearTimeout(growTimer);
            growTimer = setTimeout(() => {
                const settled = measure();
                if (settled && current && (settled.w > current.w * 1.25 || settled.h > current.h * 1.25)) apply(settled);
            }, 300);
        });
        observer.observe(canvas);
        return () => {
            observer.disconnect();
            if (growTimer) clearTimeout(growTimer);
        };
    }, []);

    React.useEffect(() => {
        if (!targetBox) return;
        let cancelled = false;
        let timeoutId = null;
        let decoder = null;
        let errorReported = false;
        const frames = [];
        const frameDurations = [];
        const reportError = () => {
            if (errorReported || cancelled) return;
            errorReported = true;
            callbacksRef.current.onError?.();
        };

        (async () => {
            try {
                const ImageDecoderCtor = typeof window !== "undefined" ? window.ImageDecoder : null;
                if (!ImageDecoderCtor) {
                    reportError();
                    return;
                }
                if (ImageDecoderCtor.isTypeSupported && !(await ImageDecoderCtor.isTypeSupported(mimeType))) {
                    reportError();
                    return;
                }

                const bytes = new Uint8Array(await blob.arrayBuffer());
                if (cancelled) return;
                decoder = new ImageDecoderCtor({ data: bytes, type: mimeType });
                await decoder.tracks.ready;
                if (cancelled) return;
                const track = decoder.tracks.selectedTrack;
                const frameCount = paused ? 1 : Math.min(track?.frameCount || 1, MAX_DECODED_FRAMES);

                let crop;
                for (let index = 0; index < frameCount; index++) {
                    if (cancelled) break;
                    const decoded = await decoder.decode({ frameIndex: index });
                    const frame = decoded.image;
                    try {
                        if (cancelled) break;
                        if (crop === undefined) {
                            crop = coverCrop(
                                frame.displayWidth || frame.codedWidth || frame.width,
                                frame.displayHeight || frame.codedHeight || frame.height,
                                targetBox
                            );
                        }

                        let bitmap = null;
                        if (crop) {
                            try {
                                bitmap = await createImageBitmap(frame, crop.sx, crop.sy, crop.sw, crop.sh, {
                                    resizeWidth: crop.rw,
                                    resizeHeight: crop.rh,
                                    resizeQuality: "high"
                                });
                            } catch (error) {
                                if (index !== 0) throw error;
                                console.warn("[Vesper GIF Folders] Canvas preview couldn't crop the first frame; using its native size.", label, error);
                                crop = null;
                            }
                        }
                        bitmap ||= await createImageBitmap(frame);
                        frames.push(bitmap);
                        frameDurations.push(frame.duration || 0);
                    } finally {
                        try { frame.close(); } catch { /* already closed */ }
                    }
                }

                try { decoder?.close(); } catch { /* already closed */ }
                decoder = null;
                if (cancelled || frames.length === 0) {
                    frames.forEach(frame => { try { frame.close(); } catch { /* already closed */ } });
                    if (!cancelled) reportError();
                    return;
                }

                const canvas = canvasRef.current;
                if (!canvas) {
                    frames.forEach(frame => { try { frame.close(); } catch { /* already closed */ } });
                    return;
                }
                canvas.width = frames[0].width;
                canvas.height = frames[0].height;
                const context = canvas.getContext("2d");
                if (!context) {
                    frames.forEach(frame => { try { frame.close(); } catch { /* already closed */ } });
                    reportError();
                    return;
                }

                callbacksRef.current.onLoad?.();
                let frameIndex = 0;
                const drawFrame = () => {
                    if (cancelled) return;
                    try {
                        context.clearRect(0, 0, canvas.width, canvas.height);
                        context.drawImage(frames[frameIndex], 0, 0, canvas.width, canvas.height);
                        const rawDuration = frameDurations[frameIndex] ? frameDurations[frameIndex] / 1000 : 100;
                        const duration = Math.max(20, Math.min(rawDuration, 1000));
                        frameIndex = (frameIndex + 1) % frames.length;
                        if (!paused && frames.length > 1) timeoutId = setTimeout(drawFrame, duration);
                    } catch (error) {
                        console.warn("[Vesper GIF Folders] Canvas frame draw failed; falling back to an image element.", label, error);
                        reportError();
                    }
                };
                drawFrame();
            } catch (error) {
                console.warn("[Vesper GIF Folders] Canvas decoder unavailable for this media; falling back to an image element.", label, error);
                reportError();
            }
        })();

        return () => {
            cancelled = true;
            if (timeoutId) clearTimeout(timeoutId);
            frames.forEach(frame => { try { frame.close(); } catch { /* already closed */ } });
            try { decoder?.close(); } catch { /* already closed */ }
        };
    }, [blob, mimeType, targetBox, paused]);

    return h("canvas", { ref: canvasRef, onClick, draggable: false, style });
}

async function retryOneBrokenTile(id) {
    try {
        await brokenTileRetries.get(id)?.();
    } catch {
        // A single failed retry must not stop the other broken tiles.
    }
}

async function retryAllOtherBrokenTiles(excludeId) {
    if (retryAllInProgress) return;
    const ids = Array.from(brokenTileRetries.keys()).filter(id => id !== excludeId);
    if (!ids.length) return;

    retryAllInProgress = true;
    try {
        for (let index = 0; index < ids.length; index += RETRY_ALL_BATCH_SIZE) {
            const batch = ids.slice(index, index + RETRY_ALL_BATCH_SIZE);
            await Promise.all(batch.map(retryOneBrokenTile));
        }
    } finally {
        retryAllInProgress = false;
    }
}

function MediaTile({ entry, folder, onSend, onRename, onRemove, onTileContextMenu, selectionMode, selected, onToggleSelect, reorderable, isDragging, isDropTarget, onPointerDown }) {
    const React = getReact();
    const [isVisible, setIsVisible] = React.useState(false);
    const [heldBlob, setHeldBlob] = React.useState(null);
    const [objectUrl, setObjectUrl] = React.useState(null);
    const [hasStaticPreview, setHasStaticPreview] = React.useState(false);
    const [broken, setBroken] = React.useState(false);
    const [, setLoaded] = React.useState(false);
    const [restartTick, setRestartTick] = React.useState(0);
    const [bustBroken, setBustBroken] = React.useState(false);
    const [canvasFailed, setCanvasFailed] = React.useState(false);
    const [refreshState, setRefreshState] = React.useState("idle");
    const tileRef = React.useRef(null);

    const mediaHash = hashUrl(entry.mediaSrc);
    const cacheMeta = mediaMetaCache.get(mediaHash);
    const blob = isVisible ? (heldBlob || blobCache.get(mediaHash) || null) : null;
    const mimeType = (blob && blob.type) || (cacheMeta && cacheMeta.mimeType) || entry.contentType || "";
    const isVideo = (mimeType || "").startsWith("video/") || /\.(mp4|webm|mov|m4v|avi|mkv)(?:[?#]|$)/i.test(entry.mediaSrc);
    const isAnimatedImage = /^(image\/(?:gif|webp))$/i.test(mimeType) || /\.(gif|webp)(?:[?#]|$)/i.test(entry.mediaSrc);
    const hasCachedBytes = isLocalSrc(entry.mediaSrc) || mediaMetaCache.has(mediaHash) || pendingLegacy.has(mediaHash);
    const canUseCanvas = !!blob && !canvasFailed && !isVideo && (mimeType === "image/gif" || mimeType === "image/webp");
    const isUnpreviewable = !hasCachedBytes && !isVideo && !isDirectMediaUrl(entry.mediaSrc);

    React.useEffect(() => {
        const element = tileRef.current;
        const root = element && element.closest ? element.closest("[data-vesper-gif-grid]") : null;
        if (!element || !root) {
            setIsVisible(true);
            return;
        }
        return observeTileVisibility(root, element, setIsVisible);
    }, []);

    React.useEffect(() => {
        setHeldBlob(null);
        setObjectUrl(null);
        setHasStaticPreview(false);
        setBroken(false);
        setLoaded(false);
        setRestartTick(0);
        setBustBroken(false);
        setCanvasFailed(false);
        setRefreshState("idle");
    }, [entry.mediaSrc]);

    React.useEffect(() => {
        if (!isVisible) {
            setHeldBlob(null);
            return;
        }
        let cancelled = false;
        const load = async () => {
            try {
                const cached = await readCachedBlob(entry.mediaSrc);
                if (cancelled) return;
                if (cached) {
                    setHeldBlob(cached);
                    return;
                }
                if (!isLocalSrc(entry.mediaSrc) && settings.enableCache && !isUnpreviewable) {
                    // The live URL remains visible immediately; local caching warms in the background.
                    void cacheMedia(entry).then(async cachedNow => {
                        if (!cachedNow || cancelled) return;
                        const updated = await readCachedBlob(entry.mediaSrc);
                        if (!cancelled && updated) setHeldBlob(updated);
                    });
                }
            } catch (error) {
                console.warn("[Vesper GIF Folders] Couldn't warm a visible media tile:", entry.name, error);
            }
        };
        void load();
        return () => { cancelled = true; };
    }, [isVisible, entry.id, entry.mediaSrc, settings.enableCache, isUnpreviewable]);

    React.useEffect(() => {
        if (!isVisible || !blob || canUseCanvas) {
            setObjectUrl(null);
            setHasStaticPreview(false);
            return;
        }
        let cancelled = false;
        let createdUrl = null;
        const createPreviewUrl = async () => {
            let previewBlob = blob;
            if (settings.pauseGifPreviews && isAnimatedImage) {
                const still = await createStaticMediaPreview(blob);
                if (cancelled) return;
                if (still) {
                    previewBlob = still;
                    setHasStaticPreview(true);
                }
            }
            if (cancelled) return;
            createdUrl = URL.createObjectURL(previewBlob);
            setObjectUrl(createdUrl);
            setLoaded(true);
        };
        setObjectUrl(null);
        void createPreviewUrl().catch(error => {
            console.warn("[Vesper GIF Folders] Couldn't create a cached preview URL:", error);
        });
        return () => {
            cancelled = true;
            if (createdUrl) URL.revokeObjectURL(createdUrl);
        };
    }, [blob, isVisible, canUseCanvas, settings.pauseGifPreviews, isAnimatedImage, entry.mediaSrc, restartTick]);

    React.useEffect(() => {
        if (!isVisible || !isAnimatedImage || isVideo || broken || isUnpreviewable || canUseCanvas || settings.pauseGifPreviews) return;
        const interval = setInterval(() => {
            const meta = mediaMetaCache.get(hashUrl(entry.mediaSrc));
            if (!meta || meta.loopsForever !== true) setRestartTick(value => value + 1);
        }, RESTART_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [entry.mediaSrc, isVisible, isAnimatedImage, isVideo, broken, isUnpreviewable, canUseCanvas, settings.pauseGifPreviews]);

    function retry() {
        setBroken(false);
        setLoaded(false);
        setBustBroken(false);
        setCanvasFailed(false);
        setRefreshState("idle");
        setRestartTick(value => value + 1);
        return cacheMedia(entry, true);
    }

    React.useEffect(() => {
        if (!broken) return;
        brokenTileRetries.set(entry.id, retry);
        return () => { brokenTileRetries.delete(entry.id); };
    }, [broken, entry.id, entry.mediaSrc]);

    function clickPreview(event) {
        if (selectionMode) {
            event.preventDefault();
            event.stopPropagation();
            onToggleSelect?.(entry.id);
            return;
        }
        return onSend?.(event);
    }

    function handleRetryClick() {
        retry();
        void retryAllOtherBrokenTiles(entry.id);
    }

    function handlePreviewError() {
        if (!objectUrl && restartTick > 0 && !bustBroken) {
            setBustBroken(true);
            setLoaded(false);
            return;
        }
        if (!blob && isDiscordCdnUrl(entry.mediaSrc) && refreshState === "idle") {
            setRefreshState("trying");
            void refreshAttachmentUrl(entry.mediaSrc).then(fresh => {
                setRefreshState("done");
                if (fresh) {
                    void refreshEntryMediaUrl(entry.mediaSrc, fresh);
                    setBroken(false);
                    setLoaded(false);
                } else {
                    setBroken(true);
                }
            });
            return;
        }
        setBroken(true);
    }

    const directSrc = restartTick === 0 || bustBroken
        ? entry.mediaSrc
        : entry.mediaSrc + (entry.mediaSrc.includes("?") ? "&" : "?") + "_gfr=" + restartTick;
    const displaySrc = objectUrl || (isLocalSrc(entry.mediaSrc) ? EMPTY_PREVIEW_SRC : directSrc);
    const previewStyle = {
        width: "100%", height: 116, objectFit: "cover",
        background: "var(--background-tertiary)", borderRadius: 6,
        cursor: selectionMode ? "copy" : "pointer", opacity: selected ? 0.65 : 1,
        display: "block"
    };

    const preview = broken
        ? h("button", {
            type: "button",
            style: Object.assign({}, buttonStyle(), { minHeight: 116, width: "100%" }),
            onClick: handleRetryClick
        }, tr("Couldn't load preview · retry", "Falha ao carregar · tentar novamente"))
        : isUnpreviewable
            ? h("button", {
                type: "button",
                style: Object.assign({}, buttonStyle(), { minHeight: 116, width: "100%" }),
                onClick: () => window.open(entry.shareSrc, "_blank", "noopener,noreferrer")
            }, tr("Open original media", "Abrir mídia original"))
            : isVideo
                ? h("video", {
                    src: displaySrc, autoPlay: true, controls: false, muted: true, loop: true, playsInline: true,
                    onClick: clickPreview, onError: handlePreviewError, onLoadedData: () => setLoaded(true),
                    title: tr("Click to send", "Clique para enviar"), style: previewStyle
                })
                : canUseCanvas
                    ? h(AnimatedCanvasImage, {
                        label: entry.name, blob, mimeType, paused: !!settings.pauseGifPreviews,
                        onClick: clickPreview, onLoad: () => setLoaded(true),
                        onError: () => setCanvasFailed(true), style: previewStyle
                    })
                    : settings.pauseGifPreviews && isAnimatedImage && !hasStaticPreview
                        ? h("div", {
                            onClick: clickPreview,
                            title: tr("Preview paused until a still frame is available.", "Prévia pausada até um quadro estático estar disponível."),
                            style: Object.assign({}, previewStyle, { display: "flex", alignItems: "center", justifyContent: "center", opacity: 0.7 })
                        }, "Ⅱ")
                        : h("img", {
                            src: displaySrc, loading: "lazy", decoding: "async", alt: entry.name,
                            draggable: false, title: tr("Click to send", "Clique para enviar"),
                            onClick: clickPreview, onError: handlePreviewError, onLoad: () => setLoaded(true),
                            style: previewStyle
                        });

    return h("div", {
        ref: tileRef,
        "data-vesper-media-id": reorderable && !selectionMode ? entry.id : undefined,
        onPointerDown: event => {
            if (!reorderable || selectionMode || event.button !== 0) return;
            const { target } = event;
            if (target && target.closest && target.closest("button,input,select,textarea,a")) return;
            onPointerDown?.(event, entry.id);
        },
        onContextMenu: event => onTileContextMenu?.(event, entry, folder),
        style: {
            minWidth: 0, position: "relative", userSelect: "none", WebkitUserSelect: "none",
            border: selected ? "2px solid var(--brand-500)" : isDropTarget ? "2px dashed var(--brand-500)" : "1px solid var(--border-subtle)",
            borderRadius: 9, padding: 8, background: "var(--background-secondary)",
            opacity: isDragging ? 0.45 : selected ? 0.65 : 1,
            cursor: selectionMode ? "pointer" : reorderable ? "grab" : "default",
            transition: settings.enableUiAnimations ? "opacity 100ms ease, border-color 100ms ease" : "none"
        }
    },
        selectionMode ? h("button", {
            type: "button", "aria-label": selected ? tr("Deselect media", "Desmarcar mídia") : tr("Select media", "Selecionar mídia"),
            onClick: event => { event.stopPropagation(); onToggleSelect?.(entry.id); },
            style: Object.assign({}, buttonStyle({
                position: "absolute", zIndex: 2, top: 12, left: 12, padding: "3px 8px", borderRadius: 20,
                background: selected ? "var(--brand-500)" : "var(--background-primary)"
            }))
        }, selected ? "✓" : "○") : null,
        h("div", { style: { minHeight: 116, display: "flex", alignItems: "center", justifyContent: "center" } }, preview),
        h("div", {
            style: { marginTop: 7, fontSize: 12, fontWeight: 600, color: TEXT_COLOR, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
            title: entry.name
        }, entry.name),
        h("div", { style: { display: "flex", gap: 5, marginTop: 7, flexWrap: "wrap" } },
            h("button", { type: "button", style: buttonStyle({ flex: 1 }), onClick: onRename }, tr("Rename", "Renomear")),
            h("button", { type: "button", style: buttonStyle({ color: "var(--status-danger)" }), onClick: onRemove }, tr("Remove", "Remover"))
        )
    );
}

const GIPHY_CUSTOMER_ID_KEY = "GifFolders_giphy_customer_id_v1";
const GIPHY_PAGE_SIZE = 24;
const GIPHY_POWERED_BY_MARK = "data:image/gif;base64,R0lGODlhZACPANU/AMVOVnNycoSEhHkoyerq6tHR0U5OTiwsKwDT/6iopwkND///ogC76Zkz/1ZWNKlS/lL9mAD/ngDagwCStf//xhP/ol4mJv2WljH/rkoWfv//ndrahIVjpz/ckYct4f/Y1/7PjJ41/wDTfzwSZxwbG4+MdmVkPXHhqpSUk9TG4E7/uno31drao+JcXvt1d6tERP67uL29vZRN27Nr+WZmZo8//o79uz4+PlhYWP9mZv//mQD/mQDM/////wAAAP///yH/C1hNUCBEYXRhWE1QPD94cGFja2V0IGJlZ2luPSLvu78iIGlkPSJXNU0wTXBDZWhpSHpyZVN6TlRjemtjOWQiPz4gPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgNS42LWMwMTQgNzkuMTU2Nzk3LCAyMDE0LzA4LzIwLTA5OjUzOjAyICAgICAgICAiPiA8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiPiA8cmRmOkRlc2NyaXB0aW9uIHJkZjphYm91dD0iIiB4bWxuczp4bXA9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8iIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyIgeG1sbnM6eG1wTU09Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9tbS8iIHhtbG5zOnN0RXZ0PSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VFdmVudCMiIHhtbG5zOnN0UmVmPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VSZWYjIiB4bXA6Q3JlYXRvclRvb2w9IkFkb2JlIFBob3Rvc2hvcCBDUzUgTWFjaW50b3NoIiB4bXA6Q3JlYXRlRGF0ZT0iMjAxMy0wNC0zMFQxMjowMzo1My0wNDowMCIgeG1wOk1ldGFkYXRhRGF0ZT0iMjAxNS0wMS0xMlQxNzoyNzo1Ny0wNTowMCIgeG1wOk1vZGlmeURhdGU9IjIwMTUtMDEtMTJUMTc6Mjc6NTctMDU6MDAiIGRjOmZvcm1hdD0iaW1hZ2UvZ2lmIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOkEwRUFFQ0ZEOTJBNDExRTRCMTE3RDUzNzdBOTJERDJCIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOkEwRUFFQ0ZFOTJBNDExRTRCMTE3RDUzNzdBOTJERDJCIiB4bXBNTTpPcmlnaW5hbERvY3VtZW50SUQ9InhtcC5kaWQ6MDE4MDExNzQwNzIwNjgxMTkxMDlFMzlDMEE3QjEzNkIiPiA8eG1wTU06SGlzdG9yeT4gPHJkZjpTZXE+IDxyZGY6bGkgc3RFdnQ6YWN0aW9uPSJjcmVhdGVkIiBzdEV2dDppbnN0YW5jZUlEPSJ4bXAuaWlkOjAxODAxMTc0MDcyMDY4MTE5MTA5RTM5QzBBN0IxMzZCIiBzdEV2dDp3aGVuPSIyMDEzLTA0LTMwVDEyOjAzOjUzLTA0OjAwIiBzdEV2dDpzb2Z0d2FyZUFnZW50PSJBZG9iZSBQaG90b3Nob3AgQ1M1IE1hY2ludG9zaCIvPiA8cmRmOmxpIHN0RXZ0OmFjdGlvbj0ic2F2ZWQiIHN0RXZ0Omluc3RhbmNlSUQ9InhtcC5paWQ6MDI4MDExNzQwNzIwNjgxMTkxMDlFMzlDMEE3QjEzNkIiIHN0RXZ0OndoZW49IjIwMTMtMDQtMzBUMTI6MDQ6MjItMDQ6MDAiIHN0RXZ0OnNvZnR3YXJlQWdlbnQ9IkFkb2JlIFBob3Rvc2hvcCBDUzUgTWFjaW50b3NoIiBzdEV2dDpjaGFuZ2VkPSIvIi8+IDxyZGY6bGkgc3RFdnQ6YWN0aW9uPSJzYXZlZCIgc3RFdnQ6aW5zdGFuY2VJRD0ieG1wLmlpZDozZjEzNGEzYi1kODRhLTQ5ZDUtYWI5Ny1jZDkyNGU5ODM3NWYiIHN0RXZ0OndoZW49IjIwMTUtMDEtMTJUMTI6MjQ6NTUtMDU6MDAiIHN0RXZ0OnNvZnR3YXJlQWdlbnQ9IkFkb2JlIFBob3Rvc2hvcCBDQyAyMDE0IChNYWNpbnRvc2gpIiBzdEV2dDpjaGFuZ2VkPSIvIi8+IDwvcmRmOlNlcT4gPC94bXBNTTpIaXN0b3J5PiA8eG1wTU06RGVyaXZlZEZyb20gc3RSZWY6aW5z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";

async function getGiphyCustomerId(apiKey) {
    const stored = await DataStore.get(GIPHY_CUSTOMER_ID_KEY);
    if (typeof stored === "string" && stored && !stored.startsWith("vesper-")) return stored;
    const params = new URLSearchParams({ api_key: apiKey });
    const response = await fetch("https://api.giphy.com/v1/randomid?" + params.toString(), {
        method: "GET",
        cache: "no-store",
        credentials: "omit"
    });
    if (!response.ok) throw new Error("GIPHY could not issue an anonymous customer ID (HTTP " + response.status + ").");
    const payload = await response.json();
    const randomId = payload && payload.data && payload.data.random_id;
    if (typeof randomId !== "string" || !randomId) throw new Error("GIPHY returned an invalid anonymous customer ID.");
    await DataStore.set(GIPHY_CUSTOMER_ID_KEY, randomId);
    return randomId;
}

function GiphySearchModal({ modalProps }) {
    const React = getReact();
    const configuredApiKey = typeof settings.giphyApiKey === "string" ? settings.giphyApiKey.trim() : "";
    const effectiveApiKey = configuredApiKey || BUILT_IN_GIPHY_API_KEY;
    const [query, setQuery] = React.useState("");
    const [results, setResults] = React.useState([]);
    const [activeQuery, setActiveQuery] = React.useState("");
    const [offset, setOffset] = React.useState(0);
    const [totalCount, setTotalCount] = React.useState(0);
    const [loading, setLoading] = React.useState(false);
    const [loadingMore, setLoadingMore] = React.useState(false);
    const [error, setError] = React.useState("");
    const requestId = React.useRef(0);
    const activeController = React.useRef(null);
    const customerId = React.useRef("");
    const loadedIds = React.useRef(new Set());
    React.useEffect(() => () => {
        requestId.current++;
        activeController.current && activeController.current.abort();
    }, []);

    const trackAction = (gif, action) => {
        const trackingUrl = gif.analytics && gif.analytics[action] && gif.analytics[action].url;
        if (!trackingUrl || !customerId.current) return;
        try {
            const target = new URL(trackingUrl);
            target.searchParams.set("customer_id", customerId.current);
            target.searchParams.set("ts", String(Date.now()));
            void fetch(target.toString(), { method: "GET", mode: "no-cors", cache: "no-store", credentials: "omit" }).catch(() => {});
        } catch {}
    };

    const loadPage = React.useCallback(async (searchTerm, pageOffset, replace) => {
        const key = effectiveApiKey;
        if (!key) {
            setResults([]);
            setError("");
            setLoading(false);
            setLoadingMore(false);
            return;
        }
        if (searchTerm.length > 50) {
            setResults([]);
            setError(tr("GIPHY search terms must be 50 characters or fewer.", "A busca do GIPHY aceita até 50 caracteres."));
            setLoading(false);
            setLoadingMore(false);
            return;
        }
        if (replace) activeController.current?.abort();
        const currentRequest = replace ? ++requestId.current : requestId.current;
        const controller = new AbortController();
        activeController.current = controller;
        if (replace) {
            setLoading(true);
            setLoadingMore(false);
            setResults([]);
            setOffset(0);
            setTotalCount(0);
            setActiveQuery(searchTerm);
            setError("");
            loadedIds.current.clear();
        } else {
            setLoadingMore(true);
            setError("");
        }

        try {
            const id = customerId.current || await getGiphyCustomerId(key);
            if (currentRequest !== requestId.current) return;
            customerId.current = id;
            const params = new URLSearchParams({
                api_key: key,
                limit: String(GIPHY_PAGE_SIZE),
                offset: String(pageOffset),
                rating: "pg-13",
                bundle: "messaging_non_clips",
                lang: settings.language === "pt" ? "pt" : "en",
                customer_id: id
            });
            const searching = searchTerm.trim().length > 0;
            if (searching) params.set("q", searchTerm);
            const endpoint = searching ? "search" : "trending";
            const response = await fetch("https://api.giphy.com/v1/gifs/" + endpoint + "?" + params.toString(), {
                method: "GET",
                cache: "no-store",
                credentials: "omit",
                signal: controller.signal
            });
            if (currentRequest !== requestId.current) return;
            if (response.status === 429) throw new Error(tr("GIPHY rate limit reached. Please try again later.", "Limite de requisições do GIPHY atingido. Tente novamente mais tarde."));
            if (response.status === 401 || response.status === 403) throw new Error(tr("GIPHY rejected this API key. Check it in Vesper settings.", "O GIPHY rejeitou esta chave. Confira-a nas configurações do Vesper."));
            if (!response.ok) throw new Error(tr("GIPHY request failed (HTTP ", "A solicitação ao GIPHY falhou (HTTP ") + response.status + ").");
            const payload = await response.json();
            if (payload.meta && Number(payload.meta.status) >= 400) throw new Error(payload.meta.msg || tr("GIPHY returned an API error.", "O GIPHY retornou um erro de API."));
            const page = Array.isArray(payload.data) ? payload.data : [];
            if (currentRequest !== requestId.current) return;
            setResults(previous => replace ? page : previous.concat(page));
            setTotalCount(Number(payload.pagination && payload.pagination.total_count) || pageOffset + page.length);
            setOffset(pageOffset + page.length);
            setActiveQuery(searchTerm);
        } catch (loadError) {
            if (controller.signal.aborted || currentRequest !== requestId.current) return;
            setError(loadError && loadError.message ? loadError.message : tr("Couldn't contact GIPHY. Check your connection.", "Não foi possível acessar o GIPHY. Confira sua conexão."));
        } finally {
            if (currentRequest === requestId.current) {
                if (activeController.current === controller) activeController.current = null;
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [effectiveApiKey, settings.language]);

    React.useEffect(() => {
        if (!effectiveApiKey) return;
        const timer = window.setTimeout(() => { void loadPage(query, 0, true); }, query.trim() ? 500 : 250);
        return () => {
            window.clearTimeout(timer);
            activeController.current && activeController.current.abort();
        };
    }, [query, loadPage, effectiveApiKey, settings.language]);

    async function sendGiphyResult(gif) {
        if (!gif.url || !/^https:\/\/(?:www\.)?giphy\.com\//i.test(gif.url)) {
            toast(tr("This GIPHY result has no valid share link.", "Este resultado do GIPHY não possui um link válido."), "default");
            return;
        }
        const channel = Util.getCurrentChannel();
        if (!channel || !channel.id) {
            toast(tr("Couldn't find the current channel.", "Não foi possível encontrar o canal atual."), "critical");
            return;
        }
        trackAction(gif, "onclick");
        try {
            let pendingReply = null;
            try { pendingReply = PendingReplyModule && PendingReplyModule.getPendingReply ? PendingReplyModule.getPendingReply(channel.id) : null; } catch {}
            const replyReference = pendingReply && pendingReply.message && pendingReply.message.id ? {
                message_id: pendingReply.message.id,
                channel_id: pendingReply.message.channel_id || channel.id
            } : null;
            const replyGuildId = pendingReply && pendingReply.message && pendingReply.message.guild_id || channel.guild_id;
            if (replyReference && replyGuildId) replyReference.guild_id = replyGuildId;
            const body = { content: gif.url };
            if (replyReference) {
                body.message_reference = replyReference;
                body.allowed_mentions = { parse: ["users", "roles", "everyone"], replied_user: !!pendingReply.shouldMention };
            }
            await RestAPI.post({ url: "/channels/" + channel.id + "/messages", body });
            if (replyReference && FluxDispatcher && typeof FluxDispatcher.dispatch === "function") {
                try { FluxDispatcher.dispatch({ type: "DELETE_PENDING_REPLY", channelId: channel.id }); } catch {}
            }
            trackAction(gif, "onsent");
            toast(tr("GIF sent to chat.", "GIF enviado para o chat."), "success");
            modalProps.onClose();
        } catch (sendError) {
            console.error("[Vesper GIF Folders] Couldn't send GIPHY result:", sendError);
            toast(tr("Couldn't send this GIF. Check the Kittycord console.", "Não foi possível enviar este GIF. Consulte o console do Kittycord."), "critical");
        }
    }

    const hasMore = offset < totalCount && results.length > 0;
    const apiKeyReady = !!effectiveApiKey;

    return h(Util.ModalRoot, Object.assign({}, modalProps, {
        size: "large",
        className: "vesper-gif-folders-giphy-modal-root",
        style: { width: "min(900px, 92vw)", maxWidth: "92vw", maxHeight: "90vh", color: TEXT_COLOR }
    }),
        h(Util.ModalHeader, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, width: "100%" } },
                h("strong", { style: { fontSize: 17 } }, "GIPHY Search"),
                h("span", { style: { fontSize: 11, opacity: 0.65 } }, tr("Vesper's GIF discovery", "Pesquisa de GIFs da Vesper"))
            )
        ),
        h(Util.ModalContent, { style: { overflow: "auto", maxHeight: "82vh", color: TEXT_COLOR } },
            h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
                h("div", { style: { display: "flex", gap: 8, alignItems: "center" } },
                    h("input", {
                        type: "text",
                        value: query,
                        maxLength: 50,
                        placeholder: tr("Search GIFs on GIPHY…", "Pesquisar GIFs no GIPHY…"),
                        onChange: event => {
                            activeController.current && activeController.current.abort();
                            requestId.current++;
                            setQuery(event.target.value);
                            setResults([]);
                            setError("");
                            setOffset(0);
                        },
                        style: inputStyle({ flex: 1, minWidth: 0 })
                    }),
                    h("button", { style: buttonStyle(), disabled: !apiKeyReady || loading, onClick: () => { setQuery(""); } }, tr("Trending", "Em alta"))
                ),
                !apiKeyReady ? h("div", { style: { padding: 18, borderRadius: 10, background: "var(--background-secondary)", display: "flex", flexDirection: "column", gap: 8 } },
                    h("strong", null, tr("Connect GIPHY Search", "Conectar pesquisa GIPHY")),
                    h("span", { style: { fontSize: 13, opacity: 0.8 } }, tr("Vesper includes a built-in GIPHY key. You can optionally set your own override in Vesper Settings.", "O Vesper já inclui uma chave GIPHY. Opcionalmente, você pode informar uma chave própria nas configurações do Vesper.")),
                    h("a", { href: "https://developers.giphy.com/dashboard/", target: "_blank", rel: "noreferrer", style: { color: "var(--text-link)", fontSize: 13 } }, tr("Get your own GIPHY API key (optional)", "Obter sua própria chave GIPHY (opcional)"))
                ) : null,
                error ? h("div", { role: "alert", style: { color: "var(--status-danger)", fontSize: 13, padding: 8 } }, error) : null,
                apiKeyReady ? h("div", { style: { fontSize: 12, opacity: 0.7 } }, (activeQuery.trim() ? tr("Results for: ", "Resultados para: ") + activeQuery : tr("Trending GIFs", "GIFs em alta")) + (loading ? " · " + tr("Searching…", "Buscando…") : "")) : null,
                h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, maxHeight: "58vh", minHeight: 180, overflowY: "auto", padding: 2 } },
                    ...results.map(gif => {
                        const rendition = (gif.images && (gif.images.fixed_height_small || gif.images.fixed_height)) || {};
                        const previewUrl = rendition.mp4 || rendition.webp || rendition.url;
                        const isVideo = !!rendition.mp4;
                        const creator = gif.user && gif.user.username ? "@" + gif.user.username : "";
                        const source = gif.source_tld || "";
                        const credit = [creator, source].filter(Boolean).join(" · ");
                        const trackLoad = () => {
                            if (!loadedIds.current.has(gif.id)) {
                                loadedIds.current.add(gif.id);
                                trackAction(gif, "onload");
                            }
                        };
                        return h("div", { key: gif.id, style: { minWidth: 0, border: "1px solid var(--border-subtle)", borderRadius: 9, overflow: "hidden", background: "var(--background-secondary)", display: "flex", flexDirection: "column" } },
                            h("div", { style: { height: 132, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--background-tertiary)" } },
                                previewUrl ? (isVideo
                                    ? h("video", { src: previewUrl, autoPlay: true, loop: true, muted: true, playsInline: true, preload: "metadata", onLoadedData: trackLoad, style: { width: "100%", height: 132, objectFit: "cover" } })
                                    : h("img", { src: previewUrl, alt: gif.title || "GIPHY GIF", loading: "lazy", onLoad: trackLoad, style: { width: "100%", height: 132, objectFit: "cover" } })
                                ) : h("span", { style: { fontSize: 12, opacity: 0.65 } }, "GIPHY")
                            ),
                            h("div", { style: { padding: 8, display: "flex", flexDirection: "column", gap: 6, flex: 1 } },
                                h("span", { title: gif.title || "", style: { fontSize: 11, opacity: 0.8, minHeight: 28, overflow: "hidden" } }, gif.title || tr("Untitled GIF", "GIF sem título")),
                                credit ? h("span", { style: { fontSize: 10, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, credit) : h("span", { style: { height: 12 } }),
                                h("button", { style: buttonStyle({ width: "100%", justifyContent: "center" }), onClick: () => void sendGiphyResult(gif) }, tr("Send", "Enviar"))
                            )
                        );
                    })
                ),
                apiKeyReady && !loading && results.length === 0 && !error ? h("div", { style: { textAlign: "center", padding: 24, opacity: 0.7, fontSize: 13 } }, tr("No GIFs found. Try another search.", "Nenhum GIF encontrado. Tente outra busca.")) : null,
                hasMore ? h("div", { style: { display: "flex", justifyContent: "center" } },
                    h("button", { style: buttonStyle(), disabled: loadingMore || loading, onClick: () => void loadPage(activeQuery, offset, false) }, loadingMore ? tr("Loading…", "Carregando…") : tr("Load more", "Carregar mais"))
                ) : null,
                h("div", { style: { display: "flex", justifyContent: "flex-end", alignItems: "center", borderTop: "1px solid var(--border-subtle)", paddingTop: 8 } },
                    h("img", { src: GIPHY_POWERED_BY_MARK, alt: "Powered by GIPHY", style: { width: 100, height: "auto", maxHeight: 30, objectFit: "contain" } })
                )
            )
        )
    );
}

function openGiphySearchModal() {
    try {
        Util.openModal(props => h(GiphySearchModal, { modalProps: props }));
    } catch (error) {
        console.error("[Vesper GIF Folders] Couldn't open GIPHY Search:", error);
        toast("Couldn't open GIPHY Search.", "critical");
    }
}

function ManagerModal({ modalProps }) {
    const React = getReact();
    const names = getFolderNames();
    const [activeFolder, setActiveFolder] = React.useState(rememberedFolder && folders[rememberedFolder] ? rememberedFolder : (names[0] || ""));
    const [query, setQuery] = React.useState("");
    const [debouncedQuery, setDebouncedQuery] = React.useState("");
    const [selectionMode, setSelectionMode] = React.useState(false);
    const [selectedIds, setSelectedIds] = React.useState(new Set());
    const [moveDestination, setMoveDestination] = React.useState("");
    const [settingsView, setSettingsView] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [isFindingDuplicates, setIsFindingDuplicates] = React.useState(false);
    const [cacheStats, setCacheStats] = React.useState(cacheStatsSnapshot);
    const [modalWidth, setModalWidth] = React.useState(0);
    const [modalHeight, setModalHeight] = React.useState(0);
    const [gridMaxHeight, setGridMaxHeight] = React.useState(rememberedGridContentHeight || GRID_DEFAULT_MAX_HEIGHT_PX);
    const [draggedMediaId, setDraggedMediaId] = React.useState(null);
    const [dropTargetMediaId, setDropTargetMediaId] = React.useState(null);
    const [draggedFolder, setDraggedFolder] = React.useState(null);
    const [dropTargetFolder, setDropTargetFolder] = React.useState(null);
    const [renderVersion, forceUpdate] = React.useState(0);
    const fileInputRef = React.useRef(null);
    const folderInputRef = React.useRef(null);
    const mediaDragStartRef = React.useRef(null);
    const mediaDraggingRef = React.useRef(false);
    const mediaOverIdRef = React.useRef(null);
    const suppressMediaClickUntilRef = React.useRef(0);
    const folderDragStartRef = React.useRef(null);
    const folderDraggingRef = React.useRef(false);
    const folderOverNameRef = React.useRef(null);
    const suppressFolderClickUntilRef = React.useRef(0);
    const currentFolderRef = React.useRef(activeFolder);
    const baseModalWidthRef = React.useRef(null);
    const initialWidthAppliedRef = React.useRef(false);
    const resizeObserverRef = React.useRef(null);
    const lastPersistedSizeRef = React.useRef({ width: rememberedWidth, height: rememberedHeight, gridHeight: rememberedGridContentHeight });
    const refresh = () => forceUpdate(value => value + 1);
    managerRefresh = refresh;

    React.useEffect(() => () => {
        managerOpen = false;
        managerClose = null;
        managerRefresh = null;
        if (resizeObserverRef.current) resizeObserverRef.current.disconnect();
        resizeObserverRef.current = null;
    }, []);

    React.useEffect(() => {
        const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
        return () => clearTimeout(timer);
    }, [query]);

    React.useEffect(() => {
        if (!folders[activeFolder]) setActiveFolder(getFolderNames()[0] || "");
        else {
            rememberedFolder = activeFolder;
            void DataStore.set(REMEMBERED_FOLDER_KEY, activeFolder);
        }
    }, [activeFolder]);

    React.useEffect(() => {
        let cancelled = false;
        getMediaCacheStats().then(stats => {
            if (cancelled) return;
            cacheStatsSnapshot = stats;
            setCacheStats(stats);
        });
        return () => { cancelled = true; };
    }, []);

    React.useEffect(() => {
        const dialog = findModalDialogElement();
        if (!dialog || typeof dialog.getBoundingClientRect !== "function") return;
        if (baseModalWidthRef.current === null) {
            baseModalWidthRef.current = dialog.getBoundingClientRect().width || 640;
        }
        const columns = Number(settings.gridColumns) || 3;
        let targetWidth;
        if (!initialWidthAppliedRef.current && rememberedWidth) {
            targetWidth = rememberedWidth;
        } else {
            targetWidth = baseModalWidthRef.current + 180 + (settings.freeResize ? 0 : Math.max(0, columns - 3) * 150);
        }
        const minimum = settings.freeResize
            ? minWidthForColumns(1, Number(settings.freeResizeTileMin) || 80)
            : minWidthForColumns(columns);
        const viewportWidth = typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1920;
        targetWidth = Math.round(Math.min(viewportWidth * 0.96, Math.max(minimum, targetWidth)));
        initialWidthAppliedRef.current = true;
        rememberedWidth = targetWidth;
        setModalWidth(targetWidth);
        void DataStore.set(REMEMBERED_WIDTH_KEY, targetWidth);
    }, [settings.gridColumns, settings.freeResize, settings.freeResizeTileMin]);

    React.useEffect(() => {
        const dialog = findModalDialogElement();
        if (!dialog || typeof dialog.getBoundingClientRect !== "function") return;
        if (rememberedHeight) setModalHeight(rememberedHeight);
        if (rememberedGridContentHeight) setGridMaxHeight(Math.max(GRID_MIN_MAX_HEIGHT_PX, rememberedGridContentHeight));

        const ResizeObserverCtor = typeof window !== "undefined" ? window.ResizeObserver : null;
        if (!ResizeObserverCtor) return;
        let persistTimer = null;
        const observer = new ResizeObserverCtor(() => {
            if (persistTimer) clearTimeout(persistTimer);
            persistTimer = setTimeout(() => {
                if (!dialog.isConnected) return;
                const rect = dialog.getBoundingClientRect();
                const width = Math.round(rect.width);
                const height = Math.round(rect.height);
                const grid = typeof document !== "undefined" && document.querySelector
                    ? document.querySelector("[data-vesper-gif-grid]")
                    : null;
                let gridHeight = rememberedGridContentHeight || GRID_DEFAULT_MAX_HEIGHT_PX;
                if (grid && grid.getBoundingClientRect) {
                    const gridRect = grid.getBoundingClientRect();
                    const chrome = gridRect.top - rect.top;
                    gridHeight = Math.max(GRID_MIN_MAX_HEIGHT_PX, Math.round(rect.height - chrome - 28));
                }
                if (width > 0 && Math.abs(width - lastPersistedSizeRef.current.width) > 2) {
                    rememberedWidth = width;
                    lastPersistedSizeRef.current.width = width;
                    setModalWidth(width);
                    void DataStore.set(REMEMBERED_WIDTH_KEY, width);
                }
                if (height > 0 && Math.abs(height - lastPersistedSizeRef.current.height) > 2) {
                    rememberedHeight = height;
                    lastPersistedSizeRef.current.height = height;
                    setModalHeight(height);
                    void DataStore.set(REMEMBERED_HEIGHT_KEY, height);
                }
                if (gridHeight > 0 && Math.abs(gridHeight - lastPersistedSizeRef.current.gridHeight) > 3) {
                    rememberedGridContentHeight = gridHeight;
                    lastPersistedSizeRef.current.gridHeight = gridHeight;
                    setGridMaxHeight(gridHeight);
                    void DataStore.set(REMEMBERED_GRID_CONTENT_HEIGHT_KEY, gridHeight);
                }
            }, 160);
        });
        observer.observe(dialog);
        resizeObserverRef.current = observer;
        return () => {
            if (persistTimer) clearTimeout(persistTimer);
            observer.disconnect();
            resizeObserverRef.current = null;
        };
    }, []);

    React.useEffect(() => {
        if (!selectionMode) setSelectedIds(new Set());
    }, [activeFolder, selectionMode]);

    const currentFolder = folders[activeFolder] ? activeFolder : (getFolderNames()[0] || "");
    currentFolderRef.current = currentFolder;
    const isSearching = !!debouncedQuery;
    const columns = settings.freeResize
        ? "repeat(auto-fill,minmax(" + Number(settings.freeResizeTileMin) + "px,1fr))"
        : "repeat(" + Number(settings.gridColumns) + ",minmax(0,1fr))";
    const gridStyle = {
        display: "grid", gridTemplateColumns: columns, gap: 10, alignItems: "start",
        width: "100%", minWidth: 0, maxHeight: gridMaxHeight + "px",
        minHeight: GRID_MIN_MAX_HEIGHT_PX + "px",
        overflowY: "auto", overflowX: "hidden", padding: 2
    };
    const searchResults = React.useMemo(
        () => isSearching ? searchAllFolders(debouncedQuery).slice(0, MAX_SEARCH_RESULTS) : [],
        [isSearching, debouncedQuery, renderVersion]
    );
    const items = React.useMemo(
        () => isSearching
            ? searchResults.map(result => ({ folder: result.folder, entry: result.entry }))
            : (folders[currentFolder] || []).map(entry => ({ folder: currentFolder, entry })),
        [isSearching, searchResults, currentFolder, renderVersion]
    );
    const selectedCount = selectedIds.size;

    function handleMediaPointerDown(event, id) {
        mediaDragStartRef.current = { x: event.clientX, y: event.clientY, id };
        mediaDraggingRef.current = false;
        mediaOverIdRef.current = null;
        // Do not preventDefault here: Electron suppresses the synthesized click on the child preview.
    }

    function handleFolderPointerDown(event, name) {
        if (event.button !== 0) return;
        folderDragStartRef.current = { x: event.clientX, y: event.clientY, name };
        folderDraggingRef.current = false;
        folderOverNameRef.current = null;
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* window listeners are the fallback */ }
    }

    React.useEffect(() => {
        const threshold = 6;
        function onPointerMove(event) {
            const start = mediaDragStartRef.current;
            if (!start || selectionMode || isSearching) return;
            if (!mediaDraggingRef.current) {
                if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < threshold) return;
                mediaDraggingRef.current = true;
                event.preventDefault();
                setDraggedMediaId(start.id);
            }
            const element = document.elementFromPoint(event.clientX, event.clientY);
            const tile = element && element.closest ? element.closest("[data-vesper-media-id]") : null;
            const overId = tile && tile.getAttribute("data-vesper-media-id");
            const resolved = overId && overId !== start.id ? overId : null;
            mediaOverIdRef.current = resolved;
            setDropTargetMediaId(resolved);
        }
        function onPointerUp() {
            const start = mediaDragStartRef.current;
            if (start && mediaDraggingRef.current) {
                suppressMediaClickUntilRef.current = Date.now() + 350;
                if (mediaOverIdRef.current) {
                    void reorderGifInFolder(currentFolderRef.current, start.id, mediaOverIdRef.current).then(refresh);
                }
            }
            mediaDragStartRef.current = null;
            mediaDraggingRef.current = false;
            mediaOverIdRef.current = null;
            setDraggedMediaId(null);
            setDropTargetMediaId(null);
        }
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerUp);
        return () => {
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("pointercancel", onPointerUp);
        };
    }, [selectionMode, isSearching]);

    React.useEffect(() => {
        const threshold = 6;
        function onPointerMove(event) {
            const start = folderDragStartRef.current;
            if (!start) return;
            if (!folderDraggingRef.current) {
                if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < threshold) return;
                folderDraggingRef.current = true;
                event.preventDefault();
                setDraggedFolder(start.name);
            }
            const element = document.elementFromPoint(event.clientX, event.clientY);
            const tab = element && element.closest ? element.closest("[data-vesper-folder-name]") : null;
            const overName = tab && tab.getAttribute("data-vesper-folder-name");
            const resolved = overName && overName !== start.name ? overName : null;
            folderOverNameRef.current = resolved;
            setDropTargetFolder(resolved);
        }
        function onPointerUp() {
            const start = folderDragStartRef.current;
            if (start && folderDraggingRef.current) {
                suppressFolderClickUntilRef.current = Date.now() + 350;
                if (folderOverNameRef.current) {
                    void reorderFolder(start.name, folderOverNameRef.current).then(refresh);
                }
            }
            folderDragStartRef.current = null;
            folderDraggingRef.current = false;
            folderOverNameRef.current = null;
            setDraggedFolder(null);
            setDropTargetFolder(null);
        }
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerUp);
        return () => {
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("pointercancel", onPointerUp);
        };
    }, []);

    function toggleSelection(id) {
        setSelectedIds(previous => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function createFolder() {
        openFolderNameModal({
            title: tr("New folder", "Nova pasta"),
            subtitle: tr("Choose a name for your new GIF folder.", "Escolha um nome para sua nova pasta de GIFs."),
            onSubmit: async name => {
                if (folders[name]) throw new Error(tr("A folder with that name already exists.", "Já existe uma pasta com esse nome."));
                const previousOrder = folderOrder.slice();
                folders[name] = [];
                folderOrder = getFolderNames();
                try {
                    await persist();
                } catch (error) {
                    delete folders[name];
                    folderOrder = previousOrder;
                    throw error;
                }
                setActiveFolder(name);
                setSelectionMode(false);
                setSelectedIds(new Set());
                refresh();
            }
        });
    }

    function renameActiveFolder() {
        if (!currentFolder) return;
        openFolderNameModal({
            title: tr("Rename folder", "Renomear pasta"),
            subtitle: tr("Choose a new name for this folder.", "Escolha um novo nome para esta pasta."),
            initialValue: currentFolder,
            submitLabel: tr("Rename", "Renomear"),
            onSubmit: async next => {
                if (next === currentFolder) return true;
                if (folders[next]) throw new Error(tr("A folder with that name already exists.", "Já existe uma pasta com esse nome."));
                const order = getFolderNames();
                const oldEntries = folders[currentFolder];
                folders[next] = oldEntries;
                delete folders[currentFolder];
                folderOrder = order.map(name => name === currentFolder ? next : name);
                try {
                    await persist();
                } catch (error) {
                    delete folders[next];
                    folders[currentFolder] = oldEntries;
                    folderOrder = order;
                    throw error;
                }
                setActiveFolder(next);
                refresh();
            }
        });
    }

    async function deleteActiveFolder() {
        if (!currentFolder) return;
        const count = (folders[currentFolder] || []).length;
        if (!window.confirm(tr("Delete folder ", "Excluir a pasta ") + '"' + currentFolder + '" ' + tr("and its ", "e seus ") + count + tr(" saved item(s)? This cannot be undone.", " item(ns) salvos? Esta ação não pode ser desfeita."))) return;
        const removed = folders[currentFolder] || [];
        delete folders[currentFolder];
        folderOrder = getFolderNames().filter(name => name !== currentFolder);
        if (!Object.keys(folders).length) folders[DEFAULT_FOLDERS[0]] = [];
        await persist();
        for (const entry of removed) await deleteCacheIfUnused(entry.mediaSrc);
        setActiveFolder(getFolderNames()[0] || "");
        setSelectionMode(false);
        setSelectedIds(new Set());
        refresh();
    }

    async function renameEntry(folder, entry) {
        const raw = window.prompt(tr("Rename saved media", "Renomear mídia salva"), entry.name);
        if (!raw || !raw.trim()) return;
        await renameGifEntry(folder, entry.id, raw);
        refresh();
    }

    async function removeEntry(folder, entry) {
        if (!window.confirm(tr("Remove this media from the folder?", "Remover esta mídia da pasta?"))) return;
        const removed = await removeMultipleGifsFromFolder(folder, new Set([entry.id]));
        if (removed) toast(tr("Media removed from folder.", "Mídia removida da pasta."), "success");
        refresh();
    }

    async function findAndSelectDuplicates() {
        if (!currentFolder || (folders[currentFolder] || []).length < 2 || isFindingDuplicates) return;
        setIsFindingDuplicates(true);
        setSelectionMode(true);
        try {
            const duplicates = await findDuplicateIds(currentFolder);
            setSelectedIds(duplicates);
            toast(duplicates.size
                ? tr("Found ", "Encontrados ") + duplicates.size + tr(" duplicate item(s). Review before deleting.", " item(ns) duplicado(s). Revise antes de excluir.")
                : tr("No duplicates found.", "Nenhum duplicado encontrado."),
                duplicates.size ? "success" : "default");
        } catch (error) {
            console.error("[Vesper GIF Folders] Duplicate detection failed:", error);
            toast(tr("Couldn't finish duplicate detection. Check the console.", "Não foi possível concluir a busca por duplicados. Consulte o console."), "critical");
        } finally {
            setIsFindingDuplicates(false);
        }
    }

    async function moveSelected() {
        if (!selectedIds.size || !moveDestination) return;
        const result = await moveMultipleGifs(currentFolder, moveDestination, selectedIds);
        setSelectedIds(new Set());
        setSelectionMode(false);
        setMoveDestination("");
        toast(tr("Moved ", "Movidos ") + result.moved + tr(" item(s).", " item(ns).") + (result.skipped ? " · " + result.skipped + tr(" skipped.", " ignorados.") : ""), result.moved ? "success" : "default");
        refresh();
    }

    async function deleteSelected() {
        if (!selectedIds.size) return;
        const count = selectedIds.size;
        if (!window.confirm(tr("Delete ", "Excluir ") + count + tr(" selected item(s) from this folder? This cannot be undone.", " item(ns) selecionado(s) desta pasta? Esta ação não pode ser desfeita."))) return;
        const removed = await removeMultipleGifsFromFolder(currentFolder, selectedIds);
        setSelectedIds(new Set());
        setSelectionMode(false);
        toast(tr("Deleted ", "Excluídos ") + removed + tr(" item(s).", " item(ns)."), removed ? "success" : "default");
        refresh();
    }

    async function handleImportFiles(event) {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (!files.length) return;
        setBusy(true);
        try {
            const jsonFiles = files.filter(file => /\.json$/i.test(file.name));
            const mediaFiles = files.filter(file => MEDIA_EXT_RE.test(file.name));
            for (const file of jsonFiles) await importBackup(file);
            if (mediaFiles.length) await importMediaFiles(mediaFiles, currentFolder);
            const unsupported = files.length - jsonFiles.length - mediaFiles.length;
            if (unsupported) toast(tr("Ignored ", "Ignorados ") + unsupported + tr(" unsupported file(s).", " arquivo(s) não suportado(s)."), "warning");
            refresh();
        } catch (error) {
            console.error("[Vesper GIF Folders] Import failed:", error);
            toast(tr("Import failed: ", "Falha na importação: ") + (error && error.message ? error.message : String(error)), "critical");
        } finally {
            setBusy(false);
        }
    }

    async function handleImportFolder(event) {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (!files.length) return;
        setBusy(true);
        try {
            const mediaFiles = files.filter(file => MEDIA_EXT_RE.test(file.name));
            const folderForFile = file => {
                const relative = file.webkitRelativePath || file.name;
                const parts = relative.replace(/\\/g, "/").split("/").filter(Boolean);
                if (parts.length >= 3) return parts[1];
                if (parts.length === 2) return parts[0];
                return currentFolder;
            };
            await importMediaFiles(mediaFiles, folderForFile);
            refresh();
        } catch (error) {
            console.error("[Vesper GIF Folders] Folder import failed:", error);
            toast(tr("Folder import failed.", "Falha ao importar a pasta."), "critical");
        } finally {
            setBusy(false);
        }
    }

    async function backupLibrary() {
        setBusy(true);
        try { await exportLibrary(); }
        catch (error) { console.error(error); toast(tr("Backup failed. Check the console.", "Falha no backup. Consulte o console."), "critical"); }
        finally { setBusy(false); }
    }

    async function exportActiveFolder() {
        setBusy(true);
        try { await exportFolderToJson(currentFolder); }
        finally { setBusy(false); }
    }

    async function exportMediaFiles() {
        setBusy(true);
        try { await exportAllMedia(); }
        finally { setBusy(false); }
    }

    async function selectFolder(name) {
        setActiveFolder(name);
        rememberedFolder = name;
        await DataStore.set(REMEMBERED_FOLDER_KEY, name);
        setSelectedIds(new Set());
        setSelectionMode(false);
    }

    const modalStyle = {
        width: modalWidth ? modalWidth + "px" : undefined,
        height: modalHeight ? modalHeight + "px" : undefined,
        maxWidth: "96vw", maxHeight: "94vh",
        minWidth: settings.freeResize
            ? minWidthForColumns(1, Number(settings.freeResizeTileMin) || 80) + "px"
            : minWidthForColumns(Number(settings.gridColumns) || 3) + "px",
        minHeight: 300,
        resize: "both", overflow: "auto", color: TEXT_COLOR,
        position: "relative"
    };

    return h(Util.ModalRoot, Object.assign({}, modalProps, { size: "large", className: "vesper-gif-folders-modal-root", style: modalStyle }),
        h(Util.ModalHeader, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", width: "100%", alignItems: "center", gap: 10 } },
                h("div", { style: { flex: 1, minWidth: 0 } },
                    h("div", { style: { fontSize: 17, fontWeight: 750 } }, tr("Vesper's GIF Folders", "Pastas de GIFs da Vesper")),
                    h("div", { style: { fontSize: 11, opacity: 0.65 } }, tr("Your saved media library", "Sua biblioteca de mídias salvas"))
                ),
                h("button", { style: buttonStyle(), title: tr("Settings", "Configurações"), "aria-haspopup": "menu", onClick: () => setSettingsView(true), onContextMenu: event => openSettingsMenu(event) }, "⚙")
            )
        ),
        h(Util.ModalContent, { style: { color: TEXT_COLOR, overflow: "auto", maxHeight: "84vh" } },
            settingsView
                ? h(SettingsPanel, { onBack: () => setSettingsView(false) })
                : h("div", { style: { display: "flex", flexDirection: "column", gap: 10, animation: settings.enableUiAnimations ? "vesper-pop-in 120ms ease-out" : "none" } },
                    h("div", { className: "vesper-gif-folders-search-row", style: { display: "flex", gap: 8, alignItems: "center" } },
                        h("input", { type: "text", value: query, placeholder: tr("Search GIFs across all folders…", "Buscar GIFs em todas as pastas…"), onChange: event => { setQuery(event.target.value); setSelectionMode(false); setSelectedIds(new Set()); }, style: inputStyle({ flex: 1 }) }),
                        query ? h("button", { style: buttonStyle(), onClick: () => { setQuery(""); setDebouncedQuery(""); } }, "✕") : null,
                        h("button", { style: buttonStyle(), disabled: busy, onClick: () => fileInputRef.current && fileInputRef.current.click() }, tr("Import", "Importar")),
                        h("button", { style: buttonStyle(), onClick: () => openGiphySearchModal() }, "GIPHY Search")
                    ),
                    h("input", {
                        ref: fileInputRef, type: "file", multiple: true,
                        accept: ".json,.gif,.webp,.png,.jpg,.jpeg,.mp4,.webm,.mov,.m4v,.avi,.mkv,application/json,image/*,video/*",
                        style: { display: "none" }, onChange: handleImportFiles
                    }),
                    h("input", { ref: folderInputRef, type: "file", multiple: true, style: { display: "none" }, onChange: handleImportFolder, webkitdirectory: "", directory: "" }),
                    h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
                        h("strong", { style: { fontSize: 12, marginRight: 5 } }, isSearching ? tr("Search results", "Resultados da busca") : tr("Folders", "Pastas")),
                        ...names.map(name => h("button", {
                            key: name,
                            "data-vesper-folder-name": name,
                            onPointerDown: event => handleFolderPointerDown(event, name),
                            onClick: () => {
                                if (Date.now() < suppressFolderClickUntilRef.current) return;
                                void selectFolder(name);
                            },
                            style: Object.assign({}, buttonStyle({
                                padding: "7px 10px",
                                opacity: draggedFolder === name ? 0.45 : 1,
                                border: dropTargetFolder === name ? "2px dashed var(--brand-500)" : undefined
                            }), name === activeFolder && !isSearching ? { background: "var(--brand-500)", color: "white" } : {})
                        }, name + " · " + (folders[name] || []).length)),
                        h("button", { style: buttonStyle(), onClick: () => void createFolder() }, tr("+ New folder", "+ Nova pasta")),
                        !isSearching && currentFolder ? h("button", { style: buttonStyle(), onClick: () => void renameActiveFolder() }, tr("Rename folder", "Renomear pasta")) : null,
                        !isSearching && currentFolder ? h("button", { style: buttonStyle({ color: "var(--status-danger)" }), onClick: () => void deleteActiveFolder() }, tr("Delete folder", "Excluir pasta")) : null
                    ),
                    isSearching ? h("div", { style: { fontSize: 11, opacity: 0.7 } }, tr("Showing ", "Exibindo ") + items.length + tr(" result(s), up to 60.", " resultado(s), até 60.")) : null,
                    !isSearching ? h("div", { style: { display: "flex", gap: 7, flexWrap: "wrap", alignItems: "center" } },
                        h("button", { style: buttonStyle({ background: selectionMode ? "var(--brand-500)" : undefined, color: selectionMode ? "white" : TEXT_COLOR }), onClick: () => { setSelectionMode(value => !value); setSelectedIds(new Set()); } }, selectionMode ? tr("Cancel selection", "Cancelar seleção") : tr("Select multiple", "Selecionar vários")),
                        h("button", { style: buttonStyle(), disabled: (folders[currentFolder] || []).length < 2 || isFindingDuplicates, onClick: () => void findAndSelectDuplicates() }, isFindingDuplicates ? tr("Checking…", "Verificando…") : tr("Find duplicates", "Encontrar duplicados")),
                        h("button", { style: buttonStyle(), onClick: () => void importDiscordFavoriteGifs(currentFolder), disabled: !currentFolder }, tr("Import Discord favorites", "Importar favoritos do Discord"))
                    ) : null,
                    selectionMode ? h("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: 8, borderRadius: 8, background: "var(--background-secondary)" } },
                        h("strong", null, selectedCount + " " + tr("selected", "selecionados")),
                        h("select", { value: moveDestination, onChange: event => setMoveDestination(event.target.value), style: inputStyle({ flex: "1 1 160px" }) },
                            h("option", { value: "" }, tr("Move to folder…", "Mover para pasta…")),
                            ...names.filter(name => name !== currentFolder).map(name => h("option", { key: name, value: name }, name))
                        ),
                        h("button", { style: buttonStyle(), disabled: !selectedCount || !moveDestination, onClick: () => void moveSelected() }, tr("Move selected", "Mover selecionados")),
                        h("button", { style: buttonStyle({ color: "var(--status-danger)" }), disabled: !selectedCount, onClick: () => void deleteSelected() }, tr("Delete selected", "Excluir selecionados"))
                    ) : null,
                    h("div", { style: { display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center" } },
                        h("button", { style: buttonStyle(), disabled: busy, onClick: () => void backupLibrary() }, busy ? tr("Working…", "Processando…") : tr("Backup JSON", "Backup JSON")),
                        h("button", { style: buttonStyle(), disabled: busy || !currentFolder, onClick: () => void exportActiveFolder() }, tr("Export folder", "Exportar pasta")),
                        h("button", { style: buttonStyle(), disabled: busy, onClick: () => void exportMediaFiles() }, tr("Export media files", "Exportar arquivos de mídia")),
                        h("button", { style: buttonStyle(), disabled: busy, onClick: () => folderInputRef.current && folderInputRef.current.click() }, tr("Import exported folder", "Importar pasta exportada")),
                        h("span", { style: { fontSize: 11, opacity: 0.65, marginLeft: "auto" } }, cacheStats ? formatBytes(Math.max(0, cacheStats.bytes - cacheStats.pinnedBytes)) + " / " + (settings.maxCacheSize === "unlimited" ? tr("Unlimited", "Ilimitado") : formatBytes(getMaxTotalCacheBytes())) : tr("Checking cache…", "Verificando cache…"))
                    ),
                    items.length
                        ? h("div", { "data-vesper-gif-grid": "", style: Object.assign({}, gridStyle, { gridTemplateColumns: columns }) },
                            ...items.map(({ folder, entry }) => h(MediaTile, {
                                key: entry.id,
                                entry,
                                folder,
                                onSend: event => {
                                    if (Date.now() < suppressMediaClickUntilRef.current) return;
                                    return sendEntry(entry, event, modalProps.onClose);
                                },
                                onRename: () => void renameEntry(folder, entry),
                                onRemove: () => void removeEntry(folder, entry),
                                onTileContextMenu: openMediaContextMenu,
                                selectionMode: selectionMode && !isSearching,
                                selected: selectedIds.has(entry.id),
                                onToggleSelect: toggleSelection,
                                reorderable: !isSearching,
                                isDragging: draggedMediaId === entry.id,
                                isDropTarget: dropTargetMediaId === entry.id,
                                onPointerDown: handleMediaPointerDown
                            }))
                        )
                        : h("div", { style: { textAlign: "center", padding: "42px 12px", opacity: 0.7 } },
                            isSearching ? tr("No saved media matches your search.", "Nenhuma mídia salva corresponde à busca.") : tr("This folder is empty. Right-click an image, GIF or video in chat to save it here.", "Esta pasta está vazia. Clique com o botão direito em uma imagem, GIF ou vídeo no chat para salvá-lo aqui.")
                        )
                )
        )
    );
}

function openManager() {
    if (!ready || managerOpen) return;
    managerOpen = true;
    try {
        Util.openModal(props => {
            const close = () => {
                managerOpen = false;
                managerClose = null;
                props.onClose();
            };
            managerClose = close;
            return h(ManagerModal, { modalProps: Object.assign({}, props, { onClose: close }) });
        });
    } catch (error) {
        managerOpen = false;
        managerClose = null;
        console.error("[Vesper GIF Folders] Couldn't open manager:", error);
        toast("Couldn't open GIF Folders. Check the Kittycord console.", "critical");
    }
}

function toggleManagerShortcut(event) {
    if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || event.repeat || String(event.key).toLowerCase() !== "g") return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (managerOpen && managerClose) managerClose();
    else openManager();
}

function getChatBarGlyph(hovered) {
    switch (settings.chatBarIcon) {
        case "gorilla": return hovered ? "🍌" : "🦍";
        case "folder": return "📁";
        case "gif":
        default: return "GIF";
    }
}

function ChatBarButtonRender() {
    const React = getReact();
    const [hovered, setHovered] = React.useState(false);
    return h(ChatBarButton, {
        tooltip: "Vesper's GIF Folders",
        onClick: openManager,
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false)
    }, h("span", {
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
        style: { display: "inline-flex", width: 24, height: 24, alignItems: "center", justifyContent: "center", fontSize: settings.chatBarIcon === "gif" ? 12 : 18, fontWeight: 800 }
    }, getChatBarGlyph(hovered)));
}

function ChatBarIcon(props) {
    return h("span", Object.assign({
        style: { display: "inline-flex", width: 24, height: 24, alignItems: "center", justifyContent: "center", fontSize: settings.chatBarIcon === "gif" ? 12 : 18, fontWeight: 800 }
    }, props || {}), getChatBarGlyph(false));
}

export default definePlugin({
    name: "VesperGifFoldersKittycord",
    description: "Save GIFs, images and videos into folders, browse them in a chat manager, and move your library with portable JSON backups.",
    authors: [{ name: "Thunde", id: 0n }, { name: "Vesper", id: 0n }],
    tags: ["Media", "Utility"],
    settings: nativeSettings,
    dependencies: ["ChatInputButtonAPI"],
    startAt: StartAt.Init,

    chatBarButton: {
        render: ChatBarButtonRender,
        icon: ChatBarIcon
    },

    toolboxActions: {
        "Open Vesper's GIF Folders": openManager
    },

    contextMenus: {
        "message": addContextMenuItems,
        "image-context": addContextMenuItems,
        "video-context": addContextMenuItems
    },

    async start() {
        try {
            await loadFolders();
            const legacyGiphyKey = settings.giphyApiKey;
            const nativeGiphyKey = typeof nativeSettings.store.giphyApiKey === "string"
                ? nativeSettings.store.giphyApiKey.slice(0, 256)
                : "";
            if (nativeGiphyKey.trim()) {
                settings = normalizeSettings(Object.assign({}, settings, { giphyApiKey: nativeGiphyKey }));
            } else if (legacyGiphyKey.trim()) {
                settings = normalizeSettings(Object.assign({}, settings, { giphyApiKey: legacyGiphyKey }));
                nativeSettings.store.giphyApiKey = legacyGiphyKey;
            }
            await saveSettings();
            ready = true;
        } catch (error) {
            console.error("[Vesper GIF Folders] Failed to load library:", error);
            folders = {};
            for (const name of DEFAULT_FOLDERS) folders[name] = [];
            folderOrder = DEFAULT_FOLDERS.slice();
            ready = true;
            toast("GIF Folders opened with an empty library because stored data couldn't be read.", "warning");
        }
        keyListener = toggleManagerShortcut;
        window.addEventListener("keydown", keyListener, true);
    },

    stop() {
        ready = false;
        if (refreshFlushTimer) clearTimeout(refreshFlushTimer);
        refreshFlushTimer = null;
        for (const pending of pendingRefreshes.splice(0)) pending.resolve(null);
        if (keyListener) window.removeEventListener("keydown", keyListener, true);
        keyListener = null;
        if (managerClose) managerClose();
        managerClose = null;
        managerOpen = false;
        managerRefresh = null;
        for (const url of activeDownloadUrls) URL.revokeObjectURL(url);
        activeDownloadUrls.clear();
    }
});
