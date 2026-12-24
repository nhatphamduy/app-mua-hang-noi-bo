@echo off
rem Mo app khong de lai cua so den. Can xem loi thi dung start.bat.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto hien
if not exist "node_modules\exceljs" goto hien
node launch.js
if errorlevel 1 goto hien
exit
:hien
start "App de nghi mua hang" cmd /c start.bat an
exit
