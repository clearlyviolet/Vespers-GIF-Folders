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
