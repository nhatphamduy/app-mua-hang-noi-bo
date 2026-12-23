// Gom các dòng cùng món ở nhiều phiếu. Không đụng tới giao diện nên server và kiểm thử dùng chung.
import { fold } from './util.js';
import { codeKey, isDuplicate } from './match.js';
import { brandKey } from './brands.js';

/**
 * by: 'brand' hoặc 'supplier'. Trả về [{ title, items: [{ name, code, brand, spec, unit, image, link, left, due, lines }] }].
 * Cùng món mà khác đơn vị tính thì để riêng, vì số lượng không cộng được.
 */
export function groupItems(lines, by = 'brand') {
  const groups = new Map();
  for (const l of lines) {
    const key = by === 'brand' ? brandKey(l.brand) : fold(l.supplier).replace(/\s+/g, ' ').trim();
    if (!groups.has(key)) groups.set(key, { title: l[by], items: [], near: new Map() });
    const g = groups.get(key);
    const slot = codeKey(l.code) || `tên ${fold(l.name).trim()}`;
    if (!g.near.has(slot)) g.near.set(slot, []);
    let item = g.near.get(slot).find((x) => isDuplicate(x, l) && fold(x.unit).trim() === fold(l.unit).trim());
    if (!item) {
      item = { ...l, left: 0, due: '', lines: [] };
      g.near.get(slot).push(item);
      g.items.push(item);
    }
    item.lines.push(l);
    item.left = Math.round((item.left + l.left) * 1e6) / 1e6;
    if (l.due && (!item.due || l.due < item.due)) item.due = l.due;
    for (const k of ['spec', 'image', 'link', 'brand']) if (!item[k] && l[k]) item[k] = l[k];
  }
  // Món cần sớm nhất đứng trước, món chưa có hạn đứng cuối; nhóm chưa ghi tên đứng cuối.
  return [...groups.values()].map(({ title, items }) => ({ title, items: items.sort((a, b) => (a.due === '') - (b.due === '') || a.due.localeCompare(b.due) || a.name.localeCompare(b.name, 'vi')) }))
    .sort((a, b) => (a.title === '') - (b.title === '') || a.title.localeCompare(b.title, 'vi'));
}
