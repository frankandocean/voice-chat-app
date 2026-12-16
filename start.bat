@echo off
setlocal
cd /d "%~dp0"

REM Check whether runtime dependencies are importable.
python -c "import flask, flask_socketio, simple_websocket" 2>nul
if errorlevel 1 (
    echo [1/2] Installing Python dependencies...
    python -m pip install -r requirements.txt
    if errorlevel 1 (
        echo Dependency installation failed.
        pause
        exit /b 1
    )
)

echo [2/2] Starting server at http://localhost:3000 ...
python server.py
if errorlevel 1 pause
