@echo off
cd /d "%~dp0"
echo Server: http://127.0.0.1:3000   (keep this window open)
start "" /b cmd /c "timeout /t 2 >nul & start http://127.0.0.1:3000"
node server.js
pause
