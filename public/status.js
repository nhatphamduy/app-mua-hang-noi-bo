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

/** Thành tiền của một dòng. Hàng lấy kho không tốn tiền mua. */
export const costOf = (l) => (fromStock(l) ? 0 : Math.round((Number(l.price) || 0) * total(l)));

/**
 * Phiếu: need là số món phải mua (không tính món lấy kho), done là số món đã về đủ, dues là hạn giao của các món còn chờ,
 * cost là tổng tiền, unpriced là số món phải mua chưa có giá.
 */
export function requestStatus(lines, header = {}) {
  const named = lines.filter((l) => l.name);
  const s = named.map(statusOf);
  const count = (x) => s.filter((v) => v === x).length;
  const need = s.length - count('stock');
  const done = count('done');
  const status = !s.length ? 'empty' : done === need ? 'done' : done || count('part') || count('ordered') ? 'doing' : 'todo';
  return {
    need, done, status,
    dues: named.filter(isPending).map((l) => dueOf(l, header)).filter(Boolean).sort(),
    cost: named.reduce((n, l) => n + costOf(l), 0), unpriced: named.filter((l) => !fromStock(l) && !(l.price > 0)).length,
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

export function groupProjects(requests, saved) {
  const groups = new Map(saved.map((p) => [projectKey(p.name), { name: p.name, closed: p.closed, at: p.createdAt, requests: [] }]));
  for (const r of requests) {
    const key = projectKey(r.header.project);
    if (!groups.has(key)) groups.set(key, { name: r.header.project, closed: false, at: '', requests: [] });
    const g = groups.get(key);
    g.requests.push(r);
    if (r.updatedAt > g.at) g.at = r.updatedAt;
  }
  return [...groups.values()].sort((a, b) => (a.name === '') - (b.name === '') || b.at.localeCompare(a.at));
}
