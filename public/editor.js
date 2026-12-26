import { h, icon, iconBtn, api, toast, dmy, today, imageField, money, thumb, buyLink, stepper, tile, groupTile, openDialog, downloadExcel } from './util.js';
import { withLink } from './stock-match.js';
import { orderPills } from './orders.js';
import { departmentSelect } from './departments.js';
import { catchUpStock, stock, loadStock, stockOf, similarStock, stockTag, stockCard, stockDialog, stockStatus, unsure } from './stock.js';
import { catalog, findDevice, findVariant, loadCatalog, FACETS, facetCounts, filterCatalog, saveDevice } from './catalog.js';
import { loadHistory, historyOf, repeatTag, historyDialog, isFrequent, frequentTag } from './history.js';
import { autosave } from './autosave.js';
import { liftCommon, firstProblem, isDuplicate, mergeLine, nameOf, stillLinked } from './match.js';
import { showProblem } from './send.js';
import { byFile } from './session.js';
import { costOf, isPending, requestName, requestStatus, total } from './status.js';
import { backToProject } from './projects.js';
import { priceField, costText } from './price.js';
import { combobox } from './combo.js';
import { groupDialog } from './group.js';
import { importDialog } from './import.js';
import { setChatTarget } from './ai.js';
import { kitsDialog } from './kits.js';
import { scanDialog } from './scan.js';
import { productDialog, opensProduct } from './product.js';
import { factsOf, followLine, settleLine, unsureOf } from './follow.js';
import { followBar, followPill, unsureBar } from './follow-ui.js';
import { bundleOf, bySid, inSetPrice, isSetCard, matesOf, membersOf, newSetId, roleOf, sameSlot, setBundled, setKey, setName, tidySets } from './sets.js';
import { setDialog } from './set-dialog.js';
import { priceMode } from './set-ui.js';

const MINE = ['requester', 'position', 'department', 'checker', 'approver'];
const REFRESH_MS = 180_000;
/** sid là mã ẩn của mã hàng, base là thông tin thiết bị lúc chép vào phiếu: nhờ đó sửa thiết bị thì phiếu đổi theo, xem follow.js. */
const fromVariant = (d, v) => ({ ...factsOf(d, v), deviceId: d.id, variantId: v.id, sid: v.sid, base: factsOf(d, v) });
const UNLINKED = { deviceId: null, variantId: null, sid: '', base: undefined, was: undefined };
const LINE = { qty: 1, sets: 1, issued: 0, actualDate: '', name: '', code: '', emcCode: '', brand: '', spec: '', unit: '', deliveryDate: '', type: '', reason: '', note: '', buyNote: '', contract: '', image: '', link: '', supplier: '', price: 0, marked: false, deviceId: null, variantId: null, sid: '', set: '', lead: false, bundled: false };
/** start: việc làm ngay khi vào phiếu: { rows } là món từ chat AI cần thêm, file Excel cần nhập, hoặc không có gì. */
export function editorView(root, topActions, request, config, start) {
  const { header, lines } = request;
  let reminded = false;
  const { saved, changed, flush, watch, drop } = autosave(request, () => {
    localStorage.setItem('dnmh-me', JSON.stringify(Object.fromEntries(MINE.map((k) => [k, header[k]]))));
    // Phiếu đã gửi mà sửa thì người mua ở máy khác không tự biết. Mỗi lần mở phiếu nhắc một lần.
    if (request.sentAt && !reminded && byFile() && localStorage.getItem('dnmh-role') !== 'buy') {
      reminded = true;
      toast('Phiếu này đã gửi mua. Sửa xong nhớ gửi lại file Excel cho người mua.', { action: 'Xuất Excel', onAction: () => exportExcel() });
    }
  });

  const exportExcel = async () => {
    if (!lines.length) { toast('Phiếu chưa có thiết bị nào để xuất.', { bad: true }); return; }
    const problem = firstProblem(lines);
    if (problem) { showProblem(problem); return; }
    if (!header.project.trim()) { toast('Hãy nhập tên dự án.', { bad: true }); infoBox.querySelector('.project').focus(); return; }
    try {
      await flush();
      downloadExcel(request.id);
    } catch (e) { toast(e.message, { bad: true }); }
  };
  topActions.replaceChildren(saved, h('button', { type: 'button', class: 'btn excel', onclick: exportExcel }, icon('file'), 'Xuất Excel'));

  // ---------- Chọn thiết bị ----------
  const state = { query: '', filters: {}, inStock: false, cursor: 0, flat: [], shown: 0 };
  const PAGE = 60;
  const results = h('div', { class: 'results tiles', id: 'results' });
  const search = h('input', {
    class: 'in', type: 'search', placeholder: 'Tìm thiết bị', 'aria-label': 'Tìm thiết bị', title: 'Gõ "aptomat x5" rồi Enter để thêm 5 cái', autocomplete: 'off',
    oninput: () => { state.query = search.value; resetPicker(); },
    onkeydown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        state.cursor = Math.max(0, Math.min(state.flat.length - 1, state.cursor + (e.key === 'ArrowDown' ? 1 : -1)));
        if (state.cursor >= state.shown) more();
        markCursor();
        results.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        const hit = state.flat[state.cursor];
        if (hit) { pick(hit); search.select(); }
      }
    },
  });
  const filters = h('div', { class: 'filters' });
  const kho = stockStatus(async () => { await loadCatalog(); draw(); });
  /** "aptomat x5": phần cuối là số lượng cần thêm. */
  const parseQuery = () => {
    const m = /^(.*\S)\s+[x*]\s?(\d{1,6})$/i.exec(state.query.trim());
    return m ? { text: m[1], qty: Number(m[2]) } : { text: state.query, qty: 1 };
  };
  const markCursor = () => results.querySelectorAll('.tile').forEach((el, i) => el.classList.toggle('cur', i === state.cursor));
  const resetPicker = () => { state.cursor = 0; state.shown = 0; results.scrollTop = 0; drawPicker(); };
  const setFilter = (key, value) => { state.filters[key] = value; resetPicker(); };
  // Mỗi ô chỉ liệt kê giá trị còn hợp với các ô kia và ô tìm, nên không chọn ra danh sách rỗng.
  const combos = FACETS.map((f) => combobox({
    label: f.title, get: () => state.filters[f.key] || '', set: (value) => setFilter(f.key, value),
    options: () => facetCounts(f, parseQuery().text, state.filters),
  }));
  const stockOnly = h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { state.inStock = e.target.checked; resetPicker(); } }), 'Còn hàng');
  const hotOnly = h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => setFilter('hot', e.target.checked) }), 'Hay dùng');
  const reset = h('button', { type: 'button', class: 'link', onclick: () => { state.filters = {}; state.inStock = false; resetPicker(); } }, 'Bỏ lọc');
  filters.append(...combos.map((c) => c.box), stockOnly, hotOnly, reset);
  let inList = new Map();
  const badge = (n) => n > 0 && h('span', { class: 'badge', title: 'Đã có trong phiếu' }, n);
  /** Thiết bị có nhiều mã thì mở bảng so sánh, một mã (hoặc tìm đúng một mã) thì thêm ngay. */
  const pick = ({ d, v }) => {
    const { qty } = parseQuery();
    // Động cơ có món đi cùng thì hỏi mua cả bộ hay mua lẻ, kể cả khi ô tìm chỉ còn đúng động cơ đó.
    if (isSetCard(v ? { variants: [v] } : findDevice(d.id))) setDialog(findDevice(d.id), { index: bySid(catalog.devices), shown: d.variants, inList, qty, onAdd: addSets });
    else if (v) add(d, v, qty);
    else groupDialog(findDevice(d.id), { shown: d.variants, inList, qty, onAdd: (list) => addPicks(d, list) });
  };
  const pickerTile = (hit) => {
    const { d, v } = hit;
    const onclick = () => pick(hit);
    if (v) return tile(d, v, { twin: d.many, tag: frequentTag(isFrequent(v)), extra: stockTag(stockOf(nameOf(d, v), v)), onclick, badge: badge(inList.get(v.id)) });
    const kept = d.variants.map((x) => stockOf(nameOf(d, x), x)).filter((x) => x?.qty > 0 && !unsure(x)).length;
    return groupTile(d, { onclick, tag: frequentTag(findDevice(d.id).variants.some(isFrequent)), badge: badge(d.variants.reduce((n, x) => n + (inList.get(x.id) || 0), 0)), extra: kept > 0 && h('span', { class: 'pill good', title: `${kept} mã còn trong kho` }, icon('box'), `Tồn ${kept} mã`) });
  };
  // Vẽ dần theo cuộn để danh mục lớn vẫn nhẹ.
  const more = () => {
    results.append(...state.flat.slice(state.shown, state.shown + PAGE).map(pickerTile));
    state.shown = Math.min(state.flat.length, state.shown + PAGE);
  };
  results.addEventListener('scroll', () => {
    if (state.shown < state.flat.length && results.scrollTop + results.clientHeight > results.scrollHeight - 300) { more(); markCursor(); }
  });
  function drawPicker() {
    const { text } = parseQuery();
    for (const c of combos) c.refresh();
    combos[FACETS.findIndex((f) => f.key === 'purpose')].box.hidden = !catalog.devices.some((d) => d.purpose);
    stockOnly.hidden = !stock.connected;
    stockOnly.firstChild.checked = state.inStock;
    hotOnly.firstChild.checked = Boolean(state.filters.hot);
    reset.hidden = !(Object.values(state.filters).some(Boolean) || state.inStock);
    state.flat = filterCatalog(text, state.filters).flatMap((d) => {
      const variants = d.variants.filter((v) => !state.inStock || !stock.connected || stockOf(nameOf(d, v), v)?.qty > 0);
      const many = findDevice(d.id).variants.length > 1;
      return variants.length ? [{ d: { ...d, variants, many }, v: variants.length === 1 ? variants[0] : null }] : [];
    });
    inList = new Map();
    for (const l of lines) if (l.variantId) inList.set(l.variantId, (inList.get(l.variantId) || 0) + total(l));
    const scroll = results.scrollTop;
    const want = Math.max(PAGE, state.shown);
    state.shown = 0;
    results.replaceChildren();
    if (state.flat.length) while (state.shown < Math.min(want, state.flat.length)) more();
    else {
      results.append(h('div', { class: 'empty' }, icon('search'), h('p', {}, 'Chưa có trong danh mục'),
        h('button', { type: 'button', class: 'btn', onclick: () => addBlank(text.trim(), parseQuery().qty) }, icon('plus'), text.trim() ? `Thêm "${text.trim()}"` : 'Tự nhập')));
    }
    results.scrollTop = scroll;
    markCursor();
  }

  // ---------- Dòng thiết bị ----------
  const tbody = h('tbody');
  const linesBox = h('div', { class: 'lines' });
  const lineCount = h('h2');
  let openLine = null;
  const deviceOf = (l) => findVariant(l.variantId);

  /** Dòng đứng trước cùng món với dòng này, -1 nếu không có. */
  const twinOf = (l) => lines.slice(0, lines.indexOf(l)).findIndex((x) => sameSlot(x, l) && isDuplicate(x, l));
  /** Sau mỗi lần thêm, bỏ, chuyển món: món của một bộ đứng liền nhau, bộ mất động cơ thì thành mua lẻ. */
  const tidy = () => { lines.splice(0, lines.length, ...tidySets(lines)); };
  /** Nhớ cả phiếu để hoàn tác những việc đụng tới nhiều dòng. */
  const remember = () => {
    const old = lines.map((l) => [l, { ...l }]);
    return () => {
      for (const [l, was] of old) { for (const k of Object.keys(l)) if (!(k in was)) delete l[k]; Object.assign(l, was); }
      lines.splice(0, lines.length, ...old.map(([l]) => l));
      changed();
      draw();
    };
  };

  /** Thêm một dòng. Món đã có trong phiếu thì cộng dồn vào dòng cũ, không tạo dòng trùng. */
  function put(line) {
    const l = { ...LINE, ...line };
    const at = lines.findIndex((x) => sameSlot(x, l) && ((l.variantId && x.variantId === l.variantId) || isDuplicate(x, l, true)));
    if (at < 0) return lines.push(l) - 1;
    mergeLine(lines[at], l);
    return at;
  }
  /** Dòng mua lẻ của mã này. Món nằm trong bộ thì đi theo số bộ, không cộng thêm vào đó. */
  const rowOf = (d, v) => lines.find((l) => !l.set && (l.variantId === v.id || isDuplicate(l, fromVariant(d, v), true)));
  /** Món đã có thì chỉ tăng số lượng, giữ ghi chú của dòng đó. Trả về vị trí dòng. */
  function bump(d, v, qty) {
    const old = rowOf(d, v);
    if (!old) return put({ ...fromVariant(d, v), qty });
    old.qty = Math.round(((Number(old.qty) || 0) + qty) * 1e6) / 1e6;
    return lines.indexOf(old);
  }
  function add(d, v, qty = 1) {
    const at = bump(d, v, qty);
    changed();
    draw(at);
  }
  /** Thêm một bộ: các dòng cùng mã bộ, động cơ đứng đầu. Bộ giống hệt đã có thì cộng số bộ. Trả về vị trí dòng động cơ. */
  function putSet(members) {
    const key = setKey(members);
    const twin = lines.find((l) => l.lead && Boolean(l.bundled) === Boolean(members[0].bundled) && setKey(membersOf(lines, l)) === key);
    if (twin) {
      for (const m of members) mergeLine(membersOf(lines, twin).find((l) => (l.sid && l.sid === m.sid) || isDuplicate(l, m)), m);
      return lines.indexOf(twin);
    }
    const set = members[0].set && !lines.some((l) => l.set === members[0].set) ? members[0].set : newSetId();
    const at = lines.length;
    lines.push(...members.map((m, i) => ({ ...LINE, ...m, set, lead: i === 0 })));
    return at;
  }
  /** Thêm từ hộp chọn của thẻ mua theo bộ, xem set-dialog.js. */
  function addSets({ sets, loose }) {
    let at = -1;
    for (const { lead, mates, qty } of sets) at = putSet([lead, ...mates].map((x) => ({ ...fromVariant(x.d, x.v), qty, sets: 1 })));
    if (loose.length) at = addLoose(loose.map(({ v, qty }) => ({ d: findVariant(v.id).device, v, qty })));
    changed();
    draw(at);
    toast(`Đã thêm ${[sets.length && `${sets.reduce((n, x) => n + x.qty, 0)} bộ`, loose.length && `${loose.length} mã mua lẻ`].filter(Boolean).join(', ')} vào phiếu`);
  }
  /** Thêm các mã đã tích trong hộp chọn mã: [{ v, qty }]. */
  function addPicks(d, list) {
    const at = addLoose(list.map((x) => ({ ...x, d })));
    changed();
    draw(at);
    toast(`Đã thêm ${list.length} mã vào phiếu`);
  }
  function addLoose(list) {
    let at = -1;
    for (const { d, v, qty } of list) {
      // Số điền là số cái cần thêm, nên dòng tính theo bộ được đổi về tổng số trước khi cộng.
      const old = rowOf(d, v);
      if (old && Number(old.sets) > 1) Object.assign(old, { qty: total(old), sets: 1 });
      at = bump(d, v, qty);
    }
    return at;
  }
  function addMany(list) {
    let at = -1;
    const before = lines.length;
    // Bộ trong file hay bộ mẫu vào phiếu nguyên bộ, không nhập lẫn với món mua lẻ.
    const tidied = tidySets(list.map((l) => ({ ...LINE, ...l })));
    for (const l of tidied) if (!l.set) at = put(l); else if (l.lead) at = putSet(membersOf(tidied, l));
    changed();
    draw(at);
    return list.length - (lines.length - before);
  }
  function addBlank(name = '', qty = 1) {
    lines.push({ ...LINE, name, qty });
    openLine = lines.at(-1);
    changed();
    draw(lines.length - 1);
    tbody.querySelector('.drawer input')?.focus();
  }
  /** Món trong bộ mẫu lấy thông tin mới nhất từ danh mục, trừ khi đã bị xóa khỏi danh mục. */
  const addKit = (list) => addMany(list.map((l) => {
    const { device, variant } = deviceOf(l);
    return variant ? { ...l, ...fromVariant(device, variant) } : { ...l, ...UNLINKED };
  }));
  const addRows = ({ header: from, rows }) => {
    const list = rows.map(({ line, hit }) => {
      if (!hit) return { ...line };
      const known = Object.fromEntries(Object.entries(fromVariant(hit.d, hit.v)).filter(([, x]) => x));
      return { ...line, ...known };
    });
    // Đầu phiếu đang có dòng khác thì không đổi thông tin chung của các dòng đó.
    if (!lines.length) {
      liftCommon(list, header);
      if (!header.project) header.project = from?.project || '';
      if (!header.note) header.note = from?.note || '';
      drawInfo();
    } else liftCommon(list, { ...header });
    const merged = addMany(list);
    toast(`Đã nhập ${rows.length} món${merged ? `, ${merged} món trùng đã cộng dồn` : ''}`);
  };
  const openImport = (file) => importDialog(file instanceof File ? file : null, addRows);

  const text = (obj, key, props = {}, after) => h(props.rows ? 'textarea' : 'input', { class: 'in', value: obj[key] || '', oninput: (e) => { obj[key] = e.target.value; changed(); after?.(); }, ...props });
  const typeSelect = (obj, blank, after) => h('select', { class: 'in', onchange: (e) => { obj.type = e.target.value; changed(); after?.(); } },
    h('option', { value: '' }, blank), config.requestTypes.map((t) => h('option', { value: t, selected: obj.type === t }, t)));
  const field = (label, input, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, label), input);
  const group = (label, content, cls = '') => h('div', { class: `field ${cls}` }, h('span', {}, label), content);

  function drawer(l, i, refresh) {
    // Chuyển chỗ thì cả bộ đi cùng nhau.
    const blocks = [...Map.groupBy(lines, (x) => x.set || x).values()];
    const own = blocks.findIndex((b) => b.includes(l));
    const move = (to) => { const [b] = blocks.splice(own, 1); blocks.splice(to, 0, b); lines.splice(0, lines.length, ...blocks.flat()); changed(); draw(lines.indexOf(l)); };
    const members = membersOf(lines, l);
    const store = async () => {
      if (!l.name.trim()) { toast('Hãy nhập tên thiết bị trước.', { bad: true }); return; }
      const known = catalog.devices.flatMap((d) => d.variants.map((v) => ({ d, v }))).find(({ d, v }) => isDuplicate({ ...v, name: nameOf(d, v) }, l, true));
      if (known) {
        Object.assign(l, { deviceId: known.d.id, variantId: known.v.id, sid: known.v.sid, base: factsOf(known.d, known.v), image: l.image || known.v.image, link: l.link || known.v.link });
        changed();
        draw();
        toast('Món này đã có trong danh mục');
        return;
      }
      try {
        const same = catalog.devices.find((d) => d.name.trim().toLowerCase() === l.name.trim().toLowerCase());
        const variant = { brand: l.brand, code: l.code, spec: l.spec, emcCode: l.emcCode, image: l.image, link: l.link };
        const d = same
          ? await saveDevice(same.id, { ...same, variants: [...same.variants, variant] })
          : await saveDevice(null, { name: l.name, unit: l.unit, category: '', purpose: '', variants: [variant] });
        l.deviceId = d.id;
        const v = d.variants.at(-1);
        Object.assign(l, { variantId: v.id, sid: v.sid, base: factsOf(d, v) });
        changed();
        draw();
        toast('Đã lưu vào danh mục');
      } catch (e) { toast(e.message, { bad: true }); }
    };
    const storeBtn = h('button', { type: 'button', class: 'btn', hidden: Boolean(l.variantId), onclick: store }, icon('plus'), 'Lưu vào danh mục');
    // Sửa thành mã khác thì dòng này không còn là món cũ: bỏ nối để số tồn, lịch sử và nút thêm không tính nhầm.
    const onchange = () => {
      const { device, variant } = deviceOf(l);
      if (!variant || stillLinked(l, nameOf(device, variant), variant)) return;
      Object.assign(l, UNLINKED);
      storeBtn.hidden = false;
      changed();
      refresh();
      drawPicker();
      toast('Mã đã khác danh mục, app tính đây là món khác');
    };
    return h('tr', { class: 'drawer' }, h('td', { colspan: 4 }, h('div', { class: 'grid' },
      group('Ảnh', imageField(() => l.image, (x) => { l.image = x; changed(); refresh(); }, () => l.link), 'pic-field'),
      field('Tên', text(l, 'name', { onchange }, refresh), 'wide'),
      field('Mã hàng', text(l, 'code', { onchange }, refresh)),
      field('Hãng', text(l, 'brand', { list: 'dl-brand', onchange }, refresh)),
      field('Đơn vị', text(l, 'unit', { list: 'dl-unit' }, refresh)),
      inSetPrice(l) ? group('Đơn giá (đ)', h('p', { class: 'in-set' }, 'Trong giá cả bộ, ghi ở động cơ'))
        : group(l.bundled ? 'Giá cả bộ (đ)' : 'Đơn giá (đ)', priceField(l, request.id, (all) => { changed(); if (all) draw(); else { refresh(); drawCount(); } }, bundleOf(lines, l))),
      l.lead && group('Cách ghi giá', priceMode(l.bundled, setName(l), (on) => { setBundled(members, on); changed(); draw(); })),
      field('Nhà cung cấp', text(l, 'supplier', { list: 'dl-supplier' })),
      field('Quy cách', text(l, 'spec', { rows: 2, onchange }, refresh), 'wide'),
      field('Ghi chú riêng của món', text(l, 'note', { rows: 2 }, refresh), 'wide'),
      !l.set && group('Số bộ', stepper(() => Number(l.sets) || 1, (n) => { l.sets = n > 0 ? n : 1; changed(); refresh(); }, `số bộ, dòng ${i + 1}`)),
      h('details', { class: 'more full', open: Boolean(l.deliveryDate || l.type || l.contract || l.reason || l.emcCode) }, h('summary', {}, 'Thêm'), h('div', { class: 'grid' },
        field('Ngày giao riêng', text(l, 'deliveryDate', { type: 'date' }, refresh)),
        field('Kiểu riêng', typeSelect(l, 'Theo phiếu')),
        field('Mã hợp đồng riêng', text(l, 'contract', { placeholder: header.contract }, refresh)),
        field('EMC code', text(l, 'emcCode')),
        field('Lý do xuất', text(l, 'reason'), 'wide'),
        field('Link mua', text(l, 'link', { type: 'url', placeholder: 'https://' }, refresh), 'wide'))),
      h('div', { class: 'tools' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: l.marked, onchange: (e) => { l.marked = e.target.checked; changed(); refresh(); } }), 'Tô vàng'),
        storeBtn,
        historyOf(l, request.id).length > 0 && iconBtn('history', 'Lịch sử mua', () => historyDialog(l, request.id)),
        own > 0 && iconBtn('up', l.set ? 'Chuyển cả bộ lên' : 'Chuyển lên', () => move(own - 1)),
        own < blocks.length - 1 && iconBtn('down', l.set ? 'Chuyển cả bộ xuống' : 'Chuyển xuống', () => move(own + 1))))));
  }

  /** Gợi ý tồn kho của một dòng. Chỉ gợi ý, không tự đổi phiếu. */
  function stockHint(l, device, variant) {
    if (!stock.connected || !variant) return [];
    const act = (label, title, fn) => h('button', { type: 'button', class: 'pill act', title, onclick: fn }, label);
    const item = stockOf(nameOf(device, variant), variant);
    if (item) {
      const need = total(l);
      const usable = item.qty > 0 && need > 0 && !unsure(item) && !/kho/i.test(l.note);
      return [stockTag(item, () => stockDialog(item)),
        usable && item.qty >= need && act('Lấy kho', 'Kho đủ: ghi chú "Tồn kho" và tô vàng', () => { l.note = [l.note, 'Tồn kho'].filter(Boolean).join('. '); l.marked = true; changed(); draw(); }),
        usable && !l.set && item.qty < need && !item.missing.length && Number(l.sets) === 1 && act(`Chỉ mua ${need - item.qty}`, `Lấy ${item.qty} từ kho, mua phần còn thiếu`, () => { l.qty = need - item.qty; l.note = [l.note, `Lấy thêm ${item.qty} từ kho`].filter(Boolean).join('. '); changed(); draw(); })];
    }
    const near = similarStock(nameOf(device, variant), variant);
    if (!near.length) return [];
    return [h('button', { type: 'button', class: 'pill warn', title: 'Kho có mã gần giống, bấm để kiểm tra', onclick: () => {
      const dlg = openDialog('Có phải cùng món?', 'mid', h('p', { class: 'compare' }, 'Đang chọn: ', h('b', { class: 'code' }, variant.code)), near.map((x) => stockCard(x, h('button', { type: 'button', class: 'btn primary', onclick: async () => {
        try {
          const full = catalog.devices.find((d) => d.id === device.id);
          await saveDevice(full.id, { ...full, variants: full.variants.map((v) => (v.id === variant.id ? { ...v, stockId: withLink(v.stockId, x.stock, x.id) } : v)) });
          dlg.close();
          draw();
        } catch (e) { toast(e.message, { bad: true }); }
      } }, 'Đúng'))));
    } }, icon('alert'), 'Kho có mã gần giống')];
  }

  /** Các mã cùng vai trò để đổi: driver chỉ đổi sang driver. Thẻ thường thì mọi mã. */
  const swapsOf = (device, variant) => (isSetCard(device) ? { ...device, variants: device.variants.filter((v) => roleOf(device, v) === roleOf(device, variant)) } : device);
  /** Đổi động cơ của bộ thì driver, cáp đổi theo món đi cùng của động cơ mới. Món nào động cơ mới không ghi thì để nguyên. */
  function swapMates(l, v) {
    const index = bySid(catalog.devices);
    const next = new Map(matesOf(v, index).map((x) => [x.role, x]));
    for (const m of membersOf(lines, l).filter((x) => x !== l)) {
      const { device, variant } = deviceOf(m);
      const to = variant && next.get(roleOf(device, variant));
      if (to && to.v.id !== variant.id) Object.assign(m, fromVariant(to.d, to.v), { price: 0, supplier: '', was: undefined });
    }
  }
  /** Dòng đầu của một bộ: tên bộ, số bộ, bỏ cả bộ. */
  function setHead(l) {
    const members = membersOf(lines, l);
    const name = setName(l);
    const full = matesOf(deviceOf(l).variant || {}, bySid(catalog.devices));
    const odd = members.some((m) => total(m) !== total(l));
    return h('tr', { class: 'set-head' }, h('td', { class: 'c-no' }, icon('kit')),
      h('td', {}, h('div', { class: 'nm' }, name), h('div', { class: 'pills' },
        h('span', { class: `pill${full.length && members.length > full.length ? ' good' : ''}` }, full.length && members.length > full.length ? `Đủ bộ ${members.length} món` : `${members.length} món`),
        l.bundled && h('span', { class: 'pill' }, 'Giá cả bộ'),
        odd && h('span', { class: 'pill warn', title: 'Chỉnh số bộ ở đây thì mọi món về cùng số lượng' }, icon('alert'), 'Các món khác số lượng'))),
      h('td', { class: 'c-qty' }, stepper(() => total(l), (n) => { for (const m of members) Object.assign(m, { qty: n, sets: 1 }); changed(); for (const m of members) rows.get(m)?.(); drawPicker(); }, `số bộ ${name}`), h('div', { class: 'sum-line' }, 'bộ')),
      h('td', { class: 'c-act' }, h('div', { class: 'acts' }, iconBtn('trash', `Xóa cả ${name}`, () => {
        const undo = remember();
        lines.splice(0, lines.length, ...lines.filter((x) => x.set !== l.set));
        changed();
        draw();
        toast(`Đã xóa "${name}"`, { action: 'Hoàn tác', onAction: undo });
      }, 'del'))));
  }
  /** Món đi cùng chưa lấy, bấm để thêm lại vào bộ. */
  function setBack(l) {
    const members = membersOf(lines, l);
    const has = new Set(members.map((m) => { const { device, variant } = deviceOf(m); return variant ? roleOf(device, variant) : ''; }));
    const lack = matesOf(deviceOf(l).variant || {}, bySid(catalog.devices)).filter((x) => !has.has(x.role));
    return lack.length ? h('tr', { class: 'set-back' }, h('td', {}), h('td', { colspan: 3 }, h('div', { class: 'pills' }, lack.map((x) => h('button', { type: 'button', class: 'pill act', title: `Thêm ${x.v.code} vào bộ này`, onclick: () => {
      const line = { ...LINE, ...fromVariant(x.d, x.v), qty: total(l), sets: 1, set: l.set, bundled: l.bundled };
      lines.splice(lines.indexOf(members.at(-1)) + 1, 0, line);
      tidy();
      changed();
      draw(lines.indexOf(line));
    } }, icon('plus'), x.role))))) : false;
  }
  // Hàm vẽ lại của từng dòng, để đổi số bộ thì các món trong bộ đổi theo mà ô đang gõ không mất con trỏ.
  const rows = new Map();
  function lineRow(l, i) {
    const info = h('div', { class: 'info opens', onclick: opensProduct(() => l) });
    const picture = h('button', { type: 'button', class: 'pic', title: 'Giải thích mã hàng', 'aria-label': `Giải thích mã hàng, dòng ${i + 1}`, onclick: () => productDialog(l) });
    const toggle = () => { openLine = openLine === l ? null : l; draw(); };
    const sum = h('div', { class: 'sum-line' });
    const row = h('tr', { class: 'line' });
    const swapPill = (device, variant) => device && swapsOf(device, variant).variants.length > 1 && h('button', { type: 'button', class: 'pill act', title: 'So sánh và đổi sang mã khác', onclick: () => groupDialog(swapsOf(device, variant), {
      current: variant.id, inList: new Map(lines.filter((x) => x.variantId && sameSlot(x, l)).map((x) => [x.variantId, total(x)])),
      onPick: (v) => {
        const undo = remember();
        const lead = l.set && membersOf(lines, l)[0];
        // Giá cũ là giá của bộ cũ nên cũng bỏ.
        if (l.bundled) lead.price = 0;
        if (l.lead) swapMates(l, v);
        Object.assign(l, fromVariant(device, v), { price: 0, supplier: '', was: undefined });
        changed();
        draw();
        if (l.lead) toast('Đã đổi động cơ, các món đi cùng đổi theo', { action: 'Hoàn tác', onAction: undo });
      },
    }) }, icon('refresh'), `Đổi mã (${swapsOf(device, variant).variants.length})`);
    const merge = (at) => {
      mergeLine(lines[at], l);
      lines.splice(lines.indexOf(l), 1);
      changed();
      draw(at);
    };
    const refresh = () => {
      const twin = twinOf(l);
      const { device, variant } = deviceOf(l);
      picture.replaceChildren(thumb(l.image, '', l.name));
      info.replaceChildren(
        h('div', { class: 'nm' }, l.name || h('span', { class: 'muted' }, 'Chưa có tên')),
        h('div', { class: 'ident' }, l.brand && h('b', {}, l.brand), l.code && h('span', { class: 'code' }, l.code)),
        l.spec && h('div', { class: 'sub', title: l.spec }, l.spec),
        h('div', { class: 'pills' }, [
          twin >= 0 && h('button', { type: 'button', class: 'pill bad', title: `Trùng với dòng ${twin + 1}, bấm để gộp`, onclick: () => merge(twin) }, icon('alert'), `Trùng dòng ${twin + 1} · Gộp`),
          followPill(l, () => { delete l.was; changed(); draw(); }), swapPill(device, variant), repeatTag(l, request.id), ...stockHint(l, device, variant),
          l.deliveryDate && h('span', { class: 'pill' }, icon('calendar'), dmy(l.deliveryDate).slice(0, 5)),
          ...orderPills(l, header, request.orders?.[l.uid]),
          l.contract && h('span', { class: 'pill' }, l.contract),
          l.note && h('span', { class: 'pill note', title: l.note }, icon('note'), l.note),
          l.buyNote && h('span', { class: 'pill note', title: `Người mua ghi: ${l.buyNote}` }, icon('cart'), l.buyNote),
        ].filter(Boolean)));
      if (l.set) qty.replaceChildren(h('b', { class: 'set-qty' }, total(l)));
      sum.replaceChildren(!l.set && Number(l.sets) > 1 ? h('b', {}, `× ${l.sets} bộ = ${total(l)}`) : '', ' ', l.unit, inSetPrice(l) ? h('div', {}, 'trong giá bộ') : costOf(l) > 0 ? h('div', {}, money(costOf(l))) : '');
      drawCount();
      row.classList.toggle('marked', l.marked);
    };
    // Món trong bộ theo số bộ ở dòng đầu của bộ.
    const qty = h('div');
    if (!l.set) qty.append(stepper(() => Number(l.qty) || 0, (n) => { l.qty = n; changed(); refresh(); drawPicker(); }, `số lượng, dòng ${i + 1}`));
    if (l.set) row.classList.add('in-kit');
    row.append(
      h('td', { class: 'c-no' }, i + 1),
      h('td', {}, h('div', { class: 'with-pic' }, picture, info)),
      h('td', { class: 'c-qty' }, qty, sum),
      h('td', { class: 'c-act' }, h('div', { class: 'acts' },
        /^https?:\/\//.test(l.link || '') && buyLink(l.link),
        iconBtn('edit', 'Chi tiết', toggle, openLine === l ? 'on' : ''),
        iconBtn(l.set ? 'close' : 'trash', l.lead ? 'Không lấy động cơ, các món còn lại thành mua lẻ' : l.set ? 'Không lấy món này' : 'Xóa dòng', () => {
          const undo = remember();
          const { set, lead } = l;
          const rest = set ? membersOf(lines, l).length - 1 : 0;
          lines.splice(lines.indexOf(l), 1);
          tidy();
          changed();
          draw();
          toast(set && (lead || rest < 2) ? `Đã bỏ "${l.name}", ${rest > 1 ? `${rest} món còn lại` : 'món còn lại'} thành mua lẻ` : `Đã xóa "${l.name || 'dòng trống'}"`, { action: 'Hoàn tác', onAction: undo });
        }, 'del'))));
    refresh();
    rows.set(l, refresh);
    const last = l.set && lines[i + 1]?.set !== l.set;
    row.classList.toggle('kit-end', last);
    return [l.lead && setHead(l), row, openLine === l && drawer(l, i, refresh), last && setBack(membersOf(lines, l)[0])].filter(Boolean);
  }

  const step = (name, label, n) => h('li', {}, h('span', {}, icon(name)), h('b', {}, `${n}. ${label}`));
  /** Món đi theo thiết bị khi danh mục vừa được nạp lại. Phiếu đã có người làm theo thì để lại dấu, giống lib/follow.js. */
  function catchUp() {
    const day = request.sentAt || ['sent', 'approved', 'changed'].includes(request.approval?.state) ? today() : '';
    const moved = lines.filter((l) => { const { device, variant } = deviceOf(l); return variant && followLine(l, factsOf(device, variant), day).changed.length; });
    if (!moved.length) return;
    changed();
    toast(moved.length === 1 ? `"${moved[0].name}" vừa đổi theo mục Thiết bị` : `${moved.length} món vừa đổi theo mục Thiết bị`);
  }
  const notice = h('div');
  function drawNotice() {
    const unsure = lines.flatMap((l) => { const { device, variant } = deviceOf(l); const now = variant && factsOf(device, variant); return now && isPending(l) && unsureOf(l, now).length ? [{ l, now }] : []; });
    notice.replaceChildren(...[
      unsureBar(unsure, (take) => { for (const { l, now } of unsure) settleLine(l, now, take); changed(); draw(); toast(take ? 'Đã lấy theo mục Thiết bị' : 'Đã giữ như phiếu'); }),
      request.sentAt && followBar(lines, { byFile: byFile(), excel: exportExcel, seen: () => { for (const l of lines) delete l.was; changed(); draw(); } }),
    ].filter(Boolean));
  }
  const drawCount = () => { lineCount.textContent = [`#${request.id}`, lines.length && `${lines.length} món`, costText(requestStatus(lines, header))].filter(Boolean).join(' · '); };
  function draw(flash = -1) {
    drawCount();
    drawNotice();
    if (lines.length) {
      rows.clear();
      tbody.replaceChildren(...lines.flatMap(lineRow));
      linesBox.replaceChildren(h('table', {}, tbody), lines.some((l) => l.set) ? h('label', { class: 'set-rows' }, h('span', {}, 'Bộ trong file Excel'), h('select', { class: 'in', onchange: (e) => { header.setRows = e.target.value; changed(); } },
        [['', 'Mỗi món một dòng'], ['one', 'Một dòng cho cả bộ']].map(([value, label]) => h('option', { value, selected: (header.setRows || '') === value }, label)))) : '');
    } else linesBox.replaceChildren(h('ol', { class: 'steps' }, step('box', 'Bấm chọn món', 1), step('plus', 'Chỉnh số lượng', 2), step('cart', 'Gửi mua hàng', 3)));
    if (flash >= 0) {
      const row = tbody.querySelectorAll('tr.line')[flash];
      row?.classList.add('flash');
      row?.scrollIntoView({ block: 'nearest' });
    }
    drawPicker();
  }

  // ---------- Thông tin phiếu ----------
  const infoBox = h('div');
  function drawInfo() {
    const summary = h('span', { class: 'sum' });
    const drawSummary = () => summary.replaceChildren(
      h('span', { class: header.requester ? '' : 'need' }, icon('user'), header.requester || 'Người đề xuất?'),
      h('span', { class: header.deliveryDate ? '' : 'need' }, icon('calendar'), header.deliveryDate ? `Giao ${dmy(header.deliveryDate)}` : 'Ngày giao?'),
      header.type ? h('span', {}, header.type) : '', header.contract ? h('span', {}, header.contract) : '');
    const head = (key, props) => text(header, key, props, drawSummary);
    drawSummary();
    infoBox.replaceChildren(
      // Tên phiếu đứng đầu như ở Theo dõi và phiếu của người mua, dự án nằm ngay dưới.
      text(header, 'title', { class: 'req-title', placeholder: requestName(request.id), 'aria-label': 'Tên phiếu', maxlength: 200 }, drawCount),
      h('label', { class: 'req-project' }, h('span', {}, 'Dự án'), head('project', { class: 'project', placeholder: 'Tên dự án', 'aria-label': 'Tên dự án', list: 'dl-project' })),
      h('details', { class: 'panel', open: !header.requester || !header.deliveryDate },
        h('summary', { 'aria-label': 'Thông tin phiếu' }, summary, h('span', { class: 'chev' }, icon('down'))),
        h('div', { class: 'grid' },
          field('Người đề xuất', head('requester', { list: 'dl-person' })),
          field('Bộ phận', departmentSelect(header, () => { drawSummary(); changed(); })),
          field('Ngày giao', head('deliveryDate', { type: 'date' })),
          field('Kiểu đề xuất', typeSelect(header, '–', drawSummary)),
          field('Mã hợp đồng', head('contract')),
          field('Note chung của phiếu', head('note', { placeholder: 'Ví dụ: giao về kho nào' }), 'wide'),
          h('details', { class: 'more full' }, h('summary', {}, 'Thêm'), h('div', { class: 'grid' },
            field('Chức vụ', head('position', { list: 'dl-position' })),
            field('Người kiểm tra', head('checker', { list: 'dl-person' })),
            field('Người duyệt', head('approver', { list: 'dl-person' })),
            field('Ngày lập', head('date', { type: 'date' })),
            field('Số phiếu', head('number')))))));
  }
  drawInfo();

  const tool = (name, label, onclick) => h('button', { type: 'button', class: 'btn', onclick }, icon(name), label);
  root.replaceChildren(h('div', { class: 'editor' },
    h('section', { class: 'picker', 'aria-label': 'Chọn thiết bị' },
      h('div', { class: 'picker-head' }, backToProject(header, 'narrow'),
        h('div', { class: 'search-row' }, h('div', { class: 'search' }, icon('search'), search), iconBtn('scan', 'Quét mã bằng camera', () => scanDialog((d, v) => add(d, v)))),
        filters),
      results, kho.box),
    h('section', { class: 'sheet' }, backToProject(header, 'wide'), infoBox,
      h('div', { class: 'lines-head' }, lineCount, h('div', { class: 'right' },
        tool('sheet', 'Nhập Excel', openImport),
        tool('kit', 'Bộ mẫu', () => kitsDialog(lines, addKit).catch((e) => toast(e.message, { bad: true }))),
        tool('pen', 'Tự nhập', () => addBlank()))),
      notice, linesBox)));
  draw();
  (header.project ? search : infoBox.querySelector('.project')).focus();
  if (start?.rows) addRows(start); else if (start) openImport(start);
  setChatTarget({ id: request.id, label: `phiếu #${request.id}`, lines: () => lines, add: (x) => { addRows(x); return request.id; } });

  // Đọc lại kho định kỳ. Không vẽ lại bảng khi người dùng đang gõ trong đó.
  const busy = () => tbody.contains(document.activeElement) || document.querySelector('dialog[open]');
  const reload = async () => {
    if (busy()) return;
    await Promise.all([loadCatalog().catch(() => {}), loadHistory()]);
    if (!busy()) { catchUp(); draw(); }
  };
  catchUpStock(linesBox, loadCatalog, () => { catchUp(); draw(); }, kho.draw);
  const poll = setInterval(async () => {
    await loadStock();
    kho.draw();
    await reload();
  }, REFRESH_MS);
  // Vừa sửa thiết bị ở cửa sổ khác rồi quay lại đây thì cập nhật ngay, không chờ tới lượt.
  addEventListener('focus', reload);

  const unwatch = watch();
  const slash = (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); search.focus(); }
  };
  addEventListener('keydown', slash);
  return async (force) => {
    if (force) drop(); else await flush();
    setChatTarget(null);
    clearInterval(poll);
    unwatch();
    removeEventListener('keydown', slash);
    removeEventListener('focus', reload);
  };
}
