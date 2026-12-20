@echo off
setlocal
cd /d "%~dp0"
if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
node scripts\launch.mjs --cloud
if errorlevel 1 (
  echo Supabase trial unavailable. See README.md.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4174/"
