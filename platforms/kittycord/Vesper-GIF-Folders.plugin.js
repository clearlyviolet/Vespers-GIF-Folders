/*
 * Vesper's GIF Folders for Kittycord
 * Original GIF Folders work by Thunde; Kittycord port maintained by Vesper contributors.
 * Copyright (c) 2026 Vesper contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Plain JavaScript custom plugin. Kittycord evaluates .plugin.js files with
 * the Kittycord API object; imports, require and JSX are not available here.
 */

const Menu = Kittycord.Webpack.Common.Menu;
const showToast = Kittycord.Webpack.Common.showToast;
const DataStore = Kittycord.Api.DataStore;
const ChatBarButton = Kittycord.Api.ChatButtons.ChatBarButton;
const Util = Kittycord.Util;

function getReact() {
    const react = Kittycord.Webpack.Common.React;
    if (!react) throw new Error("Kittycord React is not ready yet.");
    return react;
}

function h(...args) {
    return getReact().createElement(...args);
}

const DATA_KEY = "GifFolders_data_v3";
const DATA_KEY_V2 = "GifFolders_data_v2";
const OLD_DATA_KEY = "GifFolders_data";
const FOLDER_ORDER_KEY = "GifFolders_folder_order_v1";
const MEDIA_META_PREFIX = "GifFolders_media_meta_v2:";
const MEDIA_DATA_PREFIX = "GifFolders_media_data_v2:";
const MAX_CACHE_BYTES = 20 * 1024 * 1024;
const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
const DEFAULT_FOLDERS = ["Favorites 1", "Favorites 2"];
const TEXT_COLOR = "var(--text-default, var(--header-primary, #f2f3f5))";

let folders = {};
let folderOrder = [];
let ready = false;
let managerOpen = false;
let managerClose = null;
let managerRefresh = null;
let keyListener = null;
const activeDownloadUrls = new Set();

function makeId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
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
    if (typeof shareSrc !== "string" || !/^https?:\/\//i.test(shareSrc)) return null;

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
        mediaSrc: typeof mediaSrc === "string" && /^https?:\/\//i.test(mediaSrc) ? mediaSrc : shareSrc,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 100) : defaultNameFromUrl(shareSrc),
        addedAt: typeof raw.addedAt === "number" ? raw.addedAt : Date.now(),
        contentType: typeof raw.contentType === "string" ? raw.contentType : ""
    };
}

async function loadFolders() {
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

async function readCachedBlob(url) {
    try {
        const value = await DataStore.get(dataKey(url));
        if (value instanceof Blob) return value;
        if (value instanceof ArrayBuffer) return new Blob([value]);
        if (ArrayBuffer.isView(value)) return new Blob([value]);
    } catch (error) {
        console.warn("[Vesper GIF Folders] Couldn't read cached media:", error);
    }
    return null;
}

async function cacheMedia(entry) {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        let response;
        try { response = await fetch(entry.mediaSrc, { credentials: "omit", signal: controller.signal }); }
        finally { clearTimeout(timeout); }
        if (!response.ok) return false;
        const length = Number(response.headers.get("content-length") || 0);
        if (length > MAX_CACHE_BYTES) return false;
        const blob = await response.blob();
        if (!blob.size || blob.size > MAX_CACHE_BYTES) return false;

        const mimeType = blob.type || entry.contentType || "application/octet-stream";
        const storedBlob = blob.type ? blob : new Blob([blob], { type: mimeType });
        const meta = { cachedAt: Date.now(), size: storedBlob.size, mimeType, src: entry.mediaSrc };
        await DataStore.setMany([[dataKey(entry.mediaSrc), storedBlob], [metaKey(entry.mediaSrc), meta]]);
        return true;
    } catch {
        return false;
    }
}

async function deleteCacheIfUnused(mediaSrc) {
    const hash = hashUrl(mediaSrc);
    const stillUsed = Object.values(folders).some(items => items.some(entry => hashUrl(entry.mediaSrc) === hash));
    if (!stillUsed) await DataStore.delMany([MEDIA_DATA_PREFIX + hash, MEDIA_META_PREFIX + hash]).catch(() => {});
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error || new Error("Could not read media"));
        reader.readAsDataURL(blob);
    });
}

async function dataUrlToBlob(value) {
    return (await fetch(value)).blob();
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

async function exportLibrary() {
    const output = {};
    let embedded = 0;
    let linkOnly = 0;
    for (const name of getFolderNames()) {
        output[name] = [];
        for (const entry of folders[name] || []) {
            const item = { name: entry.name, shareSrc: entry.shareSrc, mediaSrc: entry.mediaSrc, addedAt: entry.addedAt };
            let blob = await readCachedBlob(entry.mediaSrc);
            if (!blob) {
                await cacheMedia(entry);
                blob = await readCachedBlob(entry.mediaSrc);
            }
            if (blob && blob.size <= MAX_CACHE_BYTES) {
                item.dataUrl = await blobToDataUrl(blob);
                embedded++;
            } else linkOnly++;
            output[name].push(item);
        }
    }
    const payload = { type: "GifFoldersExport", version: 2, exportedAt: Date.now(), folders: output };
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob("Vespers-GIF-Folders-Backup-" + date + ".giffolders.json", new Blob([JSON.stringify(payload)], { type: "application/json" }));
    toast("Backup created: " + embedded + " media file(s) embedded, " + linkOnly + " link-only item(s).", "success");
}

async function importBackup(file) {
    if (file.size > MAX_IMPORT_BYTES) throw new Error("Backup exceeds the 200 MB import limit.");
    const payload = JSON.parse(await file.text());
    if (!payload || payload.type !== "GifFoldersExport" || !payload.folders || typeof payload.folders !== "object") {
        throw new Error("This file is not a GIF Folders backup.");
    }

    let added = 0;
    let embedded = 0;
    for (const [rawName, rawEntries] of Object.entries(payload.folders)) {
        const name = cleanFolderName(rawName);
        if (!name || !Array.isArray(rawEntries)) continue;
        if (!folders[name]) folders[name] = [];

        for (const raw of rawEntries) {
            const entry = normalizeEntry(raw);
            if (!entry || folders[name].some(existing => existing.shareSrc === entry.shareSrc)) continue;
            folders[name].push(entry);
            added++;
            if (typeof raw.dataUrl === "string" && raw.dataUrl.startsWith("data:")) {
                try {
                    const blob = await dataUrlToBlob(raw.dataUrl);
                    if (blob.size && blob.size <= MAX_CACHE_BYTES) {
                        const mimeType = blob.type || "application/octet-stream";
                        const meta = { cachedAt: Date.now(), size: blob.size, mimeType, src: entry.mediaSrc };
                        await DataStore.setMany([[dataKey(entry.mediaSrc), blob], [metaKey(entry.mediaSrc), meta]]);
                        embedded++;
                    }
                } catch (error) {
                    console.warn("[Vesper GIF Folders] Couldn't restore embedded media:", error);
                }
            }
        }
    }
    await persist();
    toast("Imported " + added + " item(s); restored " + embedded + " embedded media file(s).", "success");
    if (managerRefresh) managerRefresh();
}

async function saveMediaToFolder(folder, candidate) {
    if (!ready) return toast("GIF Folders is still loading.", "warning");
    if (!folders[folder]) folders[folder] = [];
    if (folders[folder].some(entry => entry.shareSrc === candidate.shareSrc)) return toast("Already saved in " + folder + ".", "default");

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
    toast("Saved to " + folder + ".", "success");
    void cacheMedia(entry);
    if (managerRefresh) managerRefresh();
}

function addContextMenuItems(children, props) {
    if (!ready || !Array.isArray(children)) return;
    const candidates = candidatesFromProps(props);
    if (!candidates.length) return;
    const MenuItem = Menu.MenuItem;

    const candidateMenus = candidates.length === 1
        ? getFolderNames().map(folder => h(MenuItem, {
            key: folder,
            id: "vesper-save-" + folder.replace(/[^a-z0-9]/gi, "-"),
            label: folder,
            action: () => void saveMediaToFolder(folder, candidates[0])
        }))
        : candidates.map((candidate, index) => h(MenuItem, {
            key: index,
            id: "vesper-candidate-" + index,
            label: candidate.name || ("Media " + (index + 1))
        }, getFolderNames().map(folder => h(MenuItem, {
            key: folder,
            id: "vesper-candidate-" + index + "-" + folder.replace(/[^a-z0-9]/gi, "-"),
            label: folder,
            action: () => void saveMediaToFolder(folder, candidate)
        }))));

    children.push(h(MenuItem, {
        key: "vesper-gif-folders-save",
        id: "vesper-gif-folders-save",
        label: "Save to Vesper's GIF Folders"
    }, candidateMenus));
}

function buttonStyle(extra) {
    return Object.assign({
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: "8px 11px",
        background: "var(--background-secondary)",
        color: TEXT_COLOR,
        cursor: "pointer",
        fontSize: 12,
        fontWeight: 600
    }, extra || {});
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

function Icon(props) {
    return h("span", {
        style: Object.assign({
            display: "inline-flex",
            width: 24,
            height: 24,
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12,
            fontWeight: 800,
            letterSpacing: -0.5
        }, props || {})
    }, "GIF");
}

function MediaTile({ entry, onSend, onRename, onRemove }) {
    const React = getReact();
    const [src, setSrc] = React.useState(entry.mediaSrc);
    React.useEffect(() => {
        let objectUrl = null;
        let cancelled = false;
        readCachedBlob(entry.mediaSrc).then(blob => {
            if (!blob || cancelled) return;
            objectUrl = URL.createObjectURL(blob);
            setSrc(objectUrl);
        });
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [entry.id, entry.mediaSrc]);

    const isVideo = (entry.contentType || "").startsWith("video/") || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(entry.mediaSrc);
    const sendOnClick = event => onSend(event);
    const previewStyle = { width: "100%", height: 112, objectFit: "contain", background: "var(--background-tertiary)", borderRadius: 6, cursor: "pointer" };
    const preview = isVideo
        ? h("video", { src, autoPlay: true, controls: false, muted: true, loop: true, playsInline: true, onClick: sendOnClick, title: "Click to send", style: previewStyle })
        : h("img", { src, loading: "lazy", alt: entry.name, title: "Click to send", onClick: sendOnClick, style: previewStyle });

    return h("div", { style: { minWidth: 0, border: "1px solid var(--border-subtle)", borderRadius: 9, padding: 8, background: "var(--background-secondary)" } },
        h("div", { style: { minHeight: 112, display: "flex", alignItems: "center", justifyContent: "center" } }, preview),
        h("div", { style: { marginTop: 7, fontSize: 12, fontWeight: 600, color: TEXT_COLOR, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, entry.name),
        h("div", { style: { display: "flex", gap: 5, marginTop: 7, flexWrap: "wrap" } },
            h("button", { style: buttonStyle(), onClick: onRename }, "Rename"),
            h("button", { style: buttonStyle({ color: "var(--status-danger)" }), onClick: onRemove }, "Remove")
        )
    );
}

function ManagerModal({ modalProps }) {
    const React = getReact();
    const [activeFolder, setActiveFolder] = React.useState(getFolderNames()[0] || "");
    const [query, setQuery] = React.useState("");
    const [newFolder, setNewFolder] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const [, forceUpdate] = React.useState(0);
    const inputRef = React.useRef(null);
    const refresh = () => forceUpdate(value => value + 1);
    managerRefresh = refresh;

    React.useEffect(() => {
        return () => {
            managerOpen = false;
            managerClose = null;
            managerRefresh = null;
        };
    }, []);

    React.useEffect(() => {
        if (!folders[activeFolder]) setActiveFolder(getFolderNames()[0] || "");
    }, [activeFolder]);

    const names = getFolderNames();
    const currentItems = (folders[activeFolder] || []).filter(entry =>
        !query || entry.name.toLowerCase().includes(query.toLowerCase()) || entry.shareSrc.toLowerCase().includes(query.toLowerCase())
    );

    async function addFolder() {
        const name = cleanFolderName(newFolder);
        if (!name) return;
        if (folders[name]) return toast("A folder with that name already exists.", "warning");
        folders[name] = [];
        folderOrder.push(name);
        await persist();
        setNewFolder("");
        setActiveFolder(name);
        refresh();
    }

    async function renameFolder() {
        const next = cleanFolderName(window.prompt("Rename folder", activeFolder));
        if (!next || next === activeFolder || folders[next]) return;
        folders[next] = folders[activeFolder];
        delete folders[activeFolder];
        folderOrder = folderOrder.map(name => name === activeFolder ? next : name);
        await persist();
        setActiveFolder(next);
        refresh();
    }

    async function deleteFolder() {
        if (!activeFolder || !window.confirm("Delete folder \"" + activeFolder + "\" and its saved entries?")) return;
        const removed = folders[activeFolder] || [];
        delete folders[activeFolder];
        folderOrder = folderOrder.filter(name => name !== activeFolder);
        if (!Object.keys(folders).length) folders[DEFAULT_FOLDERS[0]] = [];
        await persist();
        for (const entry of removed) await deleteCacheIfUnused(entry.mediaSrc);
        setActiveFolder(getFolderNames()[0] || "");
        refresh();
    }

    async function removeEntry(entry) {
        folders[activeFolder] = (folders[activeFolder] || []).filter(item => item.id !== entry.id);
        await persist();
        await deleteCacheIfUnused(entry.mediaSrc);
        refresh();
    }


    function uploadFilename(entry, blob) {
        let filename = "";
        try {
            filename = decodeURIComponent(new URL(entry.mediaSrc).pathname.split("/").pop() || "");
        } catch {
            // Use the content type below when the URL has no usable filename.
        }

        const extensions = {
            "image/gif": "gif",
            "image/webp": "webp",
            "image/png": "png",
            "image/jpeg": "jpg",
            "video/mp4": "mp4",
            "video/webm": "webm",
            "video/quicktime": "mov"
        };
        const mimeExtension = extensions[(blob.type || "").toLowerCase()];
        if (mimeExtension) {
            filename = "vesper-media." + mimeExtension;
        } else if (!/\.(gif|webp|png|jpe?g|mp4|webm|mov)$/i.test(filename)) {
            filename = "vesper-media.bin";
        }

        return filename.replace(/[^a-z0-9._-]/gi, "_").slice(0, 120) || "vesper-media.bin";
    }

    async function fetchUploadBlob(url) {
        if (!url) return null;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(url, { credentials: "omit", signal: controller.signal });
            if (!response.ok) return null;
            const length = Number(response.headers.get("content-length") || 0);
            if (length > MAX_CACHE_BYTES) return null;
            const blob = await response.blob();
            return blob.size > 0 && blob.size <= MAX_CACHE_BYTES ? blob : null;
        } catch {
            return null;
        } finally {
            clearTimeout(timeout);
        }
    }

    function isAnimatedSafeUpload(entry, blob, sourceUrl) {
        if ((blob.type || "").toLowerCase() !== "image/webp") return true;
        try {
            const source = new URL(sourceUrl || entry.mediaSrc);
            const original = new URL(entry.shareSrc);
            const preview = new URL(entry.mediaSrc);
            const originalIsWebp = /\.webp$/i.test(original.pathname);
            const sourceIsAnimated = source.searchParams.get("animated") === "true";
            const previewIsAnimated = preview.searchParams.get("animated") === "true";
            const sourceIsOriginal = source.origin === original.origin && source.pathname === original.pathname;
            // A WebP proxy without animated=true may be a single-frame rendition
            // of a GIF. The preview flag only validates bytes fetched from that
            // preview URL, never a separate request to the original share URL.
            return originalIsWebp || sourceIsAnimated || (!sourceIsOriginal && previewIsAnimated);
        } catch {
            return false;
        }
    }

    async function sendAsFreshAttachment(channelId, entry) {
        try {
            let blob = await fetchUploadBlob(entry.shareSrc);
            if (blob && !isAnimatedSafeUpload(entry, blob, entry.shareSrc)) blob = null;

            // If the original signed URL is expired or blocked, fall back to a cached
            // copy only when it is known to preserve animation. A static proxy WebP
            // is deliberately rejected so the caller can send the original link.
            if (!blob) {
                const cached = await readCachedBlob(entry.mediaSrc);
                if (cached && isAnimatedSafeUpload(entry, cached, entry.mediaSrc)) blob = cached;
            }
            if (!blob && isDiscordAttachmentUrl(entry.shareSrc)) {
                await cacheMedia(entry);
                const cached = await readCachedBlob(entry.mediaSrc);
                if (cached && isAnimatedSafeUpload(entry, cached, entry.mediaSrc)) blob = cached;
            }
            if (!blob || !blob.size || blob.size > MAX_CACHE_BYTES) return false;

            const filename = uploadFilename(entry, blob);
            const payload = {
                content: "",
                attachments: [{ id: "0", filename }]
            };
            const formData = new FormData();
            formData.append("payload_json", JSON.stringify(payload));
            formData.append("files[0]", blob, filename);

            await Kittycord.Webpack.Common.RestAPI.post({
                url: "/channels/" + channelId + "/messages",
                body: formData
            });
            return true;
        } catch (error) {
            console.warn("[Vesper GIF Folders] Couldn't upload cached media; falling back to its link:", error);
            return false;
        }
    }

    async function sendEntry(entry, clickEvent) {
        const channel = Util.getCurrentChannel();
        if (!channel || !channel.id) {
            toast("Couldn't find the current channel.", "critical");
            return;
        }
        const keepManagerOpen = !!(clickEvent && (clickEvent.ctrlKey || clickEvent.metaKey));

        try {
            const uploaded = isDiscordAttachmentUrl(entry.shareSrc) ? await sendAsFreshAttachment(channel.id, entry) : false;
            if (!uploaded) {
                await Util.sendMessage(channel.id, { content: entry.shareSrc });
            }
            if (!keepManagerOpen) modalProps.onClose();
            toast(keepManagerOpen ? "Media sent. The folder manager remains open." : "Media sent to chat.", "success");
        } catch (error) {
            console.error("[Vesper GIF Folders] Couldn't send media:", error);
            toast("Couldn't send media to chat. Check the Kittycord console for details.", "critical");
        }
    }

    function renameEntry(entry) {
        const name = window.prompt("Rename saved media", entry.name);
        if (!name || !name.trim()) return;
        entry.name = name.trim().slice(0, 100);
        persist().then(refresh);
    }

    async function backup() {
        setBusy(true);
        try { await exportLibrary(); }
        catch (error) { toast("Backup failed: " + error.message, "error"); }
        finally { setBusy(false); }
    }

    async function importFile(file) {
        setBusy(true);
        try { await importBackup(file); refresh(); }
        catch (error) { toast("Import failed: " + error.message, "error"); }
        finally { setBusy(false); }
    }

    return h(Util.ModalRoot, Object.assign({}, modalProps, { size: "large" }),
        h(Util.ModalHeader, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", alignItems: "center", gap: 12, width: "100%" } },
                h("div", { style: { flex: 1, minWidth: 0 } },
                    h("div", { style: { fontSize: 18, fontWeight: 700 } }, "Vesper's GIF Folders"),
                    h("div", { style: { fontSize: 12, opacity: 0.65 } }, "Kittycord edition")
                ),
                h(Util.ModalCloseButton, { onClick: modalProps.onClose })
            )
        ),
        h(Util.ModalContent, { style: { color: TEXT_COLOR } },
            h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", paddingBottom: 12 } },
                h("input", { type: "text", value: query, placeholder: "Search saved media…", onChange: event => setQuery(event.target.value), style: inputStyle({ flex: "1 1 180px" }) }),
                h("button", { style: buttonStyle(), disabled: busy, onClick: backup }, busy ? "Creating backup…" : "Backup JSON"),
                h("button", { style: buttonStyle(), disabled: busy, onClick: () => inputRef.current && inputRef.current.click() }, "Import JSON"),
                h("input", {
                    ref: inputRef,
                    type: "file",
                    accept: ".json,application/json",
                    style: { display: "none" },
                    onChange: event => {
                        const file = event.target.files && event.target.files[0];
                        event.target.value = "";
                        if (file) void importFile(file);
                    }
                })
            ),
            h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", paddingBottom: 12 } },
                names.map(name => h("button", {
                    key: name,
                    style: Object.assign({}, buttonStyle(), name === activeFolder ? { background: "var(--brand-500)", color: "white" } : {}),
                    onClick: () => setActiveFolder(name)
                }, name)),
                h("button", { style: buttonStyle(), onClick: renameFolder, disabled: !activeFolder }, "Rename"),
                h("button", { style: buttonStyle({ color: "var(--status-danger)" }), onClick: deleteFolder, disabled: !activeFolder }, "Delete")
            ),
            h("div", { style: { display: "flex", gap: 8, paddingBottom: 14 } },
                h("input", { type: "text", value: newFolder, placeholder: "New folder name", onChange: event => setNewFolder(event.target.value), onKeyDown: event => { if (event.key === "Enter") void addFolder(); }, style: inputStyle({ flex: 1 }) }),
                h("button", { style: buttonStyle(), onClick: addFolder }, "Add folder")
            ),
            currentItems.length
                ? h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 10 } },
                    currentItems.map(entry => h(MediaTile, {
                        key: entry.id,
                        entry,
                        onSend: event => sendEntry(entry, event),
                        onRename: () => renameEntry(entry),
                        onRemove: () => void removeEntry(entry)
                    }))
                )
                : h("div", { style: { textAlign: "center", padding: "42px 12px", opacity: 0.65 } }, query ? "No saved media matches your search." : "This folder is empty. Right-click an image, GIF or video in chat to save it here.")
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

function ChatBarButtonRender() {
    return h(ChatBarButton, { tooltip: "Vesper's GIF Folders", onClick: openManager }, h("span", {
        style: { display: "inline-flex", width: 24, height: 24, alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800 }
    }, "GIF"));
}

function ChatBarIcon(props) {
    return h("span", Object.assign({ style: { display: "inline-flex", width: 24, height: 24, alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800 } }, props || {}), "GIF");
}

module.exports = definePlugin({
    name: "VesperGifFoldersKittycord",
    description: "Save GIFs, images and videos into folders, browse them in a chat manager, and move your library with portable JSON backups.",
    authors: [{ name: "Thunde", id: 0n }, { name: "Vesper", id: 0n }],
    tags: ["Media", "Utility"],
    dependencies: ["ChatInputButtonAPI"],
    startAt: "Init",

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
