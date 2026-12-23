import { h, icon, iconBtn, api, toast, thumb, stepper, openDialog, confirmBox } from './util.js';

const pics = (lines) => h('div', { class: 'pics' }, lines.slice(0, 4).map((l) => thumb(l.image, 'mid', l.name)));

/** Danh sách bộ mẫu. onAdd(lines): thêm cả bộ vào phiếu. current: các dòng của phiếu đang mở. */
export async function kitsDialog(current, onAdd) {
  let kits = await api('GET', '/api/kits');
  const body = h('div', { class: 'kits' });
  const usable = current.filter((l) => l.name.trim());
  const dlg = openDialog('Bộ mẫu', '', body);
  const remove = async (k) => {
    if (!await confirmBox('Xóa bộ mẫu?', k.name, 'Xóa')) return;
    try { kits = await api('DELETE', `/api/kits/${k.id}`); draw(); } catch (e) { toast(e.message, { bad: true }); }
  };
  const draw = () => body.replaceChildren(
    ...kits.map((k) => {
      let times = 1;
      return h('article', { class: 'kit' }, pics(k.lines), h('div', { class: 'kit-name' }, h('b', {}, k.name), h('small', {}, `${k.lines.length} món`), iconBtn('trash', `Xóa bộ ${k.name}`, () => remove(k), 'del')),
        h('details', {}, h('summary', {}, 'Xem'), h('ul', {}, k.lines.map((l) => h('li', {}, h('span', {}, [l.name, l.code].filter(Boolean).join(' · ')), h('b', {}, l.qty * l.sets))))),
        h('div', { class: 'kit-add' }, stepper(() => times, (n) => { times = n; }, `số bộ ${k.name}`),
          h('button', { type: 'button', class: 'btn primary', onclick: () => { if (!(times > 0)) return; dlg.close(); onAdd(k.lines.map((l) => ({ ...l, qty: l.qty * times }))); toast(`Đã thêm bộ "${k.name}"`); } }, icon('plus'), 'Thêm')));
    }),
    usable.length ? h('button', { type: 'button', class: 'kit new', onclick: () => saveKit(usable, (x) => { kits = x; draw(); }) }, icon('plus'), 'Lưu phiếu này thành bộ')
      : !kits.length && h('div', { class: 'empty' }, icon('kit'), h('p', {}, 'Thêm thiết bị vào phiếu, rồi lưu thành bộ tại đây.')) || '');
  draw();
}

function saveKit(lines, done) {
  const chosen = new Set(lines);
  const name = h('input', { class: 'in', placeholder: 'Ví dụ: Tủ điện PLC', 'aria-label': 'Tên bộ', required: true });
  const dlg = openDialog('Lưu bộ mẫu', 'mid', h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      done(await api('POST', '/api/kits', { name: name.value, lines: lines.filter((l) => chosen.has(l)) }));
      dlg.close();
      toast('Đã lưu bộ mẫu');
    } catch (x) { toast(x.message, { bad: true }); }
  } }, name,
  h('div', { class: 'picklist' }, lines.map((l) => h('label', {}, h('input', { type: 'checkbox', checked: true, onchange: (e) => (e.target.checked ? chosen.add(l) : chosen.delete(l)) }),
    thumb(l.image, '', l.name), h('span', { class: 'grow' }, l.name, h('small', {}, l.code)), h('b', {}, l.qty * l.sets)))),
  h('div', { class: 'dlg-foot' }, h('button', { class: 'btn primary' }, icon('check'), 'Lưu'))));
  name.focus();
}
