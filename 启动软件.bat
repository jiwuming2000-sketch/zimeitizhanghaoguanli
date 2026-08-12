@echo off
setlocal EnableExtensions
cd /d "%~dp0"
if errorlevel 1 goto path_error

if exist "node_modules\electron\dist\electron.exe" goto launch

where npm.cmd >nul 2>nul
if errorlevel 1 goto npm_missing

echo Installing required files. Please wait...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 goto install_error
if not exist "node_modules\electron\dist\electron.exe" goto install_error

:launch
echo Starting Media Account Manager...
"node_modules\electron\dist\electron.exe" . %*
set "app_exit_code=%errorlevel%"
if not "%app_exit_code%"=="0" goto launch_error
exit /b 0

:path_error
echo ERROR: Cannot open the software folder.
goto failed

:npm_missing
echo ERROR: Node.js and npm are required for the first run.
echo Install Node.js 20 or later from https://nodejs.org/
goto failed

:install_error
echo ERROR: Dependency installation failed. Check the network and try again.
goto failed

:launch_error
echo ERROR: The software exited with code %app_exit_code%.

:failed
echo Keep this window open and send the error text when asking for help.
pause
exit /b 1
