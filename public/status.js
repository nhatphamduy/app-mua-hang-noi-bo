// Trạng thái mua của từng dòng, từng phiếu, từng dự án. Suy ra từ chính các cột của form nên xuất Excel rồi đọc lại vẫn còn.
import { fold } from './util.js';

export const total = (l) => Math.round((Number(l.qty) || 0) * (Number(l.sets) || 1) * 1e6) / 1e6;
export const ORDERED = 'Đã đặt';
export const noteParts = (note) => String(note || '').split(/\.\s+|\n/).map((x) => x.trim()).filter(Boolean);
const has = (l, words) => noteParts(l.note).some((x) => x.toLowerCase() === words.toLowerCase());
export const markOrdered = (note, on) => [...withoutOrdered(note), on && ORDERED].filter(Boolean).join('. ');
export const withoutOrdered = (note) => noteParts(note).filter((x) => x.toLowerCase() !== ORDERED.toLowerCase());

/** Dòng lấy từ kho, không phải mua. */
export const fromStock = (l) => has(l, 'tồn kho');

export const statusOf = (l) => (l.issued >= total(l) && l.issued > 0 ? 'done' : l.issued > 0 ? 'part' : fromStock(l) ? 'stock' : has(l, ORDERED) ? 'ordered' : 'todo');

/**
 * Các đợt hàng về của một dòng: [{ day, qty }], cộng lại đúng bằng số đã về. old: dòng trước khi sửa, l: dòng sau khi sửa.
 * Tăng thêm là một đợt mới (cùng ngày thì cộng vào), giảm là bớt từ đợt cuối, chỉ đổi ngày là sửa ngày của đợt cuối.
 */
export function batchesAfter(old, l) {
  const round = (n) => Math.round(n * 1e6) / 1e6;
  const [had, now] = [Number(old?.issued) || 0, Number(l.issued) || 0];
  const list = old?.arrivals?.length && round(old.arrivals.reduce((n, x) => n + x.qty, 0)) === had ? old.arrivals.map((x) => ({ ...x })) : had > 0 ? [{ day: old.actualDate || '', qty: had }] : [];
  let more = round(now - had);
  if (more > 0) {
    if (list.at(-1) && list.at(-1).day === (l.actualDate || '')) list.at(-1).qty = round(list.at(-1).qty + more);
    else list.push({ day: l.actualDate || '', qty: more });
  }
  while (more < 0 && list.length) {
    const cut = Math.min(-more, list.at(-1).qty);
    list.at(-1).qty = round(list.at(-1).qty - cut);
    if (!(list.at(-1).qty > 0)) list.pop();
    more = round(more + cut);
  }
  if (now === had && list.length && (l.actualDate || '') !== (old?.actualDate || '')) list.at(-1).day = l.actualDate || '';
  return list;
}
/** "Về 2 đợt: 5 (20/12), 3 (24/12)". Về một lần thì để trống, vì ngày về đã hiện sẵn. */
export const batchText = (l) => (l.arrivals?.length > 1 ? `Về ${l.arrivals.length} đợt: ${l.arrivals.map((x) => `${x.qty}${x.day ? ` (${x.day.slice(8)}/${x.day.slice(5, 7)})` : ''}`).join(', ')}` : '');

export const LINE_STATUS = { todo: 'Chưa mua', ordered: 'Đã đặt', part: 'Về thiếu', done: 'Đã về', stock: 'Lấy kho' };

/** Dòng còn phải chờ hàng: chưa về đủ và không lấy từ kho. */
export const isPending = (l) => !['done', 'stock'].includes(statusOf(l));
/** Hạn giao của dòng: hạn riêng, không có thì theo phiếu. */
export const dueOf = (l, header) => l.deliveryDate || header.deliveryDate || '';
/** Trước hạn ngần này ngày thì nhắc "sắp đến hạn". */
export const SOON_DAYS = 3;
/** dues: các hạn giao còn chờ; today: yyyy-mm-dd. Hạn là hôm nay thì chưa tính là trễ. */
export function lateness(dues, today) {
  const edge = new Date(new Date(today).getTime() + SOON_DAYS * 864e5).toISOString().slice(0, 10);
  const late = dues.filter((d) => d && d < today).length;
  return { late, soon: dues.filter((d) => d && d <= edge).length - late };
}

/** Thành tiền của một dòng. Hàng lấy kho không tốn tiền mua. Bộ ghi giá chung thì tiền nằm ở dòng động cơ, kể cả khi động cơ lấy kho. */
export const costOf = (l) => (fromStock(l) && !l.bundled ? 0 : Math.round((Number(l.price) || 0) * total(l)));

/** Còn phải ghi giá: món phải mua mà chưa có giá. Món đi kèm trong bộ giá chung thì không cần. */
export const lacksPrice = (l) => !(l.price > 0) && (l.bundled ? Boolean(l.lead) : !fromStock(l));

/**
 * Chia số đã về của một dòng cho các đơn của dòng đó, đơn đặt trước nhận trước. list: các đơn chưa hủy, đơn cũ đứng trước,
 * mỗi đơn có qty là số đặt và had là số đã về từ trước khi đặt. Trả về open: số đã đặt chưa về; rest: số còn chưa đặt.
 */
export function placeOrders(l, list) {
  const round = (n) => Math.round(n * 1e6) / 1e6;
  const issued = Number(l.issued) || 0;
  let from = 0;
  const out = list.map((o) => {
    from = Math.max(from, o.had);
    const arrived = round(Math.min(o.qty, Math.max(0, issued - from)));
    from += o.qty;
    return { ...o, arrived };
  });
  const open = round(out.reduce((n, o) => n + o.qty - o.arrived, 0));
  return { list: out, open, rest: round(Math.max(0, total(l) - issued - open)) };
}
/** Ngày nhà cung cấp hẹn giao phần chưa về, ngày gần nhất. Trống là không có đơn hoặc đơn chưa hẹn ngày. */
export const promisedOf = (placed) => (placed?.list || []).filter((o) => o.due && o.arrived < o.qty).map((o) => o.due).sort()[0] || '';
/** Mốc để báo trễ: ngày cần hoặc ngày nhà cung cấp hẹn, mốc nào tới trước. */
export const alertDay = (l, header, placed) => [dueOf(l, header), promisedOf(placed)].filter(Boolean).sort()[0] || '';

/** Số người đề nghị đã ghi là nhận được, từ sổ "Đã nhận" của phiếu. Tách với l.issued là số người mua ghi về. */
export const receivedOf = (l, receipts) => receipts?.[l.uid]?.qty || 0;
/** Người mua ghi về nhiều hơn số đã nhận: còn phải tìm hoặc nhận. */
export const isUnreceived = (l, got) => (Number(l.issued) || 0) > got;
/** Câu báo khi hai bên ghi khác nhau, trống là không lệch. Hàng lấy kho không do người mua ghi về nên không so. */
export function receiptGap(l, got) {
  const arrived = Number(l.issued) || 0;
  if (got < arrived) return got ? `Người mua ghi về ${arrived}, mới nhận ${got}` : `Người mua ghi về ${arrived}, chưa nhận`;
  return got > arrived && !fromStock(l) ? `Đã nhận ${got}, người mua ${arrived ? `mới ghi về ${arrived}` : 'chưa ghi về'}` : '';
}

/**
 * Phiếu: need là số món phải mua (không tính món lấy kho), done là số món đã về đủ, dues là mốc báo trễ của các món còn chờ,
 * cost là tổng tiền, unpriced là số món phải mua chưa có giá. received là số món phải mua đã nhận đủ, unreceived là số món về mà chưa nhận.
 */
export function requestStatus(lines, header = {}, receipts = {}, orders = {}) {
  const named = lines.filter((l) => l.name);
  const s = named.map(statusOf);
  const count = (x) => s.filter((v) => v === x).length;
  const need = s.length - count('stock');
  const done = count('done');
  const status = !s.length ? 'empty' : done === need ? 'done' : done || count('part') || count('ordered') || named.some((l) => orders[l.uid]?.open > 0) ? 'doing' : 'todo';
  return {
    need, done, status,
    received: named.filter((l) => !fromStock(l) && receivedOf(l, receipts) >= total(l) && receivedOf(l, receipts) > 0).length,
    unreceived: named.filter((l) => isUnreceived(l, receivedOf(l, receipts))).length,
    dues: named.filter(isPending).map((l) => alertDay(l, header, orders[l.uid])).filter(Boolean).sort(),
    cost: named.reduce((n, l) => n + costOf(l), 0), unpriced: named.filter(lacksPrice).length,
  };
}
/** Trạng thái hiện ra của một phiếu: chưa gửi mua hàng thì là đang soạn, không xét đã mua tới đâu. */
export const shownStatus = (r) => (r.sentAt ? r.status : 'draft');
export const REQUEST_STATUS = { draft: 'Đang soạn', empty: 'Chưa có món', todo: 'Chưa mua', doing: 'Đang mua', done: 'Đã đủ' };

/** Tên dự án chỉ khác hoa thường, dấu hay khoảng trắng thì coi là một dự án. */
export const projectKey = (name) => fold(name).replace(/\s+/g, ' ').trim();

/** Gom phiếu theo dự án. saved: dự án đã tạo sẵn, có thể chưa có phiếu nào. Dự án có hoạt động mới nhất đứng trước. */
/** Tên phiếu: tên người dùng đặt, chưa đặt thì là số phiếu. */
export const requestName = (id, title) => title || `Phiếu #${id}`;

export function groupProjects(requests, saved, stock = []) {
  const groups = new Map(saved.map((p) => [projectKey(p.name), { name: p.name, closed: p.closed, at: p.createdAt, requests: [] }]));
  for (const r of requests) {
    const key = projectKey(r.header.project);
    if (!groups.has(key)) groups.set(key, { name: r.header.project, closed: false, at: '', requests: [] });
    const g = groups.get(key);
    g.requests.push(r);
    if (r.updatedAt > g.at) g.at = r.updatedAt;
  }
  for (const { name, gone } of stock) {
    const key = projectKey(name);
    if (!groups.has(key)) groups.set(key, { name, closed: false, at: '', requests: [], gone });
  }
  return [...groups.values()].sort((a, b) => (a.name === '') - (b.name === '') || b.at.localeCompare(a.at));
}
/** Đường tới trang một dự án. tab: 'phieu', 'kho', 'nhap', 'xuat'; trống thì trang tự chọn. find: chữ tìm sẵn trong thẻ đó. */
export const projectLink = (name, tab = '', find = '') => `#/project/${encodeURIComponent(name)}${tab && `/${tab}`}${tab && find && `/${encodeURIComponent(find)}`}`;
