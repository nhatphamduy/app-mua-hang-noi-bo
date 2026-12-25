// Mở app không để lại cửa sổ. mo-app.bat (Windows) và mo-app.sh (Mac, Linux) gọi file này; không dùng thư viện nào, nên chạy được cả khi chưa cài xong.
//   node launch.js        khởi động phần chạy ẩn rồi thoát ngay, để cửa sổ của mo-app.bat đóng liền
//   node launch.js an     phần chạy ẩn: mở app, chờ sẵn sàng; hỏng thì mở start.bat ra cho người dùng thấy lỗi
//   node launch.js hien   như trên nhưng in lỗi ngay tại cửa sổ đang mở (start.bat và mo-app.sh gọi)
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyConfig } from './lib/config.js';
import { autoUpdate, oneAtATime } from './lib/auto-update.js';
import { createUpdater } from './lib/update.js';
import { askUpdate, busyText, openBrowser, siteOf, whoIs } from './lib/running.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Lần đầu sau khi cập nhật, app chép và nâng cấp dữ liệu trước khi mở cổng nên chờ lâu hơn bình thường.
const WAIT_MS = 120_000;
const [, , mode] = process.argv;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Chạy app ở nền và chờ sẵn sàng. Trả về '' khi trang đã mở, { crash } là chữ lỗi khi app tắt ngay, hoặc câu báo quá lâu. */
async function start(dataDir, site) {
  // Lỗi lúc khởi động (thiếu file, thư viện hỏng) xảy ra trước khi app kịp ghi app.log, nên hứng riêng, mỗi lần mở ghi lại từ đầu.
  const file = path.join(dataDir, 'khoi-dong.log');
  const out = openSync(file, 'w');
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: ROOT, detached: true, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, APP_LOG: '1' } });
  closeSync(out);
  let ended = false;
  child.on('exit', () => { ended = true; }).on('error', () => { ended = true; });
  child.unref();
  for (const until = Date.now() + WAIT_MS; Date.now() < until; await wait(200)) {
    const last = ended;
    if (await whoIs(site) === 'app') { openBrowser(site); return ''; }
    // Hỏi lại một lần sau khi thấy tiến trình đã tắt: có thể một bản khác vừa mở trước và đang chạy tốt.
    if (last) return { crash: readFileSync(file, 'utf8').trim().slice(-3000) };
  }
  return `App khởi động quá lâu. Hãy chờ một phút rồi mở ${site}, nếu không được thì xem data/app.log.`;
}

/** Trả về câu báo lỗi, trống là app đã chạy và trang đã mở. */
async function open(dataDir) {
  const site = siteOf();
  const now = await whoIs(site);
  // App đang chạy ẩn từ trước: nhờ chính nó cập nhật nếu không có ai đang mở trang. Nó tự khởi động lại và mở trang.
  if (now === 'app') { if (!await askUpdate(site)) openBrowser(site); return ''; }
  if (now === 'other') return busyText(site);
  mkdirSync(dataDir, { recursive: true });
  await autoUpdate({ root: ROOT, dataDir, backupDir: process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : undefined });
  let result = await start(dataDir, site);
  const updater = createUpdater({ root: ROOT, dataDir });
  if (result.crash !== undefined && updater.pending()) {
    // Thử lại một lần để chắc là bản vừa cài bị lỗi, rồi mới quay về bản trước.
    await wait(1000);
    result = await start(dataDir, site);
    if (result.crash !== undefined && await updater.back().catch((e) => { console.error('Quay về bản cũ:', e.message); return false; })) {
      console.log(`Bản mới không khởi động được, app mở lại bản cũ.\n${result.crash}`);
      result = await start(dataDir, site);
    }
  }
  return result.crash === undefined ? result : `App không khởi động được.\n${result.crash}\nXem thêm data/app.log.`;
}

if (!mode) {
  spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'launch.js', 'an'], { cwd: ROOT, detached: true, windowsHide: true, stdio: 'ignore' }).unref();
} else {
  const dataDir = applyConfig(ROOT);
  const problem = await oneAtATime(dataDir, () => open(dataDir)).catch((e) => String(e.stack || e));
  if (problem && mode === 'an' && process.platform === 'win32') {
    // Tiến trình ẩn không có cửa sổ để báo, nên mở start.bat: file đó kiểm tra lại từ đầu, cài phần thiếu và dừng ở chỗ lỗi.
    spawn('cmd.exe', ['/c', 'start', 'App de nghi mua hang', 'cmd', '/c', 'start.bat', 'an'], { cwd: ROOT, detached: true, windowsHide: true, stdio: 'ignore' }).unref();
  } else if (problem) { console.error(`\n${problem}`); process.exitCode = 1; }
}
