# Vesper's GIF Folders for Vencord

This directory contains the Vencord-targeted source of Vesper's GIF Folders. It is kept separate from the Equicord package source at the repository root so the two client targets can evolve without overwriting each other.

## Validation status

Validated on **4 December 2026** with a local Vencord development checkout and Discord PTB.

Checks completed:
- `pnpm test:ts`
- `pnpm exec oxlint src/userplugins/gifFolders/index.tsx` (0 warnings, 0 errors)
- `pnpm build --dev`

In-client checks confirmed:
- The plugin starts and its chat-bar icon appears.
- The manager opens.
- Media can be saved through Discord context menus.
- Folder management and sending saved GIFs work.
- Saved data persists after restarting PTB.
- Full-library JSON backup creation works.

An isolated test harness also exercised JSON restore with chunked and truncated data plus a synthetic stream above 512 MiB, supported media signatures, exported-folder path mapping, native file writing (byte and Base64 payloads), reserved-name/path-traversal sanitization, and Discord-favorite import ordering/deduplication. These checks do not replace a manual PTB UI test of every import/export action; complete those before treating the port as fully feature-validated.

## Requirements

- A Vencord source checkout.
- Node.js and the pnpm version required by that Vencord checkout.
- A desktop Discord installation. Discord PTB is the tested target for this port.

## Install into a Vencord source checkout

1. Clone Vencord and install its dependencies, following the [official Vencord documentation](https://docs.vencord.dev/).
2. Create src/userplugins/gifFolders inside the Vencord source directory.
3. Copy the contents of this gifFolders directory (index.tsx, native.ts, styles.css, and LICENSE) into that directory.
4. From the Vencord repository root, run:

       pnpm.cmd test:ts
       pnpm.cmd exec oxlint src/userplugins/gifFolders/index.tsx
       pnpm.cmd build --dev

5. Close Discord PTB, then install the development build into PTB:

       pnpm.cmd inject -- --branch ptb

6. Start Discord PTB and make sure **GifFolders** is enabled under Vencord's Plugins settings.

The inject script uses the local Vencord build and its development data directory. The installer may replace an existing modification on the selected PTB installation. Do not run it against another Discord installation unless that is the intended target.

## Updating

Copy the updated gifFolders files into src/userplugins/gifFolders again, rerun the checks and build, then run the PTB injection step with Discord closed.

## Notes

- This is a source plugin for a custom Vencord development build, not a standalone plugin installer for the official prebuilt client.
- The native.ts helper provides desktop-only media download and folder export operations. Browser clients do not provide those native filesystem operations.
- The JSON backup embeds supported cached/downloaded media up to the per-file size limit. Items that cannot be embedded remain dependent on their original links.
- Keep a backup of your GIF library before switching clients or testing import/restore behavior.

## Credits and license

This project is derived from the Vencord-style GIF Folders work originally published by **Thunde**. Existing copyright and license notices are retained. Changes and additional maintenance should be credited separately from the original work.

Licensed under **GNU GPL version 3 or later**. See LICENSE for the full license text.
