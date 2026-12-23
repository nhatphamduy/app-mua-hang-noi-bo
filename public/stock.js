import { h, icon, iconBtn, api, toast, fold, openDialog } from './util.js';
import { codeKey, nearCode } from './match.js';

/** Số tồn kho lần đọc gần nhất. Mất kết nối thì items rỗng, app chạy như không có kho. */
export const stock = { connected: false, error: '', at: '', link: '', items: [], byId: new Map(), byCode: new Map() };

function take(data) {
  Object.assign(stock, { error: '', at: '', items: [] }, data);
  stock.byId = new Map(stock.items.map((i) => [i.id, i]));
  stock.byCode = Map.groupBy(stock.items, (i) => codeKey(i.code));
}
export async function loadStock(refresh = false) {
  try { take(await api('GET', `/api/stock${refresh ? '?refresh' : ''}`)); } catch (e) { take({ connected: false, error: e.message }); }
}

/** Hàng trong kho chắc chắn là lựa chọn này: người dùng đã xác nhận, hoặc trùng mã. */
export function stockOf(deviceName, v) {
  if (!stock.connected || !v) return null;
  if (v.stockId) return stock.byId.get(v.stockId) || null;
  const same = stock.byCode.get(codeKey(v.code)) || [];
  if (v.code && same.length === 1) return same[0];
  return same.find((i) => fold(i.name).trim() === fold(deviceName).trim()) || null;
}

/** Hàng có mã gần giống. Chỉ để gợi ý, người dùng phải xác nhận mới tính là một món. */
export function similarStock(deviceName, v) {
  if (!stock.connected || !v || v.stockId || stockOf(deviceName, v)) return [];
  return stock.items.filter((i) => i.qty > 0 && nearCode(v.code, i.code)).slice(0, 4);
}

/** Sheet chỉ ghi số nhập và có ghi chú xuất kho: số này chưa chắc là số còn lại. */
export const unsure = (i) => i.qty === null || Boolean(i.fromReceived && i.note && i.qty > 0);
export const stockText = (i) => `Kho ${i.qty ?? '?'}`;
const stockTitle = (i) => [i.qty === null ? 'Kho chưa ghi số lượng' : i.qty > 0 ? `Kho còn ${i.qty}` : 'Kho hết hàng', unsure(i) && 'cần kiểm tra'].filter(Boolean).join(', ');
export function stockTag(i, onclick) {
  if (!i) return null;
  const props = { class: `pill ${unsure(i) ? 'warn' : i.qty > 0 ? 'good' : ''}`, title: stockTitle(i), 'aria-label': stockTitle(i) };
  return h(onclick ? 'button' : 'span', onclick ? { ...props, type: 'button', onclick } : props, icon(unsure(i) ? 'alert' : 'box'), stockText(i));
}

/** Chi tiết một món trong kho. */
export const stockCard = (i, action) => h('div', { class: `stock-card${unsure(i) ? ' warn' : ''}` },
  h('b', { class: 'big-number' }, i.qty ?? '?'),
  h('div', {},
    h('h3', {}, i.name), h('p', { class: 'code' }, i.code),
    unsure(i) && h('p', { class: 'warn-text' }, icon('alert'), i.qty === null ? 'Sheet chưa ghi số lượng' : 'Đây là số nhập, Sheet chưa ghi số còn lại. Hãy kiểm tra kho.'),
    i.boxes.length > 0 && h('p', {}, `Thùng ${i.boxes.join(', ')}`),
    i.note && h('p', { class: 'knote' }, i.note)),
  action);
export const stockDialog = (i) => openDialog('Tồn kho', 'small', stockCard(i));

export function stockStatus(onChange) {
  const box = h('div', { class: 'stock-status' });
  const reload = async (e) => {
    e.currentTarget.disabled = true;
    await loadStock(true);
    await onChange();
    draw();
    if (!stock.connected) toast(stock.error, { bad: true });
  };
  const draw = () => box.replaceChildren(
    h('span', { class: `dot${stock.connected ? ' on' : ''}` }),
    h('span', { class: 'grow' }, stock.connected ? `Kho ${new Date(stock.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : stock.link ? 'Mất kết nối kho' : 'Chưa nối kho'),
    iconBtn('refresh', 'Đọc lại kho', reload),
    iconBtn('link', 'Đổi link Google Sheet', async () => { if (await linkDialog()) { await onChange(); draw(); } }));
  draw();
  return { box, draw };
}

function linkDialog() {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'in', value: stock.link, placeholder: 'https://docs.google.com/spreadsheets/d/…', autofocus: true });
    const err = h('span', { class: 'err', role: 'alert' });
    const dlg = h('dialog', { class: 'mid', onclose: () => { dlg.remove(); resolve(done); } },
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        try {
          const r = await api('PUT', '/api/stock', { link: input.value });
          take(r);
          done = true;
          if (r.connected || !r.link) { dlg.close(); toast(r.link ? `Đã nối kho, đọc được ${r.items.length} món` : 'Đã ngắt kho'); } else err.textContent = r.error;
        } catch (x) { err.textContent = x.message; }
      } },
      h('div', { class: 'dlg-head' }, h('h2', {}, 'Link tồn kho')),
      h('div', { class: 'dlg-body' }, h('label', { class: 'field' }, h('span', {}, 'Mở đúng trang tính rồi chép link'), input)),
      h('div', { class: 'dlg-foot' }, err, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Hủy'), h('button', { class: 'btn primary' }, 'Lưu'))));
    document.body.append(dlg);
    dlg.showModal();
  });
}
