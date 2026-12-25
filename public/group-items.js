// Gom các dòng cùng món ở nhiều phiếu. Không đụng tới giao diện nên server và kiểm thử dùng chung.
import { fold } from './util.js';
import { codeKey, isDuplicate } from './match.js';
import { brandKey } from './brands.js';
import { costOf, fromStock, lacksPrice, statusOf, total } from './status.js';
import { bundleOf, inSetPrice, setName } from './sets.js';
import { inDepartment } from './departments.js';
import { unitKey, unitOf } from './units.js';

/** Món này của ai: "#3 Máy cấp phôi · Minh". Số phiếu mỗi máy một khác nên luôn kèm tên người đề nghị. */
export const fromOf = (l) => [`#${l.requestId} ${l.project || 'Chưa ghi dự án'}`, l.requester].filter(Boolean).join(' · ');
/** Dòng đã quá ngày: ngày cần hoặc ngày nhà cung cấp hẹn. */
export const isOverdue = (l, day) => [l.due, l.promised].some((d) => Boolean(d) && d < day);
/** Dòng thuộc mục nào của Cần mua. "Về thiếu" gồm mọi món đã về một phần, kể cả phần còn lại đang nằm trong đơn, nên có thể trùng với "Đã đặt, chờ về". */
export const inStatus = (l, status) => !status || (status === 'part' ? l.issued > 0 : l.status === status);
/** Lọc danh sách Cần mua. Màn hình và file Excel dùng chung, để file đúng bằng những gì đang thấy. */
export function filterBuying(lines, { status = '', department = '', late = false, query = '' }, day) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return lines.filter((l) => inStatus(l, status) && inDepartment(l.department, department) && (!late || isOverdue(l, day))
    && words.every((w) => fold([l.name, l.code, l.brand, l.spec, l.project, l.requester, l.supplier, `#${l.requestId}`].join(' ')).includes(w)));
}

/**
 * by: 'brand', 'supplier', 'due' (ngày cần), 'project', hoặc 'all' là không chia nhóm. Trả về [{ title, items: [{ name, code, brand, spec, unit, image, link, left, due, lines }] }].
 * Món của bộ ghi giá chung chỉ gộp với món của bộ giống hệt (l.bundle, xem bundleOf), vì giá của nó không phải giá riêng của món.
 * Cùng món mà khác đơn vị tính thì để riêng, vì số lượng không cộng được. "pcs" và "Cái" là một đơn vị; dòng của phiếu trong lines giữ chữ gốc.
 */
export function groupItems(lines, by = 'brand') {
  const groups = new Map();
  for (const l of lines) {
    const key = by === 'all' ? '' : by === 'brand' ? brandKey(l.brand) : by === 'due' ? l.due || '' : fold(l[by] || '').replace(/\s+/g, ' ').trim();
    if (!groups.has(key)) groups.set(key, { title: l[by] ?? '', items: [], near: new Map() });
    const g = groups.get(key);
    const slot = codeKey(l.code) || `tên ${fold(l.name).trim()}`;
    if (!g.near.has(slot)) g.near.set(slot, []);
    let item = g.near.get(slot).find((x) => isDuplicate(x, l) && unitKey(x.unit) === unitKey(l.unit) && (x.bundle || '') === (l.bundle || ''));
    if (!item) {
      item = { ...l, unit: unitOf(l.unit), left: 0, due: '', lines: [] };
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
    ...l, bundle: bundleOf(r.lines, l), requestId: r.id, title: r.header.title || '', supplier: l.supplier || '', left: total(l), due: '', status: statusOf(l), cost: costOf(l), stock: fromStock(l),
  })));
  return groupItems(lines, by).map((g) => {
    const items = g.items.map(({ name, code, brand, spec, unit, image, left, lines: at }) => {
      const buy = at.filter((l) => !l.stock);
      const [first] = at;
      return {
        name, code, brand, spec, unit, image, total: left, lines: at,
        // Chữ ghi cạnh tên khi giá là giá của cả bộ, trống là giá riêng của món.
        inSet: !first.bundled ? '' : inSetPrice(first) ? 'trong giá bộ' : `giá cả ${setName(first).replace(/^Bộ/, 'bộ')}`,
        stock: at.filter((l) => l.stock).reduce((n, l) => add(n, l.left), 0),
        issued: at.reduce((n, l) => add(n, l.issued || 0), 0), short: buy.reduce((n, l) => add(n, Math.max(0, l.left - (l.issued || 0))), 0),
        cost: at.reduce((n, l) => n + l.cost, 0), prices: [...new Set(at.filter((l) => !l.stock || l.bundled).map((l) => l.price).filter((p) => p > 0))].sort((a, b) => a - b),
        unpriced: at.filter(lacksPrice).length, suppliers: [...new Set(at.map((l) => l.supplier).filter(Boolean))],
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code) || a.inSet.localeCompare(b.inSet));
    return { title: g.title, items, cost: items.reduce((n, x) => n + x.cost, 0), unpriced: items.reduce((n, x) => n + x.unpriced, 0) };
  });
}
