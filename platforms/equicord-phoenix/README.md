# Vesper for Equicord Phoenix

This directory is reserved for the Phoenix-specific integration. It intentionally contains no legacy Vencord/React plugin entry point. A Vesper-owned host adapter contract is defined in `adapter-contract.ts`; it describes required capabilities without pretending to be Phoenix SDK calls.

## Current state

The port is blocked on the public Phoenix plugin SDK/API. Equicord's public update dated 2026-12-05 says plugin APIs are still being built and more plugins are being ported. Do not treat this directory as an installable plugin yet.

See the [port plan](../../docs/PHOENIX-PORT-PLAN.md) and the [source compatibility audit](COMPATIBILITY-AUDIT.md).

## Planned layout

Once the upstream SDK is available, keep the host-specific integration here:

- `plugin/`: Phoenix plugin registration and lifecycle.
- `adapters/storage`: Vesper library persistence and media cache.
- `adapters/ui`: manager, settings, dialogs, and notifications.
- `adapters/discord`: message/media context actions and chat sending.
- `tests/`: schema compatibility, backup/restore, and migration tests.

Reusable, host-independent folder/data logic should live outside this directory so the existing Equicord Legacy, Vencord, and Kittycord editions can continue to use it without depending on Phoenix APIs. The first extracted module is in [core/library.ts](core/library.ts), with its compatibility rules documented in [core/README.md](core/README.md).

## Acceptance gate

A Phoenix build is only considered compatible after it:
1. Compiles against a pinned, public Phoenix/Equicord SDK revision.
2. Loads and unloads cleanly in a real Phoenix client.
3. Reads existing Vesper library data without destructive migration.
4. Passes the feature and regression checklist in the port plan.

## Portable cache migration bridge
`core/media-cache-migration-adapter.ts` connects the migration runner to the Vesper-owned storage/media interfaces. It supports legacy v1 metadata/data pairs and data-URL records, with decoding injected by the eventual host. New blobs are read back and compared byte-for-byte before legacy keys can be removed. The companion core/media-cache-migration-blob-adapter.ts handles the oldest single-record cache and deletes its shared source only after the complete planned run succeeds. Neither module calls Phoenix APIs; they are host-neutral bridges, not completed Phoenix adapters.

## Portable persistence services
The core/library-service.ts module now handles the current/v2/v1 library load path and verified folder/order saves with rollback. The core/media-cache-service.ts module handles on-demand cache reads, verified writes, LRU touches, budget eviction, pinned media, and cleanup. Both use Vesper-owned storage/media interfaces and in-memory test adapters; neither assumes a Phoenix SDK implementation.

## Runtime and legacy-cache startup
The host-neutral runtime coordinator now wires settings, library persistence, media caching, backup workflows, GIPHY, chat sending, and the Alt+G shortcut. It also starts legacy-cache discovery only after the library loads successfully. This is still not a Phoenix plugin entry point: all host APIs must be implemented against a verified Phoenix SDK before the runtime can be activated in Discord.

## Manager and Discord message integration contracts
The portable manager controller now exposes a subscribable view model and typed actions for folder management, local search, multi-selection, bulk movement/deletion, caching, sending, and optional native-favorites import. The Vesper host contract also defines message context-menu registration and a configurable chat-bar button. A Phoenix implementation must bind these to public Phoenix APIs only; no private Discord internals are assumed.

The exact upstream integration gate is tracked in PHOENIX-ADAPTER-REQUIREMENTS.md. The document lists the public SDK capabilities needed for storage, media, HTTP, file I/O, message menus, manager UI, chat-bar button, and settings, and defines the real-client release gate.
