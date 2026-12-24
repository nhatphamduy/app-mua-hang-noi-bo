import { HttpError } from './db.js';

/**
 * Sổ "Đã nhận": người đề nghị tự ghi khi hàng tới tay. Tách hẳn với "Về" của người mua, và nằm ngoài nội dung phiếu,
 * nên ghi nhận không đụng tới phiếu người khác đang sửa và không làm phiếu thành "đã sửa sau khi duyệt".
 * line: mã riêng của dòng trong phiếu (public/line-id.js).
 */
export function createReceipts({ db, tx }) {
  db.exec(`CREATE TABLE IF NOT EXISTS receipts (
    request_id INTEGER NOT NULL, line TEXT NOT NULL, qty REAL NOT NULL, day TEXT NOT NULL, user_id INTEGER, user_name TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (request_id, line)
  )`);
  const of = (id) => Object.fromEntries(db.prepare('SELECT line, qty, day, user_name AS by FROM receipts WHERE request_id=?').all(id).map(({ line, ...x }) => [line, x]));
  const put = (id, line, { qty, day, by = '', userId = null }) => db.prepare('INSERT INTO receipts VALUES (?,?,?,?,?,?) ON CONFLICT DO UPDATE SET qty=excluded.qty, day=excluded.day, user_id=excluded.user_id, user_name=excluded.user_name').run(id, line, qty, day, userId, by);

  return {
    of,
    put,
    /** Sổ của mọi phiếu, đọc một lần: số phiếu → { mã dòng: { qty, day, by } }. */
    all() {
      const out = new Map();
      for (const { request_id: id, line, ...x } of db.prepare('SELECT request_id, line, qty, day, user_name AS by FROM receipts').all()) {
        if (!out.has(id)) out.set(id, {});
        out.get(id)[line] = x;
      }
      return out;
    },
    /** items: [{ uid, qty }], qty 0 là chưa nhận. Ngày và tên người ghi do app điền. Ghi hết hoặc không ghi gì. */
    save(request, items, { user, day }) {
      if (!request.sentAt) throw new HttpError(409, 'Phiếu chưa gửi mua hàng nên chưa có hàng để nhận.');
      if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Chưa chọn món nào.');
      const lines = new Set(request.lines.filter((l) => l.name).map((l) => l.uid));
      tx(() => {
        const now = of(request.id);
        for (const x of items) {
          const qty = typeof x?.qty === 'number' ? Math.round(x.qty * 1e6) / 1e6 : NaN;
          if (!(qty >= 0 && qty <= 1e12)) throw new HttpError(400, 'Số lượng nhận không hợp lệ.');
          if (!lines.has(x.uid)) throw new HttpError(409, 'Phiếu vừa được sửa, món này không còn. Hãy tải lại trang.');
          if (!qty) db.prepare('DELETE FROM receipts WHERE request_id=? AND line=?').run(request.id, x.uid);
          else if (now[x.uid]?.qty !== qty) put(request.id, x.uid, { qty, day, by: user?.name, userId: user?.id });
        }
      });
      return of(request.id);
    },
    purge(id) { db.prepare('DELETE FROM receipts WHERE request_id=?').run(id); },
  };
}
