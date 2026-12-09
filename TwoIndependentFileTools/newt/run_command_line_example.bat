@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Run setup_and_run_media_transfer.bat first.
  pause
  exit /b 1
)

rem EDIT THESE EXAMPLE PATHS BEFORE USE.
set "SOURCES=D:\Phone_Backup;E:\Camera_Backup;F:\Old_Laptop"
set "DESTINATION=G:\Master_Media"

rem First use --dry-run. After checking the report, replace --dry-run with --move.
set "PYTHONUNBUFFERED=1"
".venv\Scripts\python.exe" -u smart_media_transfer.py ^
  --source "%SOURCES%" ^
  --destination "%DESTINATION%" ^
  --dry-run ^
  --heartbeat-minutes 30

pause
