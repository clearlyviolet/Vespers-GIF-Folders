@echo off
setlocal EnableExtensions
title Vesper's GIF Folders for Kittycord - Install

if not exist "%~dp0desktop.asar" (
    echo [ERROR] desktop.asar was not found. Extract the complete ZIP first.
    pause
    exit /b 1
)

echo.
echo Vesper's GIF Folders for Kittycord - Windows x64
echo Close Discord before continuing. The installer will not terminate it for you.
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-VesperKittycord.ps1"
if errorlevel 1 (
    echo.
    echo [ERROR] Installation failed. Review the message above.
    pause
    exit /b 1
)
echo.
echo [OK] Installed. Start Discord and press Alt+G to open Vesper.
pause
exit /b 0
