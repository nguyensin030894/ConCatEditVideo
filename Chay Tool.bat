@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Chua cai Node.js. Tai tai https://nodejs.org & pause & exit /b 1)
where ffmpeg >nul 2>nul || (echo Chua cai FFmpeg. Chay: winget install Gyan.FFmpeg & pause & exit /b 1)
title Con Cat Edit Video - dong cua so app de tat
node server\index.js --app
if errorlevel 1 pause
