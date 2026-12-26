import { h, icon, iconBtn, api, apiSince, dmy, today, money, openDialog, toast } from './util.js';
import { codeKey, sameItem } from './match.js';
import { fromStock } from './status.js';
import { unitKey, unitOf } from './units.js';

/** Nhãn "Hay dùng" tự có khi mã nằm trong ít nhất ngần này phiếu, trong ngần này tháng gần nhất. */
export const FREQUENT_REQUESTS = 3;
export const FREQUENT_MONTHS = 6;

let rows = [];
let frequent = new Map();
let byVariant = new Map();
let byCode = new Map();
let recentDays = 30;
let tag = '';
export async function loadHistory(days) {
  if (days) recentDays = days;
  // Nhãn "Hay dùng" tính theo ngày hôm nay nên lần nào cũng tính lại.
  frequent = new Map();
  let got;
  try { got = await apiSince('/api/history', tag); } catch { got = { data: [], tag: '' }; }
  if (!got) return;
  ({ data: rows, tag } = got);
  // Tra theo mã thay vì dò cả lịch sử cho từng món.
  byVariant = Map.groupBy(rows.filter((r) => r.variantId), (r) => r.variantId);
  byCode = Map.groupBy(rows.filter((r) => r.code), (r) => codeKey(r.code));
  frequent = new Map();
}

/** Lùi n tháng, ngày 31 lùi về tháng ngắn thì lấy ngày cuối tháng đó. */
export function monthsBefore(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - n, Math.min(d, last))).toISOString().slice(0, 10);
}
/** Số phiếu có mã này từ ngày since. Dòng đã nối với một mã thì chỉ tính cho đúng mã đó, vì nhiều mã khác màu có thể chung mã hàng. */
export function countRequests(v, list, since) {
  return new Set(list.filter((r) => r.date >= since && (r.variantId ? r.variantId === v.id : sameItem({ ...v, variantId: v.id }, r))).map((r) => r.requestId)).size;
}
function autoFrequent(v) {
  if (!frequent.has(v.id)) {
    const near = [...(byVariant.get(v.id) || []), ...((v.code && byCode.get(codeKey(v.code))) || []).filter((r) => !r.variantId)];
    frequent.set(v.id, near.length >= FREQUENT_REQUESTS && countRequests(v, near, monthsBefore(today(), FREQUENT_MONTHS)) >= FREQUENT_REQUESTS);
  }
  return frequent.get(v.id);
}
/** Mã hay dùng: người dùng đã gắn hoặc bỏ nhãn thì theo người dùng, chưa thì app tự tính. */
export const isFrequent = (v) => (v.pin ? v.pin > 0 : autoFrequent(v));
export const frequentTag = (on) => on && h('span', { class: 'hot', title: 'Hay dùng' }, icon('star'), 'Hay dùng');
/** Nút gắn, bỏ nhãn "Hay dùng" của một mã. done: chạy sau khi lưu xong. */
export function frequentButton(v, done) {
  const on = isFrequent(v);
  const label = on ? 'Bỏ nhãn Hay dùng' : 'Gắn nhãn Hay dùng';
  const btn = iconBtn('star', label, async () => {
    btn.disabled = true;
    // Lựa chọn trùng với kết quả app tự tính thì trả về tự tính.
    const pin = !on === autoFrequent(v) ? 0 : on ? -1 : 1;
    try { await api('PUT', `/api/variants/${v.id}/pin`, { pin }); v.pin = pin; toast(on ? 'Đã bỏ nhãn Hay dùng' : 'Đã gắn nhãn Hay dùng'); await done(); } catch (e) { btn.disabled = false; toast(e.message, { bad: true }); }
  }, `star${on ? ' on' : ''}`);
  btn.setAttribute('aria-pressed', String(on));
  return btn;
}

/** Các lần món này có trong phiếu, mới nhất trước. */
export function historyOf(item, exceptRequest) {
  const near = new Set([...(byVariant.get(item.variantId) || []), ...((item.code && byCode.get(codeKey(item.code))) || [])]);
  return [...near].filter((r) => r.requestId !== exceptRequest && sameItem(item, r)).sort((a, b) => b.date.localeCompare(a.date) || b.requestId - a.requestId);
}

export const suppliers = () => rows.map((r) => r.supplier);
/** Lần mua gần nhất có ghi giá của món này. Giá cả bộ và giá mua lẻ nhớ riêng: item.bundle là khóa của bộ, trống là mua lẻ. */
export const lastPrice = (item, exceptRequest) => historyOf(item, exceptRequest).find((r) => r.price > 0 && (r.bundle || '') === (item.bundle || '')) || null;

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
  const units = new Set(list.map((r) => unitKey(r.unit)).filter(Boolean));
  const sum = Math.round(list.reduce((n, r) => n + r.total, 0) * 1e6) / 1e6;
  const dlg = openDialog(item.name, 'mid',
    list.length ? [
      h('div', { class: 'stats' },
        h('div', {}, h('b', {}, list.length), h('span', {}, 'lần')),
        units.size < 2 && h('div', {}, h('b', {}, sum), h('span', {}, unitOf(list[0].unit) || 'tổng')),
        h('div', {}, h('b', {}, dmy(list[0].date).slice(0, 5)), h('span', {}, 'gần nhất'))),
      h('div', { class: 'hist' }, list.map((r) => h('a', { href: `#/request/${r.requestId}`, onclick: () => dlg.close() },
        h('time', {}, dmy(r.date)), h('span', { class: 'grow' }, h('b', {}, r.project || 'Chưa đặt tên'), h('small', {}, [r.requester, r.price > 0 && `${money(r.price)}${r.bundle ? ' cả bộ' : ''}${r.supplier ? `, ${r.supplier}` : ''}`, r.note].filter(Boolean).join(' · '))),
        h('strong', {}, r.total), h('small', {}, unitOf(r.unit))))),
    ] : h('div', { class: 'empty' }, icon('history'), h('p', {}, 'Chưa có trong phiếu nào')));
}
