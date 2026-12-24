import { h, icon, api, toast, thumb, stepper, openDialog, confirmBox, fold } from './util.js';
import { attrsOf, familyOf } from './decode.js';
import { nameOf, nearCode, nearLoose, loose, codeKey } from './match.js';
import { brandKey, brandName } from './brands.js';
import { stockOf, stockTag, unsure } from './stock.js';
import { can } from './session.js';
import { historyOf, isFrequent, frequentTag, frequentButton } from './history.js';
import { catalog, loadCatalog } from './catalog.js';
import { productDialog } from './product.js';

/** Thông số của một mã: đọc từ mã hàng, giá trị người dùng nhập được ưu tiên. */
export const valuesOf = (v) => ({ ...attrsOf(v.code, v.brand), ...Object.fromEntries(Object.entries(v.attrs || {}).filter(([, x]) => x)) });
const compare = (a, b) => a.localeCompare(b, 'vi', { numeric: true });

/** Chia thông số thành phần giống nhau ở mọi mã và phần khác nhau. Chỉ phần khác nhau mới cần xem khi chọn. */
export function splitColumns(variants, params = []) {
  const rows = variants.map(valuesOf);
  const names = [...new Set([...params, ...rows.flatMap(Object.keys)])].filter((k) => rows.some((r) => r[k]) || params.includes(k));
  const isSame = (k) => rows.every((r) => r[k] && r[k] === rows[0][k]);
  return { same: names.filter(isSame).map((k) => [k, rows[0][k]]), diff: variants.length > 1 ? names.filter((k) => !isSame(k)) : names };
}

/**
 * Bảng so sánh các mã của một thiết bị. Ba cách mở:
 * onAdd: tích nhiều mã, điền số lượng rồi thêm một lần, nhận [{ v, qty }]; qty là số lượng khi mới tích.
 * onPick: đổi sang một mã khác, current là mã đang dùng. manage: mở từ danh mục, cho sửa và tách mã.
 */
export function groupDialog(device, { shown = device.variants, inList = new Map(), current, onPick, onAdd, qty = 1, manage }) {
  const { variants } = device;
  const { same, diff } = splitColumns(variants, device.params);
  const brands = new Set(variants.map((v) => v.brand));
  const facets = [...(brands.size > 1 ? ['Hãng'] : []), ...diff];
  const valueOf = (v, k) => (k === 'Hãng' ? v.brand : valuesOf(v)[k]) || '';
  const hasSpec = variants.some((v) => v.spec);
  const hasStock = variants.some((v) => stockOf(nameOf(device, v), v));
  const filters = {};
  let list = shown.length < variants.length ? shown : variants;
  const top = h('div', { class: 'g-top' });
  const box = h('div', { class: `g-table${onAdd ? ' g-multi' : ''}` });
  // Mã đã tích và số lượng, giữ nguyên khi đổi bộ lọc.
  const picks = new Map();
  let visible = [];
  const count = h('span', { class: 'g-count', role: 'status' });
  const clear = h('button', { type: 'button', class: 'link', onclick: () => { picks.clear(); draw(); box.querySelector('input')?.focus(); } }, 'Bỏ chọn');
  const addBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => {
    const list = variants.filter((v) => picks.has(v.id)).map((v) => ({ v, qty: picks.get(v.id) }));
    if (!list.length) return;
    dlg.close();
    onAdd(list);
  } });
  const drawFoot = () => {
    const hidden = picks.size - visible.filter((v) => picks.has(v.id)).length;
    count.textContent = !picks.size ? 'Tích các mã cần đặt' : hidden ? `${hidden} mã đã tích đang bị bộ lọc ẩn` : '';
    clear.hidden = !picks.size;
    addBtn.disabled = !picks.size;
    addBtn.replaceChildren(icon('plus'), picks.size ? `Thêm vào phiếu (${picks.size} mã)` : 'Thêm vào phiếu');
  };

  const rank = (v) => { const s = stockOf(nameOf(device, v), v); return (s?.qty > 0 && !unsure(s) ? 2 : 0) + (historyOf({ variantId: v.id, code: v.code, brand: v.brand }).length ? 1 : 0); };
  const sorted = (rows) => [...rows].sort((a, b) => rank(b) - rank(a) || diff.reduce((n, k) => n || compare(valueOf(a, k), valueOf(b, k)), 0) || compare(a.code, b.code));
  const passes = (v, skip) => facets.every((k) => k === skip || !filters[k] || valueOf(v, k) === filters[k]);

  const split = async (v) => {
    if (!await confirmBox('Tách mã này khỏi nhóm?', `${v.code || v.spec} sẽ thành một món riêng.`, 'Tách', { danger: false })) return;
    try { await api('POST', `/api/variants/${v.id}/split`, {}); await loadCatalog(); dlg.close(); manage.changed(); toast('Đã tách'); } catch (e) { toast(e.message, { bad: true }); }
  };
  const remove = async (v) => {
    if (!await confirmBox('Xóa mã này?', `${v.code || v.spec || 'Mã này'} sẽ bị xóa khỏi danh mục. Các mã khác trong nhóm vẫn giữ.`, 'Xóa')) return;
    try { await api('DELETE', `/api/variants/${v.id}`); await loadCatalog(); dlg.close(); manage.changed(); toast('Đã xóa mã'); } catch (e) { toast(e.message, { bad: true }); }
  };
  const codeActions = (v) => h('div', { class: 'g-acts' },
    h('button', { type: 'button', class: 'btn', title: 'Đưa mã này ra thành một món riêng, không mất gì', onclick: () => split(v) }, icon('split'), 'Tách khỏi nhóm'),
    h('button', { type: 'button', class: 'btn del', title: 'Chỉ xóa mã này', onclick: () => remove(v) }, icon('trash'), 'Xóa mã'));
  /** Ô tích và ô số lượng của một mã: sửa ô này thì ô kia theo. */
  const pickCells = (v) => {
    const name = [v.code || v.spec || 'mã này', v.code && v.spec].filter(Boolean).join(', ');
    const set = (n) => {
      if (n > 0) picks.set(v.id, n); else picks.delete(v.id);
      check.checked = picks.has(v.id);
      check.closest('tr')?.classList.toggle('cur', check.checked);
      drawFoot();
    };
    const amount = () => stepper(() => picks.get(v.id) || 0, set, `số lượng ${name}`, 0);
    const check = h('input', { type: 'checkbox', checked: picks.has(v.id), 'aria-label': `Chọn ${name}`, onchange: () => { set(check.checked ? qty || 1 : 0); cell.firstChild.replaceWith(amount()); } });
    const cell = h('div', { class: 'g-qty' }, amount(), inList.has(v.id) && h('small', {}, `Phiếu có ${inList.get(v.id)}`));
    return { check, cell };
  };
  const row = (v) => {
    const taken = onPick && v.id !== current && inList.has(v.id);
    const { check, cell } = onAdd ? pickCells(v) : {};
    // Bấm vào chỗ trống của hàng cũng là tích, trừ khi đang bôi đen chữ.
    const onclick = onAdd && ((e) => { if (!e.target.closest('button, label, .g-qty') && !String(getSelection())) check.click(); });
    return h('tr', { class: v.id === current || picks.has(v.id) ? 'cur' : '', ...(onAdd && { onclick }) },
      onAdd && h('td', {}, h('label', { class: 'g-check' }, check)),
      h('td', {}, thumb(v.image, '', device.name)),
      h('td', {}, h('button', { type: 'button', class: 'g-code', title: 'Giải thích mã hàng', onclick: () => productDialog({ ...v, name: nameOf(device, v) }) },
        h('b', {}, v.code || v.spec || 'Chưa có mã'), h('small', {}, [v.brand, v.label].filter(Boolean).join(' · '))), frequentTag(isFrequent(v))),
      diff.map((k) => h('td', { class: 'val', 'data-label': k }, valueOf(v, k) || h('span', { class: 'muted' }, '–'))),
      hasStock && h('td', {}, stockTag(stockOf(nameOf(device, v), v))),
      hasSpec && h('td', { class: 'spec' }, v.code ? v.spec : ''),
      h('td', {}, onAdd ? cell : onPick ? h('button', {
        type: 'button', class: `btn${v.id === current ? '' : ' primary'}`, disabled: taken || v.id === current, title: taken && 'Mã này đã có trong phiếu',
        onclick: () => { dlg.close(); onPick(v); },
      }, v.id === current ? 'Đang chọn' : taken ? 'Đã có' : 'Chọn')
        : [can.edit && frequentButton(v, () => { draw(); manage.changed(); }), variants.length > 1 && codeActions(v)]));
  };
  const draw = () => {
    const found = sorted(list.filter((v) => passes(v)));
    visible = found;
    const focused = top.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    top.replaceChildren(...facets.map((k) => {
      const values = [...new Set(variants.filter((v) => passes(v, k)).map((v) => valueOf(v, k)).filter(Boolean))].sort(compare);
      return (values.length > 1 || filters[k]) && h('select', { class: `in${filters[k] ? ' active' : ''}`, 'aria-label': k, onchange: (e) => { filters[k] = e.target.value; list = variants; draw(); } },
        h('option', { value: '' }, k), values.map((x) => h('option', { value: x, selected: filters[k] === x }, `${k}: ${x}`)));
    }).filter(Boolean),
    list !== variants ? h('button', { type: 'button', class: 'link', onclick: () => { list = variants; draw(); } }, `Xem cả ${variants.length} mã`) : '',
    h('span', { class: 'grow' }), manage ? h('button', { type: 'button', class: 'btn', onclick: () => { dlg.close(); manage.edit(); } }, icon('edit'), 'Sửa, thêm mã') : '');
    box.replaceChildren(found.length ? h('table', {}, h('thead', {}, h('tr', {}, [onAdd && '', '', 'Mã hàng', ...diff, hasStock && 'Tồn kho', hasSpec && 'Quy cách', onAdd ? 'Số lượng' : ''].filter((x) => typeof x === 'string').map((x) => h('th', {}, x)))),
      h('tbody', {}, found.map(row))) : h('div', { class: 'empty' }, icon('search'), h('p', {}, 'Không có mã nào khớp')));
    if (focused) [...top.children].find((x) => x.getAttribute('aria-label') === focused)?.focus();
    drawFoot();
  };
  draw();
  const dlg = openDialog(device.name, 'wide', top, same.length > 0 && h('p', { class: 'g-same' }, 'Giống nhau: ', same.map(([k, x]) => `${k} ${x}`).join(' · ')), box);
  if (onAdd) {
    dlg.querySelector('.dlg-col').append(h('div', { class: 'dlg-foot g-add' }, count, clear, addBtn));
    // Enter ở ô tích hay ô số lượng: thêm luôn.
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input') && !e.isComposing) { e.preventDefault(); addBtn.click(); } });
  }
  box.querySelector(onAdd ? 'input' : '.btn.primary')?.focus();
}

/** Tên riêng cần giữ khi gộp: người dùng muốn giữ, món không có mã, hoặc kho đang nhận ra món nhờ tên cũ. */
function labelsFor(devices, name, keep) {
  const labels = {};
  for (const d of devices) {
    for (const v of d.variants) {
      const old = nameOf(d, v);
      if (fold(old).trim() === fold(name).trim() || codeKey(old) === codeKey(v.code)) continue;
      const kept = stockOf(old, v);
      if (keep || !v.code || (kept && stockOf(name, { ...v, label: '' })?.key !== kept.key)) labels[v.id] = old;
    }
  }
  return labels;
}
const mergeNow = (devices, name, keep) => api('POST', '/api/devices/merge', { ids: devices.map((d) => d.id), name, labels: labelsFor(devices, name, keep) });

const familyOfDevice = (d) => { const f = new Set(d.variants.map((v) => familyOf(v.code, v.brand))); return f.size === 1 ? [...f][0] : ''; };
const alike = (a, b) => {
  const f = familyOfDevice(a);
  if (f) return f === familyOfDevice(b);
  return fold(a.name).trim() === fold(b.name).trim() || a.variants.some((x) => b.variants.some((y) => nearCode(x.code, y.code)));
};

const words = (x) => fold(x).replace(/\s+/g, ' ').trim();
/**
 * Hai món chỉ được gợi ý gộp khi chung khóa này: cùng công dụng và cùng một hãng. Cả hai chưa ghi công dụng thì so loại.
 * Trả về '' khi thiếu thông tin để so, hoặc món đã có nhiều hãng: khi đó không gợi ý.
 */
function mergeKey(d) {
  const brands = new Set(d.variants.map((v) => brandKey(brandName(v.brand))));
  const [brand] = brands;
  const use = words(d.purpose || '') ? `công dụng ${words(d.purpose)}` : words(d.category || '') && `loại ${words(d.category)}`;
  return brands.size === 1 && brand && use ? `${brand}|${use}` : '';
}

const suggested = new WeakMap();
/** Các nhóm có thể gộp: chung mergeKey, và cùng họ theo tài liệu hãng, cùng tên, hoặc mã gần giống. Chỉ để gợi ý. Danh mục chưa đổi thì dùng lại kết quả cũ. */
export function suggestGroups(devices) {
  if (!suggested.has(devices)) suggested.set(devices, findGroups(devices));
  return suggested.get(devices);
}
function findGroups(devices) {
  const groups = [];
  const seen = new Map();
  for (const d of devices) {
    const base = mergeKey(d);
    if (!base) continue;
    const family = familyOfDevice(d);
    const x = { d, family, name: words(d.name), codes: family ? [] : d.variants.map((v) => loose(v.code)).filter((c) => c.length >= 6) };
    // Hai mã gần giống luôn chung 8 ký tự đầu, nên chỉ cần so trong cùng ngăn.
    const keys = (family ? [`họ ${family}`] : [`tên ${x.name}`, ...new Set(x.codes.map((c) => `mã ${c.slice(0, 8)}`))]).map((k) => `${base}|${k}`);
    const fits = (y) => (family || y.family ? family === y.family : x.name === y.name || x.codes.some((a) => y.codes.some((b) => nearLoose(a, b))));
    // Phải hợp với mọi món trong nhóm, không nối hai món khác nhau qua một món ở giữa.
    let group = keys.flatMap((k) => seen.get(k) || []).find((g) => g.every(fits));
    if (!group) groups.push(group = []);
    group.push(x);
    for (const k of keys) {
      if (!seen.has(k)) seen.set(k, []);
      if (!seen.get(k).includes(group)) seen.get(k).push(group);
    }
  }
  return groups.filter((g) => g.length > 1).map((g) => ({ devices: g.map((x) => x.d), name: g[0].family || g.map((x) => x.d.name).sort((a, b) => a.length - b.length)[0] }));
}

const keepBox = () => h('input', { type: 'checkbox', checked: true });
const keepLabel = (box) => h('label', { class: 'check', title: 'Tên cũ hiện cạnh mã và được ghi vào phiếu' }, box, 'Giữ tên cũ của từng mã');
const line = (d) => [d.variants.length > 1 ? `${d.variants.length} mã` : d.variants[0].brand, d.variants.map((v) => v.code || v.spec).filter(Boolean).join(', ')].filter(Boolean).join(' · ');

/** Chọn các món cùng loại để gộp với món này. Trả về true nếu đã gộp. */
export function mergeDialog([device]) {
  return new Promise((resolve) => {
    let done = false;
    let query = '';
    const chosen = new Set();
    const keep = keepBox();
    const name = h('input', { class: 'in', value: familyOfDevice(device) || device.name, 'aria-label': 'Tên chung' });
    const list = h('div', { class: 'g-list' });
    const go = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: async () => {
      try {
        await mergeNow([device, ...catalog.devices.filter((d) => chosen.has(d.id))], name.value.trim(), keep.checked);
        await loadCatalog();
        done = true;
        dlg.close();
        toast('Đã gộp');
      } catch (e) { toast(e.message, { bad: true }); }
    } }, 'Gộp');
    const item = (d) => h('label', {}, h('input', { type: 'checkbox', checked: chosen.has(d.id), onchange: (e) => { if (e.target.checked) chosen.add(d.id); else chosen.delete(d.id); go.disabled = !chosen.size; } }),
      thumb(d.variants.find((v) => v.image)?.image, '', d.name), h('div', { class: 'info' }, h('div', { class: 'nm' }, d.name), h('div', { class: 'sub' }, line(d))));
    const draw = () => {
      const words = fold(query).split(/\s+/).filter(Boolean);
      const others = catalog.devices.filter((d) => d.id !== device.id && words.every((w) => fold(`${d.name} ${d.category} ${line(d)}`).includes(w)));
      const near = others.filter((d) => alike(device, d) || (d.category && d.category === device.category));
      const rest = others.filter((d) => !near.includes(d));
      list.replaceChildren(...[near.length && h('h3', {}, 'Có thể cùng loại'), ...near.map(item), rest.length && near.length && h('h3', {}, 'Món khác'), ...rest.map(item)].filter(Boolean));
    };
    draw();
    const dlg = openDialog(`Gộp với ${device.name}`, 'mid',
      h('label', { class: 'field' }, h('span', {}, 'Tên chung'), name),
      h('div', { class: 'search', style: 'margin-top:12px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm món cần gộp', 'aria-label': 'Tìm món cần gộp', oninput: (e) => { query = e.target.value; draw(); } })),
      list, h('div', { class: 'g-foot' }, keepLabel(keep), go));
    dlg.addEventListener('close', () => resolve(done));
  });
}

/** Duyệt các nhóm app gợi ý. Chỉ nhóm được tích mới gộp. */
export function suggestDialog(groups) {
  return new Promise((resolve) => {
    let done = false;
    const keep = keepBox();
    const picks = groups.map((g) => ({ ...g, on: h('input', { type: 'checkbox', 'aria-label': `Gộp nhóm ${g.name}`, onchange: () => count() }), input: h('input', { class: 'in', value: g.name, 'aria-label': 'Tên chung' }) }));
    const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      go.disabled = true;
      try {
        for (const p of picks.filter((x) => x.on.checked)) { await mergeNow(p.devices, p.input.value.trim(), keep.checked); done = true; }
        toast('Đã gộp');
        dlg.close();
      } catch (e) { toast(e.message, { bad: true }); go.disabled = false; }
    } });
    const count = () => { const n = picks.filter((p) => p.on.checked).length; go.disabled = !n; go.textContent = n ? `Gộp ${n} nhóm` : 'Gộp'; };
    count();
    const dlg = openDialog('Gợi ý gộp', 'mid', picks.map((p) => h('div', { class: 'g-sug' }, h('div', {}, p.on, p.input),
      h('small', {}, p.devices.map((d) => `${d.name} (${line(d)})`).join('; ')))), h('div', { class: 'g-foot' }, keepLabel(keep), go));
    dlg.addEventListener('close', async () => { if (done) await loadCatalog().catch(() => {}); resolve(done); });
  });
}
