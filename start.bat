@echo off
chcp 65001 >nul
cd /d "%~dp0"
title tracking-service

if not exist node_modules (
  echo Устанавливаю зависимости...
  call npm install
)

start "" http://localhost:8080
echo Сервис запускается: http://localhost:8080
echo Не закрывайте это окно, пока пользуетесь сервисом.
echo.
node src\server.js

echo.
echo Сервис остановлен. Нажмите любую клавишу, чтобы закрыть окно.
pause >nul
