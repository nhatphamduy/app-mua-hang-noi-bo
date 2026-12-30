// Phiếu nhà cung cấp chụp gửi qua Zalo, đang chờ thủ kho mở ra nhập hàng. Mỗi ảnh là một phiếu.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, renameSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from './db.js';
import { projectKey } from '../public/status.js';

/** Màn hình im lâu hơn mức này thì coi như đã đóng. Trình duyệt để thẻ nằm sau lâu chỉ cho trang hỏi mỗi phút một lần. */
const GONE_MS = 90_000;
/** Màn hình hỏi trong khoảng này là đang mở trước mặt, được chọn để mở phiếu. */
const AWAKE_MS = 8000;
const KEEP_DAYS = 60;

/** Cạnh của ảnh, đọc từ phần đầu file. Trả về { type, w, h }, type trống là không phải ảnh hay PDF mà app đọc được. */
export function lookAt(b) {
  if (b.subarray(0, 4).toString('latin1') === '%PDF') return { type: 'pdf', w: 0, h: 0 };
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { type: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { type: 'webp', w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 }; }
    return { type: 'webp', w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += m === 0xff ? 1 : m === 0x01 || (m >= 0xd0 && m <= 0xd8) ? 2 : 2 + b.readUInt16BE(i + 2);
    }
    return { type: 'jpg', w: 0, h: 0 };
  }
  return { type: '', w: 0, h: 0 };
}

/**
 * dir: nơi giữ file ảnh cho tới khi phiếu được nhập hoặc bị bỏ. receipt(số phiếu nhập): phiếu còn hiệu lực không.
 * project: tên dự án, '' là Kho chung, null là chưa chọn. state: wait là đang chờ, done là đã nhập, off là đã bỏ. parked: thủ kho đã đóng cửa sổ mà chưa nhập, nên không tự mở lại.
 */
export function createSlipInbox({ db, dir, receipt = () => true, clock = () => Date.now() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS zalo_slips (
    id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, hash TEXT NOT NULL, w INTEGER NOT NULL DEFAULT 0, h INTEGER NOT NULL DEFAULT 0,
    sender_id TEXT NOT NULL, sender TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, project TEXT, picked_at INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'wait',
    parked INTEGER NOT NULL DEFAULT 0, in_id INTEGER, options TEXT NOT NULL DEFAULT '[]', asked_at INTEGER NOT NULL DEFAULT 0, reminded INTEGER NOT NULL DEFAULT 0
  )`);
  const view = (x) => x && { ...x, options: JSON.parse(x.options), parked: Boolean(x.parked), pdf: x.file.endsWith('.pdf') };
  const get = (id) => view(db.prepare('SELECT * FROM zalo_slips WHERE id=?').get(id));
  const waiting = () => db.prepare("SELECT * FROM zalo_slips WHERE state='wait' ORDER BY id").all().map(view);
  const fileOf = (x) => path.join(dir, x.file);
  const need = (id) => {
    const x = get(id);
    if (!x) throw new HttpError(404, 'Không tìm thấy phiếu này.');
    if (x.state === 'done') throw new HttpError(409, `Phiếu này đã nhập kho rồi (phiếu nhập #${x.in_id}).`);
    if (x.state === 'off') throw new HttpError(409, 'Phiếu này đã được bỏ khỏi danh sách chờ.');
    return x;
  };
  const drop = (x) => { if (!db.prepare("SELECT 1 FROM zalo_slips WHERE file=? AND state='wait'").get(x.file)) rmSync(fileOf(x), { force: true }); };
  // File không còn phiếu nào chờ, ví dụ app tắt giữa lúc đang lưu, thì dọn khi mở app.
  if (existsSync(dir)) { const used = new Set(waiting().map((x) => x.file)); for (const f of readdirSync(dir)) if (!used.has(f)) rmSync(path.join(dir, f), { force: true }); }
  db.prepare("DELETE FROM zalo_slips WHERE state<>'wait' AND at<?").run(clock() - KEEP_DAYS * 864e5);

  // ---- Màn hình nào mở phiếu nào. Chỉ nằm trong bộ nhớ: app khởi động lại thì các màn hình tự báo lại.
  const screens = new Map();
  const held = new Map();
  const tidy = () => {
    const now = clock();
    for (const [id, s] of screens) if (now - s.at > GONE_MS) screens.delete(id);
    for (const [id, screen] of held) if (!screens.has(screen)) held.delete(id);
  };

  return {
    get, waiting, need, fileOf,
    /** Ảnh nhận gần nhất, để người cài đặt biết Zalo chuyển ảnh cỡ nào. */
    latest: () => view(db.prepare('SELECT * FROM zalo_slips ORDER BY id DESC LIMIT 1').get()) || null,
    /** Lưu một ảnh. Ảnh y hệt đang chờ, hoặc đã nhập mà phiếu nhập còn hiệu lực, thì không nhận lại: trả về { twin }. */
    add({ data, info, senderId, sender, at }) {
      const hash = createHash('sha256').update(data).digest('hex').slice(0, 32);
      const twin = db.prepare("SELECT * FROM zalo_slips WHERE hash=? AND state<>'off' ORDER BY id DESC").all(hash).find((x) => x.state === 'wait' || receipt(x.in_id));
      if (twin) return { twin: view(twin) };
      const file = `${hash}.${info.type}`;
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${path.join(dir, file)}.tmp`, data);
      renameSync(`${path.join(dir, file)}.tmp`, path.join(dir, file));
      const { lastInsertRowid } = db.prepare('INSERT INTO zalo_slips (file, hash, w, h, sender_id, sender, at) VALUES (?,?,?,?,?,?,?)').run(file, hash, info.w, info.h, senderId, sender, at);
      return { slip: get(Number(lastInsertRowid)) };
    },
    /** Các phiếu của một người gửi còn chưa biết dự án, gửi trước đứng trước. */
    unplaced: (senderId) => waiting().filter((x) => x.project === null && x.sender_id === senderId),
    /** Phiếu người này vừa chọn dự án gần nhất, kể cả đã nhập. */
    lastPlaced: (senderId) => view(db.prepare("SELECT * FROM zalo_slips WHERE sender_id=? AND picked_at>0 AND state<>'off' ORDER BY picked_at DESC, id DESC LIMIT 1").get(senderId)),
    asked(id, options) { db.prepare('UPDATE zalo_slips SET options=?, asked_at=? WHERE id=?').run(JSON.stringify(options), clock(), id); },
    reminded(senderId) { db.prepare("UPDATE zalo_slips SET reminded=1 WHERE sender_id=? AND state='wait' AND project IS NULL").run(senderId); },
    /** Chọn hay đổi dự án. Phiếu đang mở ở màn hình nào thì màn hình đó tự đổi theo. */
    place(id, project) { need(id); db.prepare('UPDATE zalo_slips SET project=?, picked_at=?, parked=0 WHERE id=?').run(project, clock(), id); return get(id); },
    off(id) { const x = need(id); db.prepare("UPDATE zalo_slips SET state='off' WHERE id=?").run(id); held.delete(id); drop(x); },
    done(id, inId) { const x = need(id); db.prepare("UPDATE zalo_slips SET state='done', in_id=? WHERE id=?").run(inId, id); held.delete(id); drop(x); },
    /** Đổi tên dự án thì phiếu đang chờ đổi theo; xóa dự án (to là null) thì phiếu trở lại chưa có dự án. */
    moveProject(from, to) {
      const list = to === null ? waiting() : db.prepare('SELECT * FROM zalo_slips').all().map(view);
      for (const x of list) if (x.project !== null && x.project !== to && projectKey(x.project) === from) db.prepare('UPDATE zalo_slips SET project=? WHERE id=?').run(to, x.id);
      // Bot đã đưa danh sách theo số mà thủ kho chưa trả lời: số đó vẫn phải chỉ đúng dự án.
      if (to !== null) for (const x of list) if (x.state === 'wait' && x.options.some((n) => n !== to && projectKey(n) === from)) db.prepare('UPDATE zalo_slips SET options=? WHERE id=?').run(JSON.stringify(x.options.map((n) => (projectKey(n) === from ? to : n))), x.id);
    },

    /**
     * Một màn hình Thủ kho báo nó còn mở: idle là số mili giây từ lần chạm gần nhất, busy là đang có cửa sổ khác hoặc đang gõ dở, hidden là thẻ đang nằm sau, hold là phiếu nó đang mở.
     * Trả về số của phiếu mà màn hình này nên mở ngay, hoặc null. Nhiều màn hình cùng rảnh thì chọn màn hình đang ở trước mặt và vừa dùng gần nhất.
     */
    screen(id, { idle = 0, busy = false, hidden = false, hold = null } = {}) {
      const now = clock();
      screens.set(id, { at: now, used: now - idle, busy, hidden });
      tidy();
      for (const [slip, by] of held) if (by === id && slip !== hold) held.delete(slip);
      if (hold && !held.has(hold) && get(hold)?.state === 'wait') held.set(hold, id);
      if (busy || hold) return null;
      const next = waiting().find((x) => x.project !== null && !x.parked && !held.has(x.id));
      if (!next) return null;
      const free = [...screens].filter(([, s]) => !s.busy && now - s.at < AWAKE_MS).sort(([, a], [, b]) => a.hidden - b.hidden || b.used - a.used);
      if (free[0]?.[0] !== id) return null;
      held.set(next.id, id);
      return next.id;
    },
    take(id, screen) {
      need(id);
      tidy();
      if (held.has(id) && held.get(id) !== screen) throw new HttpError(409, 'Phiếu này đang mở ở máy khác.');
      if (!screens.has(screen)) screens.set(screen, { at: clock(), used: clock(), busy: true, hidden: false });
      held.set(id, screen);
      return get(id);
    },
    /** Đóng cửa sổ mà chưa nhập: phiếu trở về danh sách chờ và không tự mở nữa. */
    leave(id, screen) {
      if (held.get(id) !== screen) return;
      held.delete(id);
      db.prepare("UPDATE zalo_slips SET parked=1 WHERE id=? AND state='wait'").run(id);
    },
    /** Màn hình đóng trang hay đổi vai trò. */
    bye(screen) { for (const [id, by] of [...held]) if (by === screen) this.leave(id, screen); screens.delete(screen); },
    holderOf: (id) => held.get(id) || '',
    /** 'none': không có màn hình Thủ kho nào mở; 'busy': có nhưng đang làm việc khác; 'free': sẽ mở ngay. */
    ready() { tidy(); const list = [...screens.values()]; return !list.length ? 'none' : list.some((s) => !s.busy) ? 'free' : 'busy'; },
  };
}
