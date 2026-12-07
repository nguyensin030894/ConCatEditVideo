@echo off
cd /d "%~dp0"
call :can node OpenJS.NodeJS.LTS "Node.js" https://nodejs.org
if errorlevel 1 goto :loi
call :can ffmpeg Gyan.FFmpeg "FFmpeg" https://www.gyan.dev/ffmpeg/builds/
if errorlevel 1 goto :loi
title Con Cat Edit Video - dong cua so app de tat
rem exit nam cung dong: ban cap nhat co thay file nay luc dang chay thi cmd khong doc tiep nham cho
node server\index.js --app && exit /b 0
pause
exit /b 1

:loi
pause
exit /b 1

rem %1 = ten lenh, %2 = ma goi winget, %3 = ten hien thi, %4 = trang tai thu cong
:can
where %1 >nul 2>nul && exit /b 0
rem Co the vua cai xong nhung PATH cua cua so nay con cu
call :path_moi
where %1 >nul 2>nul && exit /b 0
echo.
echo May nay chua co %~3.
where winget >nul 2>nul || (echo May khong co winget. Tai %~3 tai %4 roi chay lai file nay. & exit /b 1)
choice /c YN /m "Ban co muon cai %~3 ngay bay gio khong"
if errorlevel 2 (echo Chua cai %~3 nen khong mo duoc phan mem. & exit /b 1)
echo Dang cai %~3, vui long doi. Neu Windows hoi quyen thi bam Yes...
winget install -e --id %2 --accept-source-agreements --accept-package-agreements
call :path_moi
where %1 >nul 2>nul && (echo Da cai xong %~3. & exit /b 0)
echo Chua cai duoc %~3. Thu dong cua so nay roi chay lai, hoac tai tai %4
exit /b 1

:path_moi
if not defined PATH_GOC set "PATH_GOC=%PATH%"
for /f "delims=" %%p in ('powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"') do set "PATH=%PATH_GOC%;%%p"
set "PATH=%PATH%;%LOCALAPPDATA%\Microsoft\WinGet\Links;%ProgramFiles%\nodejs"
exit /b 0
