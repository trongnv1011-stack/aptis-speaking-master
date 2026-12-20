@echo off
title APTIS Speaking B2 Master
cd /d "%~dp0"
echo Dang khoi dong APTIS Speaking B2 Master tai http://localhost:5502/index.html ...
start "" "http://localhost:5502/index.html"
python -m http.server 5502 --bind 127.0.0.1
pause
