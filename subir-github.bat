@echo off
cd /d "%~dp0"
if not exist ".git\config" (echo No hay git aqui & pause & exit /b 1)
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  set /p URL=Pega la URL del repositorio privado de GitHub: 
  git remote add origin %URL%
)
git branch -M main
git push -u origin main
echo.
echo Copia subida. Puedes cerrar esta ventana.
pause
