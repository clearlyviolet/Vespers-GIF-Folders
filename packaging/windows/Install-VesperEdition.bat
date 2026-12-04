@echo off
setlocal EnableExtensions

title Vesper Edition - Install

for %%I in ("%~dp0.") do set "SOURCE_ROOT=%%~fI"
for %%I in ("%LOCALAPPDATA%\VesperEdition") do set "INSTALL_ROOT=%%~fI"

if not exist "%SOURCE_ROOT%\dist\desktop\package.json" (
    echo [ERRO] Nao encontrei o build do Equicord em dist\desktop.
    echo Extraia o ZIP completo e execute este arquivo novamente.
    pause
    exit /b 1
)

if not exist "%SOURCE_ROOT%\installer\EquilotlCli.exe" (
    echo [ERRO] Nao encontrei o Equilotl CLI oficial no pacote.
    pause
    exit /b 1
)

if /I not "%SOURCE_ROOT%"=="%INSTALL_ROOT%" (
    echo.
    echo Copiando Vesper Edition para:
    echo %INSTALL_ROOT%
    echo.
    if not exist "%INSTALL_ROOT%" mkdir "%INSTALL_ROOT%"
    robocopy "%SOURCE_ROOT%" "%INSTALL_ROOT%" /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP
    if errorlevel 8 (
        echo [ERRO] Falha ao copiar os arquivos da Vesper Edition.
        pause
        exit /b 1
    )
)

if not exist "%INSTALL_ROOT%\installer\EquilotlCli.exe" (
    echo [ERRO] O instalador Equilotl nao esta presente no destino.
    pause
    exit /b 1
)

set "EQUICORD_DIRECTORY=%INSTALL_ROOT%\dist\desktop"
set "EQUICORD_DEV_INSTALL=1"

echo.
echo Vesper Edition esta pronta para ser aplicada.
echo O Equilotl oficial sera aberto para voce escolher a instalacao do Discord.
echo.
echo Nao mova nem apague %INSTALL_ROOT% depois da instalacao.
echo.

if defined VESPER_DISCORD_LOCATION (
    echo Using explicit Discord location: %VESPER_DISCORD_LOCATION%
    "%INSTALL_ROOT%\installer\EquilotlCli.exe" -install -location "%VESPER_DISCORD_LOCATION%"
) else (
    "%INSTALL_ROOT%\installer\EquilotlCli.exe" -install
)
if errorlevel 1 (
    echo.
    echo [ERRO] O Equilotl nao concluiu a instalacao.
    echo Consulte as mensagens acima e tente novamente.
    pause
    exit /b 1
)

echo.
echo [OK] O Equilotl concluiu a operacao.
pause
exit /b 0
