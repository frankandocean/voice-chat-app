@echo off
echo ========================================
echo     多人音频连麦软件启动中...
echo ========================================
echo.

REM 检查依赖是否已安装
python -c "import flask" 2>nul
if errorlevel 1 (
    echo [1/3] 正在安装依赖...
    pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    echo.
)

echo [2/3] 正在设置文件结构...
if not exist "templates" mkdir templates
if not exist "static" mkdir static
if exist "public\index.html" copy /Y "public\index.html" "templates\index.html" >nul
if exist "public\style.css" copy /Y "public\style.css" "static\style.css" >nul
if exist "public\app.js" copy /Y "public\app.js" "static\app.js" >nul

echo [3/3] 启动服务器...
echo.
echo ========================================
echo   服务器已启动！
echo   请在浏览器打开: http://localhost:3000
echo   按 Ctrl+C 停止服务器
echo ========================================
echo.

python server.py
pause
