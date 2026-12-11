# Vesper portable library core

This folder contains host-independent data logic for Vesper. It must not import
Discord internals, React, Electron, or any Equicord/Vencord module.

## Entry point

Import the host-independent surface from `index.ts`. The individual modules can also be imported directly when a smaller dependency surface is preferred.

## Current modules

- library.ts: portable library types, tolerant backup inspection, imported-entry normalization, and duplicate checks.
- library-service.ts: storage-backed current/v2/v1 loading, safe legacy normalization, folder-order recovery, verified saves, and rollback after partial writes.
- folders.ts: immutable folder creation/rename/delete/reorder and entry move/reorder operations.
- media-cache.ts: current/legacy URL hashes, defensive cache-budget parsing, metadata validation, legacy URL indexing, and pure LRU eviction planning.
- media-cache-service.ts: on-demand reads, verified writes, replacement rollback, once-per-session LRU touches, budget eviction, pinned-file protection, and cleanup.
- media-cache-migration.ts: safe data-URL parsing, metadata normalization, migration planning, collision-safe source resolution, and legacy-deletion safety gates.
- media-cache-migration-adapter.ts: bridges legacy v1/data-URL records to Vesper storage/media ports with injected decoding, size preflight, byte verification, and guarded cleanup.
- media-cache-migration-blob-adapter.ts: migrates the oldest monolithic cache record and removes its shared key only after the complete candidate pass succeeds.
- legacy-cache-migration-service.ts: discovers and coordinates all historical cache formats after the library has loaded, retaining source records when conversion is incomplete.
- giphy.ts: tolerant GIPHY response parsing, canonical share URL checks, and HTTPS analytics URL validation.
- giphy-service.ts: API-key based search/trending, customer IDs, analytics, and sending canonical GIF links to chat.
- persistence.ts: stable storage keys and current/v2/v1/default library-source precedence.
- backup.ts: v2 backup construction and non-mutating folder-import planning.
- json-stream.ts, backup-stream.ts: incremental UTF-8 JSON parsing and v2 backup-envelope streaming.
- backup-stream-import.ts, backup-stream-export.ts: incremental import planning and JSON chunk export.
- backup-service.ts: file-adapter based import/export, embedded media handling, duplicate checks, and partial-import recovery.
- settings.ts: validated settings schema and defaults.
- runtime.ts: host-neutral lifecycle coordinator joining storage, media, files, GIPHY, settings, shortcut, and chat services.
- manager-controller.ts: subscribable manager view model and actions for local search, folder CRUD/reordering, multi-select, bulk move/delete, sending, caching, and native-favorites import.

## Running the regression suite

The core regression suite uses Node's built-in test runner and TypeScript execution
through `tsx`. Run this from the Vesper repository root with `tsx` available on PATH
(for example, from an Equicord development environment):

```powershell
tsx --test platforms/equicord-phoenix/core/core.test.ts
```

The 77-test suite covers backup parsing and streaming, legacy entry compatibility, duplicate semantics,
immutable folder operations, prototype-key folder names, cache hashing/budgets/
eviction, hash collisions, GIPHY parsing and URL validation, legacy cache
migration safety gates, storage-backed library and cache services, backup workflows, GIPHY client behavior, runtime lifecycle, persistence-key precedence, and migration orchestration. The suite uses in-memory fakes and does not
exercise Phoenix integration or actual persistent storage, which remain
host-adapter responsibilities.

## Compatibility rules captured

1. Current backup envelope: `type: "GifFoldersExport"`, `version: 2`, and a
   `folders` object.
2. Older backup entries may use `originalSrc` or `src` instead of `shareSrc`.
3. If `mediaSrc` is absent, it falls back to the share URL.
4. If an entry has no usable name, the host supplies its existing URL-based
   default-name function.
5. A backup's embedded `dataUrl` is optional. The host remains responsible for
   validating and decoding it, enforcing the 20 MiB per-file cache limit, and
   storing the bytes.
6. JSON backup import deduplicates by `shareSrc` within the destination folder.
   Discord-native favorites import has the broader share-or-media duplicate rule.
7. Unknown top-level backup properties and absent type/version metadata remain
   tolerated, matching the existing streaming importer.

## Manual regression cases

- Current v2 backup with multiple folders and embedded media.
- Current v2 backup with link-only entries.
- Older entry using only `originalSrc`.
- Older entry using only `src`.
- Entry with `shareSrc` but no `mediaSrc`.
- Entry with a missing/empty name.
- Duplicate share URL in the same folder.
- Same share URL in two different folders (both should import).
- Missing `folders`, null backup, array backup, or non-object `folders`.
- Folder property whose value is not an array (skip that folder, do not crash).
- Unknown top-level properties and missing type/version fields.
- Invalid or oversized embedded data (must not damage the saved library).

## Folder-operation regression cases

- Folder names are trimmed; empty and duplicate names are rejected.
- Renaming preserves entry arrays and the folder's visible position.
- Deleting a folder returns its media URLs for host-side cache reference checks.
- Reordering folders preserves numeric-looking names and appends unlisted folders.
- Moving an entry preserves its ID, name, and addedAt value.
- A duplicate share URL blocks a move without removing the source entry.
- Bulk moves skip missing IDs and destination duplicates while preserving selection order.
- Reordering an entry shifts the intervening entries and leaves other folders untouched.
- No operation mutates the input state; the host persists only the returned state.

## Media-cache regression cases

- Current URL hash matches the existing two-accumulator v2 algorithm.
- Legacy URL hash matches the previous 32-bit algorithm.
- Cache budget accepts positive MiB values and the explicit unlimited option.
- Invalid, zero, negative, NaN, and infinite numeric settings fall back to 2 GiB.
- Pinned plugin-created media is excluded from the budget and never evicted.
- Ordinary entries are selected oldest-first until the incoming bytes fit.
- The eviction planner never mutates its input metadata map.
- Missing or ambiguous legacy hash collisions are represented as null and must not be migrated by guessing.
- Metadata with invalid size, timestamp, MIME type, or flags is rejected.

## GIPHY regression cases

- Parse valid result records while ignoring malformed records without an ID.
- Preserve supported image variants, title/source fields, user metadata, and analytics links.
- Empty or malformed payloads produce an empty page rather than throwing.
- Pagination offset advances by the number of valid results.
- Reported total count never falls below the next offset.
- Chat sending accepts only HTTPS links on `giphy.com` or `www.giphy.com`.
- Analytics accepts only HTTPS GIPHY hosts and rejects lookalike domains.
- Invalid analytics URLs return null and never interrupt browsing/sending.


## Legacy media-cache migration regression cases

- Non-string values, missing commas, non-base64 data URLs, and empty payloads are rejected.
- Base64 payload alphabet, padding, and decoded byte size can be checked before allocating the decoded bytes; configured size limits are enforced before host decoding.
- Data URL MIME types are retained; an empty MIME type falls back to application/octet-stream.
- Legacy timestamps are accepted only when finite; invalid values use the supplied fallback.
- An explicit legacy `loopsForever: false` is preserved rather than replaced by detection.
- Invalid, zero, fractional, or unsafe-integer payload sizes cannot produce cache metadata.
- Missing and ambiguous legacy URL hashes are never resolved by guessing.
- The oldest single-record cache is planned through the same unique old-hash index; unmatched, ambiguous, and already-converted entries are reported separately.
- Legacy v1 metadata/data pairs are accepted only when both records exist; orphan halves are scheduled for cleanup only after library load.
- Already-converted cache records are removed as redundant; unreferenced or ambiguous legacy records are retained until the library is safely loaded.
- Legacy records are eligible for deletion only after destination write, read-back verification, current-run confirmation, and successful library loading.
- The migration runner processes candidates sequentially, continues past unreadable sources, stops after a destination write failure, and preserves old records when cleanup is deferred or fails.
- The adapter bridge reads v1 metadata/blob pairs and data-URL records, but data-URL decoding is injected by the host. It rejects invalid/oversized data URLs before decoding, writes the new blob and metadata, and verifies the stored bytes before allowing cleanup.
- A current-format record created after migration planning is never overwritten; the legacy source remains available for a later retry.
- The media-cache-migration-blob-adapter.ts module connects the oldest monolithic record plan to the same verified-write runner. Since all entries share one legacy key, that key is deleted only after every planned candidate has been processed without a destination-write failure and the library/run guards still pass.
- Phoenix-specific storage binding, decoding implementation, yielding/scheduling, and real-data migration QA remain host responsibilities.

These cases are a porting checklist, not a claim that a Phoenix adapter or an
installable Phoenix build exists yet.

The storage-backed services are still host-neutral: the Phoenix adapter must supply verified storage/media ports and lifecycle wiring. These tests use in-memory fakes, not the actual Phoenix persistence layer.

The message adapter contract now includes a context-menu registration hook and an optional native-favorites reader. The UI contract includes a configurable chat-bar button and a subscribable manager controller. These are Vesper-owned contracts only; no private Discord module or unverified Phoenix hook is used.
