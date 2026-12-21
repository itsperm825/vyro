@echo off
title VYRO Dev Launcher
set "RUSTUP_HOME=D:\VyroDev\cache\rustup"
set "CARGO_HOME=D:\VyroDev\cache\cargo"
set "CARGO_TARGET_DIR=D:\VyroDev\cache\target"
set "CARGO_BUILD_JOBS=4"
set "PATH=D:\VyroDev\cache\cargo\bin;D:\VyroDev\tools\ffmpeg\bin;%PATH%"

cd /d "D:\VyroDev\workspace\vyro"
echo Starting VYRO (Create Without Limits.) in dev mode...
npm run tauri dev
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [VYRO ERROR] Process exited with code %ERRORLEVEL%. Check D:\VyroDev\logs\vyro-startup.log
  pause
)
