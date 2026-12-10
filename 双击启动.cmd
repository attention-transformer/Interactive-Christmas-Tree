@echo off
setlocal
set "NODE=%LOCALAPPDATA%\Programs\InteractiveChristmasTree\node\node.exe"
if exist "%NODE%" goto launch
set "NODE=%~dp0node.exe"
if exist "%NODE%" goto launch
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%NODE%" goto launch
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js LTS or put the official node.exe next to this launcher.
  echo See README.md for details.
  pause
  exit /b 1
)
set "NODE=node.exe"
:launch
set "OPEN=--open"
if /i "%~1"=="--no-open" set "OPEN="
"%NODE%" "%~dp0server.mjs" %OPEN%
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" if defined OPEN pause
exit /b %RC%
