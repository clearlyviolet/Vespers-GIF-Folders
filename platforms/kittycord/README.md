# Vesper's GIF Folders for Kittycord

Vesper's GIF Folders is available for Kittycord as a custom plugin. No custom Kittycord build or installer is needed.

## Install

1. Install and open Kittycord normally.
2. Open **Settings → Plugins**.
3. Enable **Custom Plugins**.
4. Click **Open plugins folder**.
5. Copy Vesper-GIF-Folders.plugin.js into that folder.
6. Press **Ctrl+R** to reload Kittycord.
7. In **Settings → Plugins**, select **Show Custom** and enable **VesperGifFoldersKittycord**.

The plugin is loaded by Kittycord's built-in custom plugin system. It does not patch Discord files, replace the Kittycord installer, or require a separate executable.

## Use

- Right-click a supported GIF, image, or video in a message and choose **Save to Vesper's GIF Folders**.
- Use the GIF button in the chat bar or the **Open Vesper's GIF Folders** toolbox action to open the manager.
- Use **Alt+G** to open or close the manager.
- Create, rename, and delete folders; search saved items; send saved media to the active chat; rename or remove entries.
- Use **Backup JSON** and **Import JSON** to move your library between supported Vesper clients.

## Backup compatibility

The Kittycord port uses the same GifFolders_data_v3 library key and GifFoldersExport version 2 JSON structure as the Equicord and Vencord editions. A JSON backup can therefore move between these ports.

Cached media is stored in Kittycord's IndexedDB DataStore using the same URL-hash and record prefixes as the other ports. When Kittycord's custom plugin environment cannot fetch a media URL because of client or server restrictions, the saved entry remains available as a link and is reported as link-only in a backup. A media-cache miss does not delete the saved entry.

The import size limit is 200 MB and embedded media is restored only when each file is 20 MB or smaller. Larger media entries can still be restored as links.

## Requirements and limitations

- Kittycord Desktop with **Custom Plugins** enabled.
- This custom plugin uses browser APIs available to Kittycord's renderer and cannot use Kittycord's native `native.ts` helpers. Local media caching is therefore best-effort and depends on whether the media URL can be fetched from Kittycord.
- The **Send** action uses Kittycord's message API. Cached Discord attachments can be re-uploaded as fresh files; other media is sent through its original share URL when upload bytes are unavailable. Discord upload limits and channel permissions still apply.
- This is a .plugin.js custom plugin, not a standalone Kittycord build, browser extension, or Discord installer.

## Validation status

The local Kittycord QA build successfully discovered and loaded this `.plugin.js`, ran its `start()` lifecycle at the Init stage, and registered its context-menu patches. Automated tests cover delayed React initialization, manager rendering, folder persistence, saving an attachment, sending provider links through Kittycord's message API, and re-uploading cached Discord attachments. A live send in an authenticated chat is still pending.

## Source and license

The plugin source is Vesper-GIF-Folders.plugin.js in this folder. It is licensed under GNU GPL version 3 or later; see LICENSE.

The port uses Kittycord's documented custom plugin API. Kittycord is a separate project and is not affiliated with or endorsed by this plugin's maintainers.
