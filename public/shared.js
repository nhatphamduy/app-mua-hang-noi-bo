// Máy này đã nối danh sách thiết bị chung hay chưa.
import { h, icon, api } from './util.js';
import { can } from './session.js';

// Chưa hỏi được máy chủ thì coi như đã nối, để không báo nhầm.
let connected = true;
export async function sharedOn() {
  try { ({ connected } = await api('GET', '/api/shared')); } catch { /* giữ câu trả lời trước */ }
  return connected;
}

/** Dòng nhắc ở trang Thiết bị khi máy chưa nối, chỉ cho người nối được. */
export function sharedNotice() {
  const box = h('div');
  const draw = () => box.replaceChildren(...(connected || !can.admin ? [] : [h('div', { class: 'banner' }, icon('link'),
    h('span', {}, 'Máy này chưa nối danh sách thiết bị chung, nên không nhận món và ảnh từ máy khác'),
    h('a', { class: 'btn primary', href: '#/settings/chung' }, 'Nối ngay'))]));
  draw();
  sharedOn().then(draw);
  return box;
}
