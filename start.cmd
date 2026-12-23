@echo off
rem Starts the system on this computer in the background and opens it in the browser. stop.cmd, or the button in the settings, shuts it down.
rem The first time, it installs what the system needs. That takes a few minutes and needs internet.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org and then run this file again.
  pause
  exit /b 1
)
if not exist node_modules\wrangler\bin\wrangler.js (
  echo First run: installing. This takes a few minutes. Do not close this window.
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo The installation failed. Check the internet connection and run this file again.
    pause
    exit /b 1
  )
)
node scripts\dev.mjs --start
if errorlevel 1 pause
