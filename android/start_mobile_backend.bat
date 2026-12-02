@echo off
title AI Video Agent - Mobile Backend & Tunnel
echo ===================================================
echo   AI Video Agent - Mobile Backend Launcher
echo ===================================================
echo.
echo [1/2] Starting Express backend on port 8085...
start "AI Video Agent Server" cmd /k "cd /d E:\Antigravity\antigravity\video_agent && node server.js"

echo.
echo Your PC's local IP addresses (for same Wi-Fi):
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do echo   http:%%a:8085
echo.
echo [2/2] Starting public HTTPS tunnel (localtunnel)...
echo Copy the https://*.loca.lt URL below into the Android app's "Change Server" dialog.
echo (If you prefer ngrok, press Ctrl+C and run: ngrok http 8085)
echo.
npx -y localtunnel --port 8085
pause
