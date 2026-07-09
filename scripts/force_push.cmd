@echo off
chcp 65001 >nul
cd /d "%~dp0\.."

set /p "message=Commit message: "
if "%message%"=="" set "message=force update"

git init
git remote get-url origin >nul 2>nul
if errorlevel 1 (
  git remote add origin https://github.com/luckymaomi/777f
) else (
  git remote set-url origin https://github.com/luckymaomi/777f
)

git add .
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "%message%"
) else (
  echo.
  echo No staged changes to commit.
)

git push origin master --force

echo.
pause
