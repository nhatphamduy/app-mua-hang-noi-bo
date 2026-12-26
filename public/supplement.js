// "Nạp file bổ sung": bảng xem trước thông tin tra sẵn sẽ điền vào ô còn trống của danh mục, xem lib/supplement.js. Bấm mới ghi.
import { h, icon, api, toast, openDialog, thumb, chooseFile } from './util.js';
import { loadCatalog } from './catalog.js';

const LABELS = { brand: 'Hãng', spec: 'Quy cách', link: 'Link', image: 'Ảnh' };
const said = (add) => Object.keys(LABELS).filter((k) => add[k]).map((k) => (k === 'link' ? 'có link' : k === 'image' ? 'thay ảnh minh họa' : `${LABELS[k]}: ${add[k]}`)).join(' · ');

/** changed: vẽ lại trang khi danh mục đổi. */
export async function openSupplement(changed) {
  const chosen = await chooseFile('.json,application/json');
  if (!chosen) return;
  try {
    let file;
    try { file = JSON.parse(await chosen.text()); } catch { throw new Error('File này không đọc được. Hãy chọn file bổ sung có đuôi .json.'); }
    const { items, missing } = await api('POST', '/api/variants/supplement', { file });
    if (!items.length) { toast(missing ? `Không có gì để điền. ${missing} món trong file không có trong danh mục` : 'Danh mục đã đủ các thông tin trong file này'); return; }
    supplementDialog(file, items, missing, changed);
  } catch (e) { toast(e.message, { bad: true }); }
}

function supplementDialog(file, items, missing, changed) {
  const picked = new Set(items.map((x) => x.id));
  const err = h('span', { class: 'err', role: 'alert' });
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    go.disabled = true;
    err.textContent = '';
    try {
      const { count } = await api('POST', '/api/variants/supplement', { file, take: [...picked] });
      await loadCatalog();
      dlg.close();
      changed();
      toast(`Đã bổ sung thông tin cho ${count} món`);
    } catch (e) { err.textContent = e.message; draw(); }
  } });
  const all = h('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả', onchange: () => { picked.clear(); if (all.checked) for (const x of items) picked.add(x.id); draw(); } });
  const count = h('small');
  const rows = items.map((x) => {
    const box = h('input', { type: 'checkbox', 'aria-label': `Bổ sung cho ${x.name}`, onchange: () => { if (box.checked) picked.add(x.id); else picked.delete(x.id); draw(); } });
    return { x, box, node: h('label', { class: 'assign-item' }, box, thumb(x.add.image || x.image, 'mid', x.name), h('span', { class: 'grow' }, [x.name, x.code].filter(Boolean).join(' · '), h('small', {}, said(x.add)))) };
  });
  function draw() {
    for (const r of rows) r.box.checked = picked.has(r.x.id);
    all.checked = picked.size === items.length;
    all.indeterminate = picked.size > 0 && !all.checked;
    count.textContent = `${picked.size} / ${items.length} món`;
    go.disabled = !picked.size;
    go.replaceChildren(icon('check'), `Bổ sung ${picked.size} món`);
  }
  const dlg = openDialog('Nạp file bổ sung', 'mid',
    h('p', { class: 'muted' }, `App chỉ điền vào ô còn trống, không sửa thông tin bạn đã ghi. Bỏ tích món nào không muốn.${missing ? ` ${missing} món trong file không có trong danh mục nên bỏ qua.` : ''}`),
    h('div', { class: 'assign' }, h('div', { class: 'assign-group' }, h('div', { class: 'assign-head' }, all, h('span', { class: 'grow' }, h('b', {}, 'Tất cả'), count)), h('div', { class: 'assign-list' }, rows.map((r) => r.node)))),
    h('div', { class: 'ask-foot sticky' }, err, go));
  draw();
}
