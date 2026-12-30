// Các mảnh dùng chung của những trang kho.
import { h, icon, iconBtn, toast, thumb, dmy, fold, openDialog, confirmBox, enterMovesDown, api, whenFree } from './util.js';
import { newId } from './line-id.js';
import { can, me, work } from './session.js';
import { WORK } from './roles.js';

/** Tên nhớ riêng cho từng vai trò: một máy có thể vừa gửi yêu cầu vừa xác nhận xuất, và hai việc là của hai người. */
const nameKey = () => `dnmh-kho-ten-${work.role}`;
/** Hàng không thuộc dự án nào, gồm tồn đầu lấy từ Google Sheet. */
export const NO_PROJECT = 'Kho chung';
export const num = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
export const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, { bad: true }); return undefined; } };
export const roleName = (role) => WORK.find(([k]) => k === role)?.[1] || '';
/** "14:30 ngày 05/01" cho giờ cần hàng dạng 2027-01-05T14:30. */
export const moment = (v) => (v ? `${v.slice(11, 16)} ngày ${dmy(v)}` : '');
export const stamp = (iso) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const has = (query, ...texts) => { const all = fold(texts.join(' ')); return fold(query).split(/\s+/).filter(Boolean).every((w) => all.includes(w)); };
export const chip = (on, label, n, onclick) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick }, label, ' ', h('b', {}, n));
/** label: tìm được những gì, ghi ngay trong ô. value: chữ tìm sẵn. */
export const searchBox = (label, onInput, value = '') => h('div', { class: 'search kho-search', style: `width:${label.length * 8 + 62}px` }, icon('search'), h('input', { class: 'in', type: 'search', value, placeholder: label, 'aria-label': label, oninput: (e) => onInput(e.target.value) }));
export const empty = (img, text, ...more) => h('div', { class: 'empty' }, icon(img), h('p', {}, text), more);
/** Ảnh lấy theo mã. Không có ảnh thì Thủ kho thấy chữ "Không có ảnh", vai trò khác để trống. */
export const pic = (x) => (x.image || can.keep ? thumb(x.image, '', x.name) : h('span', { class: 'no-pic' }));
export const ident = (x) => [h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code)), x.spec && h('div', { class: 'sub', title: x.spec }, x.spec)];
export const field = (label, input, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, label), input);

/** Tên người làm. Đã đăng nhập thì máy chủ tự ghi tên tài khoản; chưa thì hỏi một lần rồi nhớ trên trình duyệt này. */
export function myName() {
  let last = '';
  try { last = localStorage.getItem(nameKey()) || (work.role === 'request' && JSON.parse(localStorage.getItem('dnmh-me'))?.requester) || ''; } catch { /* chưa lập phiếu lần nào */ }
  const input = me.user ? null : h('input', { class: 'in', value: last, required: true, maxlength: 100, list: 'dl-person', placeholder: 'Họ tên của bạn' });
  return {
    input,
    get value() { if (input) localStorage.setItem(nameKey(), input.value.trim()); return { by: input?.value.trim() || '', role: work.role }; },
  };
}
const watching = new Set();
/** Dữ liệu vừa đổi, có thể từ máy khác: các trang kho đang mở lấy số mới khi người dùng rảnh tay. */
export const khoChanged = () => { for (const f of [...watching]) f(); };
/** Theo dõi cho tới khi rời trang. box: phần tử của trang đó. */
export function onKho(box, reload) {
  const again = () => { if (box.isConnected) whenFree(box, reload); else watching.delete(again); };
  watching.add(again);
}

const WRITE_WAIT_MS = 20_000;
/**
 * Hàm ghi vào sổ kho cho một cửa sổ. Mọi lần bấm của cửa sổ đó mang cùng một mã, nên mất mạng rồi bấm lại cũng chỉ ghi một lần.
 */
export function writer() {
  const key = newId() + newId();
  return async (url, body) => {
    try { return await api('POST', url, { ...body, key }, '', { wait: WRITE_WAIT_MS }); } catch (e) {
      if (e.status === 0) e.message = 'Mất kết nối với máy chạy app nên chưa biết đã ghi hay chưa. Cứ để cửa sổ này mở, có mạng lại thì bấm lần nữa: app không ghi hai lần.';
      throw e;
    }
  };
}
/**
 * Hộp thoại có biểu mẫu: gửi được thì đóng và trả về kết quả, lỗi thì báo ngay trong hộp.
 * unsaved(): trả về câu hỏi khi đóng sẽ mất phần đang làm dở, trống thì đóng luôn. Muốn đổi cả tên hộp và chữ trên nút thì trả về { title, message, action }.
 */
export function formDialog(title, cls, action, make, submit, { unsaved } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { class: `btn ${action.danger ? 'danger' : 'primary'}` }, icon(action.icon), action.label);
    const form = h('form', { class: 'kho-form', onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try { result = await submit() ?? true; dlg.close(); } catch (x) { err.textContent = x.message; go.disabled = false; }
    } }, make({ go, err }), h('div', { class: 'ask-foot sticky' }, err, go));
    enterMovesDown(form);
    const dlg = openDialog(title, cls, form);
    dlg.addEventListener('close', () => resolve(result));
    // Không có dòng này thì con trỏ nằm ở nút Đóng, gõ vào không ra gì. Điện thoại thì để yên, kẻo bàn phím che nửa màn hình.
    if (matchMedia('(pointer: fine)').matches) [...form.querySelectorAll('input:not([type=checkbox]),textarea')].find((x) => !x.value)?.focus();
    if (!unsaved) return;
    const leave = async () => { const ask = unsaved(); const { title: head = 'Bỏ bản nháp này?', message = ask, action: yes = 'Bỏ' } = ask || {}; if (!ask || await confirmBox(head, message, yes, { cancel: 'Ở lại' })) dlg.close(); };
    dlg.querySelector('.dlg-head .icon').replaceWith(iconBtn('close', 'Đóng', leave));
    dlg.addEventListener('cancel', (e) => { if (e.target !== dlg) return; e.preventDefault(); leave(); });
  });
}
