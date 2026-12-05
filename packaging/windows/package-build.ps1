param(
    [Parameter(Mandatory = $true)][string]$EquicordRoot,
    [Parameter(Mandatory = $true)][string]$PluginRoot,
    [Parameter(Mandatory = $true)][string]$OutputRoot,
    [Parameter(Mandatory = $true)][string]$Version
)

$ErrorActionPreference = "Stop"

$EquicordRoot = (Resolve-Path -LiteralPath $EquicordRoot).Path
$PluginRoot = (Resolve-Path -LiteralPath $PluginRoot).Path
$OutputRoot = [System.IO.Path]::GetFullPath($OutputRoot)

$desktopSource = Join-Path $EquicordRoot "dist\desktop"
$requiredBuildFiles = @("package.json", "patcher.js", "renderer.js", "preload.js")
foreach ($name in $requiredBuildFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $desktopSource $name))) {
        throw "Required Equicord build file is missing: dist/desktop/$name"
    }
}
$rendererText = Get-Content -LiteralPath (Join-Path $desktopSource "renderer.js") -Raw
$requiredPluginMarkers = @(
    "GifFolders_data_v3",
    "Backup JSON",
    "Vespers-GIF-Folders-Backup-",
    "Import exported folder"
)
foreach ($marker in $requiredPluginMarkers) {
    if (-not $rendererText.Contains($marker)) {
        throw "The compiled renderer is missing a required Vesper GIF Folders feature marker: $marker"
    }
}

$equicordPackage = Get-Content -LiteralPath (Join-Path $EquicordRoot "package.json") -Raw | ConvertFrom-Json
$equicordCommit = (& git -C $EquicordRoot rev-parse HEAD).Trim()
$pluginCommit = (& git -C $PluginRoot rev-parse HEAD).Trim()
$buildDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss 'UTC'")

if (Test-Path -LiteralPath $OutputRoot) {
    Remove-Item -LiteralPath $OutputRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null

$packageName = "Vesper-Edition-Windows-x64-$Version"
$packageRoot = Join-Path $OutputRoot $packageName
New-Item -ItemType Directory -Path $packageRoot -Force | Out-Null

# Copy the exact desktop directory consumed by the official Equilotl patcher.
$desktopTarget = Join-Path $packageRoot "dist\desktop"
New-Item -ItemType Directory -Path $desktopTarget -Force | Out-Null
Copy-Item -Path (Join-Path $desktopSource "*") -Destination $desktopTarget -Recurse -Force
Get-ChildItem -LiteralPath $desktopTarget -Filter "*.map" -File -Recurse |
    Remove-Item -Force

# Resolve the official Equilotl Windows x64 binary from the project's latest release.
$headers = @{ "User-Agent" = "Vesper-Edition-Build"; "Accept" = "application/vnd.github+json" }
$equilotlRelease = Invoke-RestMethod -Uri "https://api.github.com/repos/Equicord/Equilotl/releases/latest" -Headers $headers
$equilotlAsset = $equilotlRelease.assets | Where-Object { $_.name -eq "EquilotlCli.exe" } | Select-Object -First 1
if (-not $equilotlAsset) {
    throw "The latest Equilotl release does not contain EquilotlCli.exe."
}
$installerFolder = Join-Path $packageRoot "installer"
New-Item -ItemType Directory -Path $installerFolder -Force | Out-Null
$equilotlPath = Join-Path $installerFolder "EquilotlCli.exe"
Invoke-WebRequest -UseBasicParsing -Uri $equilotlAsset.browser_download_url -OutFile $equilotlPath
if ((Get-Item -LiteralPath $equilotlPath).Length -lt 100KB) {
    throw "The downloaded Equilotl CLI is unexpectedly small."
}
$equilotlHash = (Get-FileHash -LiteralPath $equilotlPath -Algorithm SHA256).Hash.ToLowerInvariant()

# Add user-facing install and uninstall scripts plus localized guides.
Copy-Item -LiteralPath (Join-Path $PluginRoot "packaging\windows\Install-VesperEdition.bat") -Destination (Join-Path $packageRoot "Install-VesperEdition.bat")
Copy-Item -LiteralPath (Join-Path $PluginRoot "packaging\windows\Uninstall-VesperEdition.bat") -Destination (Join-Path $packageRoot "Uninstall-VesperEdition.bat")
$docsTarget = Join-Path $packageRoot "docs"
$licensesTarget = Join-Path $packageRoot "LICENSES"
New-Item -ItemType Directory -Path $docsTarget -Force | Out-Null
New-Item -ItemType Directory -Path $licensesTarget -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\INSTALL-PT-BR.md") -Destination (Join-Path $docsTarget "INSTALL-PT-BR.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\INSTALL-EN.md") -Destination (Join-Path $docsTarget "INSTALL-EN.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "docs\GIPHY-SEARCH.md") -Destination (Join-Path $docsTarget "GIPHY-SEARCH.md")
Copy-Item -LiteralPath (Join-Path $PluginRoot "LICENSE") -Destination (Join-Path $packageRoot "LICENSE")
Copy-Item -LiteralPath (Join-Path $EquicordRoot "LICENSE") -Destination (Join-Path $licensesTarget "Equicord-LICENSE.txt")
Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/Equicord/Equilotl/$($equilotlRelease.tag_name)/LICENSE" -OutFile (Join-Path $licensesTarget "Equilotl-LICENSE.txt")

foreach ($batchName in @("Install-VesperEdition.bat", "Uninstall-VesperEdition.bat")) {
    $batchPath = Join-Path $packageRoot $batchName
    $batchContent = [System.IO.File]::ReadAllText($batchPath)
    $batchContent = [System.Text.RegularExpressions.Regex]::Replace($batchContent, "\r?\n", "`r`n")
    [System.IO.File]::WriteAllText($batchPath, $batchContent, [System.Text.Encoding]::ASCII)
}

$quickStart = @"
VESPER EDITION - WINDOWS x64

1. Extraia o ZIP.
2. Execute Install-VesperEdition.bat.
3. No Equilotl, selecione a instalacao do Discord que deseja modificar.
4. Para remover a modificacao, execute Uninstall-VesperEdition.bat.

O pacote e copiado para %LOCALAPPDATA%\VesperEdition.
NAO mova nem apague essa pasta enquanto o Equicord estiver instalado.
O carregador do Discord referencia os arquivos compilados nesse local.

Este pacote nao inclui o Discord. Ele contem o build personalizado do Equicord
e o instalador oficial Equilotl para aplicar a modificacao a uma instalacao existente.

Consulte docs\INSTALL-PT-BR.md para o guia completo em portugues.
Consulte docs\INSTALL-EN.md para o guia em ingles.
Consulte BUILD-INFO.txt e SOURCE-CODE.txt para identificar as fontes desta compilacao.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "INICIO-AQUI.txt"), $quickStart, [System.Text.UTF8Encoding]::new($false))

$thirdParty = @"
THIRD-PARTY NOTICES

Vesper's GIF Folders
- Derived from the Vencord-style GIF Folders work originally published by Thunde.
- The plugin source and its license notices are preserved in the public Vesper repository.
- License: GNU GPL version 3 or later.

Equicord
- This package includes desktop build output from the Equicord project.
- Source: https://github.com/Equicord/Equicord
- License: GNU GPL version 3 or later. See LICENSES/Equicord-LICENSE.txt.

Equilotl
- This package includes the official Equilotl command-line installer binary from the Equicord project.
- Source: https://github.com/Equicord/Equilotl
- Release: $($equilotlRelease.tag_name)
- License: GNU GPL version 3. See LICENSES/Equilotl-LICENSE.txt.

Discord is a trademark of Discord Inc. This project is independent and is not affiliated with or endorsed by Discord Inc.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "THIRD-PARTY-NOTICES.txt"), $thirdParty, [System.Text.UTF8Encoding]::new($false))

$sourceInfo = @"
CORRESPONDING SOURCE CODE

Vesper's GIF Folders
Repository: https://github.com/clearlyviolet/Vespers-GIF-Folders
Exact source commit: $pluginCommit
Source URL: https://github.com/clearlyviolet/Vespers-GIF-Folders/tree/$pluginCommit

Equicord
Repository: https://github.com/Equicord/Equicord
Exact source commit: $equicordCommit
Source URL: https://github.com/Equicord/Equicord/tree/$equicordCommit

Equilotl
Repository: https://github.com/Equicord/Equilotl
Release tag: $($equilotlRelease.tag_name)
Source URL: https://github.com/Equicord/Equilotl/tree/$($equilotlRelease.tag_name)

The source repositories above provide the corresponding source for the GPL-licensed components distributed in this package.
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "SOURCE-CODE.txt"), $sourceInfo, [System.Text.UTF8Encoding]::new($false))

$buildInfo = @"
Vesper Edition
Target: Windows x64
Package version: $Version
Build date: $buildDate

Equicord version: $($equicordPackage.version)
Equicord commit: $equicordCommit

Vesper plugin commit: $pluginCommit

Equilotl release: $($equilotlRelease.tag_name)
Equilotl CLI SHA-256: $equilotlHash
"@
[System.IO.File]::WriteAllText((Join-Path $packageRoot "BUILD-INFO.txt"), $buildInfo, [System.Text.UTF8Encoding]::new($false))

# SHA256SUMS covers every file in the extracted package except the manifest itself.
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
Write-Host "Equicord commit: $equicordCommit"
Write-Host "Plugin commit: $pluginCommit"
if ($env:GITHUB_OUTPUT) {
    "zip_path=$zipPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
    "sha_path=$shaPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
}
