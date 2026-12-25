// Giữ ngần này dòng mới nhất, đủ cho vài năm dùng bình thường.
const KEEP = 5000;

/**
 * Nhật ký AI: ai hỏi, lúc nào, loại dữ liệu nào đã gửi đi, AI soạn gì và ai đồng ý. Không ghi nội dung chat.
 * Bản nháp của AI cũng nằm ở đây: lúc người dùng đồng ý, app làm theo đúng bản đã lưu, không theo nội dung trình duyệt gửi lên.
 */
export function createAiLog({ db }) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_log (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, user_id INTEGER, user_name TEXT NOT NULL DEFAULT '',
    sent TEXT NOT NULL DEFAULT '[]', plan TEXT NOT NULL DEFAULT '[]', done TEXT NOT NULL DEFAULT '[]', agreed_by TEXT NOT NULL DEFAULT '', agreed_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
  )`);
  const now = () => new Date().toISOString();
  const rowOf = (r) => r && { id: r.id, at: r.at, kind: r.kind, userId: r.user_id, by: r.user_name, sent: JSON.parse(r.sent), plan: JSON.parse(r.plan), done: JSON.parse(r.done), agreedBy: r.agreed_by, agreedAt: r.agreed_at, note: r.note };
  return {
    /** sent: [{ what, label, rows }]; plan: các việc AI soạn. Trả về số của dòng nhật ký. */
    ask({ user, sent, plan = [], note = '' }) {
      const { lastInsertRowid } = db.prepare("INSERT INTO ai_log (at, kind, user_id, user_name, sent, plan, note) VALUES (?, 'ask', ?, ?, ?, ?, ?)")
        .run(now(), user?.id ?? null, user?.name ?? '', JSON.stringify(sent), JSON.stringify(plan), note);
      db.prepare('DELETE FROM ai_log WHERE id <= (SELECT MAX(id) FROM ai_log) - ?').run(KEEP);
      return Number(lastInsertRowid);
    },
    /** Bản nháp được sửa trước khi đồng ý: ghi lại đúng bản người dùng sẽ đồng ý. */
    redo(id, plan) { db.prepare("UPDATE ai_log SET plan=? WHERE id=? AND done='[]'").run(JSON.stringify(plan), id); },
    switched(user, on) {
      db.prepare("INSERT INTO ai_log (at, kind, user_id, user_name, note) VALUES (?, 'switch', ?, ?, ?)").run(now(), user?.id ?? null, user?.name ?? '', on ? 'Bật cho AI đọc dữ liệu' : 'Tắt không cho AI đọc dữ liệu');
    },
    get: (id) => rowOf(db.prepare('SELECT * FROM ai_log WHERE id=?').get(Number(id) || 0)),
    /** Ghi từng việc ngay khi làm xong, nên lỗi giữa chừng thì nhật ký vẫn đúng. */
    did(id, done, user) { db.prepare('UPDATE ai_log SET done=?, agreed_by=?, agreed_at=? WHERE id=?').run(JSON.stringify(done), user?.name || 'Không đăng nhập', now(), id); },
    list: () => db.prepare('SELECT * FROM ai_log ORDER BY id DESC LIMIT 200').all().map(rowOf),
  };
}
