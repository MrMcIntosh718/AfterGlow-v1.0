@echo off
setlocal
title AfterGlow Developer Dashboard
set "APP_DIR=%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  start "" pyw "%APP_DIR%AfterGlow_Developer_Dashboard.py"
) else (
  where pythonw >nul 2>nul
  if %errorlevel%==0 (
    start "" pythonw "%APP_DIR%AfterGlow_Developer_Dashboard.py"
  ) else (
    echo Python 3 was not found. Install Python with Tkinter.
    pause
  )
)
endlocal
