#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$DiscordRoot,
    [string]$InstallRoot,
    [string]$Selection
)

$ErrorActionPreference = "Stop"
$SourceRoot = $PSScriptRoot
$AsarSource = Join-Path $SourceRoot "desktop.asar"
$ChecksumSource = if ($env:VESPER_ASAR_CHECKSUM) { $env:VESPER_ASAR_CHECKSUM } else { Join-Path $SourceRoot "desktop.asar.sha256" }

if ($env:VESPER_DISCORD_ROOT) { $DiscordRoot = $env:VESPER_DISCORD_ROOT }
if (-not $DiscordRoot) { $DiscordRoot = $env:LOCALAPPDATA }
if ($env:VESPER_INSTALL_ROOT) { $InstallRoot = $env:VESPER_INSTALL_ROOT }
if (-not $InstallRoot) { $InstallRoot = Join-Path $env:LOCALAPPDATA "VesperKittycord" }
if ($env:VESPER_ASAR_SOURCE) { $AsarSource = $env:VESPER_ASAR_SOURCE }
if ($env:VESPER_SELECTION) { $Selection = $env:VESPER_SELECTION }

function Get-LatestResources([string]$BasePath) {
    if (-not (Test-Path -LiteralPath $BasePath)) { return $null }
    $appDirs = @(Get-ChildItem -LiteralPath $BasePath -Directory -Filter "app-*" -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^app-\d+(\.\d+){1,3}$' } |
        Sort-Object { [version]$_.Name.Substring(4) } -Descending)
    foreach ($appDir in $appDirs) {
        $resources = Join-Path $appDir.FullName "resources"
        if (Test-Path -LiteralPath $resources) { return $resources }
    }
    return $null
}

function Get-DiscordInstalls {
    $branches = @(
        @{ Name = "Discord Stable"; Dir = "Discord"; Proc = "Discord" },
        @{ Name = "Discord PTB"; Dir = "DiscordPTB"; Proc = "DiscordPTB" },
        @{ Name = "Discord Canary"; Dir = "DiscordCanary"; Proc = "DiscordCanary" }
    )
    $found = @()
    foreach ($branch in $branches) {
        $base = Join-Path $DiscordRoot $branch.Dir
        $resources = Get-LatestResources $base
        if ($resources) {
            $found += [pscustomobject]@{
                Name = $branch.Name
                Dir = $branch.Dir
                Proc = $branch.Proc
                Base = $base
                Resources = $resources
            }
        }
    }
    return $found
}

function Select-DiscordInstalls($Installs, [string]$Choice) {
     $Installs = @($Installs)
    if (-not $Installs -or $Installs.Count -eq 0) { throw "No patchable Discord installation was found under: $DiscordRoot" }
    if (-not $Choice) {
        Write-Host ""
        Write-Host "Discord installations found:"
        for ($i = 0; $i -lt $Installs.Count; $i++) {
            Write-Host ("  {0}. {1}" -f ($i + 1), $Installs[$i].Name)
            Write-Host ("     {0}" -f $Installs[$i].Resources)
        }
        Write-Host "  A. All detected installations"
        $Choice = Read-Host "Choose an installation"
    }
    if ($Choice.Trim() -match '^(?i:A|ALL)$') { return @($Installs) }
    $selected = @()
    foreach ($part in ($Choice -split '[,; ]+' | Where-Object { $_ })) {
        $index = 0
        if (-not [int]::TryParse($part, [ref]$index) -or $index -lt 1 -or $index -gt $Installs.Count) {
            throw "Invalid Discord selection: $part"
        }
        $selected += $Installs[$index - 1]
    }
    if ($selected.Count -eq 0) { throw "No Discord installation was selected." }
    return @($selected | Select-Object -Unique)
}

function Assert-ClientClosed($Install) {
    $expectedPrefix = $Install.Base.TrimEnd('\') + '\'
    $running = @(Get-CimInstance Win32_Process -Filter ("Name='{0}.exe'" -f $Install.Proc) -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($expectedPrefix, [System.StringComparison]::OrdinalIgnoreCase) })
    if ($running.Count -gt 0) {
        throw ("Close {0} completely before installing. No process was terminated." -f $Install.Name)
    }
}

function Install-DiscordShim($Install) {
    $resources = $Install.Resources
    $appAsar = Join-Path $resources "app.asar"
    $backupAsar = Join-Path $resources "_app.asar"
    $appDir = Join-Path $resources "app"
    $indexPath = Join-Path $appDir "index.js"
    $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"

    if (Test-Path -LiteralPath $appAsar) {
        $appAsarSize = (Get-Item -LiteralPath $appAsar).Length
        if (-not (Test-Path -LiteralPath $backupAsar)) {
            Move-Item -LiteralPath $appAsar -Destination $backupAsar
        } elseif ($appAsarSize -gt 500000) {
            $oldBackup = Join-Path $resources ("_app.asar.pre-vesper-" + $timestamp)
            Move-Item -LiteralPath $backupAsar -Destination $oldBackup
            Move-Item -LiteralPath $appAsar -Destination $backupAsar
            Write-Host ("Preserved the previous Discord backup: {0}" -f $oldBackup)
        } else {
            $oldShim = Join-Path $resources ("app.asar.pre-vesper-" + $timestamp)
            Move-Item -LiteralPath $appAsar -Destination $oldShim
            Write-Host ("Preserved the previous small bootstrap archive: {0}" -f $oldShim)
        }
    }

    if (-not (Test-Path -LiteralPath $backupAsar)) {
        throw ("Could not find an original Discord app.asar for {0}." -f $Install.Name)
    }

    if (Test-Path -LiteralPath $appDir) {
        $oldIndex = Join-Path $appDir "index.js"
        if (-not (Test-Path -LiteralPath $oldIndex) -or -not (Select-String -LiteralPath $oldIndex -Pattern "VESPER_KITTYCORD_BOOTSTRAP" -Quiet)) {
            $previousApp = Join-Path $resources ("app.pre-vesper-" + $timestamp)
            Move-Item -LiteralPath $appDir -Destination $previousApp
            Write-Host ("Preserved the previous app loader: {0}" -f $previousApp)
        } else {
            Remove-Item -LiteralPath $appDir -Recurse -Force
        }
    }

    New-Item -ItemType Directory -Path $appDir -Force | Out-Null
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $packageJson = '{"name":"discord","main":"index.js","private":true}'
    $indexJs = @'
"use strict";
// VESPER_KITTYCORD_BOOTSTRAP
const path = require("path");
const os = require("os");
const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
const vesperPackage = path.join(localAppData, "VesperKittycord", "desktop.asar");
try {
    require(vesperPackage);
} catch (error) {
    console.error("[Vesper Kittycord] Failed to load the packaged client; starting the original Discord app.", error);
    require("../_app.asar");
}
'@
    [System.IO.File]::WriteAllText((Join-Path $appDir "package.json"), $packageJson, $encoding)
    [System.IO.File]::WriteAllText($indexPath, $indexJs, $encoding)
}

try {
    if (-not (Test-Path -LiteralPath $AsarSource)) { throw "desktop.asar is missing from the extracted package." }
    if ((Get-Item -LiteralPath $AsarSource).Length -le 500000) { throw "desktop.asar is unexpectedly small." }

    $actualHash = (Get-FileHash -LiteralPath $AsarSource -Algorithm SHA256).Hash.ToLowerInvariant()
    if (Test-Path -LiteralPath $ChecksumSource) {
        $expectedHash = ([System.IO.File]::ReadAllText($ChecksumSource)).Trim().ToLowerInvariant()
        if ($expectedHash -notmatch '^[0-9a-f]{64}$' -or $expectedHash -ne $actualHash) {
            throw "desktop.asar SHA-256 verification failed. The package may be corrupted."
        }
    }

    $selected = @(Select-DiscordInstalls (Get-DiscordInstalls) $Selection)
    foreach ($install in $selected) { Assert-ClientClosed $install }

    New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
    $installedAsar = Join-Path $InstallRoot "desktop.asar"
    $stagedAsar = Join-Path $InstallRoot "desktop.asar.new"
    Copy-Item -LiteralPath $AsarSource -Destination $stagedAsar -Force
    $stagedHash = (Get-FileHash -LiteralPath $stagedAsar -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($stagedHash -ne $actualHash) { throw "The copied desktop.asar failed SHA-256 verification." }
    if (Test-Path -LiteralPath $installedAsar) {
        $previous = Join-Path $InstallRoot ("desktop.asar.previous-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
        Move-Item -LiteralPath $installedAsar -Destination $previous
    }
    Move-Item -LiteralPath $stagedAsar -Destination $installedAsar

    foreach ($install in $selected) {
        Install-DiscordShim $install
        Write-Host ("[OK] Installed Vesper Kittycord into {0}." -f $install.Name) -ForegroundColor Green
    }

    Write-Host ""
    Write-Host "Vesper's GIF Folders for Kittycord is installed." -ForegroundColor Green
    Write-Host ("Client payload: {0}" -f $installedAsar)
    Write-Host "Your Kittycord settings, plugins, and Vesper library remain in Kittycord's normal user-data directory."
    Write-Host "Start Discord again. Open the Vesper manager with Alt+G."
    exit 0
} catch {
    Write-Error $_
    exit 1
}
