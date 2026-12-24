@echo off
chcp 65001 >nul
echo 正在啟動 LineChat 三人小天地伺服器...
node "%~dp0server.js"
pause
