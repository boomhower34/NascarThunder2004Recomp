@echo off
rem Double-click to open the NASCAR Thunder 2004 launcher in a window of its own.
cd /d "%~dp0"
node launcher.mjs %*
if errorlevel 1 pause
