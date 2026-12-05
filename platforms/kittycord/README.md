# Vesper's GIF Folders for Kittycord

There are two Kittycord integration options. The **native Windows x64 distribution** is the recommended option for current Kittycord builds. The older custom-plugin port is retained for users who need the legacy loader.

## Native Kittycord Edition (recommended)

The native edition compiles Vesper's GIF Folders directly into Kittycord's first-party plugin registry. It uses Kittycord's native DataStore, settings manager, chat-bar API, modal API, context menus, and PluginManager.

**Download:** [Vesper's GIF Folders GitHub Releases](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases)

**Installation:** follow the [Windows x64 native Kittycord guide](../../docs/INSTALL-KITTYCORD-EN.md).

The native package includes:
- Native plugin id: VesperGifFoldersKittycord.
- Native configuration menu with English and Portuguese (Brazil).
- Chat-bar button, Toolbox action, and Alt+G shortcut.
- Context-menu saving for images, GIFs, GIFV embeds, and supported videos.
- Folder management, drag-and-drop reordering, search, multi-selection, duplicate detection, and bulk operations.
- Media import/export, Discord GIF favorites import, JSON backup/restore, compression, and local media caching.
- Existing library and cache compatibility with the previous Kittycord custom-plugin port.
- Integrated GIPHY search with trending GIFs, keyword search, previews, and direct chat sending. GIPHY results are not saved to the Vesper library.

See the [GIPHY Search setup and usage guide](../../docs/GIPHY-SEARCH.md).

The GitHub Actions workflow is [build-kittycord.yml](../../.github/workflows/build-kittycord.yml). It checks out Kittycord at a pinned source revision, injects the native plugin source, type-checks and lints it, builds a standalone package, and creates a Windows x64 installer ZIP.

Release tags use kittycord-vX.Y.Z. Running the workflow manually creates a testable Actions artifact without publishing a release.

The native distribution uses Kittycord's normal user-data directory. The installer keeps %APPDATA%\Kittycord and its Vesper library intact. The compiled client is stored under %LOCALAPPDATA%\VesperKittycord.

## Legacy Kittycord custom plugin

The original experimental integration remains available for existing custom-plugin installations:

- Source: Vesper-GIF-Folders.plugin.js
- Loader: Kittycord's custom .plugin.js loader.

### Legacy installation

1. In Kittycord, open **Settings → Plugins**.
2. Enable **Custom Plugins** and open the custom plugins folder.
3. Copy Vesper-GIF-Folders.plugin.js into that folder.
4. Reload Kittycord with Ctrl+R.
5. Enable VesperGifFoldersKittycord under Settings → Plugins → Show Custom.

Do not load the legacy .plugin.js file at the same time as the native distribution. Both implementations use the same Vesper library keys and should not run concurrently.
