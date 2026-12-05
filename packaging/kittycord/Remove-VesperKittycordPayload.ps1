#Requires -Version 5.1
$ErrorActionPreference = "Stop"
$DiscordRoot = if ($env:VESPER_DISCORD_ROOT) { $env:VESPER_DISCORD_ROOT } else { $env:LOCALAPPDATA }
$InstallRoot = if ($env:VESPER_INSTALL_ROOT) { $env:VESPER_INSTALL_ROOT } else { Join-Path $env:LOCALAPPDATA "VesperKittycord" }

$remaining = @()
foreach ($branch in @("Discord", "DiscordPTB", "DiscordCanary")) {
    $base = Join-Path $DiscordRoot $branch
    if (-not (Test-Path -LiteralPath $base)) { continue }
    $appDirs = @(Get-ChildItem -LiteralPath $base -Directory -Filter "app-*" -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^app-\d+(\.\d+){1,3}$' })
    foreach ($appDir in $appDirs) {
        $index = Join-Path $appDir.FullName "resources\app\index.js"
        if ((Test-Path -LiteralPath $index) -and (Select-String -LiteralPath $index -Pattern "VESPER_KITTYCORD_BOOTSTRAP" -Quiet)) {
            $remaining += $index
        }
    }
}

if ($remaining.Count -gt 0) {
    Write-Host "The shared payload is still used by another patched Discord installation:" -ForegroundColor Yellow
    $remaining | ForEach-Object { Write-Host "  $_" }
    Write-Host "The payload was kept. Uninstall Vesper Kittycord from every listed client first."
    exit 2
}

if (Test-Path -LiteralPath $InstallRoot) {
    Remove-Item -LiteralPath $InstallRoot -Recurse -Force
    Write-Host "Removed the shared Vesper Kittycord payload."
} else {
    Write-Host "The shared Vesper Kittycord payload is already absent."
}
exit 0
