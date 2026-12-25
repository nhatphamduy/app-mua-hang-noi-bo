// "Sắp xếp danh mục": ghi loại và gộp thẻ theo kế hoạch người dùng đã xem (public/kinds.js), trong một lần ghi, và hoàn tác được.
// Mã giữ nguyên id nên phiếu, tồn kho, ảnh, nhãn hay dùng không đổi.
import { arrangePlan } from '../public/kinds.js';
import { nameOf, PURPOSE } from '../public/match.js';
import { fold } from './stock.js';
import { HttpError } from './db.js';

const FIELDS = ['name', 'category', 'purpose', 'unit', 'params', 'departments'];

export function createArrange({ db, tx, catalog, getDevice, mergeInto, getMeta, setMeta, backup }) {
  const setCategory = (id, category) => db.prepare('UPDATE devices SET category=?, version=version+1 WHERE id=?').run(category, id);
  const idsOf = (g) => [...new Set((Array.isArray(g?.ids) ? g.ids : []).map(Number))];

  function write({ moves, groups }) {
    for (const m of moves) setCategory(m.id, m.category);
    for (const g of groups) mergeInto(idsOf(g).map(getDevice), g.name, g.labels);
  }

  /** moves: [{ id, category }], groups: [{ ids, name, labels }]. Ghi hết hoặc không ghi gì. */
  function apply({ moves = [], groups = [] }) {
    if (!Array.isArray(moves) || !Array.isArray(groups) || !(moves.length + groups.length)) throw new HttpError(400, 'Chưa chọn việc nào.');
    const clean = moves.map((m) => ({ id: Number(m?.id), category: String(m?.category ?? '').trim().slice(0, 100) }));
    if (clean.some((m) => !m.category)) throw new HttpError(400, 'Hãy chọn loại cho món cần xếp.');
    const all = groups.flatMap(idsOf);
    if (groups.some((g) => idsOf(g).length < 2)) throw new HttpError(400, 'Mỗi nhóm cần ít nhất hai món.');
    if (new Set(all).size !== all.length) throw new HttpError(400, 'Một món không thể nằm trong hai nhóm.');
    // Hỏi trước để thiếu món thì báo ngay, chưa chép bản sao lưu.
    const touched = [...new Set([...all, ...clean.map((m) => m.id)])].map(getDevice);
    try { backup.beforeArrange(); } catch (e) { throw new HttpError(500, `Chưa sắp xếp gì vì không sao lưu được: ${e.message}`); }
    return tx(() => {
      write({ moves: clean, groups });
      const now = new Map(catalog().flatMap((d) => d.variants.map((v) => [v.id, { ...v, device: d.id }])));
      const cards = touched.map((d) => ({
        id: d.id, sid: d.sid || '', merged: all.includes(d.id), to: clean.find((m) => m.id === d.id)?.category || '',
        ...Object.fromEntries(FIELDS.map((k) => [k, d[k]])),
        variants: d.variants.map((v) => {
          const x = now.get(v.id);
          return { id: v.id, device: x.device, label: v.label, newLabel: x.label, purpose: v.attrs[PURPOSE] ? '' : x.attrs[PURPOSE] || '' };
        }),
      }));
      setMeta('arrangeUndo', JSON.stringify({ at: new Date().toISOString(), groups: groups.length, moves: clean.length, cards }));
      return { groups: groups.length, moves: clean.length };
    });
  }

  const last = () => { const x = JSON.parse(getMeta('arrangeUndo') || 'null'); return x && { at: x.at, groups: x.groups, moves: x.moves }; };

  /** Trả các thẻ về như trước lần sắp xếp gần nhất. Mã đã bị xóa hoặc đã chuyển thẻ sau đó thì để nguyên. */
  function undo() {
    const saved = JSON.parse(getMeta('arrangeUndo') || 'null');
    if (!saved) throw new HttpError(404, 'Không có lần sắp xếp nào để hoàn tác.');
    try { backup.beforeArrange(); } catch (e) { throw new HttpError(500, `Chưa hoàn tác vì không sao lưu được: ${e.message}`); }
    tx(() => {
      const row = (id) => db.prepare('SELECT * FROM devices WHERE id=?').get(id);
      const variant = (id) => db.prepare('SELECT * FROM variants WHERE id=?').get(id);
      for (const c of saved.cards) {
        if (!c.merged) {
          if (row(c.id)?.category === c.to) setCategory(c.id, c.category);
          continue;
        }
        const live = c.variants.map((x) => ({ x, v: variant(x.id) })).filter(({ x, v }) => v?.device_id === x.device);
        if (!live.length) continue;
        const values = FIELDS.map((k) => (Array.isArray(c[k]) ? JSON.stringify(c[k]) : c[k]));
        if (row(c.id)) db.prepare(`UPDATE devices SET ${FIELDS.map((k) => `${k}=?`).join(', ')}, version=version+1 WHERE id=?`).run(...values, c.id);
        else db.prepare(`INSERT INTO devices (${FIELDS.join(', ')}, sid, id) VALUES (?,?,?,?,?,?,?,?)`).run(...values, c.sid, c.id);
        for (const { x, v } of live) {
          const attrs = JSON.parse(v.attrs);
          if (x.purpose && attrs[PURPOSE] === x.purpose) delete attrs[PURPOSE];
          db.prepare('UPDATE variants SET device_id=?, label=?, attrs=? WHERE id=?').run(c.id, v.label === x.newLabel ? x.label : v.label, JSON.stringify(attrs), v.id);
        }
      }
      for (const id of new Set(saved.cards.flatMap((c) => c.variants.map((x) => x.device)))) {
        db.prepare('DELETE FROM devices WHERE id=? AND NOT EXISTS (SELECT 1 FROM variants WHERE device_id=devices.id)').run(id);
      }
      db.prepare("DELETE FROM meta WHERE key='arrangeUndo'").run();
    });
  }

  /** Danh mục có sẵn của máy mới cài: sắp xếp luôn, giữ tên riêng của từng mã. */
  function arrangeSeed() {
    const { moves, groups } = arrangePlan(catalog());
    tx(() => write({
      moves: moves.map((m) => ({ id: m.device.id, category: m.to })),
      groups: groups.map((g) => ({
        ids: g.devices.map((d) => d.id), name: g.name,
        labels: Object.fromEntries(g.devices.flatMap((d) => d.variants.map((v) => [v.id, fold(nameOf(d, v)) === fold(g.name) ? '' : nameOf(d, v)]))),
      })),
    }));
  }

  return { apply, undo, last, arrangeSeed };
}
