@echo off
title FootPredict - Server
echo.
echo  =============================================
echo    FootPredict - Uruchamianie...
echo    Strona: http://localhost:5000
echo  =============================================
echo.

cd /d "%~dp0"
"C:\Users\Bartek\AppData\Local\Programs\Python\Python312-arm64\python.exe" app.py

pause
