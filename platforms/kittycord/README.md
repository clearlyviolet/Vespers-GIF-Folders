# Vesper's GIF Folders for Kittycord

**Status: experimental Kittycord custom-plugin port.** The implementation targets Kittycord's documented `.plugin.js` loader and uses its DataStore, Webpack, modal, menu, chat-bar button, and message APIs. The Equicord/Vencord library format is retained for migration and backup interoperability.

## Features

- Save images, GIFs, GIFV embeds, and videos from message context menus into existing or newly created folders.
- Delete a saved item from one or several folders directly from the message context menu.
- Open the library from the chat-bar button, Kittycord toolbox, or `Alt+G`.
- Send by clicking the media preview, matching Equicord/Vencord. Hold the configured modifier (Ctrl/Cmd by default) to send without closing the manager.
- Preserve pending reply references and the selected reply-mention behavior when sending a link or uploaded attachment.
- Search across folders, create/rename/delete folders, drag-reorder folders and media, and move one or multiple items.
- Select multiple items, find duplicates by URL, SHA-256 content, and sampled visual frames, then review and bulk-delete or move them.
- Use the native Kittycord settings menu for language (English/Português), chat-bar icon, instant-send modifier, UI animations, paused previews, free resize, minimum tile size, grid columns, cache toggle, cache budget, and cache clearing.
- Import individual local media files or directory structures. Imported files are stored in Kittycord's IndexedDB and remain pinned until their last library reference is removed.
- Import Discord's native GIF favorites when its favorites store has been loaded.
- Export a complete JSON v2 library backup, export one folder, or export media files individually. Directory export uses the browser File System Access API when available and otherwise falls back to individual downloads.
- Create smaller copies using the original encoder pipeline: animated GIF to optimized GIF (Fast or Best Quality), still images to WebP, and video to WebM. The original is retained; the smaller copy is added beside it.
- Cache metadata is indexed in memory and persisted in IndexedDB. A bounded in-memory Blob LRU reduces repeated reads; the persistent cache has an LRU budget, while imported/compressed/backup-restored files are pinned.
- Restart finite-loop previews, pause GIF/WebP previews using a decoded first frame when supported, refresh expired Discord attachment URLs in batches, and fall back to live URLs when local caching is blocked.
- Migrate three previous cache formats to the current Blob/meta layout. Each legacy item is removed only after its replacement Blob is written and verified.

## Compatibility and limits

- Library data continues to use the shared `GifFolders_data_v3` key and `GifFoldersExport` JSON version 2 format.
- Kittycord custom plugins do not have the same native filesystem API as Equicord/Vencord. Persistent media storage therefore uses Kittycord DataStore (IndexedDB); file import/export uses browser file APIs.
- The per-file local cache/import limit is 20 MiB. The JSON import size limit is 200 MiB. Discord upload permissions and size limits still apply.
- A Discord media proxy that only provides a static WebP thumbnail is not re-uploaded as if it were an animated GIF. The plugin prefers the original attachment or a verified `animated=true` variant; if neither is available, it falls back to the share URL.
- Cache fetching is best effort. Network/CORS/client policy failures leave the original share URL usable and trip a per-session retry circuit after repeated failures.
- Some browser APIs (notably `ImageDecoder`, `MediaRecorder`, and directory pickers) vary by Chromium/runtime version. Their features degrade gracefully when unavailable.

## Local validation

The port is syntax-checked as a standalone JavaScript custom plugin and tested with lifecycle and interaction harnesses for settings persistence, message-context saving/removal, click-to-send, pending replies, selection/move/bulk delete, duplicate detection, folder/media reordering, imports/exports, Discord favorites, legacy-cache migration, cache eviction/clearing, and GIF/WebP/WebM compression. A Kittycord PTB installation is used for visual and loader validation. Automated harness results do not replace a final signed-in client check after each platform update.

## Installation

1. In Kittycord, open **Settings → Plugins**.
2. Enable **Custom Plugins** and open the custom plugins folder.
3. Copy `Vesper-GIF-Folders.plugin.js` into that folder.
4. Reload Kittycord with `Ctrl+R`.
5. Enable **VesperGifFoldersKittycord** in **Settings → Plugins → Show Custom**.

The plugin declares its `ChatInputButtonAPI` dependency; Kittycord enables the dependency through its plugin manager.
