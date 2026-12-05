@echo off
setlocal EnableExtensions
title Vesper's GIF Folders for Kittycord - Uninstall

echo.
echo Vesper's GIF Folders for Kittycord - Uninstall
echo Close Discord before continuing.
echo Your Kittycord settings and saved GIF library will not be deleted.
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Uninstall-VesperKittycord.ps1"
if errorlevel 1 (
    echo.
    echo [ERROR] Uninstallation failed. Review the message above.
    pause
    exit /b 1
)
echo.
choice /C YN /N /M "Remove the shared compiled Vesper payload too? [Y/N] "
if errorlevel 2 goto :keep
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Remove-VesperKittycordPayload.ps1"
if errorlevel 1 (
    echo.
    echo [INFO] The shared payload was kept because another patched Discord client may still use it.
    pause
    exit /b 0
)
echo Kittycord user data and the Vesper media library were preserved.
goto :done

:keep
echo Shared client payload kept. It may be reused if you reinstall.

:done
pause
exit /b 0
