// Đơn đặt hàng theo nhà cung cấp. App chỉ tạo file Excel, không gửi gì ra ngoài.
import { arriveDialog } from './arrive.js';
import { h, icon, iconBtn, enterMovesDown, api, toast, dmy, today, thumb, money, fold, openDialog, confirmBox, download, moreMenu, textBtn, staying } from './util.js';
import { fromOf, groupItems } from './group-items.js';
import { alertDay, batchText, dueOf } from './status.js';
import { priceField, costText } from './price.js';
import { lastPrice } from './history.js';
import { askForm, byFile, can } from './session.js';
import { unitOf } from './units.js';
import { inSetPrice, setBundled, setName } from './sets.js';
import { inSetNote, priceMode, withTag } from './set-ui.js';

const TAX = 'Chưa gồm thuế';
const FOUND = 20;
const STATUS = { waiting: ['Đang chờ', ''], late: ['Quá hẹn', 'bad'], done: ['Đã về đủ', 'good'], cancelled: ['Đã hủy', ''] };
/** Trạng thái hiện ra: đơn đang chờ mà đã qua ngày hẹn là quá hẹn. */
const shown = (o) => (o.status === 'waiting' && o.due && o.due < today() ? 'late' : o.status);
const pill = (o) => h('span', { class: `pill ${STATUS[shown(o)][1]}` }, STATUS[shown(o)][0]);
const day = (iso) => dmy(iso).slice(0, 5);
const HEAD = (o) => [
  ['number', 'Số đơn', { value: o.number, required: true, maxlength: 60 }], ['date', 'Ngày đặt', { type: 'date', value: o.date, required: true }],
  ['supplier', 'Nhà cung cấp', { value: o.supplier, required: true, maxlength: 300, list: 'dl-supplier' }], ['due', 'Ngày hẹn giao', { type: 'date', value: o.due }],
  ['note', 'Ghi chú gửi nhà cung cấp', { value: o.note, maxlength: 2000, placeholder: 'Có in trong file Excel gửi đi' }]];

/** Nhãn đơn của một dòng phiếu: đơn nào, đặt bao nhiêu, hẹn ngày nào. placed: request.orders[uid]. */
export function orderPills(l, header, placed) {
  if (!placed) return [];
  const need = dueOf(l, header);
  return placed.list.map((o) => {
    const waiting = o.arrived < o.qty;
    const [late, slow] = [waiting && o.due && o.due < today(), waiting && o.due && need && o.due > need];
    return h('a', { class: `pill${late ? ' bad' : slow ? ' warn' : ''}`, href: `#/order/${o.id}`, title: [`Đơn ${o.number}, ${o.supplier}`, late ? 'đã quá ngày hẹn' : slow && 'hẹn giao sau ngày cần'].filter(Boolean).join(', ') },
      icon('sheet'), `${o.number}: đặt ${o.qty}`, waiting && o.due && ` · hẹn ${day(o.due)}`);
  });
}
export const isLateLine = (l, header, placed) => { const at = alertDay(l, header, placed); return Boolean(at) && at < today(); };

/** Món trong hộp tạo, sửa đơn. left: số cần của dòng, để nhắc khi đặt nhiều hơn; arrived: số đã về, đặt không được ít hơn. */
const toItems = (lines) => groupItems(lines, 'all').flatMap((g) => g.items).map((x) => ({ ...x, price: x.lines.find((l) => l.price > 0)?.price || 0, lines: x.lines.map((l) => ({ ...l, qty: l.qty ?? l.left })) }));
const setOf = (l) => (l.set ? `${l.requestId}|${l.set}` : '');
/** Gom dòng thành món, các món của một bộ đứng cạnh động cơ của nó. byPrice: cùng món khác giá thì để riêng, vì mỗi món trong hộp có một ô giá. */
const regroup = (lines, byPrice = false) => {
  const items = byPrice ? [...Map.groupBy(lines, (l) => l.price || 0).values()].flatMap(toItems) : toItems(lines);
  const out = new Set();
  for (const x of items) {
    if (x.set && !x.lead && items.some((y) => y.lead && y.lines.some((l) => x.lines.some((m) => setOf(m) === setOf(l))))) continue;
    out.add(x);
    if (x.lead) for (const y of items) if (!y.lead && y.lines.some((l) => l.set && x.lines.some((m) => setOf(m) === setOf(l)))) out.add(y);
  }
  return [...out];
};
const itemName = (x) => [h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code), withTag(x, null, x.setName))];

/**
 * Hộp tạo hoặc sửa đơn. info: phần đầu của đơn; items: từ toItems; pending: các dòng còn phải mua, thêm được vào đơn (chỉ khi sửa).
 * save(head, lines) ghi đơn và trả về đơn đã ghi. Trả về đơn đó, null nếu thôi.
 */
function orderForm({ title, action, info, items, pending = null, warn, foot, save }) {
  return new Promise((resolve) => {
    let made = null;
    const inputs = Object.fromEntries(HEAD(info).map(([key, label, props]) => [key, h('input', { class: 'in', 'aria-label': label, ...props })]));
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn primary' }, icon('check'), action);
    const sum = h('b');
    const table = h('div', { class: 'order-items' });
    const drawSum = () => { const cost = items.reduce((n, x) => n + x.lines.reduce((m, l) => m + Math.round(x.price * (l.qty || 0)), 0), 0); sum.textContent = cost > 0 ? `${money(cost)} · ${TAX.toLowerCase()}` : ''; };
    /** Các dòng phải đi cùng nhau: cả bộ khi ghi một giá chung, không thì chỉ dòng đó. */
    const together = (l) => (l.bundled ? items.flatMap((x) => x.lines).filter((y) => setOf(y) === setOf(l)) : [l]);
    const replace = (next) => { items.splice(0, items.length, ...next); draw(); };
    const drop = (x, l) => {
      for (const y of together(l)) {
        const at = items.find((z) => z.lines.includes(y));
        at.lines.splice(at.lines.indexOf(y), 1);
        if (!at.lines.length) items.splice(items.indexOf(at), 1);
        // Món vừa bỏ thì thêm lại được ngay trong hộp này.
        if (pending) pending.push({ ...y, left: y.left, qty: undefined });
      }
      if (items.length || pending) draw(); else dlg.close();
    };
    /** Đổi cách ghi giá của các bộ trong món này. Phiếu cũng đổi theo khi lưu đơn. */
    const switchPrice = (x, on) => {
      const all = items.flatMap((y) => y.lines.map((l) => Object.assign(l, { price: y.price })));
      for (const key of new Set(x.lines.map(setOf))) {
        const members = all.filter((l) => setOf(l) === key).sort((a, b) => Boolean(b.lead) - Boolean(a.lead));
        setBundled(members, on);
        for (const l of members) l.bundle = on ? l.setKey : '';
        if (on) for (const l of members) l.qty = members[0].qty;
      }
      replace(regroup(all, true));
    };
    const boxes = new Map();
    const row = (x) => h('article', { class: `order-item${x.set && !x.lead ? ' in-kit' : ''}` }, thumb(x.image, '', x.name),
      h('div', { class: 'info' }, itemName(x), x.lead && x.lines.every((l) => l.lead) && priceMode(x.bundled, setName(x), (on) => switchPrice(x, on)), inSetPrice(x) ? inSetNote(x) : priceField(x, 0, drawSum)),
      h('div', { class: 'order-lines' }, x.lines.map((l) => {
        const more = h('small', { class: 'gap' });
        const check = () => { more.textContent = l.arrived > 0 && l.qty < l.arrived ? `Đã về ${l.arrived}, không đặt ít hơn được` : !(l.qty > 0) ? 'Số lượng phải lớn hơn 0' : l.qty > l.left ? `Nhiều hơn số cần (${l.left})` : ''; };
        const input = h('input', { class: 'in', type: 'number', min: 0, step: 'any', value: l.qty, 'data-col': 'qty', 'aria-label': `Số lượng đặt ${x.name} cho phiếu #${l.requestId}`, oninput: () => {
          l.qty = Number(input.value) || 0;
          // Bộ một giá thì mọi món cùng số lượng.
          for (const y of together(l)) if (y !== l) { y.qty = l.qty; boxes.get(y)?.(); }
          check();
          drawSum();
        } });
        boxes.set(l, () => { input.value = l.qty; check(); });
        check();
        return h('div', {}, h('span', { class: 'grow' }, fromOf(l)), input, h('small', {}, x.unit),
          l.arrived > 0 ? h('small', { title: 'Đã có hàng về nên không bỏ khỏi đơn được' }, `đã về ${l.arrived}`) : iconBtn('close', l.bundled ? 'Bỏ cả bộ khỏi đơn này' : 'Bỏ khỏi đơn này', () => drop(x, l)), more);
      })));

    // Thêm món: các món còn ở Cần mua, chưa có trong đơn.
    let query = '';
    const found = h('div', { class: 'order-found' });
    const drawFound = () => {
      const words = fold(query).split(/\s+/).filter(Boolean);
      const all = toItems(pending).filter((x) => { const text = fold([x.name, x.code, x.brand, x.spec, ...x.lines.flatMap((l) => [l.project, l.requester, l.supplier, `#${l.requestId}`])].join(' ')); return words.every((w) => text.includes(w)); });
      // Món đang ghi đúng nhà cung cấp của đơn thì đứng trước.
      const mine = (x) => x.lines.some((l) => l.supplier && fold(l.supplier).trim() === fold(inputs.supplier.value).trim());
      all.sort((a, b) => mine(b) - mine(a));
      found.replaceChildren(...all.slice(0, FOUND).map((x) => h('div', { class: 'order-add' }, h('div', { class: 'info' }, itemName(x), h('small', {}, x.lines.map((l) => `${fromOf(l)}: ${l.left}`).join(', '))),
        h('span', {}, `${x.left} ${unitOf(x.unit)}`), h('button', { type: 'button', class: 'btn', 'aria-label': `Thêm ${x.name} ${x.code} vào đơn`, onclick: () => {
          const same = (l) => (p) => p.requestId === l.requestId && (p.uid === l.uid || (l.bundled && p.set === l.set));
          const taken = pending.filter((p) => x.lines.some((l) => same(l)(p)));
          for (const p of taken) pending.splice(pending.indexOf(p), 1);
          items.push(...regroup(taken));
          draw();
          table.lastElementChild?.scrollIntoView({ block: 'nearest' });
        } }, icon('plus'), 'Thêm'))), !all.length ? h('p', { class: 'muted' }, pending.length ? 'Không thấy món nào' : 'Không còn món nào phải mua') : all.length > FOUND ? h('p', { class: 'muted' }, `Còn ${all.length - FOUND} món, gõ để tìm`) : '');
    };
    const adding = pending && h('details', { class: 'order-more', ontoggle: drawFound }, h('summary', { class: 'btn' }, icon('plus'), 'Thêm món'),
      h('div', { class: 'search' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm trong Cần mua', 'aria-label': 'Tìm món để thêm vào đơn', oninput: (e) => { query = e.target.value; drawFound(); } })), found);

    // Nhiều món đã có giá ở phiếu trước thì điền một lần. Giá vẫn sửa được từng món trước khi lưu.
    const oldPrices = h('button', { type: 'button', class: 'btn', onclick: () => { for (const x of items) if (!(x.price > 0) && !inSetPrice(x)) x.price = lastPrice(x, 0)?.price || 0; draw(); } });
    const draw = () => {
      boxes.clear();
      table.replaceChildren(...items.map(row));
      const n = items.filter((x) => !(x.price > 0) && !inSetPrice(x) && lastPrice(x, 0)).length;
      oldPrices.hidden = n < 2;
      oldPrices.textContent = `Lấy giá lần trước cho ${n} món`;
      go.disabled = !items.length;
      err.textContent = items.length ? '' : 'Đơn phải còn ít nhất một món. Muốn bỏ hết thì hủy đơn.';
      if (adding?.open) drawFound();
      drawSum();
    };
    const dlg = openDialog(title, 'wide', enterMovesDown(h('form', { class: 'order-form', oninput: () => { if (items.length) err.textContent = ''; }, onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try {
        const head = Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, x.value.trim()]));
        made = await save(head, items.flatMap((x) => x.lines.map((l) => ({ requestId: l.requestId, uid: l.uid, qty: l.qty, price: inSetPrice(l) ? 0 : x.price, ...(l.set ? { bundled: Boolean(l.bundled) } : {}) }))));
        dlg.close();
      } catch (x) { err.textContent = x.message; go.disabled = false; }
    } },
    h('div', { class: 'order-head' }, HEAD(info).map(([key, label]) => h('label', { class: `field ${key}` }, h('span', {}, label), inputs[key]))),
    warn && h('p', { class: 'warn-text draft-note' }, icon('alert'), warn),
    oldPrices, table, adding,
    h('p', { class: 'muted' }, foot),
    h('div', { class: 'ask-foot' }, sum, err, go))));
    dlg.addEventListener('close', () => resolve(made));
    draw();
    if (!info.supplier) inputs.supplier.focus();
  });
}

/** Hộp tạo đơn từ các dòng đã chọn ở mục Cần mua. Trả về đơn vừa tạo, null nếu thôi. */
export async function orderDialog(lines) {
  const { number } = await api('GET', '/api/orders/next');
  const names = [...new Map(lines.filter((l) => l.supplier).map((l) => [fold(l.supplier).trim(), l.supplier])).values()];
  return orderForm({
    title: 'Tạo đơn đặt hàng', action: 'Tạo đơn', items: regroup(lines),
    info: { number, date: today(), supplier: names.length === 1 ? names[0] : '', due: '', note: '' },
    warn: names.length > 1 && `Các món đang ghi nhà cung cấp khác nhau: ${names.join(', ')}.`,
    foot: 'Tạo đơn xong các món thành "Đã đặt". Đơn giá và nhà cung cấp cũng ghi vào phiếu. App chỉ tạo file Excel, bạn tự gửi cho nhà cung cấp.',
    // Số đơn không sửa thì để app cấp lúc ghi, tránh trùng khi hai người cùng tạo đơn.
    save: (head, picked) => api('POST', '/api/orders', { ...head, number: head.number === number ? '' : head.number, lines: picked }),
  });
}

/** Hộp sửa một đơn đã tạo: phần đầu, giá, số lượng, thêm và bỏ món. */
async function editDialog(order) {
  const has = new Set(order.lines.map((x) => `${x.requestId}|${x.line}`));
  const pending = (await api('GET', '/api/to-buy')).filter((l) => ['todo', 'part'].includes(l.status) && !has.has(`${l.requestId}|${l.uid}`));
  const items = regroup(order.lines.map((x) => ({ ...x, bundle: x.bundled ? x.setKey : '', uid: x.line, supplier: order.supplier, due: '', left: Math.round((x.qty + x.rest) * 1e6) / 1e6 })), true);
  return orderForm({
    title: `Sửa đơn ${order.number}`, action: 'Lưu đơn', info: order, items, pending,
    foot: 'Món bỏ ra hoặc giảm số thì phần thiếu trở lại "Chưa mua". Giá và nhà cung cấp vừa đổi được ghi lại vào phiếu. App không báo cho nhà cung cấp, bạn cần gửi lại file.',
    save: (head, picked) => api('PUT', `/api/orders/${order.id}`, { ...head, version: order.version, items: picked }),
  });
}

const progress = (o) => { const all = o.lines.length; const n = o.lines.filter((x) => x.arrived >= x.qty).length; return [h('div', { class: 'progress', role: 'img', 'aria-label': `Đã về ${n} trên ${all} dòng` }, h('i', { style: `width:${all ? (n / all) * 100 : 0}%` })), h('small', {}, `Về ${n} / ${all} dòng`)]; };
const troubles = (o) => (o.status === 'waiting' ? o.lines.filter((x) => x.changes.length).length : 0);

/** Danh sách đơn. */
export async function ordersView(root) {
  const here = staying();
  const orders = await api('GET', '/api/orders');
  if (!here()) return;
  let filter = orders.some((o) => shown(o) === 'late') ? 'late' : 'waiting';
  let query = '';
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'req-list' });
  const row = (o) => h('article', { class: 'req-row' }, h('a', { class: 'req-main', href: `#/order/${o.id}` },
    h('div', { class: 'info' }, h('div', { class: 'nm' }, `${o.number} · ${o.supplier}`),
      troubles(o) > 0 && h('div', { class: 'pills' }, h('span', { class: 'pill warn' }, icon('alert'), `${troubles(o)} dòng khác với phiếu`)),
      h('small', {}, [`đặt ${dmy(o.date)}`, o.due ? `hẹn ${dmy(o.due)}` : 'chưa hẹn ngày', costText(o)].filter(Boolean).join(' · '))),
    h('div', { class: 'req-state' }, pill(o), o.status !== 'cancelled' && progress(o))));
  const draw = () => {
    // Đơn quá hẹn vẫn là đơn đang chờ, nên có mặt ở cả hai mục.
    const of = (s) => orders.filter((o) => (s === 'waiting' ? o.status === 'waiting' : shown(o) === s));
    chips.replaceChildren(...Object.entries(STATUS).map(([s, [label]]) => h('button', { type: 'button', class: `chip${filter === s ? ' on' : ''}`, 'aria-pressed': String(filter === s), onclick: () => { filter = s; draw(); } }, label, ' ', h('b', {}, of(s).length))));
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = (words.length ? orders : of(filter)).filter((o) => { const all = fold([o.number, o.supplier, o.note, ...o.lines.flatMap((x) => [x.name, x.code, x.project, x.requester, `#${x.requestId}`])].join(' ')); return words.every((x) => all.includes(x)); });
    list.replaceChildren(...(found.length ? found.map(row) : [h('div', { class: 'empty' }, icon('sheet'), h('p', {}, orders.length ? 'Không có đơn nào' : 'Chưa có đơn nào. Vào Cần mua, chọn các món của một nhà cung cấp rồi bấm Tạo đơn.'))]));
  };
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('h1', {}, 'Đơn đặt hàng'),
    h('div', { class: 'right' }, h('div', { class: 'search', style: 'width:260px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm trong mọi đơn', 'aria-label': 'Tìm đơn', oninput: (e) => { query = e.target.value; draw(); } })))), chips, list));
  draw();
}

/** Một đơn: xem, đổi ngày hẹn, sửa phần đầu, hủy, xuất file gửi nhà cung cấp. */
export async function orderView(root, topActions, id) {
  const here = staying();
  let order = await api('GET', `/api/orders/${id}`);
  if (!here()) return;
  const put = async (x) => { order = await api('PUT', `/api/orders/${id}`, { number: order.number, date: order.date, supplier: order.supplier, due: order.due, note: order.note, ...x, version: order.version }); draw(); };
  const edit = async () => {
    try {
      const before = order.edits?.length || 0;
      const saved = await editDialog(order);
      if (!saved) return;
      order = saved;
      draw();
      if ((order.edits?.length || 0) > before) toast('Đã sửa đơn. File đã gửi nhà cung cấp trước đó là bản cũ.', { action: 'Xuất file mới', onAction: () => download(`/api/orders/${id}/excel`) });
      else toast('Đã lưu đơn');
    } catch (e) { toast(e.message, { bad: true }); }
  };
  const renew = async () => {
    try {
      await put({ refresh: true });
      toast('Đã cập nhật đơn theo phiếu. File đã gửi nhà cung cấp trước đó là bản cũ.', { action: 'Xuất file mới', onAction: () => download(`/api/orders/${id}/excel`) });
    } catch (e) { toast(e.message, { bad: true }); }
  };
  const cancel = async () => {
    if (!await confirmBox(`Hủy đơn ${order.number}?`, 'Các món chưa về trở lại "Chưa mua". App không báo cho nhà cung cấp, bạn cần tự báo.', 'Hủy đơn', { cancel: 'Giữ đơn' })) return;
    try { order = await api('POST', `/api/orders/${id}/cancel`, { version: order.version }); toast('Đã hủy đơn'); draw(); } catch (e) { toast(e.message, { bad: true }); }
  };
  const row = (x, i) => h('tr', { class: x.changes.length ? 'warn' : '' }, h('td', {}, i + 1),
    h('td', {}, h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code), withTag(x, null, x.setName)), x.changes.map((c) => h('p', { class: 'gap' }, icon('alert'), c))),
    h('td', {}, x.gone ? `#${x.requestId}` : h('a', { href: `#/request/${x.requestId}` }, `#${x.requestId}`), ` ${[x.project, x.requester].filter(Boolean).join(' · ')}`),
    h('td', { class: 'val' }, `${x.qty} ${unitOf(x.unit)}`), h('td', { class: 'val' }, order.status === 'cancelled' ? '–' : x.gone ? 'không rõ' : `${x.arrived} / ${x.qty}`,
      // Dòng còn nằm ở đơn khác thì các đợt là của cả dòng, nên nói rõ.
      order.status !== 'cancelled' && batchText(x) && h('small', { class: 'batches' }, `${x.issued === x.arrived ? '' : 'Cả dòng: '}${batchText(x)}`)),
    can.price && h('td', { class: 'val' }, inSetPrice(x) ? 'trong giá bộ' : x.price > 0 ? [money(x.price), x.bundled && h('small', { class: 'batches' }, 'cả bộ')] : '–'), can.price && h('td', { class: 'val' }, x.price > 0 ? money(Math.round(x.price * x.qty)) : '–'));
  const page = h('div', { class: 'page' });
  function draw() {
    const live = can.buy && order.status !== 'cancelled';
    const coming = order.lines.filter((x) => !x.gone && x.arrived < x.qty).map((x) => ({ ...x, uid: x.line, left: Math.round((x.qty - x.arrived) * 1e6) / 1e6, hint: x.ahead.length > 0 && `Đơn ${x.ahead.join(', ')} đặt trước còn thiếu, hàng về tính cho đơn đó trước` }));
    topActions.replaceChildren(...[
      live && coming.length > 0 && h('button', { type: 'button', class: 'btn primary', onclick: () => arriveDialog(`Hàng về của đơn ${order.number}`, coming, async () => { order = await api('GET', `/api/orders/${id}`); draw(); }) }, icon('truck'), 'Hàng về'),
      live && h('button', { type: 'button', class: 'btn', onclick: edit }, icon('edit'), 'Sửa đơn'),
      h('button', { type: 'button', class: 'btn excel', title: 'File gửi nhà cung cấp, không ghi tên dự án và người đề nghị', onclick: () => download(`/api/orders/${id}/excel`) }, icon('file'), 'Xuất Excel'),
      live && moreMenu([textBtn('calendar', 'Đổi ngày hẹn', 'Đổi ngày hẹn giao', () => askForm('Đổi ngày hẹn giao', 'Lưu', [['due', 'Ngày hẹn giao', { type: 'date', value: order.due }]], (x) => put(x))),
        order.status === 'waiting' && textBtn('trash', 'Hủy đơn', 'Hủy đơn, có hỏi lại', cancel, 'del')], { cls: 'btn', title: 'Đổi ngày hẹn, hủy đơn' })].filter(Boolean));
    page.replaceChildren(...[
      h('div', { class: 'page-head' }, h('div', {}, h('a', { class: 'back', href: '#/orders' }, icon('back'), 'Đơn đặt hàng'), h('h1', {}, `${order.number} · ${order.supplier}`),
        h('p', { class: 'sum' }, pill(order), h('span', {}, `Đặt ${dmy(order.date)}`), h('span', {}, icon('calendar'), order.due ? `Hẹn giao ${dmy(order.due)}` : 'Chưa hẹn ngày giao'), order.createdBy && h('span', {}, icon('user'), order.createdBy)))),
      troubles(order) > 0 && h('p', { class: 'warn-text draft-note' }, icon('alert'), 'Phiếu đã đổi sau khi đặt. Đơn giữ nguyên nội dung lúc đặt, hãy xem các dòng có cảnh báo rồi bấm "Sửa đơn" nếu cần.',
        can.buy && order.status === 'waiting' && order.lines.some((x) => x.stale) && h('button', { type: 'button', class: 'btn', onclick: renew }, icon('refresh'), 'Cập nhật đơn theo phiếu')),
      order.note && h('p', {}, h('b', {}, 'Ghi chú gửi nhà cung cấp: '), order.note),
      h('div', { class: 'g-table review' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Thiết bị', 'Phiếu', 'Số lượng', 'Đã về', ...(can.price ? ['Đơn giá', 'Thành tiền'] : [])].map((x) => h('th', {}, x)))), h('tbody', {}, order.lines.map(row)))),
      can.price && h('p', { class: 'order-sum' }, order.cost > 0 ? h('b', {}, money(order.cost)) : 'Chưa có đơn giá', order.cost > 0 && ` · ${TAX.toLowerCase()}${order.unpriced ? `, ${order.unpriced} dòng chưa có giá` : ''}`),
      order.edits?.length > 0 && h('details', { class: 'order-edits' }, h('summary', {}, `Đã sửa ${order.edits.length} lần, gần nhất ${new Date(order.edits.at(-1).at).toLocaleDateString('vi-VN')}`),
        h('ul', {}, order.edits.toReversed().map((x) => h('li', {}, h('b', {}, [new Date(x.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }), x.by].filter(Boolean).join(' · ')), h('ul', {}, x.changes.map((c) => h('li', {}, c))))))),
      h('p', { class: 'muted' }, 'Bấm "Hàng về" để ghi cả đơn một lần. Số đã về nằm trong phiếu, nên đánh dấu "Về" ở phiếu cũng được.'),
      byFile() && h('p', { class: 'muted' }, 'Người đề nghị dùng máy khác thì mở phiếu, bấm "Xuất Excel" gửi lại họ để họ biết hàng tới đâu.')].filter(Boolean));
  }
  draw();
  root.replaceChildren(page);
}
