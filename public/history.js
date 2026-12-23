import { h, icon, api, dmy, today, money, openDialog } from './util.js';
import { codeKey, sameItem } from './match.js';
import { fromStock } from './status.js';

let rows = [];
let byVariant = new Map();
let byCode = new Map();
let recentDays = 30;
export async function loadHistory(days) {
  if (days) recentDays = days;
  rows = await api('GET', '/api/history').catch(() => []);
  // Tra theo mã thay vì dò cả lịch sử cho từng món.
  byVariant = Map.groupBy(rows.filter((r) => r.variantId), (r) => r.variantId);
  byCode = Map.groupBy(rows.filter((r) => r.code), (r) => codeKey(r.code));
}

/** Các lần món này có trong phiếu, mới nhất trước. */
export function historyOf(item, exceptRequest) {
  const near = new Set([...(byVariant.get(item.variantId) || []), ...((item.code && byCode.get(codeKey(item.code))) || [])]);
  return [...near].filter((r) => r.requestId !== exceptRequest && sameItem(item, r)).sort((a, b) => b.date.localeCompare(a.date) || b.requestId - a.requestId);
}

export const suppliers = () => rows.map((r) => r.supplier);
/** Lần mua gần nhất có ghi giá của món này. */
export const lastPrice = (item, exceptRequest) => historyOf(item, exceptRequest).find((r) => r.price > 0) || null;

const daysAgo = (iso) => Math.round((new Date(today()) - new Date(iso)) / 864e5);
const ago = (iso) => { const n = daysAgo(iso); return n <= 0 ? 'hôm nay' : n === 1 ? 'hôm qua' : `${n} ngày trước`; };

/** Cảnh báo mua trùng: món đã có trong phiếu khác gần đây. Dòng ghi "Tồn kho" là lấy từ kho, không tính. */
export function repeatTag(item, exceptRequest) {
  const recent = historyOf(item, exceptRequest).filter((r) => daysAgo(r.date) <= recentDays && !fromStock(r));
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
        h('time', {}, dmy(r.date)), h('span', { class: 'grow' }, h('b', {}, r.project || 'Chưa đặt tên'), h('small', {}, [r.requester, r.price > 0 && `${money(r.price)}${r.supplier ? `, ${r.supplier}` : ''}`, r.note].filter(Boolean).join(' · '))),
        h('strong', {}, r.total), h('small', {}, r.unit)))),
    ] : h('div', { class: 'empty' }, icon('history'), h('p', {}, 'Chưa có trong phiếu nào')));
}
