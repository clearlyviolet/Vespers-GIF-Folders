# Phoenix compatibility audit: Vesper source baseline

Date: 2026-12-11
Branch: `phoenix-port`
Audited source: current Vesper Vencord-compatible implementation in `platforms/vencord/userplugins/gifFolders/`

## Executive result

The current plugin is not portable to Phoenix by changing import paths or packaging. It is a Vencord-style TypeScript/React plugin whose host integration is spread across the renderer entry point and an Electron main-process helper. Phoenix needs a separate implementation against its own plugin/runtime contract.

The upstream Equicord status update dated 2026-12-05 says the Phoenix plugin APIs are still being built and that more plugins are being ported. The public Equicord repository README says the Phoenix rewrite will replace the current codebase. No public, stable Phoenix third-party plugin SDK/API contract was identified during this audit.

References:
- https://equicord.org/news/phoenix-status-update
- https://equicord.org/news/phoenix-progress
- https://github.com/Equicord/Equicord

## Current host-coupled surface

| Current dependency | Vesper usage | Phoenix port requirement |
| --- | --- | --- |
| `@api/ChatButtons` | Adds/removes the GIF Folders chat-bar button | Phoenix-supported composer/chat toolbar extension |
| `@api/ContextMenu` | Patches message, image, and video context menus | Phoenix-supported context-action registration |
| `@api/DataStore` | Persists library, ordering, cache metadata, and UI state | Supported durable key/value or database storage |
| `@api/Settings` and `@utils/types` | Plugin settings and registration | Phoenix plugin manifest, settings schema, lifecycle |
| `@components/*`, `@webpack/common` | React UI, modal, menus, toast, input components | Phoenix UI toolkit/component lifecycle |
| `@utils/discord` | Current channel, compose/insert, send message | Supported channel/composer/send APIs |
| `@webpack` discovery | Looks up reply state, user settings, ReactDOM | Explicit public APIs; avoid private module discovery |
| Browser renderer APIs | Fetch, Blob URLs, media previews, DOM measurements | Supported media/network/rendering APIs |
| Electron `BrowserWindow`, `dialog`, Node `fs`, `http`, `https` in `native.ts` | Download/cache media and native folder export/import | Phoenix-supported native bridge or user-mediated file APIs |

## Persistent data contract to preserve

The existing folder library is stored under:

- `GifFolders_data_v3`: `Record<string, GifEntry[]>`
- `GifFolders_folder_order_v1`: explicit folder order

Each current `GifEntry` has:
- `id: string`
- `shareSrc: string` (canonical link intended to be shared/sent)
- `mediaSrc: string` (resolved media asset used for preview/cache)
- `name: string`
- `addedAt: number`

Older library keys that must remain readable:
- `GifFolders_data_v2`: entries using the older `src` / `originalSrc` shape
- `GifFolders_data`: oldest folder-to-URL-array shape

Media cache records are separate from the library:
- Current metadata prefix: `GifFolders_media_meta_v2:`
- Current binary data prefix: `GifFolders_media_data_v2:`
- Previous metadata/data prefixes: `GifFolders_media_meta_v1:`, `GifFolders_media_data_v1:`
- Older legacy entry prefix: `GifFolders_media_cache_entry_v1:`
- Older single-blob key: `GifFolders_media_cache_v2`

Other persisted UI/service state:
- `GifFolders_remembered_width_v1`
- `GifFolders_remembered_height_v1`
- `GifFolders_remembered_grid_content_height_v1`
- `GifFolders_remembered_folder_v1`
- `GifFolders_giphy_customer_id_v1`

The exact identifiers are centralized in `core/persistence.ts`. Its pure
`selectVesperLibrarySource()` function preserves the existing loader precedence:
non-empty current record, then non-empty v2, then non-empty v1, then default
folders. A truthy but empty current value suppresses legacy fallback and leads to
default folders, matching the existing loader's migration gate. It performs no storage I/O and never deletes
legacy keys.

**Migration invariant:** Phoenix must not overwrite or delete legacy keys until it has successfully read, validated, written, and re-read the Phoenix representation. The existing JSON backup/restore format remains the cross-client interchange format. Cache migration can be lazy and recoverable; library migration must be lossless.

## Feature parity checklist

| Feature | Legacy implementation surface | Phoenix acceptance test |
| --- | --- | --- |
| Folder CRUD and ordering | DataStore + React manager | Create/rename/reorder/delete; restart and verify |
| Save from message/image/video | Context menu patches | Save each supported media type |
| Favorites import | Private Discord user-settings lookup | Import only through an exposed supported API; otherwise clearly report unsupported |
| Media preview/cache | Fetch, Blob URLs, DataStore, native helper | Preview, cache, eviction, restart, expired source fallback |
| Bulk move/delete | Manager UI + library operations | Multi-select and verify no unrelated entries change |
| Duplicate detection | URL/file/frame comparison | Same URL, same bytes, and decoded-frame cases |
| JSON backup/restore | File input/output + serializer | Round-trip full library, including large and missing media |
| Folder media export/import | Electron directory picker + filesystem | Export hierarchy and import it without path traversal |
| GIPHY | Direct HTTP requests and preview/send flow | Search, pagination, preview, send, and key override |
| Send/reply behavior | Current channel/send APIs + private pending-reply lookup | Send to active channel; reply behavior only if Phoenix exposes it |
| Settings and localization | Vencord settings + `tr()` | PT-BR/EN, icon, cache, grid, preview and animation settings |
| Lifecycle/shortcut | Plugin start/stop + window key listener | Repeated enable/disable without leaked listeners, URLs, or modal state |

## Security and reliability requirements for the new adapter

- Accept only `http:` and `https:` media URLs; reject other protocols.
- Keep redirect and byte-size limits for downloads.
- Never trust imported folder names as filesystem paths; normalize and constrain writes to the user-selected export directory.
- Validate imported JSON shape before changing persisted data.
- Treat GIPHY API keys as client-visible values, not secrets.
- Revoke generated object URLs and release media resources on shutdown.
- Do not depend on undocumented/private Discord stores for required functionality.
- Keep cache eviction separate from saved library entries; evicting a cached blob must never delete a saved GIF.

## Work that can proceed before Phoenix APIs are public

Completed in this branch:

1. Defined the Vesper-owned host adapter contract in `adapter-contract.ts` without importing legacy or private host APIs.
2. Extracted portable library types, tolerant backup inspection, legacy entry normalization, and duplicate checks into `core/library.ts`.
3. Extracted immutable folder CRUD, ordering, single/bulk move, and entry reorder operations into `core/folders.ts`.
4. Extracted URL hashing, cache-budget parsing, metadata validation, legacy URL indexing, and LRU eviction planning into `core/media-cache.ts`.
5. Extracted tolerant GIPHY response parsing, canonical share URL checks, and HTTPS analytics URL checks into `core/giphy.ts`.
6. Extracted host-independent legacy cache data-URL parsing, metadata normalization, migration metadata construction, unambiguous source resolution, and the legacy-deletion safety gate into `core/media-cache-migration.ts`.
7. Added `core/index.ts` as the shared import surface.
8. Added `core/core.test.ts` with 77 executable regression tests; all 77 pass in the local Equicord development workspace, with strict TypeScript checks passing for the core and tests.
9. Fixed a prototype-key folder-name bug found by the tests (`constructor` and `__proto__` are now handled as ordinary names).
10. Documented the regression suite command and coverage in `core/README.md`.
11. Recorded the host-coupled surface, persistent keys, migration invariants, and feature parity requirements in this audit.
12. Centralized existing storage identifiers and extracted pure library-source precedence into `core/persistence.ts`; regression tests cover current, v2, v1, and default selection.
13. Extracted pure reconciliation of legacy cache index records, including paired v1 metadata/data records, data-URL entries, ambiguous hashes, orphan cleanup, and already-converted records.
14. Extracted construction of the existing v2 JSON backup entry/envelope into `core/backup.ts`, preserving field shape, optional embedded data URLs, folder order, and special folder names.
15. Extracted non-mutating backup-folder import planning, preserving legacy URL normalization, regenerated IDs, import-time timestamps, optional data URL handoff, and same-folder duplicate behavior.
16. Extracted a host-independent incremental JSON stream reader with split-chunk UTF-8 handling, nested value scanning, delimiter/string escape handling, and malformed/truncated input checks.
17. Added a streaming backup-envelope parser that preserves unknown-root-property tolerance, skips non-array folder values, rejects duplicate/missing folders properties, and hands entries to host callbacks one at a time. Host callbacks own normalization, deduplication, persistence, and partial-import policy.
18. Added a streaming import planner that normalizes one entry at a time, preserves folder-local duplicate behavior and empty folders, safely handles special folder names, and returns accepted entries if a later parse error interrupts the stream.
19. Added a streaming v2 JSON export generator that serializes one entry at a time, preserves folder/entry order and special folder names, and delegates media embedding and file writing to the host.
20. Added base64 alphabet/padding validation and exact decoded-size estimation so adapters can reject oversized legacy data URLs before allocating decoded bytes.
21. Added a pure planner for the oldest single-record cache, resolving only unique old URL hashes and reporting unmatched, ambiguous, and already-converted records separately.
22. Added a host-neutral migration runner that verifies destination writes before cleanup, processes entries sequentially, continues past unreadable sources, and stops safely after a write failure.
Still pending:

1. Expand automated tests for edge cases and add CI wiring when the project chooses a repository-level test harness.
2. Keep binary decoding, Blob creation, storage transactions, concurrency, migration scheduling, and actual deletion in the host adapter; the pure migration decisions are now extracted.
3. Wire the extracted core into platform editions only after regression tests can verify behavior is unchanged.

## Work intentionally blocked

Do not write a speculative `definePlugin` equivalent, Rust trait, event hook, IPC method, or UI API. The actual Phoenix contract must come from the upstream source/SDK. Once it is public, pin its exact revision and replace this audit's pending adapter requirements with verified API calls.

23. Added `core/media-cache-migration-adapter.ts`, which bridges the migration runner to Vesper-owned key/value and media ports, reads legacy v1/data-URL records, performs byte-for-byte destination verification, preflights data-URL size before decoding, protects against concurrent current-cache writes, and only then permits old-key cleanup. This remains a host-neutral bridge, not a Phoenix implementation.
24. Added core/media-cache-migration-blob-adapter.ts for the oldest monolithic GifFolders_media_cache_v2 record. It reuses the sequential verified-write runner, validates each legacy data URL and byte size before decoding, preserves the shared source after any destination-write failure, and deletes the one shared key only after the complete candidate pass and library/run guards succeed. Four integration tests cover multi-entry migration/metadata preservation, partial-write retention, deferred cleanup, and malformed-payload retention. The bridge remains host-neutral, not a Phoenix API implementation.
25. Added core/media-cache-service.ts, a host-neutral cache service for on-demand reads, verified writes, metadata read-back, rollback of failed replacements, once-per-session LRU touches, total-budget eviction, pinned-file protection, and explicit cleanup. Tests cover replacement rollback, size limits, impossible budgets, budget changes, and pinned retention.
26. Added core/library-service.ts for current/v2/v1 library loading, legacy normalization, special folder names, folder-order deduplication/recovery, verified folder/order persistence, and rollback after a partial save. Tests verify migration precedence, oldest URL-array conversion, read-failure non-destructiveness, and save rollback. These services still require a concrete Phoenix adapter and real-client QA.
27. Added core/backup-service.ts to connect the streaming v2 backup parser/exporter to the file adapter, library persistence, and media cache. It supports streaming export when the host adapter provides it, embedded cached media, duplicate-safe import, optional embedded-media restoration, and preservation of accepted entries after a truncated import.
28. Added core/giphy-service.ts for GIPHY search/trending, API-key validation, persisted customer IDs, pagination filters, analytics, and canonical share-link sending through the Discord port. No private Discord API is used.
29. Added core/settings.ts and core/runtime.ts. The runtime composes library, cache, backup, and GIPHY services; owns start/stop cleanup, Alt+G registration, settings updates, library operations, and chat sending through Vesper-owned host interfaces.
30. Added core/legacy-cache-migration-service.ts to discover v1 pairs, data-URL records, and the oldest monolithic cache key from storage. It verifies that a current cache record has both valid metadata and a matching blob before treating it as converted, and runs monolithic migration only after the indexed migration has not failed.
31. The regression suite now contains 75 passing tests, including storage-backed library/cache services, backup file workflows, GIPHY client behavior, runtime lifecycle, and end-to-end legacy-cache discovery. Strict TypeScript checks pass. None of these tests substitute for a real Phoenix SDK adapter or Discord-client QA.
32. Added core/manager-controller.ts and extended the Vesper-owned UI contract so a host renderer can subscribe to a live manager view model and dispatch typed folder, search, selection, bulk, send, cache, and native-favorites actions. Runtime startup now registers message context-menu and configurable chat-bar hooks, imports native favorites when the host explicitly exposes that capability, and disposes all hooks on stop. Regression coverage includes manager actions and partial native-favorites imports. The hook contracts are not evidence that Phoenix currently exposes those hooks.
33. Added PHOENIX-ADAPTER-REQUIREMENTS.md with the complete host capability matrix and release gate. It makes explicit that Vesper's new message-menu, chat-bar, and manager-controller contracts are not Phoenix API claims; the concrete adapter and in-client UI remain blocked on a published, pinned SDK.
