#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$DiscordRoot,
    [string]$InstallRoot,
    [string]$Selection,
    [switch]$RemovePayload
)

$ErrorActionPreference = "Stop"
if ($env:VESPER_DISCORD_ROOT) { $DiscordRoot = $env:VESPER_DISCORD_ROOT }
if (-not $DiscordRoot) { $DiscordRoot = $env:LOCALAPPDATA }
if ($env:VESPER_INSTALL_ROOT) { $InstallRoot = $env:VESPER_INSTALL_ROOT }
if (-not $InstallRoot) { $InstallRoot = Join-Path $env:LOCALAPPDATA "VesperKittycord" }
if ($env:VESPER_SELECTION) { $Selection = $env:VESPER_SELECTION }
if ($env:VESPER_REMOVE_PAYLOAD -eq "1") { $RemovePayload = $true }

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
            $found += [pscustomobject]@{ Name=$branch.Name; Dir=$branch.Dir; Proc=$branch.Proc; Base=$base; Resources=$resources }
        }
    }
    return $found
}

function Select-DiscordInstalls($Installs, [string]$Choice) {
     $Installs = @($Installs)
    if (-not $Installs -or $Installs.Count -eq 0) { throw "No Discord installation was found under: $DiscordRoot" }
    if (-not $Choice) {
        Write-Host ""
        Write-Host "Discord installations found:"
        for ($i = 0; $i -lt $Installs.Count; $i++) {
            Write-Host ("  {0}. {1}" -f ($i + 1), $Installs[$i].Name)
        }
        Write-Host "  A. All detected installations"
        $Choice = Read-Host "Choose installations to uninstall"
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
        throw ("Close {0} completely before uninstalling. No process was terminated." -f $Install.Name)
    }
}

try {
    $selected = @(Select-DiscordInstalls (Get-DiscordInstalls) $Selection)
    foreach ($install in $selected) { Assert-ClientClosed $install }

    foreach ($install in $selected) {
        $resources = $install.Resources
        $appDir = Join-Path $resources "app"
        $appIndex = Join-Path $appDir "index.js"
        $backupAsar = Join-Path $resources "_app.asar"
        $appAsar = Join-Path $resources "app.asar"

        if ((Test-Path -LiteralPath $appIndex) -and (Select-String -LiteralPath $appIndex -Pattern "VESPER_KITTYCORD_BOOTSTRAP" -Quiet)) {
            Remove-Item -LiteralPath $appDir -Recurse -Force
        } else {
            throw ("The loader in {0} is not the Vesper Kittycord loader. Nothing was removed from that installation." -f $install.Name)
        }

        $previousApps = @(Get-ChildItem -LiteralPath $resources -Directory -Filter "app.pre-vesper-*" -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending)
        if ($previousApps.Count -gt 0 -and -not (Test-Path -LiteralPath (Join-Path $resources "app"))) {
            # A previous Kittycord/third-party loader may rely on _app.asar, so restore it before
            # considering the original archive restoration path.
            Move-Item -LiteralPath $previousApps[0].FullName -Destination (Join-Path $resources "app")
        } elseif (-not (Test-Path -LiteralPath $appAsar) -and (Test-Path -LiteralPath $backupAsar)) {
            Move-Item -LiteralPath $backupAsar -Destination $appAsar
        }

        Write-Host ("[OK] Restored {0}." -f $install.Name) -ForegroundColor Green
    }

    if ($RemovePayload) {
        if (Test-Path -LiteralPath $InstallRoot) {
            Remove-Item -LiteralPath $InstallRoot -Recurse -Force
            Write-Host "Removed the shared Vesper Kittycord client payload."
        }
    } else {
        Write-Host ("The shared client payload remains at: {0}" -f $InstallRoot)
        Write-Host "It is safe to remove that folder after uninstalling every patched Discord installation."
    }

    Write-Host ""
    Write-Host "Vesper Kittycord has been removed. Your Kittycord settings and saved GIF library were not deleted." -ForegroundColor Green
    exit 0
} catch {
    Write-Error $_
    exit 1
}
