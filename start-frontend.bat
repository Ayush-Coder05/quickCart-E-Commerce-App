@echo off
setlocal
rem Metro forces color in its workers. Clear the conflicting setting for this launch.
set "NO_COLOR="
title QuickCart - Expo Frontend App
cd /d "%~dp0frontend"
echo ==================================================
echo   Starting QuickCart Expo App
echo   Connected to: http://localhost:5000 (FastAPI)
echo ==================================================
call npx expo start %*
pause
