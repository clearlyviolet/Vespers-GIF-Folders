# Vesper portable library core

This folder contains host-independent data logic for Vesper. It must not import
Discord internals, React, Electron, or any Equicord/Vencord module.

## Current module

- `library.ts`: portable library types, tolerant backup inspection, imported-entry
  normalization, and duplicate checks.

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

These cases are a porting checklist, not a claim that a Phoenix adapter or an
installable Phoenix build exists yet.
