@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ===============================================================
echo   CYBERBULLING LIVE GAME // ЛОКАЛЬНЫЙ ЗАПУСК (ПОРТ 8890)
echo ===============================================================
echo   Сайт:      http://127.0.0.1:8890/index.html
echo   Ведущий:   http://127.0.0.1:8890/interactive_game/host.html
echo   Участник:  http://127.0.0.1:8890/interactive_game/play.html
echo ===============================================================
start "" "http://127.0.0.1:8890/index.html"
node interactive_game/server.mjs
pause
