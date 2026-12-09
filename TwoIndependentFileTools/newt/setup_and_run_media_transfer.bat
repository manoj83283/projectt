@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul 2>&1
title Smart Media Transfer Toolkit - Setup and Run
cd /d "%~dp0"

echo ========================================================================
echo  SMART MEDIA TRANSFER TOOLKIT - AUTOMATIC SETUP AND RUN
echo ========================================================================
echo.

set "PYTHON_CMD="
where py >nul 2>&1 && set "PYTHON_CMD=py -3"
if not defined PYTHON_CMD where python >nul 2>&1 && set "PYTHON_CMD=python"

if not defined PYTHON_CMD (
    echo Python 3 was not found. Attempting an automatic installation...
    where winget >nul 2>&1
    if errorlevel 1 goto :NO_WINGET
    winget install --id Python.Python.3.12 --exact --source winget --accept-package-agreements --accept-source-agreements --silent
    if errorlevel 1 goto :PYTHON_INSTALL_FAILED

    rem Locate the newly installed interpreter without requiring a restart.
    if exist "%LocalAppData%\Programs\Python\Python312\python.exe" set "PYTHON_CMD=%LocalAppData%\Programs\Python\Python312\python.exe"
    if not defined PYTHON_CMD if exist "%ProgramFiles%\Python312\python.exe" set "PYTHON_CMD=%ProgramFiles%\Python312\python.exe"
    if not defined PYTHON_CMD where py >nul 2>&1 && set "PYTHON_CMD=py -3"
    if not defined PYTHON_CMD where python >nul 2>&1 && set "PYTHON_CMD=python"
    if not defined PYTHON_CMD goto :PYTHON_INSTALL_FAILED
)

echo Checking Python...
%PYTHON_CMD% -c "import sys; assert sys.version_info >= (3,10); print('Using Python', sys.version.split()[0])"
if errorlevel 1 goto :PYTHON_VERSION_FAILED

if not exist ".venv\Scripts\python.exe" (
    echo Creating an isolated Python environment...
    %PYTHON_CMD% -m venv .venv
    if errorlevel 1 goto :VENV_FAILED
)

set "VENV_PY=.venv\Scripts\python.exe"
echo Installing or updating required packages...
"%VENV_PY%" -m pip install --disable-pip-version-check --upgrade pip setuptools wheel
if errorlevel 1 goto :PACKAGE_FAILED
"%VENV_PY%" -m pip install --disable-pip-version-check --requirement requirements.txt
if errorlevel 1 goto :PACKAGE_FAILED

echo Installing optional accelerated image hashing and HEIC support...
"%VENV_PY%" -m pip install --disable-pip-version-check --requirement optional_requirements.txt
if errorlevel 1 (
    echo WARNING: Optional packages were not installed. The built-in visual hash fallback will be used.
    echo WARNING: HEIC files will still be moved and exact-hashed, but may not receive visual comparison.
)

echo.
echo Setup completed successfully. Starting the toolkit...
echo Close this window only after the final report appears.
echo Press Ctrl+C once to request a safe stop.
echo.
set "PYTHONUNBUFFERED=1"
"%VENV_PY%" -u smart_media_transfer.py
set "APP_EXIT=%ERRORLEVEL%"

echo.
if "%APP_EXIT%"=="0" (
    echo Toolkit completed successfully.
) else if "%APP_EXIT%"=="4" (
    echo Toolkit completed with one or more item-level errors.
    echo Source items that failed were preserved. Review files.csv and transfer.log, then rerun.
) else if "%APP_EXIT%"=="130" (
    echo Toolkit stopped safely by the user. Run this BAT again to continue remaining source files.
) else (
    echo Toolkit ended with exit code %APP_EXIT%. Review the latest Reports folder and transfer.log.
)
echo.
pause
exit /b %APP_EXIT%

:NO_WINGET
echo ERROR: Python is not installed and Windows Package Manager ^(winget^) is unavailable.
echo Install Python 3.10 or newer from https://www.python.org/downloads/windows/
echo During setup, select "Add python.exe to PATH", then run this BAT again.
goto :FAIL

:PYTHON_INSTALL_FAILED
echo ERROR: Automatic Python installation failed.
echo Install Python 3.10 or newer manually, then run this BAT again.
goto :FAIL

:PYTHON_VERSION_FAILED
echo ERROR: Python 3.10 or newer is required.
goto :FAIL

:VENV_FAILED
echo ERROR: Could not create the isolated .venv environment.
goto :FAIL

:PACKAGE_FAILED
echo ERROR: Required Python packages could not be installed.
echo Check internet/proxy access, then run this BAT again. Existing successful installs are reused.
goto :FAIL

:FAIL
echo.
pause
exit /b 1
