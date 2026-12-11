@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Smart Media Transfer Toolkit v3.0.0

echo ============================================================
echo  SMART MEDIA TRANSFER TOOLKIT v3.0.0
echo ============================================================
echo.

set "PYEXE="
where py >nul 2>nul && set "PYEXE=py -3"
if not defined PYEXE where python >nul 2>nul && set "PYEXE=python"

if not defined PYEXE (
  echo Python 3 was not found.
  where winget >nul 2>nul
  if errorlevel 1 (
    echo Install Python 3.10 or later from https://www.python.org/downloads/
    echo During installation, select "Add Python to PATH".
    pause
    exit /b 1
  )
  echo Installing Python 3 using winget...
  winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
  if errorlevel 1 (
    echo Python installation failed. Install Python manually and run this file again.
    pause
    exit /b 1
  )
  set "PYEXE=py -3"
)

if not exist ".venv\Scripts\python.exe" (
  echo Creating isolated Python environment...
  %PYEXE% -m venv .venv
  if errorlevel 1 goto :fail
)

set "VENV_PY=.venv\Scripts\python.exe"
echo Updating installer tools...
"%VENV_PY%" -m pip install --disable-pip-version-check --upgrade pip setuptools wheel
if errorlevel 1 goto :fail

echo Installing required packages...
"%VENV_PY%" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto :fail

echo Starting graphical application...
"%VENV_PY%" smart_media_transfer.py --gui
if errorlevel 1 goto :fail
exit /b 0

:fail
echo.
echo Setup or execution failed. Review the message above.
pause
exit /b 1
