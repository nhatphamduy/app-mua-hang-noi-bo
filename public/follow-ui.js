// Dấu ở món đã đổi theo mục Thiết bị sau khi phiếu gửi đi, và hộp cho người dùng chọn với phiếu cũ.
import { h, icon, dmy, thumb, openDialog } from './util.js';
import { unsureOf, wasOf } from './follow.js';

const show = ({ key }, value) => (key === 'image' ? thumb(value, '', '') : h('span', {}, value || 'trống'));
const table = (rows, before, after) => h('table', { class: 'follow-table' }, h('thead', {}, h('tr', {}, ['', before, after].map((x) => h('th', {}, x)))),
  h('tbody', {}, rows.map((x) => h('tr', {}, h('th', {}, x.label), h('td', {}, show(x, x.from)), h('td', {}, show(x, x.to))))));

/** Nhãn ở món vừa đổi theo thiết bị, bấm để xem thông tin cũ. seen: bỏ dấu, không có thì chỉ xem. */
export function followPill(l, seen) {
  const rows = wasOf(l);
  if (!rows.length) return false;
  const old = rows.filter((x) => !['image', 'link'].includes(x.key)).map((x) => `${x.label}: ${x.from || 'trống'}`).join(' · ');
  return h('button', { type: 'button', class: 'pill warn', title: ['Trước đó là', old || 'ảnh, link khác'].join(' '), 'aria-label': `${l.name} đã đổi theo mục Thiết bị, xem thông tin cũ`, onclick: () => {
    const dlg = openDialog('Đã đổi theo mục Thiết bị', 'mid', h('p', { class: 'muted' }, `Ngày ${dmy(l.was.at)} thiết bị này được sửa nên món trong phiếu đổi theo. Số lượng, giá, ghi chú, ngày giữ nguyên.`), table(rows, 'Trước', 'Bây giờ'),
      h('div', { class: 'ask-foot' }, seen && h('button', { type: 'button', class: 'btn', onclick: () => { dlg.close(); seen(); } }, 'Đã xem, bỏ dấu')));
  } }, icon('refresh'), `Đã đổi ${dmy(l.was.at).slice(0, 5)}`);
}

/** Dải nhắc ở đầu phiếu đã gửi khi có món vừa đổi. seen: bỏ mọi dấu. */
export const followBar = (lines, { byFile, excel, seen }) => {
  const n = lines.filter((l) => wasOf(l).length).length;
  return n > 0 && h('div', { class: 'follow-bar' }, icon('refresh'), h('p', {}, `${n} món đã đổi theo mục Thiết bị.`, byFile && ' File Excel gửi trước đó là bản cũ, nhớ gửi lại.'),
    byFile && h('button', { type: 'button', class: 'btn', onclick: excel }, icon('file'), 'Xuất Excel'), seen && h('button', { type: 'button', class: 'btn', onclick: seen }, 'Đã xem'));
};

/** Dải nhắc ở phiếu lập từ trước khi app nối bằng mã ẩn. list: [{ l, now }]. choose(take): áp dụng cho mọi món trong hộp. */
export const unsureBar = (list, choose) => list.length > 0 && h('div', { class: 'follow-bar' }, icon('alert'), h('p', {}, `${list.length} món đang ghi khác mục Thiết bị.`),
  h('button', { type: 'button', class: 'btn', onclick: () => {
    const pick = (take) => () => { dlg.close(); choose(take); };
    const dlg = openDialog('Khác với mục Thiết bị', 'mid', h('p', { class: 'muted' }, 'Các món này có từ bản app trước nên app không biết là bạn tự sửa trong phiếu hay phiếu chưa kịp đổi. Chọn một lần, về sau phiếu tự cập nhật.'),
      list.map(({ l, now }) => h('section', { class: 'follow-item' }, h('b', {}, [l.name, l.code].filter(Boolean).join(' · ')), table(unsureOf(l, now), 'Trong phiếu', 'Ở mục Thiết bị'))),
      h('div', { class: 'ask-foot' }, h('button', { type: 'button', class: 'btn', onclick: pick(false) }, 'Giữ như phiếu'), h('button', { type: 'button', class: 'btn primary', onclick: pick(true) }, icon('check'), 'Lấy theo thiết bị')));
  } }, 'Xem và chọn'));
