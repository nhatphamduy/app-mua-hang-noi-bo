import { CALLED } from './names.js';
import { textBtn, moreMenu, h, icon, iconBtn, api, apiSince, toast, fold, confirmBox, imageField, imageFromWeb, thumb, buyLink, openDialog, held } from './util.js';
import { readLinks, withLink } from './stock-match.js';
import { catchUpStock, stock, stockOf, stockTag, stockDialog, stockStatus } from './stock.js';
import { can } from './session.js';
import { historyOf, historyDialog, isFrequent, frequentTag, frequentButton, FREQUENT_REQUESTS, FREQUENT_MONTHS } from './history.js';
import { productDialog, opensProduct } from './product.js';
import { useBrands } from './brands.js';
import { nameOf, purposeOf } from './match.js';
import { departments } from './departments.js';
import { unitOf } from './units.js';
import { assignDialog, unassigned } from './assign.js';
import { arrangeDialog, planOf } from './arrange.js';
import { lostDialog, lostImages } from './lost-images.js';
import { openSupplement } from './supplement.js';
import { sharedNotice } from './shared.js';
import { groupDialog, mergeDialog, valuesOf } from './group.js';

export const catalog = { devices: [] };
const NONE = '\u0000';

let byId = new Map();
export const findDevice = (id) => byId.get(id);
/** Tìm theo mã, không theo thiết bị: gộp hay tách nhóm thì mã vẫn giữ nguyên id. */
export function findVariant(id) {
  const device = id ? catalog.devices.find((d) => d.variants.some((v) => v.id === id)) : null;
  return { device, variant: device?.variants.find((v) => v.id === id) };
}

let tag = '';
let brandTag = '';
let aliases = {};
/** Nạp danh mục. Từ lần nạp trước không có gì đổi thì giữ nguyên. */
export async function loadCatalog() {
  const [list, names] = await Promise.all([apiSince('/api/catalog', tag), apiSince('/api/brands', brandTag)]);
  if (names) ({ data: aliases, tag: brandTag } = names);
  if (list) {
    ({ data: catalog.devices, tag } = list);
    byId = new Map(catalog.devices.map((d) => [d.id, d]));
  }
  if (!list && !names) return;
  held.turn += 1;
  useBrands(aliases, [...new Set(catalog.devices.flatMap((d) => d.variants.map((v) => v.brand)))].filter(Boolean));
  refreshLists();
}

const options = (id, values) => {
  const uniq = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  document.getElementById(id).replaceChildren(...uniq.map((value) => h('option', { value })));
};
export { options as fillDatalist };

function refreshLists() {
  const d = catalog.devices;
  options('dl-category', d.map((x) => x.category));
  options('dl-purpose', d.map((x) => x.purpose));
  options('dl-unit', d.map((x) => unitOf(x.unit)));
  options('dl-brand', d.flatMap((x) => x.variants.map((v) => v.brand)));
}

export const FACETS = [
  { key: 'department', title: 'Bộ phận', none: 'Chưa phân', of: (d) => (d.departments.length ? d.departments : ['']) },
  { key: 'category', title: 'Loại', none: 'Chưa phân loại', of: (d) => [d.category] },
  { key: 'brand', title: 'Hãng', none: 'Chưa ghi hãng', of: (d) => d.variants.map((v) => v.brand) },
  { key: 'purpose', title: 'Công dụng', none: 'Chưa ghi công dụng', of: (d) => d.variants.map((v) => purposeOf(d, v)) },
];

const otherNames = (text) => CALLED.filter(([key]) => text.includes(key)).map(([, names]) => names).join(' ');
/** "2P" trong quy cách cũng là "2 cực", "2 pha". Viết liền số với chữ để "2 cực" không khớp nhầm số 2 trong "32A". */
const joined = (text) => text.replace(/\b(\d) ?(cuc|pha)\b/g, '$1$2');
const poles = (text) => [...text.matchAll(/\b([1-4])p\b/g)].map(([, n]) => `${n}cuc ${n}pha`).concat(joined(text).match(/\b\d(cuc|pha)\b/g) || []).join(' ');

// Chữ đã bỏ dấu của từng thiết bị, tính một lần cho mỗi lần nạp danh mục.
const folded = new WeakMap();
function textOf(d) {
  if (!folded.has(d)) {
    const head = fold([d.name, d.category, d.purpose, ...d.departments].join(' '));
    const names = otherNames(fold(`${d.name} ${d.category}`));
    folded.set(d, new Map(d.variants.map((v) => { const own = fold([v.brand, v.code, v.spec, v.emcCode, v.barcode, v.label, ...Object.values(valuesOf(v))].join(' ')); return [v.id, `${head} ${names} ${own} ${poles(`${head} ${own}`)}`]; })));
  }
  return folded.get(d);
}

/** Lọc danh mục, filters.hot là chỉ lấy mã hay dùng. Từ khóa khớp từng từ, không cần đúng thứ tự hay đúng dấu. */
export function filterCatalog(query, filters, skip) {
  const words = joined(fold(query)).split(/\s+/).filter(Boolean);
  const same = (value, wanted) => value === (wanted === NONE ? '' : wanted);
  return catalog.devices.flatMap((d) => {
    if (filters.category && skip !== 'category' && !same(d.category, filters.category)) return [];
    if (filters.department && skip !== 'department' && !(filters.department === NONE ? !d.departments.length : d.departments.includes(filters.department))) return [];
    const all = textOf(d);
    const variants = d.variants.filter((v) => {
      if (filters.hot && skip !== 'hot' && !isFrequent(v)) return false;
      if (filters.brand && skip !== 'brand' && !same(v.brand, filters.brand)) return false;
      if (filters.purpose && skip !== 'purpose' && !same(purposeOf(d, v), filters.purpose)) return false;
      return words.every((w) => all.get(v.id).includes(w));
    });
    return variants.length ? [{ ...d, variants }] : [];
  });
}

export function facetCounts(facet, query, filters) {
  const counts = new Map();
  for (const d of filterCatalog(query, filters, facet.key)) {
    for (const v of new Set(facet.of(d))) counts.set(v || NONE, (counts.get(v || NONE) || 0) + d.variants.filter((x) => (facet.key === 'brand' ? x.brand === v : facet.key !== 'purpose' || purposeOf(d, x) === v)).length);
  }
  if (filters[facet.key] && !counts.has(filters[facet.key])) counts.set(filters[facet.key], 0);
  return [...counts].sort(([a], [b]) => (a === NONE) - (b === NONE) || a.localeCompare(b, 'vi'))
    .map(([value, count]) => ({ value, count, label: value === NONE ? facet.none : value }));
}

const plain = (d) => ({ version: d.version, name: d.name, category: d.category, purpose: d.purpose, unit: d.unit, params: d.params, departments: d.departments, variants: d.variants });

export async function saveDevice(id, data) {
  try {
    const { requests = [], ...saved } = await api(id ? 'PUT' : 'POST', id ? `/api/devices/${id}` : '/api/devices', data);
    if (requests.length) {
      const sent = requests.filter((r) => r.sent).length;
      toast(`Đã cập nhật ${requests.length} phiếu có món này${sent ? `, trong đó ${sent} phiếu đã gửi mua. File Excel đã gửi là bản cũ` : ''}`,
        requests.length === 1 ? { action: 'Mở phiếu', onAction: () => { location.hash = `#/request/${requests[0].id}`; } } : {});
    }
    return saved;
  } finally {
    // Lưu không được vì nơi khác vừa sửa thì cũng nạp lại, để lần thử sau dùng bản mới.
    await loadCatalog().catch(() => {});
  }
}

/** Hộp thoại thêm / sửa thiết bị. Trả về thiết bị đã lưu, hoặc null nếu đóng lại. */
export function deviceDialog(device, preset = {}) {
  return new Promise((resolve) => {
    let result = null;
    const model = structuredClone(device ? plain(device) : { name: '', category: '', purpose: '', unit: '', params: [], departments: [], variants: [], ...preset });
    if (!model.variants.length) model.variants.push({});
    const bind = (obj, key, props = {}) => h('input', { class: 'in', value: obj[key] || '', oninput: (e) => { obj[key] = e.target.value; }, ...props });
    const rows = h('div');
    const label = (t, input, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, t), input);
    const drawRows = () => rows.replaceChildren(...model.variants.map((v, i) => h('div', { class: 'vblock' },
      imageField(() => v.image, (x) => { v.image = x; }, () => v.link),
      h('div', { class: 'grid' },
        label('Hãng', bind(v, 'brand', { list: 'dl-brand' })),
        label('Mã hàng', bind(v, 'code')),
        label('Quy cách', bind(v, 'spec'), 'wide'),
        model.params.map((p) => label(p, h('input', { class: 'in', value: v.attrs?.[p] || '', placeholder: valuesOf({ ...v, attrs: {} })[p] || '', oninput: (e) => { v.attrs = { ...v.attrs, [p]: e.target.value }; } }))),
        label('Link mua', bind(v, 'link', { type: 'url', placeholder: 'https://' }), 'full'),
        h('details', { class: 'more full', open: Boolean(v.emcCode || v.stockId || v.barcode || v.label) }, h('summary', {}, 'Thêm'), h('div', { class: 'grid' },
          model.variants.length > 1 && label('Tên riêng', bind(v, 'label', { placeholder: model.name })),
          label('EMC code', bind(v, 'emcCode')),
          label('Mã vạch', bind(v, 'barcode')),
          stock.stocks.map((s) => label(stock.stocks.length > 1 ? `Hàng trong ${s.name}` : 'Hàng trong kho', h('select', { class: 'in', onchange: (e) => { v.stockId = withLink(v.stockId, s.id, e.target.value); } },
            h('option', { value: '' }, 'Tự khớp theo mã'),
            s.items.map((x) => h('option', { value: x.id, selected: readLinks(v.stockId)[s.id] === x.id }, [x.name, x.code].filter(Boolean).join(' · ')))), 'wide'))))),
      model.variants.length > 1 ? iconBtn('trash', 'Xóa mã này', () => { model.variants.splice(i, 1); drawRows(); }, 'del') : h('span'))));
    drawRows();
    const err = h('span', { class: 'err', role: 'alert' });
    const submit = async (e) => {
      e.preventDefault();
      try {
        result = await saveDevice(device?.id, model);
        dlg.close();
        toast(device ? 'Đã lưu thiết bị' : 'Đã thêm vào danh mục');
      } catch (x) { err.textContent = x.message; }
    };
    const dlg = h('dialog', { onclose: () => { dlg.remove(); resolve(result); } },
      h('form', { onsubmit: submit },
        h('div', { class: 'dlg-head' }, h('h2', {}, device ? 'Sửa sản phẩm' : 'Thêm sản phẩm'), iconBtn('close', 'Đóng', () => dlg.close())),
        h('div', { class: 'dlg-body' },
          h('div', { class: 'grid' },
            label('Tên', bind(model, 'name', { required: true, autofocus: true }), 'wide'),
            label('Loại', bind(model, 'category', { list: 'dl-category', placeholder: 'PLC' })),
            label('Đơn vị', bind(model, 'unit', { list: 'dl-unit' })),
            label('Công dụng', bind(model, 'purpose', { list: 'dl-purpose' }), 'wide'),
            h('div', { class: 'field full', role: 'group', 'aria-label': 'Bộ phận' }, h('span', {}, 'Bộ phận dùng, chọn được nhiều'), h('div', { class: 'dep-checks' }, departments().filter((d) => !d.hidden || model.departments.includes(d.name)).map(({ name }) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: model.departments.includes(name),
              onchange: (e) => { model.departments = e.target.checked ? [...model.departments, name] : model.departments.filter((x) => x !== name); } }), name)))),
            label('Thông số để so sánh', h('input', { class: 'in', value: model.params.join(', '), placeholder: 'Chiều cao, Bước tia', onchange: (e) => { model.params = [...new Set(e.target.value.split(/[,;]/).map((x) => x.trim()).filter(Boolean))]; drawRows(); } }), 'wide')),
          rows,
          h('button', { type: 'button', class: 'btn', onclick: () => { model.variants.push({}); drawRows(); rows.lastChild.querySelector('input').focus(); } }, icon('plus'), 'Mã khác')),
        h('div', { class: 'dlg-foot' }, err,
          h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Hủy'),
          h('button', { class: 'btn primary' }, 'Lưu'))));
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Sửa tên hãng viết sai. Gõ trùng tên hãng khác thì hai hãng thành một. */
function brandsDialog() {
  return new Promise((resolve) => {
    let done = false;
    const counts = new Map();
    for (const v of catalog.devices.flatMap((d) => d.variants)) if (v.brand) counts.set(v.brand, (counts.get(v.brand) || 0) + 1);
    const rows = [...counts].sort(([a], [b]) => a.localeCompare(b, 'vi')).map(([name, n]) => ({ name, n, input: h('input', { class: 'in', value: name, list: 'dl-brand', 'aria-label': `Tên đúng của ${name}` }) }));
    const save = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      const changes = rows.filter((r) => r.input.value.trim() && r.input.value.trim() !== r.name);
      if (!changes.length) { dlg.close(); return; }
      save.disabled = true;
      try {
        for (const r of changes) { await api('PUT', '/api/brands', { from: r.name, to: r.input.value.trim() }); done = true; }
        toast(`Đã sửa ${changes.length} hãng`);
        dlg.close();
      } catch (e) { toast(e.message, { bad: true }); save.disabled = false; }
    } }, 'Lưu');
    const dlg = openDialog('Tên hãng', 'small', h('div', { class: 'brand-list' }, rows.map((r) => [r.input, h('small', {}, `${r.n} mã`)])), h('div', { class: 'ask-foot' }, save));
    dlg.addEventListener('close', async () => { if (done) await loadCatalog().catch(() => {}); resolve(done); });
  });
}

/** Tải dần ảnh mẫu đã tra sẵn về máy. Link hỏng thì bỏ qua hẳn, lỗi mạng thì để lần mở app sau. */
export async function fetchPendingImages() {
  let done = 0;
  for (const { id, url } of await api('GET', '/api/pending-images')) {
    try {
      await api('PUT', `/api/variants/${id}/image`, { image: await imageFromWeb(url) });
      done += 1;
    } catch (e) {
      if (e.status === 422) await api('PUT', `/api/variants/${id}/image`, { image: '' });
    }
  }
  return done;
}

export function catalogView(root) {
  const state = { query: '', filters: {} };
  const facets = h('aside', { class: 'facets' });
  const list = h('div', { class: 'products' });
  const count = h('p');

  /** Bản mới nhất của thiết bị: thẻ đang hiện có thể được vẽ trước lần nạp gần nhất. */
  const fresh = (d) => findDevice(d.id) || d;
  const quick = (d, key, label) => h('input', {
    class: 'in', list: `dl-${key}`, value: d[key], placeholder: label, 'aria-label': `${label} của ${d.name}`,
    onchange: async (e) => {
      try { await saveDevice(d.id, { ...plain(fresh(d)), [key]: e.target.value }); toast('Đã lưu'); } catch (x) { toast(x.message, { bad: true }); }
      draw();
    },
  });

  /** Loại, công dụng: đã ghi thì chỉ hiện chữ, còn thiếu mới hiện ô để điền ngay. Muốn đổi thì bấm "Sửa". */
  const kinds = (full, list) => {
    const purposes = [...new Set(list.flatMap((v) => purposeOf(full, v).split(/\s*,\s*/)).filter(Boolean))];
    const said = [full.category, purposes.join(', ')].filter(Boolean).join(' · ');
    const missing = can.edit ? [!full.category && quick(full, 'category', 'Loại'), !purposes.length && quick(full, 'purpose', 'Công dụng')].filter(Boolean) : [];
    return [said && h('p', { class: 'sub kinds', title: said }, said), missing.length > 0 && h('div', { class: 'product-foot' }, missing)];
  };

  const depTags = (d) => d.departments.length > 0 && h('div', { class: 'pills' }, d.departments.map((x) => h('span', { class: 'pill dep' }, x)));

  const removeProduct = async (full, v) => {
    const label = [full.name, v.brand, v.code].filter(Boolean).join(' · ');
    if (!await confirmBox('Xóa sản phẩm?', `${label}. Các phiếu đã lập không thay đổi.`, 'Xóa')) return;
    try {
      if (full.variants.length > 1) await saveDevice(full.id, { ...plain(full), variants: full.variants.filter((x) => x.id !== v.id) });
      else { await api('DELETE', `/api/devices/${full.id}`); await loadCatalog(); }
      draw();
      toast('Đã xóa sản phẩm');
    } catch (x) { toast(x.message, { bad: true }); }
  };

  /** Mỗi sản phẩm (một hãng, một mã) là một thẻ riêng. */
  const card = (d, v) => {
    const full = findDevice(d.id);
    const kept = stockOf(nameOf(d, v), v);
    const past = historyOf({ variantId: v.id, code: v.code, brand: v.brand });
    const item = { ...v, name: nameOf(d, v) };
    return h('article', { class: 'product' },
      h('button', { type: 'button', class: 'pic', title: 'Giải thích mã hàng', 'aria-label': `Giải thích mã hàng: ${d.name} ${v.code}`, onclick: () => productDialog(item) }, thumb(v.image, 'big', d.name)), kept && stockTag(kept, () => stockDialog(kept)),
      h('div', { class: 'product-body opens', onclick: opensProduct(() => item) },
        frequentTag(isFrequent(v)), h('h2', {}, d.name),
        h('p', { class: 'ident' }, v.brand && h('b', {}, v.brand), v.code && h('span', { class: 'code' }, v.code)),
        v.spec && h('p', { class: 'sub', title: v.spec }, v.spec), depTags(full)),
      ...kinds(full, [v]),
      h('div', { class: 'acts' },
        can.papers && past.length > 0 && h('button', { type: 'button', class: 'pill act', title: 'Lịch sử mua', 'aria-label': `Lịch sử mua: ${past.length} lần`, onclick: () => historyDialog({ variantId: v.id, name: d.name, code: v.code, brand: v.brand }) }, icon('history'), past.length),
        h('span', { class: 'grow' }), buyLink(v.link), can.edit && frequentButton(v, draw),
        can.edit && textBtn('edit', 'Sửa', 'Sửa thông tin, thêm mã', async () => { if (await deviceDialog(fresh(full))) draw(); }),
        can.edit && moreMenu([textBtn('merge', 'Gộp thẻ', 'Gộp với món cùng loại thành một thẻ', async () => { if (await mergeDialog([fresh(full)])) draw(); }),
          textBtn('trash', 'Xóa', 'Xóa khỏi danh mục', () => removeProduct(fresh(full), v), 'del')], { label: '', title: 'Gộp, xóa' })));
  };

  const removeGroup = async (d) => {
    if (!await confirmBox('Xóa cả nhóm?', `${d.name}, gồm ${d.variants.length} mã. Các phiếu đã lập không thay đổi.`, 'Xóa')) return;
    try { await api('DELETE', `/api/devices/${d.id}`); await loadCatalog(); draw(); toast('Đã xóa nhóm'); } catch (x) { toast(x.message, { bad: true }); }
  };

  /** Thiết bị có nhiều mã: một thẻ, bấm vào để so sánh các mã. */
  const groupCard = (d) => {
    const full = findDevice(d.id);
    const open = () => groupDialog(full, { shown: d.variants, manage: { edit: async () => { if (await deviceDialog(fresh(full))) draw(); }, changed: draw } });
    const pics = [...new Set(d.variants.map((v) => v.image).filter(Boolean))].slice(0, 4);
    return h('article', { class: 'product multi' },
      h('button', { type: 'button', class: 'pic', title: 'So sánh các mã', 'aria-label': `So sánh ${full.variants.length} mã: ${d.name}`, onclick: open },
        pics.length > 1 ? h('div', { class: 'pics' }, pics.map((x) => thumb(x, 'mid'))) : thumb(pics[0], 'big', d.name)),
      h('div', { class: 'product-body opens', onclick: (e) => { if (!String(getSelection())) open(e); } },
        frequentTag(full.variants.some(isFrequent)), h('h2', {}, d.name),
        h('p', { class: 'ident' }, h('b', {}, `${full.variants.length} mã`), h('span', {}, [...new Set(full.variants.map((v) => v.brand).filter(Boolean))].join(', '))),
        h('p', { class: 'sub' }, full.variants.map((v) => v.code || v.spec).filter(Boolean).join(', ')), depTags(full)),
      ...kinds(full, full.variants),
      h('div', { class: 'acts' }, h('span', { class: 'grow' }),
        can.edit && textBtn('edit', 'Sửa', 'Sửa thông tin, thêm mã', async () => { if (await deviceDialog(fresh(full))) draw(); }),
        can.edit && moreMenu([textBtn('merge', 'Gộp thêm', 'Gộp thêm món cùng loại vào thẻ này', async () => { if (await mergeDialog([fresh(full)])) draw(); }),
          textBtn('split', 'Tách / xóa từng mã', 'Bỏ một mã khỏi nhóm, các mã khác giữ nguyên', open),
          textBtn('trash', 'Xóa cả nhóm', 'Xóa cả nhóm khỏi danh mục', () => removeGroup(fresh(full)), 'del')], { label: '', title: 'Gộp, xóa' })));
  };

  const hints = h('span', { class: 'hints' });
  const PAGE = 60;
  // Đủ cho phần nhìn thấy khi vừa mở trang.
  const FIRST = 20;
  let rest = [];
  let drawTurn = 0;
  let shown = 0;
  const draw = () => {
    const messy = can.edit ? planOf(catalog.devices).count : 0;
    const free = can.edit ? unassigned(catalog.devices).length : 0;
    hints.replaceChildren(moreMenu([
can.edit && textBtn('merge', `Sắp xếp danh mục${messy ? ` (${messy})` : ''}`, 'Gộp các món cùng loại, cùng hãng và ghi loại cho món còn thiếu', () => arrangeDialog(draw).catch((e) => toast(e.message, { bad: true }))),
      can.edit && lostImages.length > 0 && textBtn('image', `Lấy lại ảnh (${lostImages.length})`, 'Món đang thiếu ảnh mà app tìm lại được ảnh cũ', () => lostDialog(draw)),
      can.edit && textBtn('open', 'Nạp file bổ sung', 'Điền hãng, quy cách, link còn trống từ file đã tra sẵn, xem trước rồi mới ghi', () => openSupplement(draw)),
      free > 0 && textBtn('user', `Phân bộ phận (${free})`, 'Xem gợi ý bộ phận cho các món chưa phân', async () => { if (await assignDialog(catalog.devices)) { await loadCatalog(); draw(); } }),
    ], { label: 'Gợi ý', title: 'Gợi ý dọn danh mục', cls: 'btn' }) || '');
    const first = !facets.children.length;
    const opened = new Set([...facets.querySelectorAll('details[open]')].map((x) => x.dataset.key));
    const hot = filterCatalog(state.query, { ...state.filters, hot: true }).reduce((n, d) => n + d.variants.length, 0);
    facets.replaceChildren(h('button', { type: 'button', class: `facet hot-filter${state.filters.hot ? ' on' : ''}`, 'aria-pressed': String(Boolean(state.filters.hot)), title: `Mã có trong từ ${FREQUENT_REQUESTS} phiếu trong ${FREQUENT_MONTHS} tháng gần nhất, hoặc bạn tự gắn nhãn`,
      onclick: () => { state.filters.hot = !state.filters.hot; search(); } }, h('span', {}, icon('star'), 'Hay dùng'), h('span', {}, hot)), ...FACETS.map((f, i) => h('details', { 'data-key': f.key, open: first ? i < 2 : opened.has(f.key) }, h('summary', {}, f.title, icon('down')),
      facetCounts(f, state.query, state.filters).map((o) => h('button', {
        type: 'button', class: `facet${state.filters[f.key] === o.value ? ' on' : ''}${o.value === NONE ? ' none' : ''}`,
        'aria-pressed': String(state.filters[f.key] === o.value),
        onclick: () => { state.filters[f.key] = state.filters[f.key] === o.value ? '' : o.value; search(); },
      }, h('span', {}, o.label), h('span', {}, o.count))),
      can.edit && f.key === 'brand' && h('button', { type: 'button', class: 'facet edit', onclick: async () => { if (await brandsDialog()) { state.filters.brand = ''; draw(); } } }, h('span', {}, 'Sửa tên hãng'), icon('edit')))));
    const found = filterCatalog(state.query, state.filters);
    const codes = found.reduce((n, d) => n + d.variants.length, 0);
    count.textContent = `${found.length} món${codes > found.length ? ` · ${codes} mã` : ''}`;
    rest = found.map((d) => () => (findDevice(d.id).variants.length > 1 ? groupCard(d) : card(d, d.variants[0])));
    // Đang cuộn ở giữa trang thì vẽ đủ ngay, để trang không ngắn lại làm nhảy chỗ đang xem.
    const want = Math.max(PAGE, shown);
    const whole = root.scrollTop > 0;
    list.replaceChildren(...(found.length ? [] : [h('div', { class: 'list empty' },
      icon('search'), h('p', {}, 'Không tìm thấy'))]));
    more(whole ? want : FIRST);
    drawTurn += 1;
    const turn = drawTurn;
    const next = () => { if (turn !== drawTurn || !list.isConnected || !rest.length || list.children.length >= want) return; more(FIRST); setTimeout(next, 16); };
    if (!whole) setTimeout(next, 16);
  };
  // Vẽ dần theo cuộn để danh mục hàng nghìn món vẫn nhẹ. Vẽ lại sau khi sửa thì giữ số thẻ đang hiện.
  function more(n = PAGE) {
    list.append(...rest.splice(0, n).map((make) => make()));
    shown = list.children.length;
  }
  const scroll = () => {
    if (!list.isConnected) root.removeEventListener('scroll', scroll);
    else if (rest.length && root.scrollTop + root.clientHeight > root.scrollHeight - 600) more();
  };
  root.addEventListener('scroll', scroll);
  const search = () => { shown = 0; draw(); };

  const kho = stockStatus(async () => { await loadCatalog(); draw(); });
  const add = async () => {
    const preset = { category: state.filters.category === NONE ? '' : state.filters.category || '', purpose: state.filters.purpose === NONE ? '' : state.filters.purpose || '', departments: [NONE, '', undefined].includes(state.filters.department) ? [] : [state.filters.department] };
    if (await deviceDialog(null, preset)) draw();
  };
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Thiết bị'), count), kho.box,
      h('div', { class: 'right' },
        h('div', { class: 'search', style: 'width:260px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm', 'aria-label': 'Tìm thiết bị', oninput: (e) => { state.query = e.target.value; search(); } })),
        hints,
        can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Thêm thiết bị'))),
    sharedNotice(),
    h('div', { class: 'catalog' }, facets, list)));
  draw();
  catchUpStock(list, loadCatalog, draw, kho.draw);
}
