@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo Трейлер: http://127.0.0.1:8878/repo/dist-trailer/index.html
echo Режиссёр: http://127.0.0.1:8878/repo/dist-trailer/index.html?director
if not exist "repo\dist-trailer\index.html" (
  echo Сначала выполните: cd repo ^&^& npm run build:trailer
  exit /b 1
)
python tools\chronicles\project_server.py --port 8878 --project repo/src/chronicles/trailer-project.md
