@echo off
setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found in PATH. Please open README.md for instructions.
  pause
  exit /b 1
)
node "%~dp0server.mjs" --open
if errorlevel 1 pause
