@echo off
setlocal
cd /d "%~dp0"
title Extract All ZIP Files
where py >nul 2>&1
if not errorlevel 1 (
    py -3 "%~dp0extract_all_zips.py"
) else (
    where python >nul 2>&1
    if errorlevel 1 (
        echo ERROR: Python 3 not found. Install it from python.org.
    ) else (
        python "%~dp0extract_all_zips.py"
    )
)
echo.
pause
