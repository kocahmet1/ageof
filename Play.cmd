@echo off
setlocal
title Game server - localhost:5173
cd /d "%~dp0" || exit /b 1
set "GAME_URL=http://localhost:5173/"

rem Reuse the same address so Chrome can find the saved game.
node -e "fetch(process.env.GAME_URL,{signal:AbortSignal.timeout(2000),redirect:'error'}).then(r=>r.text()).then(html=>process.exit(html.includes('Age of Empires II')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
    start "" "%GAME_URL%"
    exit /b 0
)

echo Keep this window open while playing. Close it to stop the server.
echo Game address is %GAME_URL%
node "node_modules\vite\bin\vite.js" preview --configLoader native --port 5173 --strictPort --open
if errorlevel 1 (
    echo The game server could not start. See the message above.
    pause
    exit /b 1
)
