# Vesper's GIF Folders for Vencord

A Windows x64 Vencord desktop build with Vesper's GIF Folders pre-integrated. This is the easy-install distribution for people who use Vencord and do not want to clone or compile the source themselves.

## Download the Vencord package

**Windows x64:** [Open Vencord Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

Download the ZIP named Vesper-Vencord-Windows-x64-<version>.zip and the matching .sha256.txt file.

The ZIP contains:
- A compiled Vencord desktop payload with Vesper's GIF Folders included.
- The official Vencord command-line installer.
- Install and uninstall scripts.
- Build information, corresponding-source references, licenses, and SHA-256 checksums.

**This is not a standalone Discord installer.** It applies a custom Vencord build to an existing Discord Desktop installation. The package does not include Discord itself.

### Quick installation

1. Download and extract the latest Vencord ZIP.
2. Close Discord completely.
3. Run Install-VesperVencord.bat.
4. Select the Discord installation you want to modify in the official Vencord installer.
5. Open Discord and enable **GifFolders** under **Settings > Vencord > Plugins**.
6. Keep %LOCALAPPDATA%\VesperVencord in place while Vencord is installed. The loader uses the compiled files stored there. Package updates do not delete existing settings or themes.

To remove the modification, close Discord and run Uninstall-VesperVencord.bat from the installed package folder. The script restores the original Discord installation and can remove the compiled payload and CLI while preserving Vencord settings and themes.

See docs/INSTALL-VENCORD.md inside the ZIP for the full guide.

## Compatibility

| Target | Status |
| --- | --- |
| Vencord Desktop, Windows x64 | Prebuilt Vesper Vencord package |
| Vencord development build | Source port also available |
| Discord PTB | Tested target; the installer can also target other detected Discord Desktop installations |
| Discord Web / browser | Not supported for native file operations |

The prebuilt Vencord package is currently distributed for Windows x64. Other operating systems can use the source-build procedure below if they have a supported Vencord development environment.

## Build from source

For contributors and users on other platforms:

1. Clone Vencord and install its dependencies, following the [official Vencord documentation](https://docs.vencord.dev/).
2. Copy index.tsx, native.ts, styles.css, and LICENSE from this folder into src/userplugins/gifFolders in the Vencord source checkout.
3. From the Vencord repository root, run pnpm test:ts, pnpm exec oxlint src/userplugins/gifFolders/index.tsx src/userplugins/gifFolders/native.ts, and pnpm build --dev.
4. Close Discord and inject the development build into the intended Discord installation with pnpm inject -- --branch ptb.
5. Start Discord PTB and enable **GifFolders** under Vencord's Plugins settings.

The inject command uses the local Vencord build and its development data directory. It can replace an existing modification on the selected Discord installation. Do not run it against another Discord installation unless that is the intended target.

## Features

- Create multiple folders for saved media.
- Save GIFs, images, and supported video files from Discord context menus.
- Import Discord's native GIF favorites.
- Rename, search, reorder, move, and bulk-select saved items.
- Cache media locally so saved items can continue working when source links expire or become unavailable.
- Create a portable full-library JSON backup and restore it in another Vesper installation.
- Export media files with folder names preserved, then import the exported folder structure or individual supported files.
- Send several GIFs in succession without closing the manager.
- Keyboard shortcut to open or close the manager (Alt+G by default).
- Adjustable grid layout, preview behavior, and interface options.
- Find duplicate entries using URL, exact-file, and visual-frame comparisons where the runtime supports image decoding.
- Search GIPHY for trending or keyword-based GIFs, preview results, and send them directly to chat. GIPHY search results cannot be saved into Vesper folders.

**Backup and restore:** Backup JSON creates one portable .giffolders.json file for the whole library. The importer restores embedded media up to the 20 MB per-file limit; larger or unavailable items depend on their original links. Export files writes media as regular files while preserving folders; use Import exported folder to restore that folder structure.

See the [GIPHY Search setup and usage guide](../../docs/GIPHY-SEARCH.md).

## Releases and source

- Vencord package releases use tags named vencord-vX.Y.Z.
- The Windows package is built by the GitHub Actions workflow at .github/workflows/build-vencord.yml from a pinned Vencord source commit.
- BUILD-INFO.txt in each ZIP records the exact Vencord, plugin, and installer versions/commits.
- The Equicord distribution is separate: see the [Vesper Edition releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases).

## Privacy, credits, and license

The plugin stores folder metadata and media cache locally through the client storage facilities. It does not provide a hosted account or cloud-sync service.

This project is derived from the Vencord-style GIF Folders work originally published by **Thunde**. Existing copyright and license notices in the source files are retained. Changes and additional maintenance should be credited separately from the original work.

Licensed under **GNU GPL version 3 or later**. See LICENSE.
