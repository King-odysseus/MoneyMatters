@echo off
rem Installed copy only: the figures live in the user's app data folder.
set "MONEYMATTERS_DATA_DIR=%APPDATA%\MoneyMatters\data"
set "PYTHONDONTWRITEBYTECODE=1"
"%~dp0python\python.exe" "%~dp0server\start.py" reset-password
pause
