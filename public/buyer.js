import { textBtn, h, icon, enterMovesDown, dmy, today, toast, copyText, money, thumb, buyLink, stepper, downloadExcel, folded } from './util.js';
import { autosave } from './autosave.js';
import { findVariant, loadCatalog } from './catalog.js';
import { brandName } from './brands.js';
import { nameOf } from './match.js';
import { catchUpStock, stockOf, stockTag, stockDialog } from './stock.js';
import { repeatTag } from './history.js';
import { productDialog, opensProduct } from './product.js';
import { orderPills, isLateLine } from './orders.js';
import { batchText, costOf, total, receiptGap, receivedOf, statusOf, markOrdered, requestName, requestStatus, LINE_STATUS } from './status.js';
import { byFile } from './session.js';
import { backToProject } from './projects.js';
import { priceField, oldPrice, costText } from './price.js';
import { foldedNote } from './buy-note.js';
import { followPill } from './follow-ui.js';
import { bundleOf, fullSets, inSetPrice, membersOf, setBundled, setName } from './sets.js';
import { priceMode, withTag } from './set-ui.js';

const STATUS = [['all', 'Tất cả'], ...Object.entries(LINE_STATUS)];

/** Màn hình của người mua hàng: xem cần mua gì, mở link, đánh dấu đã đặt và đã về. */
export function buyerView(root, topActions, request) {
  const { header } = request;
  // Người mua ở máy riêng không thấy sổ "Đã nhận" của người đề nghị, nên chỉ so số khi sổ đó có ở máy này.
  const shared = !byFile() || Object.keys(request.receipts).length > 0;
  // Dòng trống chưa có tên không hiện ở đây nên cũng không được tính vào tiến độ.
  const lines = request.lines.filter((l) => l.name);
  const { saved, changed, flush, watch, drop } = autosave(request);
  const save = (withPrice) => () => flush().then(() => downloadExcel(request.id, withPrice)).catch((e) => toast(e.message, { bad: true }));
  request.more = [textBtn('file', 'Excel kèm giá', 'Thêm cột đơn giá, thành tiền, nhà cung cấp', save(true))];
  topActions.replaceChildren(saved, h('button', { type: 'button', class: 'btn excel', onclick: save(false) }, icon('file'), 'Xuất Excel'));
  let filter = 'all';
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'buy-list' });
  const bar = h('div', { class: 'progress', role: 'img' }, h('i'));
  const count = h('b');
  const sum = h('span');

  const setOrdered = (l, on) => { l.note = markOrdered(l.note, on); };
  /** Bỏ dấu "Về" là mất số và ngày đã ghi, nên cho lấy lại. */
  const unreceive = (l) => {
    const { issued, actualDate } = l;
    receive(l, 0);
    toast(`Đã bỏ dấu về của "${l.name}"`, { action: 'Hoàn tác', onAction: () => { if (!root.contains(list)) return; Object.assign(l, { issued, actualDate }); changed(); draw(); } });
  };
  const receive = (l, n) => { l.issued = n; if (n > 0 && !l.actualDate) l.actualDate = today(); if (!(n > 0)) l.actualDate = ''; };

  const card = (l) => {
    const status = statusOf(l);
    const { device, variant } = findVariant(l.variantId);
    const kept = device && stockOf(nameOf(device, variant), variant);
    const toggle = (name, label, on, fn) => h('button', { type: 'button', class: `state${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => { fn(!on); changed(); draw(); } }, icon(name), label);
    const need = l.deliveryDate || header.deliveryDate;
    const cost = h('b');
    const got = receivedOf(l, request.receipts);
    const placed = request.orders?.[l.uid];
    const bundle = bundleOf(lines, l);
    // Giá cả bộ là của một nhà cung cấp nên các món đi cùng ghi theo.
    const supply = (v) => { for (const m of l.bundled ? membersOf(lines, l) : [l]) m.supplier = v; };
    const drawCost = () => { cost.textContent = costOf(l) > 0 ? money(costOf(l)) : ''; };
    drawCost();
    return h('article', { class: `buy-row ${status}${l.set ? ' in-kit' : ''}` },
      h('button', { type: 'button', class: 'pic', title: 'Giải thích mã hàng', 'aria-label': `Giải thích mã hàng: ${l.name}`, onclick: () => productDialog(l) }, thumb(l.image, '', l.name)),
      h('div', { class: 'info opens', onclick: opensProduct(() => l) },
        h('div', { class: 'nm' }, l.name),
        h('div', { class: 'ident' }, l.code && h('span', { class: 'code' }, l.code), l.code && h('button', { type: 'button', class: 'icon tiny', title: 'Chép mã', 'aria-label': `Chép mã ${l.code}`, onclick: () => copyText(l.code, 'Đã chép mã') }, icon('copy'))),
        l.spec && h('div', { class: 'sub', title: l.spec }, l.spec),
        h('div', { class: 'pills' }, [
          need && status !== 'done' && h('span', { class: `pill${isLateLine(l, header) ? ' warn' : ''}` }, icon('calendar'), dmy(need).slice(0, 5)),
          inSetPrice(l) && h('span', { class: 'pill' }, 'Trong giá bộ'), l.set && filter !== 'all' && withTag(l, lines),
          followPill(l, () => { delete l.was; changed(); draw(); }), stockTag(kept, () => stockDialog(kept)), repeatTag(l, request.id),
          ...orderPills(l, header, placed),
          batchText(l) && h('span', { class: 'pill' }, icon('truck'), batchText(l)),
          got > 0 && h('span', { class: `pill${got >= total(l) ? ' good' : ''}`, title: ['Người đề nghị ghi', request.receipts[l.uid].by, `ngày ${dmy(request.receipts[l.uid].day)}`].filter(Boolean).join(' ') }, `Đã nhận ${got} / ${total(l)}`),
          l.contract && h('span', { class: 'pill' }, l.contract),
          l.note && h('span', { class: 'pill note', title: l.note }, icon('note'), l.note)].filter(Boolean)),
        shared && receiptGap(l, got) && h('p', { class: 'gap' }, icon('alert'), receiptGap(l, got)),
        h('div', { class: 'buy-fields' }, (status !== 'stock' || bundle) && !inSetPrice(l) && folded({ label: bundle ? 'Giá cả bộ, nhà cung cấp' : 'Giá, nhà cung cấp', name: l.name, cols: ['price', 'supplier'], filled: () => l.price > 0 || Boolean(l.supplier),
          extra: () => oldPrice(l, request.id, () => { supply(l.supplier); changed(); draw(); }, bundle), make: () => h('div', { class: 'buy-price' }, priceField(l, request.id, (all) => { if (all) supply(l.supplier); changed(); if (all) draw(); else { drawTop(); drawCost(); } }, bundle),
          h('input', { class: 'in', value: l.supplier || '', list: 'dl-supplier', 'data-col': 'supplier', placeholder: 'Nhà cung cấp', 'aria-label': `Nhà cung cấp của ${l.name}`, oninput: (e) => { supply(e.target.value); changed(); } }), cost) }),
        foldedNote(l.name, () => l.buyNote, (v) => { l.buyNote = v; changed(); }))),
      h('div', { class: 'need-qty' }, h('b', {}, total(l)), h('small', {}, l.unit)),
      h('div', { class: 'buy-acts' }, buyLink(l.link), ...(!request.sentAt ? [] : [
        // Món nằm trong đơn thì đặt thêm hay bỏ đặt làm ở đơn.
        !placed && toggle('cart', 'Đặt', status === 'ordered', (on) => setOrdered(l, on)),
        toggle('truck', 'Về', l.issued > 0, (on) => (on ? receive(l, total(l)) : unreceive(l))),
        l.issued > 0 && h('div', { class: 'received' },
          stepper(() => Number(l.issued) || 0, (n) => { l.issued = n; changed(); drawTop(); for (const fn of bars) fn(); }, `số lượng về của ${l.name}`),
          h('input', { type: 'date', class: 'in', value: l.actualDate, 'aria-label': `Ngày về của ${l.name}`, onchange: (e) => { l.actualDate = e.target.value; changed(); } }))])));
  };

  /** Dòng đầu của bộ: đã về đủ mấy bộ, và ghi giá cho cả bộ hay từng món. */
  let bars = [];
  const setBar = (l) => {
    const members = membersOf(lines, l);
    const state = h('span', { class: 'pill' });
    const drawState = () => { const n = fullSets(members); const all = total(members[0]); state.className = `pill${n >= all ? ' good' : ''}`; state.textContent = `Đủ ${n} / ${all} bộ`; };
    drawState();
    bars.push(drawState);
    return h('div', { class: 'kit-bar' }, icon('kit'), h('b', {}, setName(members[0])), state,
      priceMode(members[0].bundled, setName(members[0]), (on) => { setBundled(members, on); changed(); draw(); }));
  };
  function drawTop() {
    const n = (s) => lines.filter((l) => statusOf(l) === s).length;
    const buy = lines.length - n('stock');
    count.textContent = `${n('done')} / ${buy}`;
    sum.textContent = costText(requestStatus(lines, header));
    bar.firstChild.style.width = `${buy ? (n('done') / buy) * 100 : 0}%`;
    bar.setAttribute('aria-label', `Đã về ${n('done')} trên ${buy} món`);
    chips.replaceChildren(...STATUS.filter(([s]) => s === 'all' || n(s) || s === filter).map(([s, label]) => h('button', {
      type: 'button', class: `chip${filter === s ? ' on' : ''}`, 'aria-pressed': String(filter === s), onclick: () => { filter = s; draw(); },
    }, label, ' ', h('b', {}, s === 'all' ? lines.length : n(s)))));
  }
  function draw() {
    drawTop();
    bars = [];
    // Món trong bộ nằm cạnh động cơ của nó, dù hãng của cáp hay driver ghi khác.
    const groups = Map.groupBy(lines.filter((l) => (filter === 'all' || statusOf(l) === filter)), (l) => brandName(membersOf(lines, l)[0].brand));
    list.replaceChildren(...[...groups].sort(([a], [b]) => (a === '') - (b === '') || a.localeCompare(b, 'vi')).flatMap(([brand, items]) => [
      h('h2', { class: 'group' }, brand || 'Chưa ghi hãng', h('span', {}, items.length)),
      ...[...Map.groupBy(items, (l) => (l.set && filter === 'all' ? l.set : l)).values()].map((block) => (block[0].set && filter === 'all' ? h('section', { class: 'kit-block', 'aria-label': setName(block[0]) }, setBar(block[0]), block.map(card)) : card(block[0])))]));
    if (!groups.size) list.replaceChildren(h('div', { class: 'empty' }, icon('box'), h('p', {}, 'Không có món nào')));
  }

  root.replaceChildren(h('div', { class: 'page buyer' },
    h('div', { class: 'page-head' }, h('div', {}, backToProject(header), h('h1', {}, requestName(request.id, header.title)),
      h('p', { class: 'sum' }, h('span', {}, header.project || 'Chưa ghi dự án'), h('span', {}, icon('user'), header.requester || '?'), header.deliveryDate && h('span', {}, icon('calendar'), dmy(header.deliveryDate)), header.contract && h('span', {}, header.contract), sum)),
    h('div', { class: 'right done-count' }, icon('truck'), count)),
    !request.sentAt && h('p', { class: 'warn-text draft-note' }, icon('alert'), 'Phiếu chưa vào Cần mua. Bấm "Đưa vào Cần mua" ở trên thì mới đánh dấu đặt, về được.'),
    header.note && h('p', { class: 'muted hand-note' }, icon('note'), ` Note của phiếu: ${header.note}`),
    bar, chips, list));
  enterMovesDown(list);
  draw();
  catchUpStock(list, loadCatalog, draw);
  const unwatch = watch();
  return async (force) => {
    if (force) drop(); else await flush();
    unwatch();
  };
}
