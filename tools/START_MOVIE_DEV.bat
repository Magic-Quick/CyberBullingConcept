@echo off
setlocal
chcp 65001 >nul
echo ========================================================
echo   CYBERBULLYING MOVIE - VITE DEV
echo   Port: 5174 - current source from repo\src
echo ========================================================
pushd "%~dp0..\repo"
if errorlevel 1 exit /b 1
call npm.cmd run dev -- --open
set "CYBERBULLYING_DEV_EXIT=%ERRORLEVEL%"
popd
exit /b %CYBERBULLYING_DEV_EXIT%
