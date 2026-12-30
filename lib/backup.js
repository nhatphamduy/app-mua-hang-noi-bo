import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from './db.js';

// Số bản giữ lại. Bản hằng ngày: mỗi ngày một file; bản an toàn: chép ngay trước mỗi lần khôi phục.
const KEEP_DAILY = 30;
const KEEP_SAFETY = 10;
const DAILY = /^app-(\d{4}-\d{2}-\d{2})\.db$/;
const SAFETY = /^app-(\d{4}-\d{2}-\d{2}-\d{9})-truoc-(khoi-phuc|nang-cap|sap-xep|noi-chung)\.db$/;
/** Bảng không quay lại theo bản sao lưu: tài khoản, phiên đăng nhập, nhật ký AI, và ảnh phiếu gửi qua Zalo đang chờ nhập luôn giữ như hiện tại. */
const KEEP_TABLES = new Set(['users', 'sessions', 'ai_log', 'zalo_slips']);
/** Sổ ghi theo phiếu: bản sao lưu cũ chưa có thì để trống, không giữ sổ của các phiếu sắp bị thay. */
const PER_REQUEST = new Set(['receipts', 'orders', 'stock_in', 'stock_lots', 'stock_out', 'stock_out_lines', 'stock_picks', 'stock_in_edits', 'project_trash']);
/** Khóa AI, khóa các Zalo Bot cùng tài khoản đã ghép, và link kết nối danh sách chung (có khóa) không nằm trong bản sao lưu, vì bản này có thể được chép sang ổ chung. */
const PRIVATE_META = ['aiKey', 'zalo', 'zaloKho', 'syncKey', 'syncLink'];
/** Công tắc cho AI đọc dữ liệu giữ như hiện tại: khôi phục bản cũ không được tự bật lại. */
const KEEP_META = [...PRIVATE_META, 'aiData', 'syncFolder', 'syncDefaultUsed', 'syncOff', 'syncAuto', 'syncMachine', 'deletePassword'];

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const quote = (name) => `"${name.replaceAll('"', '""')}"`;

/** db: kết nối đang dùng; dir: nơi chứa bản sao lưu; imageDir: ảnh, được chép kèm khi dir nằm ngoài thư mục dữ liệu. */
export function createBackup({ db, tx, dataDir, imageDir, dir = path.join(dataDir, 'backups'), clock = () => new Date(), onRestore = () => {} }) {
  const outside = path.relative(dataDir, dir).startsWith('..') || path.isAbsolute(path.relative(dataDir, dir));
  const changes = () => db.prepare('SELECT total_changes() AS n').get().n;
  let done = { day: '', changes: -1 };
  let error = '';

  function write(name, keepFile = '') {
    mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${name}.tmp`);
    rmSync(tmp, { force: true });
    db.prepare('VACUUM INTO ?').run(tmp);
    const copy = new DatabaseSync(tmp);
    try {
      copy.exec('PRAGMA secure_delete = ON');
      for (const key of PRIVATE_META) copy.prepare('DELETE FROM meta WHERE key=?').run(key);
      if (copy.prepare("SELECT 1 FROM sqlite_master WHERE name='sessions'").get()) copy.exec('DELETE FROM sessions');
      if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('Bản sao lưu vừa tạo bị hỏng.');
    } finally { copy.close(); }
    renameSync(tmp, path.join(dir, name));
    if (outside) {
      const to = path.join(dir, 'images');
      mkdirSync(to, { recursive: true });
      const have = new Set(readdirSync(to));
      for (const f of readdirSync(imageDir)) if (!have.has(f) && !f.endsWith('.tmp')) copyFileSync(path.join(imageDir, f), path.join(to, f));
    }
    prune(keepFile);
  }
  function prune(keepFile) {
    const files = readdirSync(dir).sort().reverse();
    for (const [re, keep] of [[DAILY, KEEP_DAILY], [SAFETY, KEEP_SAFETY]]) for (const f of files.filter((x) => re.test(x)).slice(keep)) if (f !== keepFile) rmSync(path.join(dir, f));
  }

  /** Gọi định kỳ. Trong ngày, bản hôm nay chỉ ghi lại khi dữ liệu có thay đổi. */
  function daily() {
    const day = dayOf(clock());
    if (done.day === day && done.changes === changes() && existsSync(path.join(dir, `app-${day}.db`))) return false;
    try {
      write(`app-${day}.db`);
      done = { day, changes: changes() };
      error = '';
      return true;
    } catch (e) {
      error = `Không sao lưu được: ${e.message}`;
      console.error('Sao lưu:', e);
      return false;
    }
  }

  function list() {
    const files = existsSync(dir) ? readdirSync(dir) : [];
    return {
      dir, outside, error,
      items: files.filter((f) => DAILY.test(f) || SAFETY.test(f)).map((name) => {
        const info = statSync(path.join(dir, name));
        return { name, at: info.mtime.toISOString(), size: info.size, safety: SAFETY.test(name), upgrade: name.includes('-nang-cap'), arrange: name.includes('-sap-xep'), joining: name.includes('-noi-chung') };
      }).sort((a, b) => b.at.localeCompare(a.at)),
    };
  }

  /** Bản chép an toàn. Tên có cả phần nghìn giây và không bao giờ đè bản đã có. */
  function keep(why, keepFile) {
    let at = clock();
    const name = () => `app-${dayOf(at)}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}${String(at.getMilliseconds()).padStart(3, '0')}-truoc-${why}.db`;
    while (existsSync(path.join(dir, name()))) at = new Date(at.getTime() + 1);
    write(name(), keepFile);
  }

  /** Đưa phiếu, danh mục, dự án, bộ mẫu về đúng như bản đã chọn. Bản hiện tại được chép lại trước, nên khôi phục nhầm vẫn quay về được. */
  function restore(name) {
    const file = path.join(dir, String(name));
    if (!(DAILY.test(name) || SAFETY.test(name)) || !existsSync(file)) throw new HttpError(404, 'Không tìm thấy bản sao lưu này.');
    const check = new DatabaseSync(file, { readOnly: true });
    try {
      if (check.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || !check.prepare("SELECT 1 FROM sqlite_master WHERE name='requests'").get()) throw new Error();
    } catch { throw new HttpError(400, 'Bản sao lưu này bị hỏng, không khôi phục được.'); } finally { check.close(); }
    keep('khoi-phuc', name);
    const names = (schema) => db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all().map((t) => t.name);
    const columns = (schema, table) => db.prepare(`PRAGMA ${schema}.table_info(${quote(table)})`).all().map((c) => c.name);
    db.prepare('ATTACH DATABASE ? AS old').run(file);
    try {
      const there = new Set(names('old'));
      // Bảng cha trước bảng con khi chép vào, ngược lại khi xóa.
      const tables = names('main').filter((t) => there.has(t) && !KEEP_TABLES.has(t)).sort((a, b) => (a === 'variants') - (b === 'variants'));
      tx(() => {
        const kept = new Map([...KEEP_META, 'lastRequestId'].map((key) => [key, db.prepare('SELECT value FROM main.meta WHERE key=?').get(key)?.value]));
        // Bản sao lưu từ khi app chưa có các danh sách này thì giữ danh sách hiện tại.
        const lists = ['stocks', 'departments'].map((key) => [key, db.prepare('SELECT value FROM main.meta WHERE key=?').get(key)?.value]);
        const last = Math.max(Number(kept.get('lastRequestId')) || 0, db.prepare('SELECT MAX(id) AS id FROM main.requests').get().id || 0);
        for (const t of [...tables].reverse()) db.exec(`DELETE FROM main.${quote(t)}`);
        for (const t of names('main')) if (PER_REQUEST.has(t) && !there.has(t)) db.exec(`DELETE FROM main.${quote(t)}`);
        for (const t of tables) {
          const old = new Set(columns('old', t));
          const cols = columns('main', t).filter((c) => old.has(c)).map(quote).join(',');
          db.exec(`INSERT INTO main.${quote(t)} (${cols}) SELECT ${cols} FROM old.${quote(t)}`);
        }
        // Bản sao lưu từ khi chưa có nút "Gửi mua hàng": mọi phiếu coi như đã gửi, để không món nào mất khỏi Cần mua.
        if (!columns('old', 'requests').includes('sent_at')) db.exec('UPDATE main.requests SET sent_at=updated_at');
        kept.set('lastRequestId', String(last));
        for (const [key, value] of kept) {
          if (value === undefined) db.prepare('DELETE FROM main.meta WHERE key=?').run(key);
          else db.prepare('INSERT INTO main.meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
        }
        for (const [key, value] of lists) if (value !== undefined) db.prepare('INSERT INTO main.meta VALUES (?,?) ON CONFLICT(key) DO NOTHING').run(key, value);
        // Cửa sổ đang mở bản trước khi khôi phục không được ghi đè lên bản vừa khôi phục.
        db.exec('UPDATE main.requests SET version=version+1000');
        db.exec('UPDATE main.devices SET version=version+1000');
        db.exec('UPDATE main.orders SET version=version+1000');
      });
    } finally { db.exec('DETACH DATABASE old'); }
    onRestore();
  }

  /** Mỗi lần mở app chỉ chép một bản, dù có nhiều bước nâng cấp: bản đầu tiên là bản chưa bị đổi gì. */
  let copied = false;
  const beforeUpgrade = () => { if (!copied) { keep('nang-cap'); copied = true; } };

  return { daily, list, restore, beforeUpgrade, beforeArrange: () => keep('sap-xep'), beforeJoin: () => keep('noi-chung') };
}
