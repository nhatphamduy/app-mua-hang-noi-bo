// Nhập hàng về theo phiếu giao của nhà cung cấp: cửa sổ nhập và các phiếu đã nhập của một dự án. Chỉ thủ kho nhập.
import { h, icon, iconBtn, textBtn, moreMenu, api, toast, thumb, dmy, today, chooseFile, openDialog, storeImage, upload } from './util.js';
import { can } from './session.js';
import { catalog, fillDatalist, loadCatalog } from './catalog.js';
import { matchLine, nameOf } from './match.js';
import { projectKey, projectLink } from './status.js';
import { unitOf } from './units.js';
import { linkedLines, planHands, projectsOfPo, samePaper, sameThing, supplierKey, waitingThings, waitKey } from './receive-plan.js';
import { sameFirm } from './slip-read.js';
import { PDF_PAGES, pdfPages, photoGray, slipReader } from './slip-load.js';
import { NO_PROJECT, empty, field, formDialog, guard, has, ident, myName, num, pic, roleName, searchBox, stamp, writer } from './kho-parts.js';

const FILES = 'image/*,.pdf,.xlsx,.xlsm,.csv';
const MAX_PHOTOS = 10;
/** Đủ nét để đọc chữ nhỏ trên phiếu A4. */
const PHOTO = { max: 2400, url: '/api/kho/photo' };
const PART = { name: 'tên', code: 'mã', unit: 'đơn vị', qty: 'số lượng' };

/** Hủy một phiếu nhập ghi nhầm. Trả về true nếu đã hủy. */
async function cancelReceipt(d) {
  const who = myName();
  const linked = d.lines.some((l) => l.requestId);
  const write = writer();
  const ok = await formDialog(`Hủy phiếu nhập #${d.id}?`, 'small', { icon: 'trash', label: 'Hủy phiếu nhập', danger: true }, () => h('div', {}, h('p', {}, `${shownLines(d).length} món của phiếu này ra khỏi kho${linked ? ', số đang chờ về của dự án cũng trả lại như trước' : ''}. Phiếu vẫn còn trong lịch sử.`), who.input && field('Người hủy', who.input)),
    () => write(`/api/kho/in/${d.id}/cancel`, who.value));
  if (ok) toast('Đã hủy phiếu nhập');
  return Boolean(ok);
}
/** Sửa số lượng của một phiếu đã nhập, hoặc bỏ món ghi nhầm. Trả về true nếu đã sửa. */
async function editReceipt(d) {
  const who = myName();
  const write = writer();
  const lines = shownLines(d, true).map((l) => {
    const input = h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: l.qty, 'data-col': 'qty', 'aria-label': `Số đúng của ${l.name}`, oninput: () => look(), onfocus: (e) => e.target.select() });
    const warn = h('small', { class: 'gap' });
    const drop = iconBtn('trash', `Bỏ ${l.name} khỏi phiếu`, () => { input.value = Number(input.value) === 0 ? l.qty : 0; look(); }, 'del');
    return { l, input, warn, row: h('article', { class: 'order-item kho-edit' }, h('div', { class: 'info' }, ident(l), warn), h('div', { class: 'kho-hand-qty' }, input, h('span', { class: 'kho-unit' }, unitOf(l.unit)), drop)) };
  });
  const changed = () => lines.filter(({ l, input }) => Number(input.value) !== l.qty);
  const look = () => { for (const { l, input, warn, row } of lines) {
    const n = Number(input.value);
    row.classList.toggle('gone', input.value !== '' && n === 0);
    warn.textContent = input.value !== '' && n < l.used ? `Đã xuất ${num(l.used)} nên không sửa xuống dưới số này được. Nếu xuất nhầm thì hủy phiếu xuất trước.` : n === l.qty ? '' : n === 0 ? `Bỏ khỏi phiếu, trước là ${num(l.qty)}` : `${num(l.qty)} thành ${num(n)}`;
  } };
  const ok = await formDialog(`Sửa phiếu nhập #${d.id}`, 'wide', { icon: 'check', label: 'Lưu số đúng' }, () => h('div', { class: 'kho-stack' },
    h('p', { class: 'muted' }, 'Số còn trong kho đổi theo ngay. App ghi lại ai sửa, lúc nào, từ mấy thành mấy.'), h('div', { class: 'order-items' }, lines.map((x) => x.row)), who.input && h('div', { class: 'kho-fields' }, field('Người sửa', who.input))),
  () => {
    const list = changed();
    if (!list.length) throw new Error('Chưa sửa số nào.');
    if (lines.every(({ input }) => Number(input.value) === 0)) throw new Error('Bỏ hết mọi món thì hãy dùng "Hủy phiếu".');
    return write(`/api/kho/in/${d.id}/edit`, { ...who.value, lines: list.map(({ l, input }) => ({ ids: l.ids, from: l.qty, qty: Number(input.value) })) });
  }, { unsaved: () => changed().length > 0 && 'Các số vừa sửa chưa lưu.' });
  if (ok) toast('Đã sửa phiếu nhập');
  return Boolean(ok);
}
/** Các lần sửa của một phiếu, mới nhất trước. */
const editsOf = (d) => d.edits.length > 0 && h('details', { class: 'kho-edits' }, h('summary', {}, icon('history'), `Đã sửa ${d.edits.length} lần`),
  h('ul', {}, [...d.edits].reverse().map((e) => h('li', {}, h('small', {}, `${stamp(e.at)} · ${e.by}`), e.changes.map((c) => h('span', {}, h('b', {}, c.name), ` ${c.code}: ${c.to ? `${num(c.from)} thành ${num(c.to)} ${unitOf(c.unit)}` : `bỏ khỏi phiếu, trước là ${num(c.from)}`}`))))));
const showPhoto = (src) => openDialog('Ảnh phiếu giao hàng', 'wide', h('img', { class: 'slip-full', src, alt: 'Ảnh phiếu giao hàng' }));

/** Một món về cho nhiều phiếu mua thì sổ ghi nhiều dòng. Thủ kho không thấy phiếu mua nên gộp lại thành đúng số đã nhập. */
const shownLines = (d, all = !can.papers) => (!all ? d.lines : [...Map.groupBy(d.lines, (l) => [l.name, l.code, l.spec, l.unit, l.project].join('|')).values()].map((list) => ({ ...list[0], ids: list.map((l) => l.id), qty: round(list, 'qty'), used: round(list, 'used') })));
const round = (list, key) => Math.round(list.reduce((n, l) => n + l[key], 0) * 1e6) / 1e6;

/** Một phiếu đã nhập, xem ở trang dự án here. changed(): vẽ lại sau khi hủy. Phiếu cũ có thể gồm hàng của nhiều dự án, khi đó ghi rõ món nào của dự án khác. */
const receiptCard = (d, here, changed) => h('article', { class: `kho-doc${d.cancelledAt ? ' off' : ''}` },
  h('div', { class: 'kho-doc-head' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, d.kind === 'open' ? `Tồn đầu #${d.id} · ${dmy(d.day)}` : [d.supplier || `Phiếu nhập #${d.id}`, d.slip && `phiếu ${d.slip}`, dmy(d.day)].filter(Boolean).join(' · ')),
    h('small', {}, [d.supplier && `Phiếu nhập #${d.id}`, d.by, roleName(d.role), d.note].filter(Boolean).join(' · '))),
  d.cancelledAt ? h('span', { class: 'pill bad' }, `Đã hủy${d.cancelledBy ? `, ${d.cancelledBy}` : ''}`) : can.keep && h('div', { class: 'kho-doc-acts' }, d.kind === 'in' && textBtn('edit', 'Sửa', 'Sửa số lượng ghi nhầm của phiếu này', guard(async () => { if (await editReceipt(d)) await changed(); })), moreMenu([textBtn('trash', 'Hủy phiếu', 'Hủy phiếu nhập ghi nhầm', guard(async () => { if (await cancelReceipt(d)) await changed(); }), 'del')], { label: '', title: 'Hủy phiếu' }))),
  editsOf(d),
  d.photos.length > 0 && h('div', { class: 'slip-thumbs' }, d.photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Xem ảnh phiếu ${i + 1}`, onclick: () => showPhoto(`/images/${p}`) }, h('img', { src: `/images/${p}`, alt: '', loading: 'lazy' })))),
  h('ul', { class: 'kho-lines' }, shownLines(d).slice(0, 30).map((l) => h('li', {}, h('span', { class: 'grow' }, h('b', {}, l.name), ` ${l.code}`, h('small', {}, [projectKey(l.project) !== projectKey(here) && `của ${l.project ? `dự án ${l.project}` : NO_PROJECT}`, can.papers && l.requestId && `phiếu mua #${l.requestId}`, l.used > 0 && `đã xuất ${num(l.used)}`].filter(Boolean).join(' · '))), h('strong', {}, `${num(l.qty)} ${unitOf(l.unit)}`))), shownLines(d).length > 30 && h('li', {}, `và ${shownLines(d).length - 30} món nữa`)));

/** Thẻ Nhập hàng của một dự án: các phiếu đã nhập. ctx: { name, docs, reload }. */
export function receiptsTab(ctx) {
  let query = '';
  const list = h('div', { class: 'kho-list' });
  const draw = () => {
    const shown = ctx.docs.filter((d) => has(query, `#${d.id}`, d.by, d.note, d.supplier, d.slip, ...d.lines.flatMap((l) => [l.name, l.code])));
    list.replaceChildren(...(shown.length ? shown.map((d) => receiptCard(d, ctx.name, ctx.reload)) : [query ? empty('search', 'Không tìm thấy') : empty('truck', can.store ? 'Chưa nhập lần nào. Bấm "Nhập hàng" khi nhà cung cấp giao tới.' : 'Thủ kho chưa nhập hàng cho dự án này')]));
  };
  return { tools: [searchBox('Tìm món, số phiếu giao, nhà cung cấp', (v) => { query = v; draw(); })], node: list, draw };
}

/**
 * Cửa sổ nhập hàng. Mọi thứ trong này là bản nháp trên trình duyệt; bấm Xác nhận thì mới ghi, một lần cho cả phiếu.
 * project: hàng vào dự án nào, trống là Kho chung. Trả về true nếu đã nhập.
 * slip: phiếu gửi qua Zalo, { id, file, from: chữ ghi ai gửi lúc nào, move(): hỏi dự án khác, onMove(hàm): gọi hàm đó khi phiếu đổi dự án }. Ảnh được nạp và đọc ngay khi mở.
 */
export async function receiveDialog({ project, slip: sent = null }) {
  let home = project;
  let [coming, docs, { company = '' }] = await Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in'), api('GET', '/api/config'), loadCatalog()]);
  let at = projectKey(home);

  const who = myName();
  const write = writer();
  const text = (value, label, props = {}) => h('input', { class: 'in', value, maxlength: 300, 'aria-label': label, placeholder: label, ...props });
  const suppliers = [...new Map([...docs, ...coming].filter((x) => x.supplier).map((x) => [supplierKey(x.supplier), x.supplier])).values()];
  fillDatalist('dl-supplier', suppliers);
  const supplier = text('', 'Nhà cung cấp', { list: 'dl-supplier', required: true, placeholder: 'Tên trên phiếu giao' });
  const slip = text('', 'Số phiếu giao', { maxlength: 100, placeholder: 'Không có thì để trống' });
  const day = h('input', { class: 'in', type: 'date', required: true, value: today(), max: today() });
  const note = h('input', { class: 'in', maxlength: 1000, placeholder: 'Không bắt buộc' });

  // ---- Phiếu này đã nhập chưa
  const paper = h('div', { class: 'slip-warn' });
  let again = false;
  /** Những ô đầu phiếu app điền mà đọc chưa chắc: 'supplier', 'slip'. Người dùng gõ vào ô nào thì ô đó hết phải xem. */
  const headDoubt = new Set();
  const headBox = h('div', { class: 'slip-warn' });
  const HEAD = { supplier: ['nhà cung cấp', supplier], slip: ['số phiếu', slip] };
  const drawHead = () => {
    for (const [k, [, input]] of Object.entries(HEAD)) input.classList.toggle('doubt', headDoubt.has(k));
    const names = Object.keys(HEAD).filter((k) => headDoubt.has(k)).map((k) => HEAD[k][0]).join(', ');
    headBox.replaceChildren(...(names ? [h('div', { class: 'slip-doubt' }, icon('alert'), h('span', { class: 'grow' }, `Hãy so lại ${names} với phiếu, app đọc chưa chắc.`), textBtn('check', 'Đã xem, đúng', 'Phần đầu đã khớp với phiếu', () => { headDoubt.clear(); drawHead(); }))] : []));
  };
  for (const [k, [, input]] of Object.entries(HEAD)) input.addEventListener('input', () => { if (headDoubt.delete(k)) drawHead(); });
  const checkPaper = () => {
    const { same: mine, other } = samePaper(docs, { supplier: supplier.value, slip: slip.value });
    if (!mine.length) again = false;
    const say = (d) => `ngày ${dmy(d.day)}, ${shownLines(d).length} món, phiếu nhập #${d.id}`;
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
    if (list.some((p) => projectKey(p) === at)) { poBox.replaceChildren(h('p', { class: 'muted' }, `Phiếu ghi PO "${po}", ${sure ? 'đúng PO của' : 'có vẻ đúng'} dự án này.`)); return; }
    const odd = list.length > 0;
    poBox.replaceChildren(h('p', { class: odd ? 'warn-text' : 'muted' }, odd && icon('alert'), h('span', {}, odd ? `Phiếu ghi PO "${po}", ${sure ? 'trùng PO của' : 'có vẻ thuộc'} dự án ${list.slice(0, 3).join(', ')}, còn bạn đang nhập vào ${home || NO_PROJECT}. Hãy kiểm tra lại.`
      : `Phiếu ghi PO "${po}". App không biết PO này thuộc dự án nào, hãy kiểm tra dự án trước khi xác nhận.`)));
  };

  // ---- Các dòng hàng
  const extra = [];
  const box = h('div', { class: 'order-items' });
  const flat = catalog.devices.flatMap((d) => d.variants.map((v) => ({ name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit, sid: v.sid, image: v.image })));
  /** Ô gõ tay của một dòng. */
  const nameBox = (value) => {
    // Tên dài thì ô tự cao thêm, không phải kéo ngang mới đọc hết.
    const el = h('textarea', { class: 'in', rows: 1, required: true, maxlength: 300, 'aria-label': 'Tên món', placeholder: 'Tên món', oninput: () => fitNames([el]), onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); el.nextElementSibling?.focus(); } } });
    el.value = value;
    return el;
  };
  const fitNames = (list = box.querySelectorAll('textarea')) => { for (const el of list) { el.style.height = 'auto'; if (el.scrollHeight) el.style.height = `${el.scrollHeight + 2}px`; } };
  const byHand = (x, typed) => Object.assign(x, { from: null, spec: typed.spec || '', name: nameBox(typed.name || ''), code: text(typed.code || '', 'Mã hàng'), brand: text(typed.brand || '', 'Hãng', { list: 'dl-brand' }) });
  /**
   * Thêm một dòng. from: món đã biết; typed: chữ gõ hoặc đọc từ phiếu; near: các món gần giống trong danh mục để người dùng chọn.
   * read: dòng đọc từ ảnh, { photo, why }; why là những chỗ đọc chưa chắc, còn chỗ nào chưa xem thì chưa xác nhận được phiếu.
   */
  const add = ({ from = null, typed = {}, qty = '', near = [], read = null }, quiet = false) => {
    const x = { from, near, typed, read, picks: new Map(), links: h('div', { class: 'kho-links' }), qty: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: qty || '', 'data-col': 'qty', placeholder: 'Số', 'aria-label': `Số nhập${from ? ` của ${from.name}` : ''}` }) };
    x.unit = text(unitOf(from?.unit || typed.unit || '') || 'Cái', 'Đơn vị', { list: 'dl-unit', maxlength: 50 });
    if (!from) byHand(x, typed);
    if (read?.why.has('qty')) x.qty.placeholder = 'Gõ số';
    extra.push(x);
    if (quiet) return;
    draw();
    // Đã điền sẵn số đang chờ thì bôi đen để gõ đè khi giao thiếu; điện thoại không bật bàn phím vì thường không phải gõ.
    if (qty && !matchMedia('(pointer: fine)').matches) return;
    const first = typed.name || from ? x.qty : x.name;
    first.focus();
    if (qty) first.select();
  };
  const factsOf = (x) => (x.from ? { name: x.from.name, code: x.from.code, brand: x.from.brand, spec: x.from.spec, unit: x.unit.value, sid: x.from.sid || '' } : { name: x.name.value.replace(/\s+/g, ' ').trim(), code: x.code.value, brand: x.brand.value, spec: x.spec, unit: x.unit.value });
  const plan = () => planHands(extra.map((x) => ({ item: factsOf(x), project: home, qty: x.qty.value, picks: x.picks })), coming);
  /**
   * Món mà dự án đang chờ về: gắn sẵn để phiếu mua tự ghi "Về", bỏ dấu được. Thủ kho chỉ thấy món và số lượng;
   * nhiều phiếu mua cùng chờ một món thì cộng chung, app ghi cho phiếu lập trước trước (planHands).
   */
  const showLinks = () => plan().forEach(({ offers, rest }, i) => {
    const x = extra[i];
    const mine = factsOf(x);
    const unit = unitOf(mine.unit);
    const asked = Number(x.qty.value) > 0;
    const things = waitingThings(offers);
    const place = home ? 'Dự án' : NO_PROJECT;
    // Kho chung không thuộc dự án nào, nên chỉ nhắc khi một dự án đang chờ đúng món này.
    const others = home ? [] : waitingThings(planHands([{ item: mine, project: null, qty: 0 }], coming.filter((c) => projectKey(c.project)))[0].offers, (o) => o.x.project);
    x.links.replaceChildren(...things.map(({ list, room }) => {
      const [{ x: item, unit: odd }] = list;
      const what = things.length > 1 ? `"${[item.name, item.spec].filter(Boolean).join(', ')}"` : 'món này';
      const wait = `${place} đang chờ ${num(room)} ${unitOf(item.unit)} ${what}.`;
      if (odd) return h('p', { class: 'warn-text' }, icon('alert'), `${wait} Khác đơn vị tính nên app không tính vào được, hãy sửa đơn vị cho khớp.`);
      const on = list.some((o) => o.on);
      const give = list.reduce((n, o) => n + o.qty, 0);
      return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => { for (const o of list) x.picks.set(waitKey(o.x), e.target.checked); showLinks(); } }),
        h('span', {}, h('b', {}, wait), ' ', !on ? 'Không đánh dấu thì vẫn coi là chưa về.' : asked ? `Tính ${num(Math.round(give * 1e6) / 1e6)} vào số đang chờ.` : 'Hàng nhập sẽ tính vào số đang chờ.'));
    }), ...others.map(({ list, room }) => h('p', { class: 'warn-text' }, icon('alert'), `Dự án ${list[0].x.project} đang chờ ${num(room)} ${unitOf(list[0].x.unit)} món này. Nếu là hàng của dự án đó thì hãy nhập ở trang dự án.`)),
    ...(asked && rest > 0 && offers.some((o) => o.on) ? [h('p', { class: 'muted' }, `Nhiều hơn số đang chờ ${num(rest)} ${unit}, phần này vẫn vào kho.`)] : []));
  });
  const nearBox = (x) => x.near.length > 0 && h('div', { class: 'slip-near' }, h('small', {}, 'Trong danh mục có món gần giống:'),
    x.near.map((v) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { x.from = v; x.near = []; for (const k of ['name', 'code']) x.read?.why.delete(k); draw(); } }, thumb(v.image, '', v.name), h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))))),
    textBtn('close', 'Không phải các món này', 'Giữ nguyên như đã đọc', () => { x.near = []; draw(); }));
  /** Bỏ món trong danh mục, ghi theo chữ đọc được trên phiếu. */
  const asRead = (x) => { if (x.typed.shaky) x.read.why.add('name'); byHand(x, x.typed); draw(); };
  /** Những chỗ app đọc chưa chắc. Món lấy theo danh mục thì ghi thêm chữ đọc được trên phiếu để so. */
  const readBox = (x) => x.read?.why.size > 0 && h('div', { class: 'slip-doubt' }, icon('alert'),
    h('span', { class: 'grow' }, `Hãy xem lại ${['name', 'code', 'unit', 'qty'].filter((k) => x.read.why.has(k)).map((k) => PART[k]).join(', ')}.${x.read.why.has('code') ? x.read.fresh ? ' Mã này chưa có trong danh mục.' : x.near.length ? ' Danh mục có món gần giống, hãy chọn ở dưới.' : '' : ''}`,
      x.from && h('b', {}, ` Phiếu ghi: ${[x.typed.name, !x.typed.name.includes(x.typed.code) && x.typed.code].filter(Boolean).join(' · ')}`)),
    h('span', { class: 'slip-acts' }, x.from && textBtn('close', 'Không phải món này', 'Ghi đúng chữ đọc được trên phiếu', () => asRead(x)),
      textBtn('check', 'Đã xem, đúng', 'Dòng này đã khớp với phiếu', () => { if (!(Number(x.qty.value) > 0)) { x.qty.focus(); toast('Hãy gõ số lượng trên phiếu.', { bad: true }); return; } x.read.why.clear(); draw(); })));
  const drop = (x) => iconBtn('close', 'Bỏ dòng này', () => { extra.splice(extra.indexOf(x), 1); draw(); }, 'del');
  const draw = () => {
    box.replaceChildren(...extra.map((x) => {
      // Ô nào đọc chưa chắc thì viền vàng ngay ở ô đó.
      for (const k of ['name', 'code', 'unit', 'qty']) x[k]?.classList.toggle('doubt', Boolean(x.read?.why.has(k)));
      const sure = x.read && x.from && !x.read.why.size;
      return h('article', { class: `order-item kho-hand${x.read?.why.size ? ' unsure' : ''}` }, pic(x.from || {}),
        x.from ? h('div', { class: 'info' }, ident(x.from)) : h('div', { class: 'kho-hand-item' }, x.name, x.code, x.brand),
        h('div', { class: 'kho-hand-qty' }, x.qty, h('span', { class: 'kho-unit' }, x.unit), sure && iconBtn('edit', 'Sửa tên, mã theo phiếu', () => asRead(x)), drop(x)),
        h('div', { class: 'kho-hand-more' }, readBox(x), x.read?.fresh && !x.read.why.size && !x.from && h('small', { class: 'muted' }, 'Mã mới, chưa có trong danh mục.'), x.links, nearBox(x)));
    }));
    fitNames();
    showLinks();
    look();
  };

  // ---- Thêm bằng tay
  const found = h('div', { class: 'kho-found' });
  const find = h('input', { class: 'in', type: 'search', placeholder: 'Thêm món: gõ tên hoặc mã trên phiếu', 'aria-label': 'Thêm món: tìm theo tên hoặc mã', oninput: () => look() });
  const hit = (v, tag, qty = '') => h('button', { type: 'button', class: 'kho-hit', onclick: () => { find.value = ''; add({ from: v, qty }); } }, thumb(v.image, '', v.name),
    h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))), tag && h('span', { class: 'pill warn' }, tag));
  /** Các món dự án này đang chờ mà chưa có trong bản nháp, mỗi món một lần. */
  const awaited = () => {
    const out = [];
    for (const x of coming) {
      if (projectKey(x.project) !== at || extra.some((e) => sameThing(factsOf(e), x))) continue;
      const old = out.find((o) => sameThing(o.v, x));
      if (old) old.n += x.left + x.ready; else out.push({ v: x, n: x.left + x.ready });
    }
    return out;
  };
  let all = false;
  const look = () => {
    const q = find.value.trim();
    const wait = awaited().filter(({ v }) => !q || has(q, v.name, v.code, v.brand, v.spec));
    const most = q || all ? wait.length : 5;
    const top = wait.slice(0, most).map(({ v, n }) => hit(v, `chờ ${num(n)} ${unitOf(v.unit)}`, Math.round(n * 1e6) / 1e6));
    if (!q) { found.replaceChildren(...(top.length ? [h('small', { class: 'muted' }, `${home ? 'Dự án' : NO_PROJECT} đang chờ ${wait.length} món, bấm để thêm với đúng số đang chờ, giao thiếu thì sửa số:`), ...top, wait.length > most && textBtn('plus', `Hiện cả ${wait.length} món`, 'Hiện mọi món đang chờ về', () => { all = true; look(); })].filter(Boolean) : [])); return; }
    found.replaceChildren(...top, ...flat.filter((v) => has(q, v.name, v.code, v.brand, v.spec) && !wait.some((w) => sameThing(w.v, v))).slice(0, 6).map((v) => hit(v)),
      h('button', { type: 'button', class: 'kho-hit new', onclick: () => { find.value = ''; add({ typed: { name: q } }); } }, icon('plus'), `Ghi tay "${q}", món chưa có trong danh sách`));
  };

  // ---- Ảnh và file phiếu giao
  const photos = [];
  let shown = 0;
  const slipBox = h('aside', { class: 'slip-side' });
  const drawPhotos = () => {
    form().classList.toggle('with-slip', photos.length > 0);
    fitNames();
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
  /** Các món để so mã: món dự án này đang chờ trước, rồi món dự án khác đang chờ, rồi cả danh mục, rồi món đã từng nhập. Mỗi món một lần. */
  const knownItems = () => {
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
        add({ from: l.item && { ...l.item, unit: l.unit || l.item.unit }, typed: { name: l.name, code: l.code, unit: l.unit, shaky: l.shaky }, qty: l.qty, near: l.near, read: { photo: p, why, fresh: !l.item && !l.near.length && Boolean(l.code) } }, true);
      }
      if (r.slip && !slip.value.trim()) { slip.value = r.slip; if (r.doubt?.includes('slip')) headDoubt.add('slip'); }
      if (r.supplier && !supplier.value.trim()) {
        // Tên đã dùng đúng y thì chắc; tên chỉ gần giống là app đoán nên phải nhìn lại.
        const same = suppliers.find((x) => supplierKey(x) === supplierKey(r.supplier));
        const near = same ? '' : sameFirm(r.supplier, suppliers);
        supplier.value = same || near || r.supplier;
        if (near || (!same && r.doubt?.includes('supplier'))) headDoubt.add('supplier');
      }
      drawHead();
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
    checkPaper();
    checkPo();
    showLinks();
  };
  const sentBox = h('div', { class: 'zslip-from', hidden: !sent });
  const main = h('div', { class: 'slip-main', oninput: (e) => { if (e.target !== find) changed(); } }, sentBox,
    h('div', { class: 'kho-fields' }, field('Nhà cung cấp', supplier), field('Số phiếu giao', slip), field('Ngày về', day), who.input && field('Người nhập', who.input), field('Ghi chú', note)), headBox, paper, poBox,
    h('div', { class: 'slip-pick' }, pick, h('small', { class: 'muted' }, 'Ảnh chụp, PDF, Excel, CSV. App tự điền các dòng để bạn kiểm tra, không gửi phiếu đi đâu. Ảnh cần rõ và trọn tờ phiếu.')), reading,
    box, h('div', { class: 'kho-add' }, h('div', { class: 'search' }, icon('search'), find), found),
    h('p', { class: 'muted' }, 'Đây là bản nháp. Bấm Xác nhận thì hàng mới vào kho và phiếu mua mới ghi "Về".'));
  const body = h('div', { class: 'slip-body', onpaste: (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); take(files); } } }, slipBox, main);
  const form = () => body;

  /** Đổi sang dự án khác mà giữ nguyên các dòng đã điền. */
  const moveTo = (to) => {
    home = to;
    at = projectKey(to);
    for (const x of extra) x.picks.clear();
    form().closest('dialog').querySelector('.dlg-head h2').textContent = heading();
    drawSent();
    checkPo();
    draw();
  };
  const heading = () => `Nhập hàng vào ${home || NO_PROJECT}`;
  const drawSent = () => { if (sent) sentBox.replaceChildren(icon('image'), h('span', { class: 'grow' }, `${sent.from}. Nhập vào `, h('b', {}, home || NO_PROJECT)), textBtn('box', 'Đổi dự án', 'Phiếu này của dự án khác', guard(sent.move))); };
  const started = () => extra.length > 0 || photos.length > 0;
  const asked = formDialog(heading(), 'big', { icon: 'check', label: 'Xác nhận nhập hàng' }, () => body, async () => {
    if (busy()) throw new Error('App đang đọc ảnh. Chờ đọc xong hoặc bấm Thôi đọc.');
    if (headDoubt.size) throw new Error('Nhà cung cấp hoặc số phiếu đọc chưa chắc. So với phiếu rồi bấm "Đã xem, đúng" ở phần đầu.');
    const doubt = extra.filter((x) => x.read?.why.size).length;
    if (doubt) throw new Error(`Còn ${doubt} dòng cần xem lại. So với phiếu rồi bấm "Đã xem, đúng" ở từng dòng.`);
    const plans = plan();
    const lines = [...linkedLines(plans),
      ...extra.map((x, i) => ({ x, qty: Number(x.qty.value) > 0 ? plans[i].rest : Number(x.qty.value), whole: plans[i].offers.some((o) => o.qty > 0) })).filter(({ qty, whole }) => qty > 0 || !whole).map(({ x, qty }) => ({ ...factsOf(x), project: home, qty }))];
    if (!lines.length) throw new Error('Chưa có món nào để nhập.');
    for (const p of photos) p.name ||= await storeImage(p.file, PHOTO);
    try {
      await write('/api/kho/in', { ...who.value, supplier: supplier.value, slip: slip.value, photos: photos.map((p) => p.name), again, day: day.value, note: note.value, lines, ...(sent && { zalo: sent.id }) });
    } catch (e) {
      // Có người vừa nhập phiếu này hoặc vừa ghi vào phiếu mua: lấy lại số mới để bản nháp còn dùng được.
      if (e.status === 409) { [coming, docs] = await Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in')]); checkPaper(); showLinks(); }
      throw e;
    }
    return true;
  }, { unsaved: () => (sent ? { title: 'Để phiếu này lại sau?', message: 'Chưa ghi gì vào kho. Phiếu trở về danh sách chờ, các dòng đã sửa thì không giữ lại.', action: 'Để lại sau' } : started() && `Bản nháp có ${extra.length} dòng và ${photos.length} ảnh, chưa ghi vào kho.`) });
  draw();
  drawPhotos();
  if (sent) { drawSent(); sent.onMove(moveTo); take([sent.file]); }
  const ok = await asked;
  reader.stop();
  for (const p of photos) URL.revokeObjectURL(p.url);
  if (ok) toast(`Đã nhập hàng vào ${home || NO_PROJECT}`, { action: 'Xem hàng còn', onAction: () => { location.hash = projectLink(home, 'kho'); } });
  return Boolean(ok);
}
