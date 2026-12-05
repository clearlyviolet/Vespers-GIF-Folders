param(
    [Parameter(Mandatory = $true)][string]$VencordRoot,
    [Parameter(Mandatory = $true)][string]$PluginRoot,
    [Parameter(Mandatory = $true)][string]$OutputRoot,
    [Parameter(Mandatory = $true)][string]$Version
)
$ErrorActionPreference = "Stop"
$VencordRoot = (Resolve-Path -LiteralPath $VencordRoot).Path
$PluginRoot = (Resolve-Path -LiteralPath $PluginRoot).Path
$OutputRoot = [System.IO.Path]::GetFullPath($OutputRoot)
$distSource = Join-Path $VencordRoot "dist"
foreach ($name in @("patcher.js", "renderer.js", "preload.js")) {
    if (-not (Test-Path -LiteralPath (Join-Path $distSource $name))) { throw "Required Vencord build file is missing: dist/$name" }
}
$rendererText = Get-Content -LiteralPath (Join-Path $distSource "renderer.js") -Raw
foreach ($marker in @("GifFolders_data_v3", "Backup JSON", "Vespers-GIF-Folders-Backup-", "beginJsonBackup", "writeJsonBackupChunk")) {
    if (-not $rendererText.Contains($marker)) { throw "Compiled Vencord renderer is missing Vesper marker: $marker" }
}
$vencordPackage = Get-Content -LiteralPath (Join-Path $VencordRoot "package.json") -Raw | ConvertFrom-Json
$vencordCommit = (& git -C $VencordRoot rev-parse HEAD).Trim()
$pluginCommit = (& git -C $PluginRoot rev-parse HEAD).Trim()
$buildDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss 'UTC'")
if (Test-Path -LiteralPath $OutputRoot) { Remove-Item -LiteralPath $OutputRoot -Recurse -Force }
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
$packageName = "Vesper-Vencord-Windows-x64-$Version"
$packageRoot = Join-Path $OutputRoot $packageName
New-Item -ItemType Directory -Path $packageRoot -Force | Out-Null

# Vencord's dev installer consumes this dist directory via VENCORD_USER_DATA_DIR.
$distTarget = Join-Path $packageRoot "dist"
New-Item -ItemType Directory -Path $distTarget -Force | Out-Null
Copy-Item -Path (Join-Path $distSource "*") -Destination $distTarget -Recurse -Force
Get-ChildItem -LiteralPath $distTarget -Filter "*.map" -File -Recurse | Remove-Item -Force
$installerCache = Join-Path $distTarget "Installer"
if (Test-Path -LiteralPath $installerCache) { Remove-Item -LiteralPath $installerCache -Recurse -Force }

# Fetch the official Windows CLI from the Vencord Installer project's latest release.
$headers = @{ "User-Agent" = "Vesper-Vencord-Build"; "Accept" = "application/vnd.github+json" }
$installerRelease = Invoke-RestMethod -Uri "https://api.github.com/repos/Vencord/Installer/releases/latest" -Headers $headers
$installerAsset = $installerRelease.assets | Where-Object { $_.name -eq "VencordInstallerCli.exe" } | Select-Object -First 1
if (-not $installerAsset) { throw "Latest Vencord Installer release has no VencordInstallerCli.exe." }
$installerFolder = Join-Path $packageRoot "installer"
New-Item -ItemType Directory -Path $installerFolder -Force | Out-Null
$installerPath = Join-Path $installerFolder "VencordInstallerCli.exe"
Invoke-WebRequest -UseBasicParsing -Uri $installerAsset.browser_download_url -OutFile $installerPath
if ((Get-Item -LiteralPath $installerPath).Length -lt 1MB) { throw "Downloaded Vencord CLI is unexpectedly small." }
$installerHash = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()

Copy-Item -LiteralPath (Join-Path $PluginRoot "packaging\vencord\Install-VesperVencord.bat") -Destination (Join-Path $packageRoot "Install-VesperVencord.bat")
Copy-Item -LiteralPath (Join-Path $PluginRoot "packaging\vencord\Uninstall-VesperVencord.bat") -Destination (Join-Path $packageRoot "Uninstall-VesperVencord.bat")
$docsTarget = Join-Path $packageRoot "docs"
$licensesTarget = Join-Path $packageRoot "LICENSES"
New-Item -ItemType Directory -Path $docsTarget -Force | Out-Null
New-Item -ItemType Directory -Path $licensesTarget -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PluginRoot "platforms\vencord\README.md") -Destination (Join-Path $docsTarget "INSTALL-VENCORD.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\GIPHY-SEARCH.md") -Destination (Join-Path $docsTarget "GIPHY-SEARCH.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "LICENSE") -Destination (Join-Path $packageRoot "LICENSE")
Copy-Item -LiteralPath (Join-Path $VencordRoot "LICENSE") -Destination (Join-Path $licensesTarget "Vencord-LICENSE.txt")
$installerLicenseUrl = "https://raw.githubusercontent.com/Vencord/Installer/$($installerRelease.tag_name)/LICENSE"
Invoke-WebRequest -UseBasicParsing -Uri $installerLicenseUrl -OutFile (Join-Path $licensesTarget "Vencord-Installer-LICENSE.txt")

foreach ($batchName in @("Install-VesperVencord.bat", "Uninstall-VesperVencord.bat")) {
    $batchPath = Join-Path $packageRoot $batchName
    $batchContent = [System.IO.File]::ReadAllText($batchPath)
    $batchContent = [System.Text.RegularExpressions.Regex]::Replace($batchContent, "\r?\n", ([char]13 + [char]10))
    [System.IO.File]::WriteAllText($batchPath, $batchContent, [System.Text.Encoding]::ASCII)
}
$quickStart = @"
VESPER'S GIF FOLDERS FOR VENCORD - WINDOWS x64

1. Extraia o ZIP.
2. Feche completamente o Discord.
3. Execute Install-VesperVencord.bat.
4. Escolha a instalacao do Discord no instalador oficial do Vencord.
5. Abra o Discord e habilite GifFolders em Settings > Vencord > Plugins.
6. Para remover, execute Uninstall-VesperVencord.bat.

O pacote e copiado para %LOCALAPPDATA%\VesperVencord.
Mantenha essa pasta enquanto o Vencord estiver instalado: o carregador usa
os arquivos compilados armazenados nela. Atualizacoes e remocoes preservam
as configuracoes e os temas locais do Vencord.

Este pacote NAO inclui o Discord. Ele contem um build personalizado do Vencord
e o CLI oficial para aplicar a modificacao a uma instalacao existente.

Consulte docs\INSTALL-VENCORD.md para os detalhes, requisitos e limitacoes.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "INICIO-AQUI.txt"), $quickStart, [System.Text.UTF8Encoding]::new($false))
$thirdParty = @"
THIRD-PARTY NOTICES

Vesper's GIF Folders
- Derived from the Vencord-style GIF Folders work originally published by Thunde.
- License: GNU GPL version 3 or later. See LICENSE.

Vencord
- This package includes desktop build output from the Vencord project.
- Source: https://github.com/Vendicated/Vencord
- License: GNU GPL version 3 or later. See LICENSES/Vencord-LICENSE.txt.

Vencord Installer
- This package includes the official VencordInstallerCli.exe.
- Source: https://github.com/Vencord/Installer
- Release: $($installerRelease.tag_name)
- License: GNU GPL version 3 or later. See LICENSES/Vencord-Installer-LICENSE.txt.

Discord is a trademark of Discord Inc. This project is independent and is not affiliated with or endorsed by Discord Inc.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "THIRD-PARTY-NOTICES.txt"), $thirdParty, [System.Text.UTF8Encoding]::new($false))
$sourceInfo = @"
CORRESPONDING SOURCE CODE

Vesper's GIF Folders
Repository: https://github.com/clearlyviolet/Vespers-GIF-Folders
Exact source commit: $pluginCommit
Source URL: https://github.com/clearlyviolet/Vespers-GIF-Folders/tree/$pluginCommit

Vencord
Repository: https://github.com/Vendicated/Vencord
Exact source commit: $vencordCommit
Source URL: https://github.com/Vendicated/Vencord/tree/$vencordCommit

Vencord Installer
Repository: https://github.com/Vencord/Installer
Release tag: $($installerRelease.tag_name)
Source URL: https://github.com/Vencord/Installer/tree/$($installerRelease.tag_name)

The source repositories above provide the corresponding source for the GPL-licensed components distributed in this package.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "SOURCE-CODE.txt"), $sourceInfo, [System.Text.UTF8Encoding]::new($false))
$buildInfo = @"
Vesper's GIF Folders for Vencord
Target: Windows x64
Package version: $Version
Build date: $buildDate

Vencord version: $($vencordPackage.version)
Vencord commit: $vencordCommit

Vesper plugin commit: $pluginCommit

Vencord Installer release: $($installerRelease.tag_name)
Vencord Installer CLI SHA-256: $installerHash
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
Write-Host "Package created: $zipPath"
Write-Host "SHA-256: $zipHash"
Write-Host "Vencord commit: $vencordCommit"
Write-Host "Plugin commit: $pluginCommit"
Write-Host "Vencord Installer release: $($installerRelease.tag_name)"
if ($env:GITHUB_OUTPUT) {
    "zip_path=$zipPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
    "sha_path=$shaPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
}