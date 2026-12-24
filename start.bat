@echo off
rem Mo app kem cua so den de xem loi. Dung hang ngay thi mo bang mo-app.bat.
chcp 65001 >nul
cd /d "%~dp0"
title App de nghi mua hang
where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split(String.fromCharCode(46)).map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js tren may qua cu. Can ban 22.13 tro len, tai tai https://nodejs.org
  node -v
  pause
  exit /b 1
)
if not exist "node_modules\exceljs" (
  echo Lan dau chay: dang cai thu vien, can mang Internet...
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Cai thu vien khong thanh cong. Kiem tra mang roi chay lai.
    pause
    exit /b 1
  )
)
rem Noi luu ban sao luu, cong va mang: sua trong file data\cau-hinh.txt
if "%1"=="an" (
  node launch.js hien
  if errorlevel 1 pause
  exit
)
set OPEN_BROWSER=1
node --disable-warning=ExperimentalWarning server.js
if errorlevel 1 pause
