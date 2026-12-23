import { h, icon, api, dmy, today, openDialog } from './util.js';
import { sameItem } from './match.js';

let rows = [];
let recentDays = 30;
export async function loadHistory(days) {
  if (days) recentDays = days;
  rows = await api('GET', '/api/history').catch(() => []);
}

/** Các lần món này có trong phiếu, mới nhất trước. */
export const historyOf = (item, exceptRequest) => (item.variantId || item.code ? rows.filter((r) => r.requestId !== exceptRequest && sameItem(item, r)) : []);

const daysAgo = (iso) => Math.round((new Date(today()) - new Date(iso)) / 864e5);
const ago = (iso) => { const n = daysAgo(iso); return n <= 0 ? 'hôm nay' : n === 1 ? 'hôm qua' : `${n} ngày trước`; };

/** Cảnh báo mua trùng: món đã có trong phiếu khác gần đây. Dòng ghi "Tồn kho" là lấy từ kho, không tính. */
export function repeatTag(item, exceptRequest) {
  const recent = historyOf(item, exceptRequest).filter((r) => daysAgo(r.date) <= recentDays && r.note.trim().toLowerCase() !== 'tồn kho');
  if (!recent.length) return null;
  const label = `Đã có trong phiếu ${recent[0].project || 'chưa đặt tên'}, ${ago(recent[0].date)}`;
  return h('button', { type: 'button', class: 'pill warn', title: label, 'aria-label': label, onclick: () => historyDialog(item, exceptRequest) }, icon('history'), `Đã đề nghị · ${ago(recent[0].date)}`);
}

export function historyDialog(item, exceptRequest) {
  const list = historyOf(item, exceptRequest);
  const units = new Set(list.map((r) => r.unit.toLowerCase()).filter(Boolean));
  const sum = Math.round(list.reduce((n, r) => n + r.total, 0) * 1e6) / 1e6;
  const dlg = openDialog(item.name, 'mid',
    list.length ? [
      h('div', { class: 'stats' },
        h('div', {}, h('b', {}, list.length), h('span', {}, 'lần')),
        units.size < 2 && h('div', {}, h('b', {}, sum), h('span', {}, list[0].unit || 'tổng')),
        h('div', {}, h('b', {}, dmy(list[0].date).slice(0, 5)), h('span', {}, 'gần nhất'))),
      h('div', { class: 'hist' }, list.map((r) => h('a', { href: `#/request/${r.requestId}`, onclick: () => dlg.close() },
        h('time', {}, dmy(r.date)), h('span', { class: 'grow' }, h('b', {}, r.project || 'Chưa đặt tên'), h('small', {}, [r.requester, r.note].filter(Boolean).join(' · '))),
        h('strong', {}, r.total), h('small', {}, r.unit)))),
    ] : h('div', { class: 'empty' }, icon('history'), h('p', {}, 'Chưa có trong phiếu nào')));
}
