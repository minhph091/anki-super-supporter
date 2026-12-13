@echo off
title AnkiSuperSupporter
echo ============================================
echo   Starting AnkiSuperSupporter (Server + UI)
echo   Web App: http://localhost:5173
echo   API:     http://127.0.0.1:3847
echo ============================================
echo   Waiting for Server & Web UI to be ready...
cd /d "%~dp0"
start /b "" powershell -NoProfile -WindowStyle Hidden -Command "$deadline = (Get-Date).AddSeconds(60); while ((Get-Date) -lt $deadline) { try { $api = Invoke-WebRequest -Uri 'http://127.0.0.1:3847/api/health' -UseBasicParsing -TimeoutSec 2; $web = Invoke-WebRequest -Uri 'http://localhost:5173' -UseBasicParsing -TimeoutSec 2; if ($api.StatusCode -eq 200 -and $web.StatusCode -eq 200) { Start-Process 'http://localhost:5173'; break } } catch {} Start-Sleep -Milliseconds 500 }"
npm run dev
pause
