@echo off
setlocal EnableExtensions
title Vesper - GIF Folders for Vencord - Uninstall

set "INSTALL_ROOT=%LOCALAPPDATA%\VesperVencord"
if not exist "%INSTALL_ROOT%\installer\VencordInstallerCli.exe" (
    echo [ERROR] Vesper Vencord package not found at:
    echo %INSTALL_ROOT%
    echo.
    echo Reinstall the package or restore the official Vencord CLI.
    pause
    exit /b 1
)
if not exist "%INSTALL_ROOT%\dist\renderer.js" (
    echo [ERROR] Compiled Vencord payload is missing.
    pause
    exit /b 1
)

set "VENCORD_USER_DATA_DIR=%INSTALL_ROOT%"
set "VENCORD_DEV_INSTALL=1"

echo.
echo The official Vencord installer will restore the selected Discord installation.
echo.

if defined VESPER_DISCORD_LOCATION (
    echo Using explicit Discord location: %VESPER_DISCORD_LOCATION%
    "%INSTALL_ROOT%\installer\VencordInstallerCli.exe" -uninstall -location "%VESPER_DISCORD_LOCATION%"
) else (
    "%INSTALL_ROOT%\installer\VencordInstallerCli.exe" -uninstall
)
if errorlevel 1 (
    echo.
    echo [ERROR] Vencord could not be uninstalled.
    echo Local files were kept.
    pause
    exit /b 1
)

echo.
echo [OK] The Discord modification was removed.
echo Vesper's local data is not deleted by this script.
choice /C YN /N /M "Remove the compiled Vencord payload and installer CLI? [Y/N] "
if errorlevel 2 goto :keep_files

rem Keep settings and themes: VENCORD_USER_DATA_DIR also hosts this local data.
if exist "%INSTALL_ROOT%\dist" rmdir /S /Q "%INSTALL_ROOT%\dist"
if exist "%INSTALL_ROOT%\installer" rmdir /S /Q "%INSTALL_ROOT%\installer"
echo Compiled files removed. Vencord settings and themes were preserved.
echo Remaining package documentation is in %INSTALL_ROOT%.
pause
exit /b 0

:keep_files
echo Compiled package files were kept at %INSTALL_ROOT%.
pause
exit /b 0
