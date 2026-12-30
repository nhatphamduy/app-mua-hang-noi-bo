import { createHash } from 'node:crypto';
import { HttpError } from './db.js';

/**
 * Duyệt phiếu chỉ để ghi nhận: phiếu chưa duyệt vẫn mua được. Mỗi lần gửi, duyệt, trả lại là một dòng, không sửa không xóa.
 * print: dấu nội dung lúc đó (dự án, món, số lượng). Sửa nội dung sau khi duyệt thì dấu lệch và phiếu báo "đã sửa sau khi duyệt".
 * Ghi chú, giá, "Đã đặt", "Về" không nằm trong dấu vì người mua điền sau khi duyệt.
 */
export function createApproval({ db }) {
  db.exec(`CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL, action TEXT NOT NULL, user_id INTEGER, user_name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', print TEXT NOT NULL, at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS approvals_request ON approvals(request_id);`);
  const printOf = ({ header, lines }) => createHash('sha256').update(JSON.stringify([header.project, lines.filter((l) => l.name).map((l) => [l.name, l.code, l.brand, l.spec, l.unit, l.qty, l.sets])])).digest('hex');
  const stateOf = (a, request) => (!a ? { state: 'none' } : {
    state: a.action === 'approved' && a.print !== printOf(request) ? 'changed' : a.action, by: a.user_name, at: a.at, note: a.note,
  });

  return {
    /** Trạng thái của mọi phiếu trong danh sách, đọc một lần. */
    states(requests) {
      const last = new Map(db.prepare('SELECT * FROM approvals WHERE id IN (SELECT MAX(id) FROM approvals GROUP BY request_id)').all().map((a) => [a.request_id, a]));
      return new Map(requests.map((r) => [r.id, stateOf(last.get(r.id), r)]));
    },
    /** Việc gần nhất đã làm với phiếu: 'sent', 'approved', 'returned', hoặc '' nếu chưa có. */
    last: (id) => db.prepare('SELECT action FROM approvals WHERE request_id=? ORDER BY id DESC LIMIT 1').get(id)?.action || '',
    of: (request) => stateOf(db.prepare('SELECT * FROM approvals WHERE request_id=? ORDER BY id DESC LIMIT 1').get(request.id), request),
    log: (id) => db.prepare('SELECT action, user_name AS by, note, at FROM approvals WHERE request_id=? ORDER BY id DESC').all(id),
    add(request, { action, note, version }, user) {
      if (!['sent', 'approved', 'returned'].includes(action)) throw new HttpError(400, 'Thao tác duyệt không hợp lệ.');
      if (Number(version) !== request.version) throw new HttpError(409, 'Phiếu vừa được sửa. Hãy xem lại nội dung mới rồi duyệt.');
      if (!request.lines.some((l) => l.name)) throw new HttpError(400, 'Phiếu chưa có món nào.');
      const why = String(note ?? '').trim().slice(0, 500);
      if (action === 'returned' && !why) throw new HttpError(400, 'Hãy ghi lý do trả lại.');
      db.prepare('INSERT INTO approvals (request_id, action, user_id, user_name, note, print, at) VALUES (?,?,?,?,?,?,?)').run(request.id, action, user.id, user.name, why, printOf(request), new Date().toISOString());
    },
    /** Dự án đổi tên thì món và số lượng không đổi, nên phiếu đã duyệt vẫn là đã duyệt. */
    renamed(before, after) {
      const last = db.prepare('SELECT * FROM approvals WHERE request_id=? ORDER BY id DESC LIMIT 1').get(before.id);
      if (last && last.print === printOf(before)) db.prepare('UPDATE approvals SET print=? WHERE id=?').run(printOf(after), last.id);
    },
    purge(id) { db.prepare('DELETE FROM approvals WHERE request_id=?').run(id); },
  };
}
