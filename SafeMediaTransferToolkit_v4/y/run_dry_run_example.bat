@echo off
REM Edit these three paths. Add more --source entries when needed.
set "SOURCE1=D:\Photos"
set "SOURCE2=E:\Old Backup"
set "DESTINATION=F:\Media Library"

.venv\Scripts\python.exe smart_media_transfer.py ^
  --source "%SOURCE1%" ^
  --source "%SOURCE2%" ^
  --destination "%DESTINATION%" ^
  --mode dry-run
pause
