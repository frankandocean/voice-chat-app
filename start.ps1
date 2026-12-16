# Start the voice chat demo with Python dependencies checked.
Set-Location $PSScriptRoot

python -c "import flask, flask_socketio, simple_websocket" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[1/2] Installing Python dependencies..." -ForegroundColor Yellow
    python -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Dependency installation failed." -ForegroundColor Red
        exit 1
    }
}

Write-Host "[2/2] Starting server at http://localhost:3000 ..." -ForegroundColor Green
python server.py
