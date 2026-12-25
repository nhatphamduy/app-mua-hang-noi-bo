import { h, icon, toast, thumb, tile, openDialog, chooseFile } from './util.js';
import { brandName } from './brands.js';
import { FIELDS, toLines, matchLine, nameOf } from './match.js';
import { catalog } from './catalog.js';
import { stockOf, stockTag } from './stock.js';

const ACCEPT = '.xlsx,.xlsm,.csv';

/** Nhập danh sách từ file. start: file đã chọn sẵn, nếu có. onDone({ header, rows: [{ line, hit }] }), hit = { d, v } nếu là món trong danh mục. */
export function importDialog(start, onDone) {
  const body = h('div', { class: 'imp' });
  const dlg = openDialog('Nhập từ Excel', '', body);

  const read = async (file) => {
    if (!file) return;
    drop.classList.add('busy');
    try {
      const res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      review(data);
      if (data.cut) toast('File dài quá 2000 dòng, app chỉ đọc 2000 dòng đầu.', { bad: true });
    } catch (e) { toast(e.message, { bad: true }); }
    drop.classList.remove('busy');
  };
  const drop = h('button', {
    type: 'button', class: 'drop', onclick: async () => read(await chooseFile(ACCEPT)),
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); read(e.dataTransfer.files[0]); },
  }, icon('sheet'), h('b', {}, 'Thả file vào đây'), h('span', {}, 'hoặc bấm để chọn · .xlsx, .csv'));
  body.append(drop);
  read(start);

  function review(data) {
    const match = () => list.set(toLines(data.rows, data.map, data.extras).map(({ line, skip }) => {
      line.brand = brandName(line.brand);
      const m = matchLine(line, catalog.devices);
      return { line, skip, ...m, pick: m.state === 'ok' ? m.options[0] : m.state === 'new' ? null : undefined };
    }), 'Hãy chọn cột Tên hoặc Mã hàng ở trên.');
    const columns = h('details', { class: 'more', open: !('name' in data.map || 'code' in data.map) }, h('summary', {}, 'Cột'),
      h('div', { class: 'grid' }, FIELDS.map(([key, label]) => h('label', { class: 'field' }, h('span', {}, label),
        h('select', { class: 'in', onchange: (e) => { if (e.target.value === '') delete data.map[key]; else data.map[key] = Number(e.target.value); match(); } },
          h('option', { value: '' }, '–'), data.columns.map((c, i) => h('option', { value: i, selected: data.map[key] === i }, c)))))));
    const list = reviewList(dlg, body, columns, (rows) => onDone({ header: data.header, rows }));
    match();
  }
}

/**
 * Bảng xem lại trước khi thêm vào phiếu, dùng cho file nhập vào và cho AI.
 * Mỗi dòng: { line, skip, state, options, pick, why, label, edit }. edit: sửa được số lượng ngay ở đây.
 * pick: món đã chọn; null = giữ như nguồn; undefined = chưa quyết định, phải chọn mới thêm được.
 */
export function reviewList(dlg, body, top, onAdd) {
  let items = [];
  let emptyText = '';
  const list = h('div', { class: 'imp-list' });
  const foot = h('div', { class: 'dlg-foot' });
  const status = (x) => {
    if (x.skip) return h('span', { class: 'pill' }, 'Bỏ qua');
    if (x.pick) return h('span', { class: 'pill good' }, icon('check'), x.label || 'Khớp');
    if (x.pick === null) return h('span', { class: 'pill' }, x.state === 'new' ? 'Món mới' : 'Giữ nguyên');
    return h('span', { class: 'pill warn' }, icon('alert'), 'Chọn món');
  };
  const row = (x) => h('div', { class: `imp-row ${x.skip ? 'off' : x.pick === undefined ? 'ask' : ''}` },
    h('input', { type: 'checkbox', checked: !x.skip, 'aria-label': `Lấy dòng ${x.line.name}`, onchange: (e) => { x.skip = !e.target.checked; draw(); } }),
    thumb(x.pick?.v.image, '', x.line.name),
    h('div', { class: 'grow' }, h('b', {}, x.line.name), h('small', {}, [x.line.brand, x.line.code, !x.line.code && x.line.spec].filter(Boolean).join(' · ')), x.why && h('small', {}, x.why)),
    x.edit ? h('input', { class: `in imp-qty${x.line.qty > 0 ? '' : ' bad'}`, type: 'number', min: 0, step: 'any', value: x.line.qty || '', placeholder: '?', 'aria-label': `Số lượng ${x.line.name}`, onchange: (e) => { x.line.qty = Math.max(0, Number(e.target.value) || 0); draw(); } })
      : h('strong', { class: x.line.qty > 0 ? '' : 'bad' }, x.line.qty || '?', x.line.sets > 1 && ` × ${x.line.sets}`),
    status(x),
    !x.skip && x.state === 'ask' && h('div', { class: 'tiles choose' },
      x.options.map((o) => tile(o.d, o.v, { twin: true, cls: x.pick === o ? 'on' : '', extra: stockTag(stockOf(nameOf(o.d, o.v), o.v)), onclick: () => { x.pick = o; draw(); } })),
      h('button', { type: 'button', class: `tile keep${x.pick === null ? ' on' : ''}`, onclick: () => { x.pick = null; draw(); } }, icon('close'), h('span', { class: 'tile-name' }, 'Không phải, giữ nguyên'))));

  function draw() {
    const scroll = body.parentElement.scrollTop;
    const used = items.filter((x) => !x.skip);
    const left = used.filter((x) => x.pick === undefined);
    const blank = used.filter((x) => x.edit && !(x.line.qty > 0)).length;
    list.replaceChildren(...(items.length ? [...items].sort((a, b) => (b.state === 'ask') - (a.state === 'ask')).map(row) : [h('div', { class: 'empty' }, h('p', {}, emptyText))]));
    foot.replaceChildren(...[
      left.length > 0 && h('button', { type: 'button', class: 'btn', onclick: () => { left.forEach((x) => { x.pick = null; }); draw(); } }, 'Giữ nguyên hết'),
      h('button', { type: 'button', class: 'btn primary', disabled: !used.length || left.length > 0 || blank > 0, onclick: () => { dlg.close(); onAdd(used.map((x) => ({ line: x.line, hit: x.pick }))); } },
        left.length ? `Còn ${left.length} món cần chọn` : blank ? `Còn ${blank} món chưa có số lượng` : `Thêm ${used.length} món`)].filter(Boolean));
    body.parentElement.scrollTop = scroll;
  }
  body.replaceChildren(top, list, foot);
  return { set(rows, empty) { items = rows; emptyText = empty; draw(); } };
}
