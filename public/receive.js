// Nhập hàng về theo phiếu giao của nhà cung cấp: trang Nhập hàng, cửa sổ nhập và các phiếu đã nhập. Chỉ thủ kho nhập.
import { h, icon, iconBtn, textBtn, moreMenu, api, toast, thumb, dmy, today, chooseFile, openDialog, staying, storeImage } from './util.js';
import { can } from './session.js';
import { catalog, fillDatalist, loadCatalog } from './catalog.js';
import { matchLine, nameOf } from './match.js';
import { projectKey, requestName } from './status.js';
import { unitOf } from './units.js';
import { linkedLines, planHands, samePaper, sameThing, supplierKey, waitKey } from './receive-plan.js';
import { NO_PROJECT, chip, empty, field, formDialog, guard, has, ident, myName, num, pic, projectFilter, roleName, searchBox } from './kho-parts.js';

const FILES = 'image/*,.xlsx,.xlsm,.csv';
const MAX_PHOTOS = 10;
/** Đủ nét để đọc chữ nhỏ trên phiếu A4. */
const PHOTO = { max: 2400, url: '/api/kho/photo' };

/** Hủy một phiếu nhập ghi nhầm. Trả về true nếu đã hủy. */
export async function cancelReceipt(d) {
  const who = myName();
  const linked = d.lines.some((l) => l.requestId);
  const ok = await formDialog(`Hủy phiếu nhập #${d.id}?`, 'small', { icon: 'trash', label: 'Hủy phiếu nhập', danger: true }, () => h('div', {}, h('p', {}, `${d.lines.length} món của phiếu này ra khỏi kho${linked ? ', dấu "Về" ở phiếu mua cũng trả lại như trước' : ''}. Phiếu vẫn còn trong lịch sử.`), who.input && field('Người hủy', who.input)),
    () => api('POST', `/api/kho/in/${d.id}/cancel`, who.value));
  if (ok) toast('Đã hủy phiếu nhập');
  return Boolean(ok);
}
const showPhoto = (src) => openDialog('Ảnh phiếu giao hàng', 'wide', h('img', { class: 'slip-full', src, alt: 'Ảnh phiếu giao hàng' }));

/** Một phiếu đã nhập. changed(): vẽ lại sau khi hủy. */
export const receiptCard = (d, changed) => h('article', { class: `kho-doc${d.cancelledAt ? ' off' : ''}` },
  h('div', { class: 'kho-doc-head' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, d.kind === 'open' ? `Tồn đầu #${d.id} · ${dmy(d.day)}` : [d.supplier || `Phiếu nhập #${d.id}`, d.slip && `phiếu ${d.slip}`, dmy(d.day)].filter(Boolean).join(' · ')),
    h('small', {}, [d.supplier && `Phiếu nhập #${d.id}`, d.by, roleName(d.role), d.note].filter(Boolean).join(' · '))),
  d.cancelledAt ? h('span', { class: 'pill bad' }, `Đã hủy${d.cancelledBy ? `, ${d.cancelledBy}` : ''}`) : can.keep && moreMenu([textBtn('trash', 'Hủy phiếu', 'Hủy phiếu nhập ghi nhầm', guard(async () => { if (await cancelReceipt(d)) await changed(); }), 'del')], { label: '', title: 'Hủy phiếu' })),
  d.photos.length > 0 && h('div', { class: 'slip-thumbs' }, d.photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Xem ảnh phiếu ${i + 1}`, onclick: () => showPhoto(`/images/${p}`) }, h('img', { src: `/images/${p}`, alt: '', loading: 'lazy' })))),
  h('ul', { class: 'kho-lines' }, d.lines.slice(0, 30).map((l) => h('li', {}, h('span', { class: 'grow' }, h('b', {}, l.name), ` ${l.code}`, h('small', {}, [l.project || NO_PROJECT, l.requestId && `phiếu #${l.requestId}`, l.used > 0 && `đã xuất ${num(l.used)}`].filter(Boolean).join(' · '))), h('strong', {}, `${num(l.qty)} ${unitOf(l.unit)}`))), d.lines.length > 30 && h('li', {}, `và ${d.lines.length - 30} món nữa`)));

export async function receiveView(root) {
  const here = staying();
  const load = () => Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in')]);
  let [coming, docs] = await load();
  if (!here()) return;
  let tab = coming.some((x) => x.left > 0) || !coming.length ? 'left' : 'ready';
  let query = '';
  let project = null;
  const chosen = new Set();
  const head = h('div', { class: 'page-head' });
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'kho-list' });
  const bar = h('div', { class: 'kho-bar', hidden: true });
  const reload = guard(async () => { [coming, docs] = await load(); chosen.clear(); draw(); });
  const search = searchBox('Tìm món, số phiếu, nhà cung cấp, số PO', (v) => { query = v; draw(); });
  const receive = guard(async (items) => { if (await receiveDialog({ items, part: tab })) await reload(); });
  const row = (x) => {
    const on = chosen.has(waitKey(x));
    return h('article', { class: `kho-row pickable${on ? ' picked' : ''}` },
      h('input', { type: 'checkbox', checked: on, 'aria-label': `Chọn ${x.name} ${x.code} để nhập`, onchange: (e) => { if (e.target.checked) chosen.add(waitKey(x)); else chosen.delete(waitKey(x)); draw(); } }),
      pic(x), h('div', { class: 'info' }, ident(x)),
      h('div', { class: 'kho-where' }, h('b', {}, x.project || 'Chưa ghi dự án'), h('small', {}, [requestName(x.requestId, x.title), x.supplier, x.contract && `PO ${x.contract.replace(/^po\s*:?\s*/i, '')}`, x.requester].filter(Boolean).join(' · '))),
      h('div', { class: 'need-qty' }, h('b', {}, num(x[tab])), h('small', {}, unitOf(x.unit)), tab === 'left' && x.issued > 0 && h('span', { class: 'pill' }, `đã về ${num(x.issued)} / ${num(x.need)}`)),
      h('div', { class: 'acts' }, textBtn('box', 'Nhập', `Nhập hàng ${x.name}`, () => receive([x]))));
  };
  const draw = () => {
    const of = (t) => coming.filter((x) => x[t] > 0);
    const names = (tab === 'docs' ? docs.flatMap((d) => d.lines) : of(tab)).map((x) => x.project);
    if (project !== null && !names.some((n) => projectKey(n) === project)) project = null;
    const inside = (x) => project === null || projectKey(x.project) === project;
    head.replaceChildren(h('div', {}, h('h1', {}, 'Nhập hàng'), h('p', {}, 'Nhập theo phiếu giao của nhà cung cấp, hoặc chọn các món vừa về ở dưới.')),
      h('div', { class: 'right' }, search, h('button', { type: 'button', class: 'btn primary', onclick: () => receive([]) }, icon('plus'), 'Nhập hàng')));
    const go = (t) => () => { tab = t; chosen.clear(); draw(); };
    chips.replaceChildren(...[chip(tab === 'left', 'Đang chờ về', of('left').length, go('left')),
      (of('ready').length > 0 || tab === 'ready') && chip(tab === 'ready', 'Đã ghi về, chưa nhập kho', of('ready').length, go('ready')),
      chip(tab === 'docs', 'Phiếu nhập', docs.length, go('docs')), projectFilter(names, project, (x) => { project = x; draw(); })].filter(Boolean));
    const shown = tab === 'docs' ? docs.filter((d) => d.lines.some(inside) && has(query, `#${d.id}`, d.by, d.note, d.supplier, d.slip, ...d.lines.flatMap((l) => [l.name, l.code, l.project])))
      : of(tab).filter((x) => inside(x) && has(query, x.name, x.code, x.brand, x.spec, x.project, x.title, `#${x.requestId}`, x.contract, x.requester, x.supplier)).sort((a, b) => a.project.localeCompare(b.project, 'vi') || b.requestId - a.requestId);
    list.replaceChildren(...(shown.length ? shown.map((x) => (tab === 'docs' ? receiptCard(x, reload) : row(x))) : [query || project !== null ? empty('search', 'Không tìm thấy') : empty(tab === 'docs' ? 'sheet' : 'truck', { left: 'Không có món nào đang chờ về', ready: 'Mọi món đã về đều đã nhập kho', docs: 'Chưa có phiếu nhập nào' }[tab])]));
    bar.hidden = !chosen.size;
    bar.replaceChildren(h('span', { class: 'grow' }, `Đã chọn ${chosen.size} món`), h('button', { type: 'button', class: 'btn', onclick: () => { chosen.clear(); draw(); } }, 'Bỏ chọn'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => receive(coming.filter((x) => chosen.has(waitKey(x)))) }, icon('box'), 'Nhập hàng'));
  };
  draw();
  root.replaceChildren(h('div', { class: 'page' }, head, chips, list, bar));
}

/**
 * Cửa sổ nhập hàng. Mọi thứ trong này là bản nháp trên trình duyệt; bấm Xác nhận thì mới ghi, một lần cho cả phiếu.
 * project: mở từ trang dự án thì cố định dự án đó. items: các món của phiếu mua đã chọn sẵn; part: 'left' là hàng vừa về, 'ready' là hàng người mua đã ghi "Về" mà chưa vào kho.
 * Trả về true nếu đã nhập.
 */
export async function receiveDialog({ project: fixed = '', items = [], part = 'left' }) {
  let [coming, docs] = await Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in'), loadCatalog()]);
  // Danh sách ở trang có thể đã cũ, nên lấy lại số mới nhất của các món đã chọn.
  const linked = items.map((i) => coming.find((x) => waitKey(x) === waitKey(i))).filter(Boolean).map((x) => ({ x, input: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: x[part] || x.left || x.ready, 'data-col': 'qty', 'aria-label': `Số nhập của ${x.name}` }), warn: h('small', { class: 'gap' }) }));
  if (items.length && !linked.length) throw new Error('Các món này vừa được nhập ở nơi khác. Hãy tải lại trang.');
  const taken = new Set(linked.map(({ x }) => waitKey(x)));
  const same = new Set(linked.map(({ x }) => projectKey(x.project)));
  const home = fixed || (same.size === 1 ? linked[0].x.project : '');

  const who = myName();
  const text = (value, label, props = {}) => h('input', { class: 'in', value, maxlength: 300, 'aria-label': label, placeholder: label, ...props });
  const project = home ? null : text('', 'Dự án', { list: 'dl-project', placeholder: 'Để trống nếu là hàng chung' });
  const target = () => home || project.value.trim();
  const suppliers = [...new Map([...docs, ...coming].filter((x) => x.supplier).map((x) => [supplierKey(x.supplier), x.supplier])).values()];
  fillDatalist('dl-supplier', suppliers);
  const guess = new Set(linked.map(({ x }) => supplierKey(x.supplier)));
  const supplier = text(guess.size === 1 ? linked[0].x.supplier : '', 'Nhà cung cấp', { list: 'dl-supplier', required: true, placeholder: 'Tên trên phiếu giao' });
  const slip = text('', 'Số phiếu giao', { maxlength: 100, placeholder: 'Không có thì để trống' });
  const day = h('input', { class: 'in', type: 'date', required: true, value: today(), max: today() });
  const note = h('input', { class: 'in', maxlength: 1000, placeholder: 'Không bắt buộc' });

  // ---- Phiếu này đã nhập chưa
  const paper = h('div', { class: 'slip-warn' });
  let again = false;
  const checkPaper = () => {
    const { same: mine, other } = samePaper(docs, { supplier: supplier.value, slip: slip.value });
    if (!mine.length) again = false;
    const say = (d) => `ngày ${dmy(d.day)}, ${d.lines.length} món, phiếu nhập #${d.id}`;
    paper.replaceChildren(...(mine.length ? [h('p', { class: 'warn-text' }, icon('alert'), `Phiếu giao này đã nhập rồi: ${say(mine[0])}.`),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: again, onchange: (e) => { again = e.target.checked; } }), 'Đây là lần giao khác, vẫn nhập')]
      : other.length && supplier.value.trim() ? [h('p', { class: 'muted' }, `Số phiếu này đã nhập một lần với nhà cung cấp "${other[0].supplier}" (${say(other[0])}). Nếu là cùng một nơi thì đừng nhập lại.`)] : []));
  };

  // ---- Các dòng hàng
  const extra = [];
  const box = h('div', { class: 'order-items' });
  const flat = catalog.devices.flatMap((d) => d.variants.map((v) => ({ name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit, sid: v.sid, image: v.image })));
  /** Thêm một dòng. from: món đã biết; typed: chữ gõ hoặc đọc từ file; near: các món gần giống trong danh mục để người dùng chọn. */
  const add = ({ from = null, typed = {}, qty = '', near = [] }, quiet = false) => {
    const x = { from, near, picks: new Map(), links: h('div', { class: 'kho-links' }), qty: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: qty || '', 'data-col': 'qty', placeholder: 'Số', 'aria-label': `Số nhập${from ? ` của ${from.name}` : ''}` }) };
    x.unit = text(unitOf(from?.unit || typed.unit || '') || 'Cái', 'Đơn vị', { list: 'dl-unit', maxlength: 50 });
    if (!from) Object.assign(x, { spec: typed.spec || '', name: text(typed.name || '', 'Tên món', { required: true }), code: text(typed.code || '', 'Mã hàng'), brand: text(typed.brand || '', 'Hãng', { list: 'dl-brand' }) });
    extra.push(x);
    if (quiet) return;
    draw();
    (typed.name || from ? x.qty : x.name).focus();
  };
  const factsOf = (x) => (x.from ? { name: x.from.name, code: x.from.code, brand: x.from.brand, spec: x.from.spec, unit: x.unit.value, sid: x.from.sid || '' } : { name: x.name.value, code: x.code.value, brand: x.brand.value, spec: x.spec, unit: x.unit.value });
  const plan = () => planHands(extra.map((x) => ({ item: factsOf(x), project: target(), qty: x.qty.value, picks: x.picks })), coming, taken);
  /** Món mà phiếu mua đang chờ: cho thấy phiếu nào, gắn bao nhiêu, còn bao nhiêu không thuộc phiếu. Bỏ dấu được. */
  const showLinks = () => plan().forEach(({ offers, rest }, i) => {
    const x = extra[i];
    const unit = unitOf(factsOf(x).unit);
    const asked = Number(x.qty.value) > 0;
    x.links.replaceChildren(...offers.map((o) => {
      const where = `${requestName(o.x.requestId, o.x.title)} (#${o.x.requestId}${target() ? '' : `, ${o.x.project || 'chưa ghi dự án'}`})`;
      const wait = o.x.left > 0 ? `đang chờ ${num(o.room)} ${unitOf(o.x.unit)} món này` : `đã ghi về ${num(o.room)} ${unitOf(o.x.unit)} món này, chưa nhập kho`;
      if (o.unit) return h('p', { class: 'warn-text' }, icon('alert'), `Phiếu ${where} ${wait}. Khác đơn vị tính nên app không gắn được, hãy sửa đơn vị cho khớp.`);
      return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.on, onchange: (e) => { x.picks.set(waitKey(o.x), e.target.checked); showLinks(); } }),
        h('span', {}, h('b', {}, `Phiếu ${where} ${wait}.`), ' ', !o.on ? 'Không gắn thì phiếu vẫn coi là chưa về.' : asked ? `Ghi ${num(o.qty)} vào phiếu này.` : 'Hàng nhập sẽ ghi vào phiếu này.'));
    }), ...(asked && rest > 0 && offers.some((o) => o.on) ? [h('p', { class: 'muted' }, `Còn ${num(rest)} ${unit} dư, vào kho mà không thuộc phiếu nào.`)] : []));
  });
  const nearBox = (x) => x.near.length > 0 && h('div', { class: 'slip-near' }, h('small', {}, 'Trong danh mục có món gần giống:'),
    x.near.map((v) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { x.from = v; x.near = []; draw(); } }, v.image && thumb(v.image, '', v.name), h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))))),
    textBtn('close', 'Không phải các món này', 'Giữ nguyên như đã đọc', () => { x.near = []; draw(); }));
  const drop = (x) => iconBtn('close', 'Bỏ dòng này', () => { extra.splice(extra.indexOf(x), 1); draw(); }, 'del');
  const draw = () => {
    box.replaceChildren(
      ...linked.map(({ x, input, warn }) => h('article', { class: 'order-item' }, pic(x), h('div', { class: 'info' }, ident(x)),
        h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, `${x.project || 'Chưa ghi dự án'} · #${x.requestId}`), input, h('small', {}, `/ ${num(x[part] || x.left || x.ready)} ${unitOf(x.unit)}`), warn)))),
      ...extra.map((x) => h('article', { class: 'order-item kho-hand' }, x.from ? pic(x.from) : h('span', { class: 'no-pic' }),
        x.from ? h('div', { class: 'info' }, ident(x.from)) : h('div', { class: 'kho-hand-item' }, x.name, x.code, x.brand),
        h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }), x.qty, h('span', { class: 'kho-unit' }, x.unit), drop(x)), x.links, nearBox(x)))));
    showLinks();
    look();
  };

  // ---- Thêm bằng tay
  const found = h('div', { class: 'kho-found' });
  const find = h('input', { class: 'in', type: 'search', placeholder: 'Thêm món: gõ tên hoặc mã trên phiếu', 'aria-label': 'Thêm món: tìm theo tên hoặc mã', oninput: () => look() });
  const hit = (v, tag) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { find.value = ''; add({ from: v }); } }, v.image && thumb(v.image, '', v.name),
    h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))), tag && h('span', { class: 'pill warn' }, tag));
  /** Các món dự án này đang chờ mà chưa có trong bản nháp, mỗi món một lần. */
  const awaited = () => {
    const at = projectKey(target());
    if (!at) return [];
    const out = [];
    for (const x of coming) {
      if (projectKey(x.project) !== at || taken.has(waitKey(x)) || extra.some((e) => sameThing(factsOf(e), x))) continue;
      const old = out.find((o) => sameThing(o.v, x));
      if (old) old.n += x.left + x.ready; else out.push({ v: x, n: x.left + x.ready });
    }
    return out;
  };
  const look = () => {
    const q = find.value.trim();
    const wait = awaited().filter(({ v }) => !q || has(q, v.name, v.code, v.brand, v.spec));
    const top = wait.slice(0, 5).map(({ v, n }) => hit(v, `chờ ${num(n)} ${unitOf(v.unit)}`));
    if (!q) { found.replaceChildren(...(top.length ? [h('small', { class: 'muted' }, `Dự án đang chờ ${wait.length} món${wait.length > 5 ? ', gõ tên hoặc mã để tìm món khác' : ''}:`), ...top] : [])); return; }
    found.replaceChildren(...top, ...flat.filter((v) => has(q, v.name, v.code, v.brand, v.spec) && !wait.some((w) => sameThing(w.v, v))).slice(0, 6).map((v) => hit(v)),
      h('button', { type: 'button', class: 'kho-hit new', onclick: () => { find.value = ''; add({ typed: { name: q } }); } }, icon('plus'), `Ghi tay "${q}", món chưa có trong danh sách`));
  };

  // ---- Ảnh và file phiếu giao
  const photos = [];
  let shown = 0;
  const slipBox = h('aside', { class: 'slip-side' });
  const drawPhotos = () => {
    form().classList.toggle('with-slip', photos.length > 0);
    shown = Math.min(shown, Math.max(0, photos.length - 1));
    const p = photos[shown];
    slipBox.replaceChildren(...(p ? [h('button', { type: 'button', class: 'slip-big', title: 'Bấm để phóng to', onclick: () => showPhoto(p.url) }, h('img', { src: p.url, alt: `Ảnh phiếu giao ${shown + 1}` })),
      h('div', { class: 'slip-thumbs' }, photos.map((x, i) => h('button', { type: 'button', class: i === shown ? 'on' : '', 'aria-label': `Ảnh phiếu ${i + 1}`, onclick: () => { shown = i; drawPhotos(); } }, h('img', { src: x.url, alt: '' }))),
        textBtn('trash', 'Bỏ ảnh', 'Bỏ ảnh đang xem', () => { URL.revokeObjectURL(p.url); photos.splice(shown, 1); drawPhotos(); }, 'del'))] : []));
  };
  const readSheet = async (file) => {
    const res = await fetch('/api/kho/read', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'App không đọc được file này.');
    for (const line of data.lines) {
      const m = matchLine(line, catalog.devices);
      const facts = ({ d, v }) => flat.find((x) => x.sid === v.sid) || { name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit, sid: v.sid, image: v.image };
      add(m.state === 'ok' ? { from: { ...facts(m.options[0]), ...(line.unit && { unit: line.unit }) }, qty: line.qty } : { typed: line, qty: line.qty, near: m.options.slice(0, 3).map(facts) }, true);
    }
    draw();
    toast(`Đã điền ${data.lines.length} dòng từ file${data.cut ? ', file quá dài nên chưa đủ' : ''}. Hãy kiểm tra từng dòng với phiếu.`);
  };
  const take = guard(async (files) => {
    for (const f of files) {
      if (/\.(xlsx|xlsm|csv)$/i.test(f.name)) { await readSheet(f); continue; }
      if (photos.length >= MAX_PHOTOS) throw new Error(`Một phiếu nhập kèm tối đa ${MAX_PHOTOS} ảnh.`);
      await createImageBitmap(f).then((b) => b.close()).catch(() => { throw new Error(`Không đọc được "${f.name}". App nhận ảnh PNG, JPG và file Excel, CSV.`); });
      photos.push({ file: f, url: URL.createObjectURL(f), name: '' });
      shown = photos.length - 1;
      drawPhotos();
    }
  });
  const pick = h('button', { type: 'button', class: 'btn', onclick: async () => take(await chooseFile(FILES, { multiple: true })) }, icon('image'), 'Tải ảnh hoặc file phiếu');

  const changed = () => {
    for (const { x, input, warn } of linked) { const most = x[part] || x.left || x.ready; warn.textContent = Number(input.value) > most ? `Nhiều hơn số đang chờ (${num(most)})` : ''; }
    checkPaper();
    showLinks();
  };
  const main = h('div', { class: 'slip-main', oninput: (e) => { if (e.target !== find) changed(); }, onchange: (e) => { if (e.target === project) look(); } },
    h('div', { class: 'kho-fields' }, project && field('Dự án', project), field('Nhà cung cấp', supplier), field('Số phiếu giao', slip), field('Ngày về', day), who.input && field('Người nhập', who.input), field('Ghi chú', note)), paper,
    h('div', { class: 'slip-pick' }, pick, h('small', { class: 'muted' }, 'File Excel, CSV: app điền sẵn các dòng. Ảnh: app giữ kèm phiếu, bạn nhập tay theo ảnh.')),
    box, h('div', { class: 'kho-add' }, h('div', { class: 'search' }, icon('search'), find), found),
    h('p', { class: 'muted' }, 'Đây là bản nháp. Bấm Xác nhận thì hàng mới vào kho và phiếu mua mới ghi "Về".'));
  const body = h('div', { class: 'slip-body', onpaste: (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); take(files); } } }, slipBox, main);
  const form = () => body;

  const started = () => extra.length > 0 || photos.length > 0;
  const asked = formDialog(home ? `Nhập hàng vào ${home}` : 'Nhập hàng', 'wide', { icon: 'check', label: 'Xác nhận nhập hàng' }, () => body, async () => {
    const plans = plan();
    const lines = [...linked.map(({ x, input }) => ({ requestId: x.requestId, uid: x.uid, from: x.issued, stocked: x.stocked, qty: Number(input.value) })).filter((x) => x.qty > 0), ...linkedLines(plans),
      ...extra.map((x, i) => ({ x, qty: Number(x.qty.value) > 0 ? plans[i].rest : Number(x.qty.value), whole: plans[i].offers.some((o) => o.qty > 0) })).filter(({ qty, whole }) => qty > 0 || !whole).map(({ x, qty }) => ({ ...factsOf(x), project: target(), qty }))];
    if (!lines.length) throw new Error('Chưa có món nào để nhập.');
    for (const p of photos) p.name ||= await storeImage(p.file, PHOTO);
    try {
      await api('POST', '/api/kho/in', { ...who.value, supplier: supplier.value, slip: slip.value, photos: photos.map((p) => p.name), again, day: day.value, note: note.value, lines });
    } catch (e) {
      // Có người vừa nhập phiếu này hoặc vừa ghi vào phiếu mua: lấy lại số mới để bản nháp còn dùng được.
      if (e.status === 409) { [coming, docs] = await Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in')]); for (const l of linked) l.x = coming.find((x) => waitKey(x) === waitKey(l.x)) || l.x; checkPaper(); showLinks(); }
      throw e;
    }
    return true;
  }, { unsaved: () => started() && `Bản nháp có ${extra.length} dòng và ${photos.length} ảnh, chưa ghi vào kho.` });
  draw();
  drawPhotos();
  (project || supplier).focus();
  const ok = await asked;
  for (const p of photos) URL.revokeObjectURL(p.url);
  if (ok) toast(`Đã nhập hàng${home ? ` vào ${home}` : ''}`, { action: 'Xem kho', onAction: () => { location.hash = '#/kho'; } });
  return Boolean(ok);
}
