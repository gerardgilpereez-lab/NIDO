@echo off
cd /d "%~dp0"
git remote get-url origin >nul 2>&1
if errorlevel 1 git remote add origin https://github.com/gerardgilpereez-lab/NIDO.git
git branch -M main
git push -u origin main
if errorlevel 1 (echo. & echo ERROR: no se pudo subir. Haz una captura de esta ventana.) else (echo. & echo Copia subida correctamente.)
pause
