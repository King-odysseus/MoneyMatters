@echo off
cd /d "%~dp0"
set "ELECTRON=desktop\node_modules\electron\dist\electron.exe"
if exist "%ELECTRON%" goto run

echo Setting up the desktop window. This happens once and needs the internet.
pushd desktop
call npm install --ignore-scripts
if errorlevel 1 (popd & goto failed)
popd
rem Electron's download step needs Node 22; this borrows it without changing yours.
call npx -y node@22 desktop\node_modules\electron\install.js
if not exist "%ELECTRON%" goto failed

:run
rem Started as a separate process so this console window can close.
start "" "%ELECTRON%" desktop
exit /b 0

:failed
echo The desktop window could not be set up. Check that Node.js is installed.
pause
exit /b 1
