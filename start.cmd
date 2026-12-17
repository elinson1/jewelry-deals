@echo off
rem Starts the system on this computer and opens it in the browser. Closing this window stops it.
cd /d "%~dp0"
node scripts\dev.mjs --open
if errorlevel 1 pause
