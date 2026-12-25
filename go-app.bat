@echo off
rem Go app khoi may. App hoi truoc khi xoa va mac dinh giu lai du lieu.
chcp 65001 >nul
title Go app mua hang
set "GO=%~dp0"
set "PATH=%PATH%;%ProgramFiles%\nodejs"
rem Dung ngoai thu muc app de xoa duoc no.
cd /d "%TEMP%"
where node >nul 2>nul
if errorlevel 1 goto khong_node
rem Dong duoi phai nam tren mot dong: chay xong thi file nay da bi xoa.
node "%GO%lib\uninstall.js" & pause & exit
:khong_node
echo Khong thay Node.js nen khong go tu dong duoc, chua xoa gi.
echo Tu go: chep thu muc "%GO%data" ra cho khac de giu du lieu, roi xoa thu muc "%GO%".
pause
exit /b 1
