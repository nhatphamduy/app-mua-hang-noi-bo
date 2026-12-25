// Tự lấy bản mới lúc mở app, khi app chưa chạy. Mạng chậm, mất mạng hay gặp lỗi thì mở luôn bản đang có.
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoOn, createUpdater } from './update.js';

// Chờ GitHub tối đa 8 giây, để mất mạng không làm mở app lâu.
const FETCH_MS = 8000;
// Quá lâu thì coi như lần cập nhật trước đã bị ngắt giữa chừng.
const LOCK_MS = 6 * 60_000;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Chép dữ liệu ra một bản sao lưu. Chưa có dữ liệu thì thôi. */
async function backUp({ dataDir, backupDir }) {
  const file = path.join(dataDir, 'app.db');
  if (!existsSync(file)) return;
  const [{ DatabaseSync }, { createBackup }] = await Promise.all([import('node:sqlite'), import('./backup.js')]);
  const db = new DatabaseSync(file);
  try { createBackup({ db, dataDir, imageDir: path.join(dataDir, 'images'), dir: backupDir }).beforeUpgrade(); } finally { db.close(); }
}

/** Trả về true nếu vừa cài bản mới. Bấm mở app hai lần liền nhau thì lần sau chờ lần trước cài xong. */
export async function autoUpdate({ root, dataDir, backupDir, env = process.env, log = console.log }) {
  if (!autoOn(env)) return false;
  const lock = path.join(dataDir, '.dang-cap-nhat');
  try {
    mkdirSync(dataDir, { recursive: true });
    const updater = createUpdater({ root, dataDir, fetchMs: FETCH_MS });
    if (!updater.status().supported) return false;
    const age = () => { const x = statSync(lock, { throwIfNoEntry: false }); return x ? Date.now() - x.mtimeMs : Infinity; };
    if (age() >= LOCK_MS) rmSync(lock, { recursive: true, force: true });
    try { mkdirSync(lock); } catch {
      while (age() < LOCK_MS) await wait(300);
      return false;
    }
    try {
      if (!await updater.wanted()) return false;
      log('Đang cài bản app mới...');
      await backUp({ dataDir, backupDir });
      return await updater.apply();
    } finally { rmSync(lock, { recursive: true, force: true }); }
  } catch (e) {
    console.error('Tự cập nhật:', e.message);
    return false;
  }
}
