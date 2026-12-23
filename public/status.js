// Trạng thái mua của từng dòng, từng phiếu, từng dự án. Suy ra từ chính các cột của form nên xuất Excel rồi đọc lại vẫn còn.
import { fold } from './util.js';

export const total = (l) => Math.round((Number(l.qty) || 0) * (Number(l.sets) || 1) * 1e6) / 1e6;
export const ORDERED = 'Đã đặt';
export const noteParts = (note) => String(note || '').split(/\.\s+|\n/).map((x) => x.trim()).filter(Boolean);
const has = (l, words) => noteParts(l.note).some((x) => x.toLowerCase() === words.toLowerCase());
export const withoutOrdered = (note) => noteParts(note).filter((x) => x.toLowerCase() !== ORDERED.toLowerCase());

/** Dòng lấy từ kho, không phải mua. */
export const fromStock = (l) => has(l, 'tồn kho');

export const statusOf = (l) => (l.issued >= total(l) && l.issued > 0 ? 'done' : l.issued > 0 ? 'part' : fromStock(l) ? 'stock' : has(l, ORDERED) ? 'ordered' : 'todo');

/** Phiếu: need là số món phải mua (không tính món lấy kho), done là số món đã về đủ. */
export function requestStatus(lines) {
  const s = lines.filter((l) => l.name).map(statusOf);
  const count = (x) => s.filter((v) => v === x).length;
  const need = s.length - count('stock');
  const done = count('done');
  const status = !s.length ? 'empty' : done === need ? 'done' : done || count('part') || count('ordered') ? 'doing' : 'todo';
  return { need, done, status };
}
export const REQUEST_STATUS = { empty: 'Chưa có món', todo: 'Chưa mua', doing: 'Đang mua', done: 'Đã đủ' };

/** Tên dự án chỉ khác hoa thường, dấu hay khoảng trắng thì coi là một dự án. */
export const projectKey = (name) => fold(name).replace(/\s+/g, ' ').trim();

/** Gom phiếu theo dự án. saved: dự án đã tạo sẵn, có thể chưa có phiếu nào. Dự án có hoạt động mới nhất đứng trước. */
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
