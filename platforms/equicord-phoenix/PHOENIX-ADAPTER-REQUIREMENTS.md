# Equicord Phoenix host-adapter requirements

This document is the implementation checklist for the concrete Phoenix adapter. It deliberately names Vesper-owned capabilities, not speculative Phoenix functions or Rust traits. Bind each item only after the corresponding public Phoenix API is documented and available in the pinned SDK revision.

## Required host capabilities

| Vesper contract | Required behavior | Phoenix verification |
|---|---|---|
| VesperKeyValueStore | Read, write, delete, and enumerate stable storage keys. | Confirm persistence scope, async behavior, key enumeration, quotas, and failure semantics. |
| VesperMediaStore | Store and retrieve binary Blob media independently from metadata. | Confirm binary support, maximum item size, and deletion semantics. |
| VesperHttpAdapter | GET with timeout and response-size limits; expose status, content type, and body. | Confirm redirect behavior, request permissions, and bounded streaming before Blob allocation. |
| VesperFileAdapter | Select JSON imports, choose export destination, write Blob or stream. | Confirm file picker APIs, stream writer support, safe filenames, and partial-file cleanup. |
| VesperDiscordAdapter | Read active channel and send a canonical media/share link. | Confirm supported channel and message-send APIs. |
| VesperMessageAdapter | Register a message context-menu item and normalize message media URLs. | Confirm public context-menu extension API and message payload shape. |
| VesperMessageAdapter.readNativeFavorites | Optional async reader for native saved GIFs. | Implement only if Phoenix exposes a supported favorites API. |
| VesperUiAdapter | Mount/close the manager controller, notifications, confirmation, shortcut, and optional chat-bar button. | Confirm public UI extension, modal lifecycle, and shortcut registration APIs. |
| VesperSettingsAdapter | Read, subscribe to, and update typed settings. | Confirm settings registration, persistence, migrations, and cleanup. |

## Manager UI requirements

The manager renderer receives VesperManagerControllerPort and must:
- Subscribe to its snapshot and unsubscribe on unmount.
- Render folders in the supplied order and the active folder's filtered entries.
- Dispatch typed actions rather than mutating library state directly.
- Support folder create/rename/delete/reorder.
- Support local search, multi-selection, bulk move/delete, and per-entry send/cache.
- Show native-favorites import only when nativeFavoritesAvailable is true.
- Respect pauseGifPreviews, gridColumns, freeResize, freeResizeTileMin, and enableUiAnimations.
- Respect the selected language and chat-bar icon.
- Dispose generated object URLs, event listeners, and modal state on unmount.

## Discord integration requirements

- The message context-menu hook must normalize shareUrl and direct mediaUrl separately.
- Never use private Discord webpack modules or internal REST routes as a fallback.
- Native favorites import is optional; do not scrape undocumented local stores.
- Sending must use the supported Discord message-send adapter and a canonical share URL.
- A context-menu callback must not retain message objects after the host event ends.

## Release gate

The Phoenix edition is not considered functional until all of the following are true:
1. A concrete adapter compiles against a pinned, public Phoenix SDK revision.
2. A real plugin entry point registers and unregisters the runtime.
3. The manager UI renders inside Discord and all declared controls work.
4. Storage, media, network, file, message-menu, chat-bar, and settings adapters pass integration tests.
5. Legacy cache/library migration is tested against a copy of real Vesper data.
6. Build, install, update, disable, and uninstall are verified in a real Phoenix client.
7. No private Discord API, guessed host method, or unbounded media download is used.

Until the upstream SDK exposes these capabilities, the portable core and its Vesper-owned contracts can be completed and tested, but the Phoenix edition cannot honestly be labelled functional.
