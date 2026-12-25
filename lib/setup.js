// Tạo bộ cài cho máy khác: bản app đang chạy (kèm .git để nút Cập nhật dùng được), thư viện, và link kết nối danh sách chung.
// Không chép data/, nên không có dự án, phiếu, tài khoản hay khóa AI.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// File cài một chạm: cài Node.js và Git nếu thiếu, tải bản mới nhất, nối danh sách chung, tạo lối tắt rồi mở app.
// Dùng goto thay cho khối ngoặc để đường dẫn có dấu ngoặc không làm hỏng lệnh.
const INSTALLER = `@echo off
rem Cai app mua hang. Bam dup file nay. File co khoa sua danh sach chung: chi gui trong cong ty.
title Cai app mua hang
set "REPO=__REPO__"
set "LINK=__LINK__"
if not defined APP_DIR set "APP_DIR=%LOCALAPPDATA%\\app-mua-hang"
set "PATH=%PATH%;%ProgramFiles%\\nodejs;%ProgramFiles%\\Git\\cmd;%LOCALAPPDATA%\\Programs\\Git\\cmd"

set "CHECK=const [a,b]=process.versions.node.split(String.fromCharCode(46)).map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
node -e "%CHECK%" >nul 2>nul
if not errorlevel 1 goto co_node
echo [1/4] Dang cai Node.js. Neu Windows hoi cho phep thi bam Yes.
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
node -e "%CHECK%" >nul 2>nul
if errorlevel 1 goto loi_node
:co_node

where git >nul 2>nul
if not errorlevel 1 goto co_git
echo [2/4] Dang cai Git. Neu Windows hoi cho phep thi bam Yes.
winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements
where git >nul 2>nul
if errorlevel 1 goto loi_git
:co_git

if exist "%APP_DIR%\\.git" goto cap_nhat
echo [3/4] Dang tai app...
git clone --quiet "%REPO%" "%APP_DIR%"
if errorlevel 1 goto loi_tai
cd /d "%APP_DIR%"
goto co_app
:cap_nhat
echo [3/4] May da co app: lay ban moi, du lieu giu nguyen...
cd /d "%APP_DIR%"
git pull --quiet --ff-only
if errorlevel 1 echo Chua lay duoc ban moi, dung tiep ban dang co.
findstr /c:"tat: async" "lib\\uninstall.js" >nul 2>nul
if errorlevel 1 goto co_app
node lib\\uninstall.js tat
if errorlevel 1 goto loi
:co_app
if exist "node_modules\\exceljs" goto co_thu_vien
echo [4/4] Dang cai thu vien...
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto loi_tai
:co_thu_vien
powershell -NoProfile -Command "Set-Content -LiteralPath 'ket-noi.txt' -Value $env:LINK -Encoding Ascii"
if errorlevel 1 goto loi_tai
if exist "lib\\uninstall.js" node lib\\uninstall.js nhan-lai

if defined KHONG_MO goto xong
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'App mua hang.lnk')); $s.TargetPath=Join-Path $env:APP_DIR 'mo-app.bat'; $s.WorkingDirectory=$env:APP_DIR; $s.WindowStyle=7; $s.Save()"
start "" /d "%APP_DIR%" cmd /c mo-app.bat
:xong
echo.
echo Xong. Lan sau bam bieu tuong "App mua hang" tren man hinh.
echo Lan dau can mang khoang 7 phut de nhan danh sach thiet bi, sau do bam F5.
echo Muon go app: bam dup file go-app.bat trong thu muc "%APP_DIR%".
if not defined KHONG_MO pause
exit /b 0

:loi_node
echo Chua cai duoc Node.js. Tai ban LTS tai https://nodejs.org, cai xong bam lai file nay.
goto loi
:loi_git
echo Chua cai duoc Git. Tai tai https://git-scm.com/downloads, cai xong bam lai file nay.
goto loi
:loi_tai
echo Tai app khong thanh cong. Kiem tra mang roi bam lai file nay.
:loi
if not defined KHONG_MO pause
exit /b 1
`;

export function makeInstaller(repo, link) {
  const esc = (x) => x.replaceAll('%', '%%');
  return INSTALLER.replace('__REPO__', () => esc(repo)).replace('__LINK__', () => esc(link)).replaceAll('\n', '\r\n');
}

/** File cài cho Mac và Linux: lấy cai-dat.sh của app, điền kho tải và link kết nối. Giá trị nằm trong nháy đơn của sh. */
export function makeShellInstaller(script, repo, link) {
  const set = (text, key, value) => {
    const line = new RegExp(`^${key}='[^']*'$`, 'm');
    if (!line.test(text)) throw new Error(`cai-dat.sh thiếu dòng ${key}.`);
    return text.replace(line, () => `${key}='${value.replaceAll("'", "'\\''")}'`);
  };
  return set(set(script.replaceAll('\r\n', '\n'), 'REPO', repo), 'LINK', link);
}

/** Địa chỉ tải app của máy này. Bỏ tên và khóa đăng nhập nếu có trong địa chỉ, kẻo đi theo file cài. */
function repoOf(root) {
  const repo = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, stdio: 'pipe', windowsHide: true }).toString().trim();
  const url = URL.parse(repo);
  if (!url || !['http:', 'https:'].includes(url.protocol)) return repo;
  url.username = '';
  url.password = '';
  return url.href;
}

/** File cài cho một hệ điều hành, để tải từ trang Cài đặt: { name, text }. */
export function installerFor(os, { root, link }) {
  if (!link) throw new Error('Máy này chưa nối danh sách chung bằng link.');
  let repo;
  try { repo = repoOf(root); } catch { throw new Error('Bản app này không cài bằng Git nên chưa tạo được file cài. Hãy cài lại app bằng file cài rồi thử lại.'); }
  return os === 'windows' ? { name: 'cai-dat.bat', text: makeInstaller(repo, link) }
    : { name: 'cai-dat-mac-linux.sh', text: makeShellInstaller(readFileSync(path.join(root, 'cai-dat.sh'), 'utf8'), repo, link) };
}

export function makeSetup({ root, link, zip = true }) {
  if (!link) throw new Error('Máy này chưa nối danh sách chung bằng link. Hãy nối trong Cài đặt > Danh sách chung trước.');
  const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'pipe', windowsHide: true }).toString().trim();
  const out = path.join(root, 'bo-cai');
  const app = path.join(out, 'app-mua-hang');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  run('git', ['clone', '--quiet', '--no-hardlinks', root, app], root);
  const repo = repoOf(root);
  run('git', ['remote', 'set-url', 'origin', repo], app);
  writeFileSync(path.join(out, 'cai-dat.bat'), makeInstaller(repo, link));
  const shell = path.join(root, 'cai-dat.sh');
  if (existsSync(shell)) writeFileSync(path.join(out, 'cai-dat-mac-linux.sh'), makeShellInstaller(readFileSync(shell, 'utf8'), repo, link), { mode: 0o700 });
  cpSync(path.join(root, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
  writeFileSync(path.join(app, 'ket-noi.txt'), `${link}\n`);
  if (!zip) return app;
  const file = path.join(out, 'app-mua-hang.zip');
  // tar của Windows 10 trở lên và của Mac ghi được zip, giữ cả thư mục ẩn .git. Linux thường chỉ có lệnh zip.
  const ways = process.platform === 'win32' ? [[path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', file, 'app-mua-hang']]]
    : [['bsdtar', ['-a', '-cf', file, 'app-mua-hang']], ['zip', ['-qry', file, 'app-mua-hang']]];
  let done = false;
  let last;
  for (const [cmd, args] of ways) if (!done) try { run(cmd, args, out); done = true; } catch (e) { last = e; }
  if (!done) throw new Error(last.code === 'ENOENT' ? `Đã tạo các file cài trong ${out}. Riêng file zip thì máy này thiếu lệnh zip; hãy cài gói zip rồi chạy lại nếu cần.` : last.message);
  rmSync(app, { recursive: true, force: true });
  return file;
}
