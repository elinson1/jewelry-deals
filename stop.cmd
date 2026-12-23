@echo off
rem Shuts down the system that start.cmd started. Saved deals are not affected.
cd /d "%~dp0"
node scripts\dev.mjs --stop
