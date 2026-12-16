# 多人音频连麦软件启动脚本

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "    多人音频连麦软件启动中..." -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# 检查依赖是否已安装
try {
    python -c "import flask" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[1/3] 正在安装依赖..." -ForegroundColor Yellow
        pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
        Write-Host ""
    }
} catch {
    Write-Host "[1/3] 正在安装依赖..." -ForegroundColor Yellow
    pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    Write-Host ""
}

Write-Host "[2/3] 正在设置文件结构..." -ForegroundColor Yellow
if (!(Test-Path "templates")) { New-Item -ItemType Directory -Path "templates" | Out-Null }
if (!(Test-Path "static")) { New-Item -ItemType Directory -Path "static" | Out-Null }
if (Test-Path "public\index.html") { Copy-Item "public\index.html" "templates\index.html" -Force }
if (Test-Path "public\style.css") { Copy-Item "public\style.css" "static\style.css" -Force }
if (Test-Path "public\app.js") { Copy-Item "public\app.js" "static\app.js" -Force }

Write-Host "[3/3] 启动服务器..." -ForegroundColor Yellow
Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  服务器已启动！" -ForegroundColor Green
Write-Host "  请在浏览器打开: http://localhost:3000" -ForegroundColor Green
Write-Host "  按 Ctrl+C 停止服务器" -ForegroundColor Gray
Write-Host "========================================" -ForegroundColor Green
Write-Host ""

python server.py
