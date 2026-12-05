# Vesper GIF Folders

Vesper GIF Folders is integrated as a first-party Kittycord plugin.

## Native integration

- Entry point: `index.tsx`
- Plugin id: `VesperGifFoldersKittycord`
- Uses Kittycord's native DataStore, chat-bar button, Discord utilities, modal API, context-menu API and React/Webpack modules
- The chat-bar button declares `ChatInputButtonAPI` as a dependency
- The build automatically includes this directory through the `kittycordplugins` plugin glob
- The plugin is not loaded through the external `*.plugin.js` custom-plugin loader

## Data compatibility

The implementation retains the existing DataStore database (`VencordData` / `VencordStore`) and keys:

- `GifFolders_data_v3`, `GifFolders_data_v2`, `GifFolders_data`
- `GifFolders_folder_order_v1`
- `GifFolders_media_cache_v2`
- `GifFolders_media_meta_v2:*` and `GifFolders_media_data_v2:*`
- `GifFolders_settings_v1`
- `GifFolders_remembered_folder_v1`
- `GifFolders_remembered_width_v1`
- `GifFolders_remembered_height_v1`
- `GifFolders_remembered_grid_content_height_v1`

Do not rename these keys without an explicit data migration. Keeping them allows the native plugin to reuse libraries, cached media, folder ordering and preferences from the earlier Kittycord port.

## Build

From the repository root:

    node --require=./scripts/suppressExperimentalWarnings.js ./scripts/build/build.mjs --standalone
    node ./node_modules/typescript/bin/tsc --noEmit --pretty false
    .\node_modules\.bin\oxlint.cmd src\kittycordplugins\vesperGifFolders\index.tsx

The standalone build produces `dist/desktop.asar`. This archive contains the plugin and the Kittycord runtime, uses `patcher.js` as its entry point, and does not depend on an absolute source-repository path.

## Distribution

The standard Windows end-user installer stores `desktop.asar` in `%LOCALAPPDATA%\Kittycord\desktop.asar` and injects a small loader into Discord. Release assets include `desktop.asar`, `desktop.asar.sha256` and `version.txt`.

## Validation

Native Vesper validation performed:

- Plugin registration and startup in the Kittycord PluginManager
- `Alt+G` opens the Vesper manager
- Existing folders, cached media and previews load from the previous library
- Folder creation and saving media from a Discord image context menu
- Folder and media persistence after restarting the isolated QA client
- Production Discord loads the native plugin from the standalone `desktop.asar`
- Production Discord still loads Vesper after the development repository is temporarily unavailable

The isolated QA profile is separate from the production Discord profile. Keep production data and the original Discord ASAR backup intact during QA.
