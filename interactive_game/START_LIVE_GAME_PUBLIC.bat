@echo off
chcp 65001 >nul
python "%~dp0launch_public.py" %*
pause
