// "Sắp xếp danh mục": ghi loại và gộp thẻ theo kế hoạch người dùng đã xem (public/kinds.js), trong một lần ghi, và hoàn tác được.
// Mã giữ nguyên id nên phiếu, tồn kho, ảnh, nhãn hay dùng không đổi.
import { arrangePlan } from '../public/kinds.js';
import { ROLES, SET_CATEGORY, setPlan } from '../public/sets.js';
import { nameOf, PURPOSE } from '../public/match.js';
import { fold } from './stock.js';
import { HttpError, packAttrs, unpackAttrs } from './db.js';

const FIELDS = ['name', 'category', 'purpose', 'unit', 'params', 'departments'];

export function createArrange({ db, tx, catalog, getDevice, mergeInto, getMeta, setMeta, backup }) {
  const setCategory = (id, category) => db.prepare('UPDATE devices SET category=?, version=version+1 WHERE id=?').run(category, id);
  const idsOf = (g) => [...new Set((Array.isArray(g?.ids) ? g.ids : []).map(Number))];

  function write({ moves, groups }) {
    for (const m of moves) setCategory(m.id, m.category);
    for (const g of groups) {
      const list = idsOf(g).map(getDevice);
      const card = list.length > 1 ? mergeInto(list, g.name, g.labels) : list[0];
      if (g.mates) writeMates(card, g.mates);
    }
  }
  /** Ghi món đi cùng của các động cơ trong một thẻ. mates: { id của động cơ: { vai: id của món } }, trống là không có món đó. */
  function writeMates(card, mates) {
    const own = new Map(card.variants.map((v) => [v.id, v]));
    for (const [lead, roles] of Object.entries(mates)) {
      const v = own.get(Number(lead));
      if (!v || !roles || typeof roles !== 'object') throw new HttpError(400, 'Bộ có động cơ không nằm trong thẻ này. Hãy mở lại rồi làm tiếp.');
      const sids = Object.fromEntries(ROLES.filter((r) => roles[r]).map((r) => {
        const mate = own.get(Number(roles[r]));
        if (!mate || mate === v) throw new HttpError(400, `${r} của ${v.code || 'động cơ này'} không nằm trong thẻ này. Hãy mở lại rồi làm tiếp.`);
        return [r, mate.sid];
      }));
      db.prepare('UPDATE variants SET attrs=? WHERE id=?').run(packAttrs(v.attrs, sids), v.id);
    }
    setCategory(card.id, SET_CATEGORY);
  }

  /** moves: [{ id, category }], groups: [{ ids, name, labels, mates }]. mates: thẻ này mua theo bộ, xem writeMates. Ghi hết hoặc không ghi gì. */
  function apply({ moves = [], groups = [] }) {
    if (!Array.isArray(moves) || !Array.isArray(groups) || !(moves.length + groups.length)) throw new HttpError(400, 'Chưa chọn việc nào.');
    const clean = moves.map((m) => ({ id: Number(m?.id), category: String(m?.category ?? '').trim().slice(0, 100) }));
    if (clean.some((m) => !m.category)) throw new HttpError(400, 'Hãy chọn loại cho món cần xếp.');
    const all = groups.flatMap(idsOf);
    if (groups.some((g) => idsOf(g).length < (g?.mates ? 1 : 2))) throw new HttpError(400, 'Mỗi nhóm cần ít nhất hai món.');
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
          return { id: v.id, device: x.device, label: v.label, newLabel: x.label, mates: v.mates, newMates: x.mates, purpose: v.attrs[PURPOSE] ? '' : x.attrs[PURPOSE] || '' };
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
          const { attrs, mates } = unpackAttrs(v.attrs);
          // Món đi cùng chỉ trả về như cũ khi chưa ai sửa lại sau lần đó.
          const same = JSON.stringify(mates) === JSON.stringify(x.newMates || {});
          if (x.purpose && attrs[PURPOSE] === x.purpose) delete attrs[PURPOSE];
          db.prepare('UPDATE variants SET device_id=?, label=?, attrs=? WHERE id=?').run(c.id, v.label === x.newLabel ? x.label : v.label, packAttrs(attrs, same && x.newMates ? x.mates : mates), v.id);
        }
      }
      for (const id of new Set(saved.cards.flatMap((c) => c.variants.map((x) => x.device)))) {
        db.prepare('DELETE FROM devices WHERE id=? AND NOT EXISTS (SELECT 1 FROM variants WHERE device_id=devices.id)').run(id);
      }
      db.prepare("DELETE FROM meta WHERE key='arrangeUndo'").run();
    });
  }

  const keepNames = (g) => ({ ids: g.devices.map((d) => d.id), name: g.name, labels: Object.fromEntries(g.devices.flatMap((d) => d.variants.map((v) => [v.id, fold(nameOf(d, v)) === fold(g.name) ? '' : nameOf(d, v)]))) });
  /** Danh mục có sẵn của máy mới cài: sắp xếp luôn, giữ tên riêng của từng mã, rồi lập các bộ mà app chắc món nào đi cùng món nào. */
  function arrangeSeed() {
    const sets = setPlan(catalog());
    const used = new Set(sets.flatMap((g) => g.devices.map((d) => d.id)));
    const { moves, groups } = arrangePlan(catalog().filter((d) => !used.has(d.id)));
    tx(() => write({
      moves: moves.map((m) => ({ id: m.device.id, category: m.to })),
      groups: [...groups.map(keepNames), ...sets.map((g) => {
        const id = new Map(g.pool.map((x) => [x.v.sid, x.v.id]));
        return { ...keepNames(g), mates: Object.fromEntries(g.leads.map((x) => [x.v.id, Object.fromEntries(ROLES.map((r) => [r, id.get(x.mates[r]) || '']))])) };
      })],
    }));
  }

  return { apply, undo, last, arrangeSeed };
}
