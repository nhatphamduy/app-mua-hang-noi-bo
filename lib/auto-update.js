// Tự lấy bản mới lúc mở app, khi app chưa chạy. Mạng chậm, mất mạng hay gặp lỗi thì mở luôn bản đang có.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { autoOn, createUpdater } from './update.js';

// Chờ GitHub tối đa 8 giây, để mất mạng không làm mở app lâu.
const FETCH_MS = 8000;
// Cài thư viện cộng với chờ app khởi động lâu nhất cũng không quá mức này.
const LOCK_MS = 9 * 60_000;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Chép dữ liệu ra một bản sao lưu. Chưa có dữ liệu thì thôi. */
async function backUp({ dataDir, backupDir }) {
  const file = path.join(dataDir, 'app.db');
  if (!existsSync(file)) return;
  const [{ DatabaseSync }, { createBackup }] = await Promise.all([import('node:sqlite'), import('./backup.js')]);
  const db = new DatabaseSync(file);
  // App vừa tắt có thể còn đang đóng file dữ liệu.
  db.exec('PRAGMA busy_timeout = 5000');
  try { createBackup({ db, dataDir, imageDir: path.join(dataDir, 'images'), dir: backupDir }).beforeUpgrade(); } finally { db.close(); }
}

/**
 * Bấm mở app hai lần liền nhau thì lần sau chờ lần trước mở xong, để không cài chồng lên nhau và không tưởng nhầm bản mới bị hỏng.
 * File khóa ghi số tiến trình: tiến trình đó không còn thì khóa bỏ.
 */
export async function oneAtATime(dataDir, work) {
  const lock = path.join(dataDir, '.dang-mo');
  const held = () => {
    const x = statSync(lock, { throwIfNoEntry: false });
    if (!x) return false;
    let pid;
    // Lần mở kia vừa xong và bỏ khóa.
    try { pid = Number(readFileSync(lock, 'utf8')); } catch { return false; }
    // Khóa vừa tạo chưa kịp ghi số.
    if (!pid) return Date.now() - x.mtimeMs < 5000;
    try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') return false; }
    return Date.now() - x.mtimeMs < LOCK_MS;
  };
  let mine = false;
  try {
    mkdirSync(dataDir, { recursive: true });
    while (!mine) {
      try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); mine = true; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        if (held()) await wait(200); else rmSync(lock, { force: true });
      }
    }
  } catch (e) { if (e.code !== 'ENOENT') console.error('Không tạo được khóa mở app:', e.message); }
  try { return await work(); } finally { if (mine) rmSync(lock, { force: true }); }
}

/** Trả về true nếu vừa cài bản mới. */
export async function autoUpdate({ root, dataDir, backupDir, env = process.env, log = console.log }) {
  if (!autoOn(env)) return false;
  try {
    const updater = createUpdater({ root, dataDir, fetchMs: FETCH_MS });
    if (!updater.status().supported) return false;
    if (!await updater.wanted()) return false;
    log('Đang cài bản app mới...');
    await backUp({ dataDir, backupDir });
    return await updater.apply();
  } catch (e) {
    console.error('Tự cập nhật:', e.message);
    return false;
  }
}
