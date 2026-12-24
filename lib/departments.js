import { HttpError } from './db.js';
import { depKey } from '../public/departments.js';

// id giữ nguyên khi đổi tên, để gợi ý theo loại (public/departments.js) vẫn đúng.
const START = [{ id: 'dien', name: 'Điện', hidden: false }, { id: 'co-khi', name: 'Cơ khí', hidden: false }, { id: 'vision', name: 'Vision', hidden: false }];
const KEY = 'departments';

/** Danh sách bộ phận. Thiết bị và phiếu ghi tên bộ phận, nên đổi tên ở đây thì đổi luôn ở những chỗ đó. */
export function createDepartments({ db, tx, getMeta, setMeta }) {
  const list = () => JSON.parse(getMeta(KEY) || 'null') || START;
  const save = (next) => { setMeta(KEY, JSON.stringify(next)); return next; };
  const clean = (name, id) => {
    const s = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!depKey(s)) throw new HttpError(400, 'Hãy nhập tên bộ phận.');
    const twin = list().find((d) => d.id !== id && depKey(d.name) === depKey(s));
    if (twin) throw new HttpError(409, `Đã có bộ phận "${twin.name}"${twin.hidden ? ' đang ẩn' : ''}.`);
    return s;
  };

  return {
    list,
    add({ name }) {
      const now = list();
      const next = Math.max(0, ...now.map((d) => Number(/^bp(\d+)$/.exec(d.id)?.[1]) || 0)) + 1;
      return save([...now, { id: `bp${next}`, name: clean(name, ''), hidden: false }]);
    },
    /** Đổi tên, ẩn, hiện. Ẩn thì không chọn thêm được nữa, chỗ đã ghi vẫn giữ và vẫn lọc được. */
    update(id, { name, hidden }) {
      const old = list().find((d) => d.id === id);
      if (!old) throw new HttpError(404, 'Không tìm thấy bộ phận này.');
      return tx(() => {
        const to = name === undefined ? old.name : clean(name, id);
        if (to !== old.name) {
          const same = (x) => depKey(x) === depKey(old.name);
          for (const d of db.prepare('SELECT id, departments FROM devices').all()) {
            const names = JSON.parse(d.departments);
            if (names.some(same)) db.prepare('UPDATE devices SET departments=?, version=version+1 WHERE id=?').run(JSON.stringify(names.map((x) => (same(x) ? to : x))), d.id);
          }
          for (const r of db.prepare('SELECT id, body FROM requests').all()) {
            const body = JSON.parse(r.body);
            if (!same(body.header.department)) continue;
            body.header.department = to;
            db.prepare('UPDATE requests SET body=?, version=version+1 WHERE id=?').run(JSON.stringify(body), r.id);
          }
        }
        return save(list().map((d) => (d.id === id ? { ...d, name: to, hidden: hidden === undefined ? d.hidden : Boolean(hidden) } : d)));
      });
    },
    /** Tên theo đúng cách viết trong danh sách, bỏ tên lặp. Tên ngoài danh sách thì báo lỗi. */
    resolve(names) {
      const all = list();
      return [...new Set((Array.isArray(names) ? names : []).filter((x) => depKey(x)).map((x) => {
        const d = all.find((y) => depKey(y.name) === depKey(x));
        if (!d) throw new HttpError(400, `Chưa có bộ phận "${String(x).slice(0, 60)}". Hãy thêm trong Cài đặt.`);
        return d.name;
      }))];
    },
    /** assign: [{ department, ids }]. Chỉ ghi cho thiết bị còn chưa phân, nơi khác vừa phân rồi thì giữ nguyên. Trả về số thiết bị đã ghi. */
    assign(input) {
      if (!Array.isArray(input) || !input.length) throw new HttpError(400, 'Chưa chọn thiết bị nào.');
      return tx(() => {
        let count = 0;
        for (const { department, ids } of input) {
          const names = this.resolve([department]);
          if (!names.length || !Array.isArray(ids)) throw new HttpError(400, 'Hãy chọn bộ phận.');
          for (const id of ids) count += db.prepare("UPDATE devices SET departments=?, version=version+1 WHERE id=? AND departments='[]'").run(JSON.stringify(names), Number(id)).changes;
        }
        return Number(count);
      });
    },
  };
}
