@echo off
setlocal EnableExtensions
title Vesper - GIF Folders for Vencord - Install

for %%I in ("%~dp0.") do set "SOURCE_ROOT=%%~fI"
for %%I in ("%LOCALAPPDATA%\VesperVencord") do set "INSTALL_ROOT=%%~fI"

if not exist "%SOURCE_ROOT%\dist\renderer.js" (
    echo [ERROR] Vencord build not found in dist.
    echo Extract the complete ZIP and run this script again.
    pause
    exit /b 1
)
if not exist "%SOURCE_ROOT%\installer\VencordInstallerCli.exe" (
    echo [ERROR] Official Vencord CLI not found in installer.
    pause
    exit /b 1
)

if /I not "%SOURCE_ROOT%"=="%INSTALL_ROOT%" (
    echo.
    echo Copying Vesper Vencord to:
    echo %INSTALL_ROOT%
    echo.
    if not exist "%INSTALL_ROOT%" mkdir "%INSTALL_ROOT%"
    rem /E updates the build without deleting Vencord settings or themes in this data directory.
    robocopy "%SOURCE_ROOT%" "%INSTALL_ROOT%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP
    if errorlevel 8 (
        echo [ERROR] Failed to copy Vesper Vencord files.
        pause
        exit /b 1
    )
)

if not exist "%INSTALL_ROOT%\dist\renderer.js" (
    echo [ERROR] Compiled Vencord renderer is missing from destination.
    pause
    exit /b 1
)

set "VENCORD_USER_DATA_DIR=%INSTALL_ROOT%"
set "VENCORD_DEV_INSTALL=1"

echo.
echo Vesper's GIF Folders for Vencord is ready.
echo The official Vencord installer will open so you can select a Discord installation.
echo.
echo Keep %INSTALL_ROOT% in place while Vencord is installed.
echo Existing Vencord settings and themes in this folder are preserved during updates.
echo.

if defined VESPER_DISCORD_LOCATION (
    echo Using explicit Discord location: %VESPER_DISCORD_LOCATION%
    "%INSTALL_ROOT%\installer\VencordInstallerCli.exe" -install -location "%VESPER_DISCORD_LOCATION%"
) else (
    "%INSTALL_ROOT%\installer\VencordInstallerCli.exe" -install
)
if errorlevel 1 (
    echo.
    echo [ERROR] Vencord installation did not complete.
    echo Review the messages above and try again.
    pause
    exit /b 1
)

echo.
echo [OK] Vencord was installed with Vesper's GIF Folders.
echo Open Discord, go to Settings ^> Vencord ^> Plugins and enable GifFolders.
pause
exit /b 0
