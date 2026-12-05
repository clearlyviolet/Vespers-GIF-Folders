param(
    [Parameter(Mandatory = $true)][string]$KittycordRoot,
    [Parameter(Mandatory = $true)][string]$PluginRoot,
    [Parameter(Mandatory = $true)][string]$OutputRoot,
    [Parameter(Mandatory = $true)][string]$Version
)

$ErrorActionPreference = "Stop"
$KittycordRoot = (Resolve-Path -LiteralPath $KittycordRoot).Path
$PluginRoot = (Resolve-Path -LiteralPath $PluginRoot).Path
$OutputRoot = [System.IO.Path]::GetFullPath($OutputRoot)

$asarSource = Join-Path $KittycordRoot "dist\desktop.asar"
$nativePlugin = Join-Path $PluginRoot "platforms\kittycord\native\vesperGifFolders\index.tsx"
$pluginReadme = Join-Path $PluginRoot "platforms\kittycord\native\vesperGifFolders\README.md"
$pluginLicense = Join-Path $PluginRoot "platforms\kittycord\native\vesperGifFolders\LICENSE"
$packagingRoot = Join-Path $PluginRoot "packaging\kittycord"

foreach ($required in @($asarSource, $nativePlugin, $pluginReadme, $pluginLicense)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "Required Kittycord Vesper build input is missing: $required" }
}
if ((Get-Item -LiteralPath $asarSource).Length -le 500000) {
    throw "Kittycord desktop.asar is unexpectedly small."
}

$pluginCommit = (& git -C $PluginRoot rev-parse HEAD).Trim()
$kittycordCommit = (& git -C $KittycordRoot rev-parse HEAD).Trim()
$kittycordPackage = Get-Content -LiteralPath (Join-Path $KittycordRoot "package.json") -Raw | ConvertFrom-Json
$buildDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss 'UTC'")

# Inspect the real ASAR, not just the build folder. Fail if the native plugin was not bundled.
$verifyScript = Join-Path $env:TEMP ("verify-vesper-kittycord-" + [guid]::NewGuid().ToString("N") + ".cjs")
$verifyCode = @'
const path = require("path");
const Module = require("module");
const kittycordRequire = Module.createRequire(path.join(process.env.VESPER_KITTYCORD_ROOT, "package.json"));
const asar = kittycordRequire("@electron/asar");
const file = process.env.VESPER_KITTYCORD_ASAR;
const entries = asar.listPackage(file);
const pkg = JSON.parse(asar.extractFile(file, "package.json").toString("utf8"));
const renderer = asar.extractFile(file, "renderer.js").toString("utf8");
const markers = ["VesperGifFoldersKittycord", "GifFolders_data_v3", "ChatInputButtonAPI", "GIPHY Search", "GIPHY API Key", "api.giphy.com", "randomid", "Powered by GIPHY"];
const missing = markers.filter(marker => !renderer.includes(marker));
if (pkg.main !== "patcher.js") throw new Error("Standalone package entry point is not patcher.js.");
if (missing.length) throw new Error("Compiled renderer is missing Vesper markers: " + missing.join(", "));
console.log("ASAR_MAIN=" + pkg.main);
console.log("ASAR_ENTRIES=" + entries.length);
console.log("ASAR_VESPER_NATIVE=PASS");
console.log("ASAR_DATA_COMPATIBILITY=PASS");
console.log("ASAR_CHAT_INPUT_DEPENDENCY=PASS");
'@
[System.IO.File]::WriteAllText($verifyScript, $verifyCode, [System.Text.UTF8Encoding]::new($false))
$env:VESPER_KITTYCORD_ASAR = $asarSource
$env:VESPER_KITTYCORD_ROOT = $KittycordRoot
try {
    Push-Location $KittycordRoot
    node $verifyScript
    if ($LASTEXITCODE -ne 0) { throw "Standalone Kittycord ASAR validation failed." }
} finally {
    Pop-Location
    Remove-Item -LiteralPath $verifyScript -Force -ErrorAction SilentlyContinue
    Remove-Item Env:\VESPER_KITTYCORD_ASAR,Env:\VESPER_KITTYCORD_ROOT -ErrorAction SilentlyContinue
}

if (Test-Path -LiteralPath $OutputRoot) {
    Remove-Item -LiteralPath $OutputRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null

$packageName = "Vesper-Kittycord-Windows-x64-$Version"
$packageRoot = Join-Path $OutputRoot $packageName
$docsRoot = Join-Path $packageRoot "docs"
$licensesRoot = Join-Path $packageRoot "LICENSES"
New-Item -ItemType Directory -Path $docsRoot,$licensesRoot -Force | Out-Null

Copy-Item -LiteralPath $asarSource -Destination (Join-Path $packageRoot "desktop.asar")
$asarHash = (Get-FileHash -LiteralPath (Join-Path $packageRoot "desktop.asar") -Algorithm SHA256).Hash.ToLowerInvariant()
[System.IO.File]::WriteAllText((Join-Path $packageRoot "desktop.asar.sha256"), $asarHash, [System.Text.Encoding]::ASCII)
[System.IO.File]::WriteAllText((Join-Path $packageRoot "version.txt"), ($pluginCommit + [Environment]::NewLine), [System.Text.Encoding]::ASCII)

Copy-Item -LiteralPath (Join-Path $packagingRoot "Install-VesperKittycord.bat") -Destination (Join-Path $packageRoot "Install-VesperKittycord.bat")
Copy-Item -LiteralPath (Join-Path $packagingRoot "Uninstall-VesperKittycord.bat") -Destination (Join-Path $packageRoot "Uninstall-VesperKittycord.bat")
Copy-Item -LiteralPath (Join-Path $packagingRoot "Install-VesperKittycord.ps1") -Destination (Join-Path $packageRoot "Install-VesperKittycord.ps1")
Copy-Item -LiteralPath (Join-Path $packagingRoot "Uninstall-VesperKittycord.ps1") -Destination (Join-Path $packageRoot "Uninstall-VesperKittycord.ps1")
Copy-Item -LiteralPath (Join-Path $packagingRoot "Remove-VesperKittycordPayload.ps1") -Destination (Join-Path $packageRoot "Remove-VesperKittycordPayload.ps1")
Copy-Item -LiteralPath $pluginReadme -Destination (Join-Path $docsRoot "NATIVE-PLUGIN.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\INSTALL-KITTYCORD-PT-BR.md") -Destination (Join-Path $docsRoot "INSTALL-KITTYCORD-PT-BR.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\INSTALL-KITTYCORD-EN.md") -Destination (Join-Path $docsRoot "INSTALL-KITTYCORD-EN.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\GIPHY-SEARCH.md") -Destination (Join-Path $docsRoot "GIPHY-SEARCH.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "platforms\kittycord\README-PT-BR.md") -Destination (Join-Path $docsRoot "LEGACY-CUSTOM-PLUGIN-PT-BR.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "LICENSE") -Destination (Join-Path $packageRoot "LICENSE")
Copy-Item -LiteralPath $pluginLicense -Destination (Join-Path $licensesRoot "Vesper-Kittycord-Plugin-LICENSE.txt")
Copy-Item -LiteralPath (Join-Path $KittycordRoot "LICENSE") -Destination (Join-Path $licensesRoot "Kittycord-LICENSE.txt")

foreach ($batchName in @("Install-VesperKittycord.bat", "Uninstall-VesperKittycord.bat")) {
    $batchPath = Join-Path $packageRoot $batchName
    $batchContent = [System.IO.File]::ReadAllText($batchPath)
    $batchContent = [System.Text.RegularExpressions.Regex]::Replace($batchContent, "\r?\n", ([char]13 + [char]10))
    [System.IO.File]::WriteAllText($batchPath, $batchContent, [System.Text.Encoding]::ASCII)
}

$quickStart = @"
VESPER'S GIF FOLDERS FOR KITTYCORD - WINDOWS x64

INSTALL
1. Extract the complete ZIP.
2. Close Discord, Discord PTB, or Discord Canary before installing.
3. Run Install-VesperKittycord.bat.
4. Select the Discord installation to patch (or choose all detected installations).
5. Start Discord and press Alt+G to open Vesper's GIF Folders.

UNINSTALL
1. Close the patched Discord client.
2. Run Uninstall-VesperKittycord.bat.
3. Choose whether to remove the shared compiled client payload.

FILES AND DATA
- The compiled Kittycord client is copied to %LOCALAPPDATA%\VesperKittycord.
- Kittycord uses its normal per-user data directory. Settings, themes, plugins, and the Vesper library are not moved or deleted.
- Keep the VesperKittycord folder while the native client is installed.
- To update, download and install the next Vesper Kittycord release.

This is a custom Kittycord desktop build, not a Discord installer. It patches an existing Discord Desktop installation.
The updater tab is disabled in this distribution to prevent the client from replacing this Vesper build with a different platform's release from the shared Vesper repository.

See docs\INSTALL-KITTYCORD-PT-BR.md and docs\INSTALL-KITTYCORD-EN.md before installing.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "INICIO-AQUI.txt"), $quickStart, [System.Text.UTF8Encoding]::new($false))

$thirdParty = @"
THIRD-PARTY NOTICES

Vesper's GIF Folders for Kittycord
- Derived from the Vencord-style GIF Folders work originally published by Thunde.
- Native Kittycord integration maintained by Vesper contributors.
- License: GNU GPL version 3 or later. See LICENSE and LICENSES/Vesper-Kittycord-Plugin-LICENSE.txt.

Kittycord
- This package includes a standalone desktop build of Kittycord with the native Vesper plugin.
- Source: https://github.com/KittyCord-Production/Kittycord
- Exact source commit: $kittycordCommit
- License: GNU GPL version 3 or later. See LICENSES/Kittycord-LICENSE.txt.

Discord is a trademark of Discord Inc. This project is independent and is not affiliated with or endorsed by Discord Inc.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "THIRD-PARTY-NOTICES.txt"), $thirdParty, [System.Text.UTF8Encoding]::new($false))

$sourceInfo = @"
CORRESPONDING SOURCE CODE

Vesper's GIF Folders
Repository: https://github.com/clearlyviolet/Vespers-GIF-Folders
Exact source commit: $pluginCommit
Native Kittycord source: https://github.com/clearlyviolet/Vespers-GIF-Folders/tree/$pluginCommit/platforms/kittycord/native/vesperGifFolders

Kittycord
Repository: https://github.com/KittyCord-Production/Kittycord
Exact source commit: $kittycordCommit
Source URL: https://github.com/KittyCord-Production/Kittycord/tree/$kittycordCommit

The source links above identify the exact corresponding source revisions used to build this package.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "SOURCE-CODE.txt"), $sourceInfo, [System.Text.UTF8Encoding]::new($false))

$buildInfo = @"
Vesper's GIF Folders for Kittycord
Target: Windows x64
Package version: $Version
Build date: $buildDate

Kittycord version: $($kittycordPackage.version)
Kittycord commit: $kittycordCommit

Vesper plugin commit: $pluginCommit
Plugin id: VesperGifFoldersKittycord
Plugin entry point: src/kittycordplugins/vesperGifFolders/index.tsx

Build mode: standalone
Kittycord updater: disabled (Vesper releases contain multiple client distributions)
Desktop ASAR SHA-256: $asarHash
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "BUILD-INFO.txt"), $buildInfo, [System.Text.UTF8Encoding]::new($false))

$checksumPath = Join-Path $packageRoot "SHA256SUMS.txt"
$checksumLines = foreach ($file in (Get-ChildItem -LiteralPath $packageRoot -File -Recurse | Sort-Object FullName)) {
    $relative = $file.FullName.Substring($packageRoot.Length + 1).Replace("\", "/")
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $relative"
}
[System.IO.File]::WriteAllLines($checksumPath, $checksumLines, [System.Text.UTF8Encoding]::new($false))

$zipPath = Join-Path $OutputRoot "$packageName.zip"
Compress-Archive -Path (Join-Path $packageRoot "*") -DestinationPath $zipPath -CompressionLevel Optimal
$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$shaPath = "$zipPath.sha256.txt"
$shaContent = "$zipHash  $([System.IO.Path]::GetFileName($zipPath))" + [Environment]::NewLine
[System.IO.File]::WriteAllText($shaPath, $shaContent, [System.Text.UTF8Encoding]::new($false))

# Raw ASAR assets are also published beside the ZIP so the build can be inspected or installed by external tooling.
Copy-Item -LiteralPath (Join-Path $packageRoot "desktop.asar") -Destination (Join-Path $OutputRoot "desktop.asar")
Copy-Item -LiteralPath (Join-Path $packageRoot "desktop.asar.sha256") -Destination (Join-Path $OutputRoot "desktop.asar.sha256")
Copy-Item -LiteralPath (Join-Path $packageRoot "version.txt") -Destination (Join-Path $OutputRoot "version.txt")

Write-Host "Package created: $zipPath"
Write-Host "Package SHA-256: $zipHash"
Write-Host "Desktop ASAR SHA-256: $asarHash"
Write-Host "Kittycord commit: $kittycordCommit"
Write-Host "Plugin commit: $pluginCommit"

if ($env:GITHUB_OUTPUT) {
    "zip_path=$zipPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
    "sha_path=$shaPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
}
