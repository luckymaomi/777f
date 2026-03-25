@echo off
chcp 65001 >nul
cd /d "%~dp0\.."

set /p "message=Commit message: "
if "%message%"=="" set "message=update"

git add .
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "%message%"
) else (
  echo.
  echo No staged changes to commit.
)

git push origin master

echo.
pause
