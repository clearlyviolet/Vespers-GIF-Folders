# Installing Vesper Edition (Windows x64)

Vesper Edition is a custom Equicord Desktop build with Vesper's GIF Folders included.

> **Important:** the package does not include Discord. It uses the official Equilotl installer to patch an existing Discord Desktop installation. Client modifications are third-party software and may violate Discord's Terms of Service. Use at your own risk.

## Before you start

- Windows 10 or 11, 64-bit.
- Discord Desktop installed.
- Internet access to download the package and receive Discord updates.
- Close important work before applying the modification.

## Install

1. Open the [Releases page](https://github.com/clearlyviolet/Vespers-GIF-Folders/releases).
2. Download the `Vesper-Edition-Windows-x64-*.zip` asset for the version you want.
3. Extract the ZIP to a temporary folder.
4. Optional but recommended: verify the ZIP's SHA-256 using the `.sha256.txt` file attached to the same Release.
5. Run `Install-VesperEdition.bat`.
6. The script copies the package to `%LOCALAPPDATA%\VesperEdition` and starts the official Equilotl CLI.
7. In Equilotl, select the Discord installation to patch and confirm.
8. Wait for completion. Equilotl may close and relaunch Discord.

**Do not delete or move `%LOCALAPPDATA%\VesperEdition` after installation.** The loader injected into Discord references the absolute path of the compiled files in that folder. Moving or removing it can prevent Equicord from starting correctly.

## Update

1. Download and extract the new ZIP.
2. Run the new `Install-VesperEdition.bat`.
3. The script replaces the files in the fixed `%LOCALAPPDATA%\VesperEdition` folder and opens Equilotl to apply the updated build.

Back up important data before updating. Plugin data and cache are kept in the client's local storage, but backups are still recommended.

## Back up and restore the library

1. Open Vesper's GIF Folders in Discord.
2. Use **Backup JSON** to create one `.giffolders.json` file for the entire library. During restore, embedded media up to 20 MB per item is stored locally; larger or unavailable items depend on their original links.
3. On the destination installation, use **From file** and select the JSON backup.
4. To export media as regular files, use **Export media**. Then select the exported folder with **Import exported folder** to recreate its folder structure.

Keep the JSON backup or exported folder somewhere safe. Backups are not automatically uploaded to the cloud.

## Uninstall

1. Open `%LOCALAPPDATA%\VesperEdition`.
2. Run `Uninstall-VesperEdition.bat`.
3. Select the Discord installation to restore in Equilotl.
4. After uninstall succeeds, the script offers to remove the Vesper Edition files.

Uninstalling Equicord is not the same as uninstalling Discord. Equilotl restores the client's original application archive.

## Verify integrity

The package contains `SHA256SUMS.txt` with hashes for its internal files, and each Release includes a `.sha256.txt` file for the ZIP. In PowerShell, check the downloaded archive with:

```powershell
Get-FileHash .\Vesper-Edition-Windows-x64-*.zip -Algorithm SHA256
```

Compare the result with the SHA-256 value published alongside the Release.

## Troubleshooting

- **Discord not detected:** make sure Discord Desktop is installed. In Equilotl, use the custom-location selection if needed.
- **Build stops working after moving the package:** reinstall by running `Install-VesperEdition.bat` from a freshly extracted ZIP. Keep the fixed `%LOCALAPPDATA%\VesperEdition` folder.
- **Files cannot be replaced:** fully close Discord and try again.
- **Plugin does not appear:** confirm that the package build succeeded and review `BUILD-INFO.txt` in the package.
- **Error after a Discord update:** run the Vesper Edition installer again to repair the patch.

## Package transparency

The ZIP contains the Equicord-compiled desktop payload and the official Equilotl binary. It does not contain the full Discord application and is not a standalone installer. Plugin, Equicord, and Equilotl source code is publicly available in the repositories identified in `SOURCE-CODE.txt` and `THIRD-PARTY-NOTICES.txt`.
