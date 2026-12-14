@echo off
setlocal
cd /d "%~dp0"
set PORT=8080

where python >nul 2>nul
if %errorlevel%==0 goto usePython

where node >nul 2>nul
if %errorlevel%==0 goto useNode

echo [ERROR] Python or Node.js is required to run this panel.
echo Install one of them, then run start.bat again.
pause
exit /b 1

:usePython
echo Starting local server at http://localhost:%PORT%
start "" cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%"
python -m http.server %PORT%
goto :eof

:useNode
echo Starting local server at http://localhost:%PORT%
start "" cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%"
node serve.js %PORT%
goto :eof
