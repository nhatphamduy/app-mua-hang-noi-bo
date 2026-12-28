// Nhập hàng về theo phiếu giao của nhà cung cấp: trang Nhập hàng, cửa sổ nhập và các phiếu đã nhập. Chỉ thủ kho nhập.
import { h, icon, iconBtn, textBtn, moreMenu, api, toast, thumb, dmy, today, chooseFile, openDialog, staying, storeImage, upload } from './util.js';
import { can } from './session.js';
import { catalog, fillDatalist, loadCatalog } from './catalog.js';
import { matchLine, nameOf } from './match.js';
import { projectKey, requestName } from './status.js';
import { unitOf } from './units.js';
import { linkedLines, planHands, projectsOfPo, samePaper, sameThing, supplierKey, waitKey } from './receive-plan.js';
import { sameFirm } from './slip-read.js';
import { PDF_PAGES, pdfPages, photoGray, slipReader } from './slip-load.js';
import { NO_PROJECT, chip, empty, field, formDialog, guard, has, ident, myName, num, pic, projectFilter, roleName, searchBox, writer, onKho } from './kho-parts.js';

const FILES = 'image/*,.pdf,.xlsx,.xlsm,.csv';
const MAX_PHOTOS = 10;
/** Đủ nét để đọc chữ nhỏ trên phiếu A4. */
const PHOTO = { max: 2400, url: '/api/kho/photo' };
const PART = { name: 'tên', code: 'mã', unit: 'đơn vị', qty: 'số lượng' };

/** Hủy một phiếu nhập ghi nhầm. Trả về true nếu đã hủy. */
export async function cancelReceipt(d) {
  const who = myName();
  const linked = d.lines.some((l) => l.requestId);
  const write = writer();
  const ok = await formDialog(`Hủy phiếu nhập #${d.id}?`, 'small', { icon: 'trash', label: 'Hủy phiếu nhập', danger: true }, () => h('div', {}, h('p', {}, `${d.lines.length} món của phiếu này ra khỏi kho${linked ? ', dấu "Về" ở phiếu mua cũng trả lại như trước' : ''}. Phiếu vẫn còn trong lịch sử.`), who.input && field('Người hủy', who.input)),
    () => write(`/api/kho/in/${d.id}/cancel`, who.value));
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
  // Máy khác vừa nhập hay vừa gửi phiếu mua: lấy số mới, giữ các món đang chọn mà vẫn còn chờ.
  onKho(list, guard(async () => { [coming, docs] = await load(); for (const k of chosen) if (!coming.some((x) => waitKey(x) === k)) chosen.delete(k); draw(); }));
}

/**
 * Cửa sổ nhập hàng. Mọi thứ trong này là bản nháp trên trình duyệt; bấm Xác nhận thì mới ghi, một lần cho cả phiếu.
 * project: mở từ trang dự án thì cố định dự án đó. items: các món của phiếu mua đã chọn sẵn; part: 'left' là hàng vừa về, 'ready' là hàng người mua đã ghi "Về" mà chưa vào kho.
 * Trả về true nếu đã nhập.
 */
export async function receiveDialog({ project: fixed = '', items = [], part = 'left' }) {
  let [coming, docs, { company = '' }] = await Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in'), api('GET', '/api/config'), loadCatalog()]);
  // Danh sách ở trang có thể đã cũ, nên lấy lại số mới nhất của các món đã chọn.
  const linked = items.map((i) => coming.find((x) => waitKey(x) === waitKey(i))).filter(Boolean).map((x) => ({ x, input: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: x[part] || x.left || x.ready, 'data-col': 'qty', 'aria-label': `Số nhập của ${x.name}` }), warn: h('small', { class: 'gap' }) }));
  if (items.length && !linked.length) throw new Error('Các món này vừa được nhập ở nơi khác. Hãy tải lại trang.');
  const taken = new Set(linked.map(({ x }) => waitKey(x)));
  const same = new Set(linked.map(({ x }) => projectKey(x.project)));
  const home = fixed || (same.size === 1 ? linked[0].x.project : '');

  const who = myName();
  const write = writer();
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

  // ---- Số PO in trên phiếu: chỉ gợi ý dự án, người dùng tự chọn
  const poBox = h('div', { class: 'slip-warn' });
  let po = '';
  const checkPo = () => {
    if (!po) return;
    const { list, sure } = projectsOfPo(po, coming, [...document.querySelectorAll('#dl-project option')].map((x) => x.value));
    const at = projectKey(target());
    if (list.some((p) => projectKey(p) === at)) { poBox.replaceChildren(h('p', { class: 'muted' }, `Phiếu ghi PO "${po}", ${sure ? 'đúng PO của' : 'có vẻ đúng'} dự án này.`)); return; }
    const odd = list.length > 0 && Boolean(at);
    const names = list.slice(0, 3).join(', ');
    poBox.replaceChildren(h('p', { class: odd ? 'warn-text' : 'muted' }, odd && icon('alert'), h('span', {}, !list.length ? `Phiếu ghi PO "${po}". App không biết PO này thuộc dự án nào, hãy kiểm tra dự án trước khi xác nhận.`
      : `Phiếu ghi PO "${po}", ${sure ? 'trùng PO của' : 'có vẻ thuộc'} dự án ${names}${odd ? `, không phải ${target()}. Hãy kiểm tra lại` : ''}.`)),
    ...(home ? [] : list.slice(0, 3).map((p) => textBtn('check', `Chọn ${p}`, 'Ghi dự án này vào phiếu nhập', () => { project.value = p; changed(); look(); }))));
  };

  // ---- Các dòng hàng
  const extra = [];
  const box = h('div', { class: 'order-items' });
  const flat = catalog.devices.flatMap((d) => d.variants.map((v) => ({ name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit, sid: v.sid, image: v.image })));
  /** Ô gõ tay của một dòng. */
  const byHand = (x, typed) => Object.assign(x, { from: null, spec: typed.spec || '', name: text(typed.name || '', 'Tên món', { required: true }), code: text(typed.code || '', 'Mã hàng'), brand: text(typed.brand || '', 'Hãng', { list: 'dl-brand' }) });
  /**
   * Thêm một dòng. from: món đã biết; typed: chữ gõ hoặc đọc từ phiếu; near: các món gần giống trong danh mục để người dùng chọn.
   * read: dòng đọc từ ảnh, { photo, cuts, why }; why là những chỗ đọc chưa chắc, còn chỗ nào chưa xem thì chưa xác nhận được phiếu.
   */
  const add = ({ from = null, typed = {}, qty = '', near = [], read = null }, quiet = false) => {
    const x = { from, near, typed, read, picks: new Map(), links: h('div', { class: 'kho-links' }), qty: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: qty || '', 'data-col': 'qty', placeholder: 'Số', 'aria-label': `Số nhập${from ? ` của ${from.name}` : ''}` }) };
    x.unit = text(unitOf(from?.unit || typed.unit || '') || 'Cái', 'Đơn vị', { list: 'dl-unit', maxlength: 50 });
    if (!from) byHand(x, typed);
    if (read?.why.has('qty')) x.qty.placeholder = 'Gõ số';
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
    x.near.map((v) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { x.from = v; x.near = []; for (const k of ['name', 'code']) x.read?.why.delete(k); draw(); } }, v.image && thumb(v.image, '', v.name), h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))))),
    textBtn('close', 'Không phải các món này', 'Giữ nguyên như đã đọc', () => { x.near = []; draw(); }));
  /** Ảnh cắt từ phiếu của đúng dòng này, và những chỗ app đọc chưa chắc. */
  const cutOf = ({ kind, w, h: tall, px }, why) => {
    const canvas = h('canvas', { width: w, height: tall, class: why.has(kind) ? 'doubt' : '', title: `Ô ${PART[kind]} trên phiếu`, style: `width:${Math.round(w / 2)}px` });
    const data = new ImageData(w, tall);
    for (let i = 0, j = 0; i < px.length; i += 1, j += 4) { data.data[j] = px[i]; data.data[j + 1] = px[i]; data.data[j + 2] = px[i]; data.data[j + 3] = 255; }
    canvas.getContext('2d').putImageData(data, 0, 0);
    return canvas;
  };
  const readBox = (x) => x.read && h('div', { class: 'slip-read' }, h('div', { class: 'slip-cuts' }, h('small', {}, 'Trên phiếu:'), x.read.cuts.map((c) => cutOf(c, x.read.why))),
    x.read.why.size > 0 && h('div', { class: 'slip-doubt' }, icon('alert'), h('span', { class: 'grow' }, `Hãy xem lại ${['name', 'code', 'unit', 'qty'].filter((k) => x.read.why.has(k)).map((k) => PART[k]).join(', ')}.${x.read.why.has('code') ? x.read.fresh ? ' Mã này chưa có trong danh mục.' : x.near.length ? ' Danh mục có món gần giống, hãy chọn ở dưới.' : '' : ''}`),
      x.from && textBtn('close', 'Không phải món này', 'Ghi đúng chữ đọc được trên phiếu', () => { byHand(x, x.typed); draw(); }),
      textBtn('check', 'Đã xem, đúng', 'Dòng này đã khớp với phiếu', () => { if (!(Number(x.qty.value) > 0)) { x.qty.focus(); toast('Hãy gõ số lượng trên phiếu.', { bad: true }); return; } x.read.why.clear(); draw(); })));
  const drop = (x) => iconBtn('close', 'Bỏ dòng này', () => { extra.splice(extra.indexOf(x), 1); draw(); }, 'del');
  const draw = () => {
    box.replaceChildren(
      ...linked.map(({ x, input, warn }) => h('article', { class: 'order-item' }, pic(x), h('div', { class: 'info' }, ident(x)),
        h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, `${x.project || 'Chưa ghi dự án'} · #${x.requestId}`), input, h('small', {}, `/ ${num(x[part] || x.left || x.ready)} ${unitOf(x.unit)}`), warn)))),
      ...extra.map((x) => h('article', { class: `order-item kho-hand${x.read?.why.size ? ' unsure' : ''}` }, x.from ? pic(x.from) : h('span', { class: 'no-pic' }),
        x.from ? h('div', { class: 'info' }, ident(x.from)) : h('div', { class: 'kho-hand-item' }, x.name, x.code, x.brand),
        h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }), x.qty, h('span', { class: 'kho-unit' }, x.unit), drop(x)), readBox(x), x.links, nearBox(x)))));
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
        textBtn('trash', 'Bỏ ảnh', 'Bỏ ảnh đang xem và các dòng đọc từ ảnh này', () => dropPhoto(p), 'del'))] : []));
  };
  const readSheet = async (file) => {
    const res = await upload('/api/kho/read', 'application/octet-stream', file);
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
  const dropPhoto = (p) => {
    URL.revokeObjectURL(p.url);
    photos.splice(photos.indexOf(p), 1);
    const mine = extra.filter((x) => x.read?.photo === p);
    for (const x of mine) extra.splice(extra.indexOf(x), 1);
    drawPhotos();
    drawReading();
    if (mine.length) { draw(); toast(`Đã bỏ ảnh và ${mine.length} dòng đọc từ ảnh đó`); }
  };

  // ---- Đọc chữ trên ảnh. Chạy ngay trên máy đang mở trang, không gửi ảnh đi đâu.
  const reader = slipReader();
  const reading = h('div', { class: 'slip-warn', role: 'status' });
  const busy = () => photos.some((p) => p.part !== undefined);
  /** Mỗi ảnh một dòng: đang đọc tới đâu, mờ quá, hay không thấy bảng. */
  const drawReading = () => reading.replaceChildren(...photos.filter((p) => p.part !== undefined || p.trouble).map((p) => {
    const name = photos.length > 1 ? `Ảnh ${photos.indexOf(p) + 1}` : 'Ảnh phiếu';
    if (p.part !== undefined) return h('div', { class: 'slip-reading' }, h('span', {}, `${name}: đang đọc ${Math.round(p.part * 100)}%`), h('progress', { max: 1, value: p.part }), textBtn('close', 'Thôi đọc', 'Dừng đọc, nhập tay theo ảnh', () => { for (const x of photos) delete x.part; reader.stop(); drawReading(); }));
    return h('div', { class: 'slip-reading' }, h('p', { class: 'warn-text' }, icon('alert'), `${name}: ${p.trouble}`), p.blurry && textBtn('search', 'Vẫn đọc thử', 'Dòng nào đọc ra cũng phải xem lại', () => readPhoto(p, true)));
  }));
  /** Các món để so mã: món dự án này đang chờ trước, rồi món phiếu khác đang chờ, rồi cả danh mục, rồi món đã từng nhập. Mỗi món một lần. */
  const knownItems = () => {
    const at = projectKey(target());
    const list = [];
    const sids = new Set();
    for (const x of [...coming.filter((c) => projectKey(c.project) === at), ...coming, ...flat, ...docs.filter((d) => !d.cancelledAt).flatMap((d) => d.lines)]) {
      if (!x.code || (x.sid ? sids.has(x.sid) : list.some((k) => sameThing(k, x)))) continue;
      if (x.sid) sids.add(x.sid);
      list.push(x);
    }
    return list;
  };
  const readPhoto = async (p, force = false) => {
    Object.assign(p, { part: 0, trouble: '', blurry: false });
    drawReading();
    try {
      const r = await reader.read(p.gray, { words: p.words, known: knownItems(), us: company, force, step: (part) => { if (p.part === undefined) return; p.part = part; drawReading(); } });
      if (!photos.includes(p) || p.part === undefined) return;
      if (r.blurry && !force) Object.assign(p, { blurry: true, trouble: 'ảnh mờ nên app chưa đọc. Hãy chụp lại gần hơn, giữ chắc tay, đủ sáng.' });
      else if (!r.lines.length) p.trouble = 'app không thấy bảng hàng. Hãy chụp trọn tờ phiếu, hoặc nhập tay theo ảnh.';
      else if (r.missed) p.trouble = `phiếu có vẻ có ${r.lines.length + r.missed} dòng mà app chỉ đọc được ${r.lines.length}. Hãy so với phiếu rồi thêm dòng còn thiếu.`;
      for (const l of r.lines) {
        const why = new Set(l.why);
        add({ from: l.item && { ...l.item, unit: l.unit || l.item.unit }, typed: { name: l.name, code: l.code, unit: l.unit }, qty: l.qty, near: l.near, read: { photo: p, cuts: l.cuts, why, fresh: !l.item && !l.near.length && Boolean(l.code) } }, true);
      }
      if (r.slip && !slip.value.trim()) slip.value = r.slip;
      if (r.supplier && !supplier.value.trim()) supplier.value = suppliers.find((x) => supplierKey(x) === supplierKey(r.supplier)) || sameFirm(r.supplier, suppliers) || r.supplier;
      if (r.po) po = r.po;
      checkPaper();
      checkPo();
      draw();
      const doubt = r.lines.filter((l) => l.why.length).length;
      if (r.lines.length) toast(`Đã điền ${r.lines.length} dòng từ ảnh${doubt ? `, ${doubt} dòng cần xem lại` : ''}. Hãy so từng dòng với phiếu.`);
    } catch (e) {
      if (!e.stopped) p.trouble = e.message;
    } finally {
      delete p.part;
      drawReading();
    }
  };
  /** Giữ một ảnh phiếu rồi đọc nó. */
  const keep = (blob, gray, words = null) => {
    const p = { file: blob, url: URL.createObjectURL(blob), name: '', gray, words };
    photos.push(p);
    shown = photos.length - 1;
    drawPhotos();
    readPhoto(p);
  };
  const full = () => { if (photos.length >= MAX_PHOTOS) throw new Error(`Một phiếu nhập kèm tối đa ${MAX_PHOTOS} ảnh.`); };
  const take = guard(async (files) => {
    for (const f of files) {
      if (/\.(xlsx|xlsm|csv)$/i.test(f.name)) { await readSheet(f); continue; }
      full();
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        const { pages, cut } = await pdfPages(f);
        for (const p of pages) { full(); keep(p.blob, p.gray, p.words); }
        if (cut) toast(`File PDF dài, app chỉ đọc ${PDF_PAGES} trang đầu.`, { bad: true });
        continue;
      }
      keep(f, await photoGray(f).catch(() => { throw new Error(`Không đọc được "${f.name}". App nhận ảnh PNG, JPG và file PDF, Excel, CSV.`); }));
    }
  });
  const pick = h('button', { type: 'button', class: 'btn', onclick: async () => take(await chooseFile(FILES, { multiple: true })) }, icon('image'), 'Tải ảnh hoặc file phiếu');

  const changed = () => {
    for (const { x, input, warn } of linked) { const most = x[part] || x.left || x.ready; warn.textContent = Number(input.value) > most ? `Nhiều hơn số đang chờ (${num(most)})` : ''; }
    checkPaper();
    checkPo();
    showLinks();
  };
  const main = h('div', { class: 'slip-main', oninput: (e) => { if (e.target !== find) changed(); }, onchange: (e) => { if (e.target === project) look(); } },
    h('div', { class: 'kho-fields' }, project && field('Dự án', project), field('Nhà cung cấp', supplier), field('Số phiếu giao', slip), field('Ngày về', day), who.input && field('Người nhập', who.input), field('Ghi chú', note)), paper, poBox,
    h('div', { class: 'slip-pick' }, pick, h('small', { class: 'muted' }, 'Ảnh chụp, PDF, Excel, CSV. App tự điền các dòng để bạn kiểm tra, không gửi phiếu đi đâu. Ảnh cần rõ và trọn tờ phiếu.')), reading,
    box, h('div', { class: 'kho-add' }, h('div', { class: 'search' }, icon('search'), find), found),
    h('p', { class: 'muted' }, 'Đây là bản nháp. Bấm Xác nhận thì hàng mới vào kho và phiếu mua mới ghi "Về".'));
  const body = h('div', { class: 'slip-body', onpaste: (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); take(files); } } }, slipBox, main);
  const form = () => body;

  const started = () => extra.length > 0 || photos.length > 0;
  const asked = formDialog(home ? `Nhập hàng vào ${home}` : 'Nhập hàng', 'wide', { icon: 'check', label: 'Xác nhận nhập hàng' }, () => body, async () => {
    if (busy()) throw new Error('App đang đọc ảnh. Chờ đọc xong hoặc bấm Thôi đọc.');
    const doubt = extra.filter((x) => x.read?.why.size).length;
    if (doubt) throw new Error(`Còn ${doubt} dòng cần xem lại. So với phiếu rồi bấm "Đã xem, đúng" ở từng dòng.`);
    const plans = plan();
    const lines = [...linked.map(({ x, input }) => ({ requestId: x.requestId, uid: x.uid, from: x.issued, stocked: x.stocked, qty: Number(input.value) })).filter((x) => x.qty > 0), ...linkedLines(plans),
      ...extra.map((x, i) => ({ x, qty: Number(x.qty.value) > 0 ? plans[i].rest : Number(x.qty.value), whole: plans[i].offers.some((o) => o.qty > 0) })).filter(({ qty, whole }) => qty > 0 || !whole).map(({ x, qty }) => ({ ...factsOf(x), project: target(), qty }))];
    if (!lines.length) throw new Error('Chưa có món nào để nhập.');
    for (const p of photos) p.name ||= await storeImage(p.file, PHOTO);
    try {
      await write('/api/kho/in', { ...who.value, supplier: supplier.value, slip: slip.value, photos: photos.map((p) => p.name), again, day: day.value, note: note.value, lines });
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
  reader.stop();
  for (const p of photos) URL.revokeObjectURL(p.url);
  if (ok) toast(`Đã nhập hàng${home ? ` vào ${home}` : ''}`, { action: 'Xem kho', onAction: () => { location.hash = '#/kho'; } });
  return Boolean(ok);
}
