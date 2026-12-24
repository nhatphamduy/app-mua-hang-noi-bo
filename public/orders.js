// Đơn đặt hàng theo nhà cung cấp. App chỉ tạo file Excel, không gửi gì ra ngoài.
import { arriveDialog } from './arrive.js';
import { h, icon, iconBtn, enterMovesDown, api, toast, dmy, today, thumb, money, fold, openDialog, confirmBox, download } from './util.js';
import { groupItems } from './group-items.js';
import { alertDay, dueOf } from './status.js';
import { priceField, costText } from './price.js';
import { lastPrice } from './history.js';
import { askForm, can } from './session.js';

const TAX = 'Chưa gồm thuế';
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

/** Hộp tạo đơn từ các dòng đã chọn ở mục Cần mua. Trả về đơn vừa tạo, null nếu thôi. */
export async function orderDialog(lines) {
  const { number } = await api('GET', '/api/orders/next');
  const names = [...new Map(lines.filter((l) => l.supplier).map((l) => [fold(l.supplier).trim(), l.supplier])).values()];
  const items = groupItems(lines, 'all').flatMap((g) => g.items).map((x) => ({ ...x, price: x.lines.find((l) => l.price > 0)?.price || 0, lines: x.lines.map((l) => ({ ...l, qty: l.left })) }));
  return new Promise((resolve) => {
    let made = null;
    const info = { number, date: today(), supplier: names.length === 1 ? names[0] : '', due: '', note: '' };
    const inputs = Object.fromEntries(HEAD(info).map(([key, label, props]) => [key, h('input', { class: 'in', 'aria-label': label, ...props })]));
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn primary' }, icon('check'), 'Tạo đơn');
    const sum = h('b');
    const table = h('div', { class: 'order-items' });
    const drawSum = () => { const cost = items.reduce((n, x) => n + x.lines.reduce((m, l) => m + Math.round(x.price * (l.qty || 0)), 0), 0); sum.textContent = cost > 0 ? `${money(cost)} · ${TAX.toLowerCase()}` : ''; };
    const drop = (x, l) => {
      x.lines.splice(x.lines.indexOf(l), 1);
      if (!x.lines.length) items.splice(items.indexOf(x), 1);
      if (items.length) draw(); else dlg.close();
    };
    const row = (x) => h('article', { class: 'order-item' }, thumb(x.image, '', x.name),
      h('div', { class: 'info' }, h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code)), priceField(x, 0, drawSum)),
      h('div', { class: 'order-lines' }, x.lines.map((l) => {
        const more = h('small', { class: 'gap' });
        const check = () => { more.textContent = l.qty > l.left ? `Nhiều hơn số cần (${l.left})` : ''; };
        const input = h('input', { class: 'in', type: 'number', min: 0, step: 'any', value: l.qty, 'data-col': 'qty', 'aria-label': `Số lượng đặt ${x.name} cho phiếu #${l.requestId}`, oninput: () => { l.qty = Number(input.value) || 0; check(); drawSum(); } });
        return h('div', {}, h('span', { class: 'grow' }, `#${l.requestId} ${l.project || 'Chưa ghi dự án'}`), input, h('small', {}, x.unit), iconBtn('close', 'Bỏ khỏi đơn này', () => drop(x, l)), more);
      })));
    // Nhiều món đã có giá ở phiếu trước thì điền một lần. Giá vẫn sửa được từng món trước khi tạo đơn.
    const oldPrices = h('button', { type: 'button', class: 'btn', onclick: () => { for (const x of items) if (!(x.price > 0)) x.price = lastPrice(x, 0)?.price || 0; draw(); } });
    const draw = () => {
      table.replaceChildren(...items.map(row));
      const n = items.filter((x) => !(x.price > 0) && lastPrice(x, 0)).length;
      oldPrices.hidden = n < 2;
      oldPrices.textContent = `Lấy giá lần trước cho ${n} món`;
      drawSum();
    };
    const dlg = openDialog('Tạo đơn đặt hàng', 'wide', enterMovesDown(h('form', { class: 'order-form', onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try {
        const head = Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, x.value.trim()]));
        // Số đơn không sửa thì để app cấp lúc ghi, tránh trùng khi hai người cùng tạo đơn.
        if (head.number === number) head.number = '';
        made = await api('POST', '/api/orders', { ...head, lines: items.flatMap((x) => x.lines.map((l) => ({ requestId: l.requestId, uid: l.uid, qty: l.qty, price: x.price }))) });
        dlg.close();
      } catch (x) { err.textContent = x.message; go.disabled = false; }
    } },
    h('div', { class: 'order-head' }, HEAD(info).map(([key, label]) => h('label', { class: `field ${key}` }, h('span', {}, label), inputs[key]))),
    names.length > 1 && h('p', { class: 'warn-text draft-note' }, icon('alert'), `Các món đang ghi nhà cung cấp khác nhau: ${names.join(', ')}.`),
    oldPrices, table,
    h('p', { class: 'muted' }, 'Tạo đơn xong các món thành "Đã đặt". Đơn giá và nhà cung cấp cũng ghi vào phiếu. App chỉ tạo file Excel, bạn tự gửi cho nhà cung cấp.'),
    h('div', { class: 'ask-foot' }, sum, err, go))));
    dlg.addEventListener('close', () => resolve(made));
    draw();
    if (!info.supplier) inputs.supplier.focus();
  });
}

const progress = (o) => { const all = o.lines.length; const n = o.lines.filter((x) => x.arrived >= x.qty).length; return [h('div', { class: 'progress', role: 'img', 'aria-label': `Đã về ${n} trên ${all} dòng` }, h('i', { style: `width:${all ? (n / all) * 100 : 0}%` })), h('small', {}, `Về ${n} / ${all} dòng`)]; };
const troubles = (o) => (o.status === 'waiting' ? o.lines.filter((x) => x.changes.length).length : 0);

/** Danh sách đơn. */
export async function ordersView(root) {
  const orders = await api('GET', '/api/orders');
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
    const found = (words.length ? orders : of(filter)).filter((o) => { const all = fold([o.number, o.supplier, o.note, ...o.lines.flatMap((x) => [x.name, x.code, x.project, `#${x.requestId}`])].join(' ')); return words.every((x) => all.includes(x)); });
    list.replaceChildren(...(found.length ? found.map(row) : [h('div', { class: 'empty' }, icon('sheet'), h('p', {}, orders.length ? 'Không có đơn nào' : 'Chưa có đơn nào. Vào Cần mua, chọn các món của một nhà cung cấp rồi bấm Tạo đơn.'))]));
  };
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('h1', {}, 'Đơn đặt hàng'),
    h('div', { class: 'right' }, h('div', { class: 'search', style: 'width:260px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm trong mọi đơn', 'aria-label': 'Tìm đơn', oninput: (e) => { query = e.target.value; draw(); } })))), chips, list));
  draw();
}

/** Một đơn: xem, đổi ngày hẹn, sửa phần đầu, hủy, xuất file gửi nhà cung cấp. */
export async function orderView(root, topActions, id) {
  let order = await api('GET', `/api/orders/${id}`);
  const put = async (x) => { order = await api('PUT', `/api/orders/${id}`, { number: order.number, date: order.date, supplier: order.supplier, due: order.due, note: order.note, ...x, version: order.version }); draw(); };
  const cancel = async () => {
    if (!await confirmBox(`Hủy đơn ${order.number}?`, 'Các món chưa về trở lại "Chưa mua". App không báo cho nhà cung cấp, bạn cần tự báo.', 'Hủy đơn', { cancel: 'Giữ đơn' })) return;
    try { order = await api('POST', `/api/orders/${id}/cancel`, { version: order.version }); toast('Đã hủy đơn'); draw(); } catch (e) { toast(e.message, { bad: true }); }
  };
  const row = (x, i) => h('tr', { class: x.changes.length ? 'warn' : '' }, h('td', {}, i + 1),
    h('td', {}, h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code)), x.changes.map((c) => h('p', { class: 'gap' }, icon('alert'), c))),
    h('td', {}, x.gone ? `#${x.requestId}` : h('a', { href: `#/request/${x.requestId}` }, `#${x.requestId}`), ` ${x.project || ''}`),
    h('td', { class: 'val' }, `${x.qty} ${x.unit}`), h('td', { class: 'val' }, order.status === 'cancelled' ? '–' : x.gone ? 'không rõ' : `${x.arrived} / ${x.qty}`),
    h('td', { class: 'val' }, x.price > 0 ? money(x.price) : '–'), h('td', { class: 'val' }, x.price > 0 ? money(Math.round(x.price * x.qty)) : '–'));
  const page = h('div', { class: 'page' });
  function draw() {
    const live = can.buy && order.status !== 'cancelled';
    const coming = order.lines.filter((x) => !x.gone && x.arrived < x.qty).map((x) => ({ ...x, uid: x.line, left: Math.round((x.qty - x.arrived) * 1e6) / 1e6, hint: x.ahead.length > 0 && `Đơn ${x.ahead.join(', ')} đặt trước còn thiếu, hàng về tính cho đơn đó trước` }));
    topActions.replaceChildren(...[
      live && coming.length > 0 && h('button', { type: 'button', class: 'btn primary', onclick: () => arriveDialog(`Hàng về của đơn ${order.number}`, coming, async () => { order = await api('GET', `/api/orders/${id}`); draw(); }) }, icon('truck'), 'Hàng về'),
      live && h('button', { type: 'button', class: 'btn', onclick: () => askForm('Đổi ngày hẹn giao', 'Lưu', [['due', 'Ngày hẹn giao', { type: 'date', value: order.due }]], (x) => put(x)) }, icon('calendar'), 'Đổi ngày hẹn'),
      live && h('button', { type: 'button', class: 'btn', onclick: () => askForm(`Sửa đơn ${order.number}`, 'Lưu', HEAD(order), (x) => put(x)) }, icon('edit'), 'Sửa đơn'),
      live && order.status === 'waiting' && h('button', { type: 'button', class: 'btn', onclick: cancel }, 'Hủy đơn'),
      h('button', { type: 'button', class: 'btn excel', title: 'File gửi nhà cung cấp, không ghi tên dự án và người đề nghị', onclick: () => download(`/api/orders/${id}/excel`) }, icon('file'), 'Xuất Excel')].filter(Boolean));
    page.replaceChildren(...[
      h('div', { class: 'page-head' }, h('div', {}, h('a', { class: 'back', href: '#/orders' }, icon('back'), 'Đơn đặt hàng'), h('h1', {}, `${order.number} · ${order.supplier}`),
        h('p', { class: 'sum' }, pill(order), h('span', {}, `Đặt ${dmy(order.date)}`), h('span', {}, icon('calendar'), order.due ? `Hẹn giao ${dmy(order.due)}` : 'Chưa hẹn ngày giao'), order.createdBy && h('span', {}, icon('user'), order.createdBy)))),
      troubles(order) > 0 && h('p', { class: 'warn-text draft-note' }, icon('alert'), 'Phiếu đã đổi sau khi đặt. Đơn giữ nguyên nội dung lúc đặt, hãy xem các dòng có cảnh báo.'),
      order.note && h('p', {}, h('b', {}, 'Ghi chú gửi nhà cung cấp: '), order.note),
      h('div', { class: 'g-table review' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Thiết bị', 'Phiếu', 'Số lượng', 'Đã về', 'Đơn giá', 'Thành tiền'].map((x) => h('th', {}, x)))), h('tbody', {}, order.lines.map(row)))),
      h('p', { class: 'order-sum' }, order.cost > 0 ? h('b', {}, money(order.cost)) : 'Chưa có đơn giá', order.cost > 0 && ` · ${TAX.toLowerCase()}${order.unpriced ? `, ${order.unpriced} dòng chưa có giá` : ''}`),
      h('p', { class: 'muted' }, 'Bấm "Hàng về" để ghi cả đơn một lần. Số đã về nằm trong phiếu, nên đánh dấu "Về" ở phiếu cũng được.')].filter(Boolean));
  }
  draw();
  root.replaceChildren(page);
}
