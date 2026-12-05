#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$packagingRoot = Split-Path -Parent $here
$installScript = Join-Path $packagingRoot "Install-VesperKittycord.ps1"
$uninstallScript = Join-Path $packagingRoot "Uninstall-VesperKittycord.ps1"
$removePayloadScript = Join-Path $packagingRoot "Remove-VesperKittycordPayload.ps1"
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("vesper-kittycord-test-" + [guid]::NewGuid().ToString("N"))
$discordRoot = Join-Path $root "local"
$installRoot = Join-Path $root "VesperKittycord"
$resources = Join-Path $discordRoot "Discord\app-1.0.9999\resources"
$asarSource = Join-Path $root "desktop.asar"
$checksumSource = Join-Path $root "desktop.asar.sha256"
$dataDir = Join-Path $root "roaming\Kittycord"

$script:pass = 0
$script:fail = 0

function Check([string]$Name, $Actual, $Expected) {
    if ("$Actual" -ceq "$Expected") {
        Write-Host "PASS  $Name" -ForegroundColor Green
        $script:pass++
    } else {
        Write-Host "FAIL  $Name (actual=[$Actual], expected=[$Expected])" -ForegroundColor Red
        $script:fail++
    }
}

function Run-Script([string]$Path) {
    $savedPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $output = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Path 2>&1
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $savedPreference
    if ($exitCode -ne 0) {
        $output | ForEach-Object { Write-Host $_ -ForegroundColor Yellow }
    }
    return $exitCode
}

try {
    Write-Host "== Script parsing =="
    foreach ($scriptPath in @($installScript, $uninstallScript, $removePayloadScript)) {
        $tokens = $null
        $errors = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$errors)
        Check ("No parser errors: " + (Split-Path $scriptPath -Leaf)) $errors.Count 0
    }

    New-Item -ItemType Directory -Path $resources,$dataDir -Force | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $resources "app.asar"), "VANILLA_DISCORD_1")
    [System.IO.File]::WriteAllText((Join-Path $dataDir "library-sentinel.json"), '{"sentinel":"keep-me"}')

    $bytes = New-Object byte[] 700000
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [byte]($i % 251) }
    [System.IO.File]::WriteAllBytes($asarSource, $bytes)
    $expectedHash = (Get-FileHash $asarSource -Algorithm SHA256).Hash.ToLowerInvariant()
    [System.IO.File]::WriteAllText($checksumSource, $expectedHash, [System.Text.Encoding]::ASCII)

    $env:VESPER_DISCORD_ROOT = $discordRoot
    $env:VESPER_INSTALL_ROOT = $installRoot
    $env:VESPER_ASAR_SOURCE = $asarSource
    $env:VESPER_ASAR_CHECKSUM = $checksumSource
    $env:VESPER_SELECTION = "1"
    $env:VESPER_REMOVE_PAYLOAD = "0"

    Write-Host ""
    Write-Host "== Fresh install =="
    Check "Install worker succeeds" (Run-Script $installScript) 0
    Check "Original app.asar backed up" (Test-Path (Join-Path $resources "_app.asar")) $true
    Check "Original archive is unchanged" ([System.IO.File]::ReadAllText((Join-Path $resources "_app.asar"))) "VANILLA_DISCORD_1"
    Check "Shim package.json created" (Test-Path (Join-Path $resources "app\package.json")) $true
    Check "Shim index.js created" (Test-Path (Join-Path $resources "app\index.js")) $true
    Check "Shim points to persistent local package" ((Get-Content (Join-Path $resources "app\index.js") -Raw).Contains("VesperKittycord")) $true
    Check "Payload copied" ((Get-Item (Join-Path $installRoot "desktop.asar")).Length) 700000
    Check "Payload hash verified" ((Get-FileHash (Join-Path $installRoot "desktop.asar") -Algorithm SHA256).Hash.ToLowerInvariant()) $expectedHash

    Write-Host ""
    Write-Host "== Idempotent repair =="
    Check "Repair succeeds" (Run-Script $installScript) 0
    Check "Original backup remains unchanged" ([System.IO.File]::ReadAllText((Join-Path $resources "_app.asar"))) "VANILLA_DISCORD_1"
    Check "Shim remains installed" (Select-String -LiteralPath (Join-Path $resources "app\index.js") -Pattern "VESPER_KITTYCORD_BOOTSTRAP" -Quiet) $true

    Write-Host ""
    Write-Host "== Discord host update while installed =="
    $newHostPath = Join-Path $root "new-host-app.asar"
    $newBytes = New-Object byte[] 800000
    for ($i = 0; $i -lt $newBytes.Length; $i++) { $newBytes[$i] = [byte](($i + 9) % 251) }
    [System.IO.File]::WriteAllBytes($newHostPath, $newBytes)
    $newHostHash = (Get-FileHash $newHostPath -Algorithm SHA256).Hash
    Copy-Item $newHostPath (Join-Path $resources "app.asar")
    Check "Repair after host update succeeds" (Run-Script $installScript) 0
    Check "New Discord archive becomes active backup" ((Get-FileHash (Join-Path $resources "_app.asar") -Algorithm SHA256).Hash) $newHostHash
    Check "Updated host archive backed up" ((Get-Item (Join-Path $resources "_app.asar")).Length) 800000
    Check "Previous host backup preserved" (@(Get-ChildItem $resources -Filter "_app.asar.pre-vesper-*").Count -gt 0) $true

    Write-Host ""
    Write-Host "== Uninstall =="
    Check "Uninstall succeeds" (Run-Script $uninstallScript) 0
    Check "Restores current Discord app.asar" ((Get-Item (Join-Path $resources "app.asar")).Length) 800000
    Check "Removes Vesper shim" (Test-Path (Join-Path $resources "app")) $false
    Check "Does not delete Kittycord/Vesper user data" (Test-Path (Join-Path $dataDir "library-sentinel.json")) $true
    Check "Does not remove shared package by default" (Test-Path (Join-Path $installRoot "desktop.asar")) $true

    Write-Host ""
    Write-Host "== Corrupt package is rejected before patching =="
    $bad = Join-Path $root "small.asar"
    [System.IO.File]::WriteAllBytes($bad, (New-Object byte[] 100))
    $env:VESPER_ASAR_SOURCE = $bad
    Check "Too-small payload is rejected" (Run-Script $installScript) 1
    Check "Discord remains unpatched after rejection" (Test-Path (Join-Path $resources "app")) $false
    Check "Current app.asar remains intact" ((Get-Item (Join-Path $resources "app.asar")).Length) 800000

    Write-Host ""
    Write-Host "== Shared payload guard for multiple Discord clients =="
$ptbBase = Join-Path $discordRoot "DiscordPTB"
$ptbVersion = Join-Path $ptbBase "app-1.0.9999"
$ptbResources = Join-Path $ptbVersion "resources"
$ptbAppDir = Join-Path $ptbResources "app"
New-Item -ItemType Directory -Path $ptbAppDir -Force | Out-Null
[System.IO.File]::WriteAllText((Join-Path $ptbAppDir "index.js"), "// VESPER_KITTYCORD_BOOTSTRAP")
    Check "Payload removal is blocked while another client remains patched" (Run-Script $removePayloadScript) 2
    Check "Shared payload remains available for the other client" (Test-Path (Join-Path $installRoot "desktop.asar")) $true
Remove-Item $ptbAppDir -Recurse -Force
    Check "Payload can be removed after all clients are restored" (Run-Script $removePayloadScript) 0
    Check "Shared payload is removed after final client is restored" (Test-Path (Join-Path $installRoot "desktop.asar")) $false

} finally {
    Remove-Item Env:\VESPER_DISCORD_ROOT,Env:\VESPER_INSTALL_ROOT,Env:\VESPER_ASAR_SOURCE,Env:\VESPER_ASAR_CHECKSUM,Env:\VESPER_SELECTION,Env:\VESPER_REMOVE_PAYLOAD -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "$script:pass passed, $script:fail failed"
if ($script:fail -gt 0) { exit 1 }
