# Vesper's GIF Folders for Kittycord - Windows x64

The native Kittycord distribution bundles Vesper's GIF Folders as a first-party Kittycord plugin. It is separate from the legacy custom-plugin port.

## Requirements

- Windows 10 or Windows 11, 64-bit.
- A regular Discord Desktop installation (Stable, PTB, or Canary) under %LOCALAPPDATA%.
- Discord fully closed while installing, updating, or uninstalling.

The Microsoft Store version of Discord is not supported because its app files are sandboxed and read-only.

## Install

1. Open the [Vesper's GIF Folders releases page](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases).
2. Download the latest Vesper-Kittycord-Windows-x64 ZIP asset.
3. Extract the entire ZIP to a temporary folder.
4. Close Discord, Discord PTB, and Discord Canary if they are running.
5. Run Install-VesperKittycord.bat. Administrator privileges are not required.
6. Select the Discord installation to patch. Enter A to patch every detected installation.
7. Start Discord again.
8. Open **Settings → Plugins**, find VesperGifFoldersKittycord, and enable it. Kittycord will enable the required ChatInputButtonAPI dependency automatically.
9. Press **Alt+G** to open Vesper's GIF Folders.

## Files and data

The installer copies the compiled desktop package to:

%LOCALAPPDATA%\VesperKittycord\desktop.asar

Keep the VesperKittycord folder while the custom Kittycord build is installed. The injected loader uses the package in that location.

The plugin uses Kittycord's normal per-user data directory. It retains the existing GifFolders_data_v3 library key and the media-cache keys used by the earlier Kittycord port, so an existing Kittycord library can be reused. The installer does not move or delete Kittycord settings, themes, plugins, or Vesper media.

## Update

1. Download and extract the newer Vesper Kittycord ZIP.
2. Close all patched Discord clients.
3. Run Install-VesperKittycord.bat again and select the same installation(s).

The installer verifies the ASAR SHA-256 before copying it and preserves the existing original Discord archive. This distribution disables Kittycord's embedded updater because the Vesper repository publishes different desktop clients (Equicord, Vencord, and Kittycord) in separate release channels. Updates are delivered through the Vesper Kittycord release package.

## Uninstall

1. Close the patched Discord client.
2. Run Uninstall-VesperKittycord.bat.
3. Select the installation(s) to restore.
4. Choose whether to remove the shared compiled client payload.

The uninstaller restores the original Discord archive when no newer Discord archive has replaced it. It does not delete %APPDATA%\Kittycord, settings, themes, custom plugins, or the Vesper GIF library.

## Troubleshooting

**The installer says Discord is running.** Close every Discord window and exit Discord from the system tray, then run the installer again. The installer does not terminate Discord processes automatically.

**The installer cannot find Discord.** Launch the regular desktop client once, close it, and retry. Store/sandboxed installs are not supported.

**Vesper does not appear in Plugins.** Confirm that the native package was installed successfully, restart Discord, then search for VesperGifFoldersKittycord in Settings → Plugins. The custom plugin file should not be loaded at the same time as the native package.

**Discord updated and Kittycord disappeared.** Close Discord and run Install-VesperKittycord.bat again. The installer detects the newest Discord app version and reapplies the Vesper loader.

## Compatibility, license, and disclaimer

This package is a custom Kittycord desktop build for Windows x64. It modifies an existing Discord Desktop installation; it does not include Discord and is not an independent Discord installer.

Vesper and Kittycord are GPL-3.0-or-later projects. Exact source commits and licenses are included in the ZIP. Discord is a trademark of Discord Inc. This project is independent and is not affiliated with or endorsed by Discord Inc.

Client modifications are against Discord's Terms of Service. Use at your own discretion.
