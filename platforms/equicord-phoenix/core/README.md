# Vesper portable library core

This folder contains host-independent data logic for Vesper. It must not import
Discord internals, React, Electron, or any Equicord/Vencord module.

## Entry point

Import the host-independent surface from `index.ts`. The individual modules can also be imported directly when a smaller dependency surface is preferred.

## Current modules

- `library.ts`: portable library types, tolerant backup inspection, imported-entry
  normalization, and duplicate checks.
- `folders.ts`: immutable folder creation/rename/delete/reorder and entry move/reorder
  operations. Persistence, notifications, cache cleanup, and UI remain host duties.
- `media-cache.ts`: current/legacy URL hashes, defensive cache-budget parsing,
  cache-metadata validation, legacy URL indexing, and a pure LRU eviction plan.
- `giphy.ts`: tolerant GIPHY page parsing, result typing, canonical share-link
  validation, and HTTPS-only GIPHY analytics URL validation.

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

These cases are a porting checklist, not a claim that a Phoenix adapter or an
installable Phoenix build exists yet.
