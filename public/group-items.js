// Gom các dòng cùng món ở nhiều phiếu. Không đụng tới giao diện nên server và kiểm thử dùng chung.
import { fold } from './util.js';
import { codeKey, isDuplicate } from './match.js';
import { brandKey } from './brands.js';
import { costOf, fromStock, statusOf, total } from './status.js';

/**
 * by: 'brand', 'supplier', 'due' (ngày cần), 'project', hoặc 'all' là không chia nhóm. Trả về [{ title, items: [{ name, code, brand, spec, unit, image, link, left, due, lines }] }].
 * Cùng món mà khác đơn vị tính thì để riêng, vì số lượng không cộng được.
 */
export function groupItems(lines, by = 'brand') {
  const groups = new Map();
  for (const l of lines) {
    const key = by === 'all' ? '' : by === 'brand' ? brandKey(l.brand) : by === 'due' ? l.due || '' : fold(l[by] || '').replace(/\s+/g, ' ').trim();
    if (!groups.has(key)) groups.set(key, { title: l[by] ?? '', items: [], near: new Map() });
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

const add = (a, b) => Math.round((a + b) * 1e6) / 1e6;
/**
 * Gộp mọi phiếu của một dự án thành một danh sách, để biết dự án mua tổng bao nhiêu và tốn bao nhiêu. Chỉ để xem, không đổi phiếu.
 * Tiền cộng theo giá của từng phiếu; món lấy kho có trong số lượng nhưng không tính tiền, nên tổng luôn khớp tổng của trang dự án.
 * Mỗi món: total, stock (lấy kho), issued (đã về), short (còn thiếu), cost, prices (các giá đã ghi, tăng dần), unpriced (số dòng chưa có giá), suppliers, lines.
 */
export function projectItems(requests, by = 'all') {
  const lines = requests.flatMap((r) => r.lines.filter((l) => l.name).map((l) => ({
    ...l, requestId: r.id, title: r.header.title || '', supplier: l.supplier || '', left: total(l), due: '', status: statusOf(l), cost: costOf(l), stock: fromStock(l),
  })));
  return groupItems(lines, by).map((g) => {
    const items = g.items.map(({ name, code, brand, spec, unit, image, left, lines: at }) => {
      const buy = at.filter((l) => !l.stock);
      return {
        name, code, brand, spec, unit, image, total: left, lines: at,
        stock: at.filter((l) => l.stock).reduce((n, l) => add(n, l.left), 0),
        issued: at.reduce((n, l) => add(n, l.issued || 0), 0), short: buy.reduce((n, l) => add(n, Math.max(0, l.left - (l.issued || 0))), 0),
        cost: at.reduce((n, l) => n + l.cost, 0), prices: [...new Set(buy.map((l) => l.price).filter((p) => p > 0))].sort((a, b) => a - b),
        unpriced: buy.filter((l) => !(l.price > 0)).length, suppliers: [...new Set(at.map((l) => l.supplier).filter(Boolean))],
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code));
    return { title: g.title, items, cost: items.reduce((n, x) => n + x.cost, 0), unpriced: items.reduce((n, x) => n + x.unpriced, 0) };
  });
}
