@echo off
cd /d "%~dp0"
echo Bingo Musical: http://localhost:8000/
echo Deja abierta esta ventana mientras uses el juego.
where python.exe >nul 2>&1
if errorlevel 1 (
  where py.exe >nul 2>&1
  if errorlevel 1 (
    echo Se necesita Python 3 para iniciar la version local.
    pause
    exit /b 1
  )
  py -3 -u -m http.server 8000 --bind 127.0.0.1
) else (
  python -u -m http.server 8000 --bind 127.0.0.1
)
pause
