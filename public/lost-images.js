// "Lấy lại ảnh": bảng xem trước các món đang thiếu ảnh mà app tìm lại được ảnh cũ trên máy, xem lib/lost-images.js. Bấm mới ghi.
import { h, icon, api, toast, openDialog, thumb } from './util.js';
import { loadCatalog } from './catalog.js';

/** Các món tìm lại được ảnh, từ lần tìm gần nhất. */
export const lostImages = [];
export async function findLostImages() {
  lostImages.splice(0, Infinity, ...await api('GET', '/api/variants/lost-images'));
  return lostImages.length;
}

const sourceOf = ({ from, at }) => ({ backup: `Bản sao lưu ngày ${new Date(at).toLocaleDateString('vi-VN')}`, request: `Phiếu #${at}`, app: 'Ảnh có sẵn của app' })[from];

/** changed: vẽ lại trang khi danh mục đổi. */
export function lostDialog(changed) {
  const items = [...lostImages];
  const picked = new Set(items.map((x) => x.id));
  const err = h('span', { class: 'err', role: 'alert' });
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    go.disabled = true;
    err.textContent = '';
    try {
      const { count } = await api('POST', '/api/variants/lost-images', { take: [...picked], skip: items.filter((x) => !picked.has(x.id)).map((x) => x.id) });
      await loadCatalog();
      await findLostImages();
      dlg.close();
      changed();
      toast(count ? `Đã lấy lại ảnh cho ${count} món` : 'Đã bỏ qua');
    } catch (e) { err.textContent = e.message; draw(); }
  } });
  const all = h('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả', onchange: () => { picked.clear(); if (all.checked) for (const x of items) picked.add(x.id); draw(); } });
  const count = h('small');
  const rows = items.map((x) => {
    const box = h('input', { type: 'checkbox', 'aria-label': `Lấy lại ảnh cho ${x.name}`, onchange: () => { if (box.checked) picked.add(x.id); else picked.delete(x.id); draw(); } });
    return { x, box, node: h('label', { class: 'assign-item' }, box, thumb(x.image, 'mid', x.name), h('span', { class: 'grow' }, x.name, h('small', {}, [x.brand, x.code, sourceOf(x)].filter(Boolean).join(' · ')))) };
  });
  function draw() {
    for (const r of rows) r.box.checked = picked.has(r.x.id);
    all.checked = picked.size === items.length;
    all.indeterminate = picked.size > 0 && !all.checked;
    count.textContent = `${picked.size} / ${items.length} món`;
    go.disabled = false;
    go.replaceChildren(icon('check'), picked.size ? `Lấy lại ${picked.size} ảnh` : 'Bỏ qua tất cả');
  }
  const dlg = openDialog('Lấy lại ảnh', 'mid',
    h('p', { class: 'muted' }, 'Các món này đang thiếu ảnh. App tìm thấy ảnh của đúng món đó còn trên máy. Bỏ tích ảnh nào không muốn, lần sau app không hỏi lại món đó.'),
    h('div', { class: 'assign' }, h('div', { class: 'assign-group' }, h('div', { class: 'assign-head' }, all, h('span', { class: 'grow' }, h('b', {}, 'Tất cả'), count)), h('div', { class: 'assign-list' }, rows.map((r) => r.node)))),
    h('div', { class: 'ask-foot sticky' }, err, go));
  draw();
}
