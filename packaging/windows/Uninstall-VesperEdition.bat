@echo off
setlocal EnableExtensions

title Vesper Edition - Uninstall

set "INSTALL_ROOT=%LOCALAPPDATA%\VesperEdition"

if not exist "%INSTALL_ROOT%\installer\EquilotlCli.exe" (
    echo [ERRO] Nao encontrei o pacote instalado em:
    echo %INSTALL_ROOT%
    echo.
    echo Se voce instalou em outro local, abra essa pasta e execute o script novamente.
    pause
    exit /b 1
)

set "EQUICORD_DIRECTORY=%INSTALL_ROOT%\dist\desktop"
set "EQUICORD_DEV_INSTALL=1"

echo.
echo O Equilotl oficial sera aberto para restaurar a instalacao original do Discord.
echo.

if defined VESPER_DISCORD_LOCATION (
    echo Using explicit Discord location: %VESPER_DISCORD_LOCATION%
    "%INSTALL_ROOT%\installer\EquilotlCli.exe" -uninstall -location "%VESPER_DISCORD_LOCATION%"
) else (
    "%INSTALL_ROOT%\installer\EquilotlCli.exe" -uninstall
)
if errorlevel 1 (
    echo.
    echo [ERRO] O Equilotl nao concluiu a desinstalacao.
    echo Os arquivos locais foram mantidos.
    pause
    exit /b 1
)

echo.
echo [OK] A modificacao foi removida do Discord.
echo Os dados e pastas do plugin no armazenamento local do Discord nao sao apagados por este script.
echo.
choice /C SN /N /M "Deseja remover tambem os arquivos da Vesper Edition? [S/N] "
if errorlevel 2 goto :keep_files

rmdir /S /Q "%INSTALL_ROOT%"
echo Arquivos locais removidos.
pause
exit /b 0

:keep_files
echo Os arquivos locais foram mantidos em %INSTALL_ROOT%.
pause
exit /b 0
