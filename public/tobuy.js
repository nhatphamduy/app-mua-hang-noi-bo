import { h, icon, api, toast, copyText, thumb, buyLink, dmy, today, fold, drawInTurns, staying } from './util.js';
import { filterBuying, fromOf, groupItems, inStatus, isOverdue } from './group-items.js';
import { arriveDialog } from './arrive.js';
import { findVariant, loadCatalog } from './catalog.js';
import { nameOf } from './match.js';
import { catchUpStock, stockDialog, stockOf, stockTag } from './stock.js';
import { lateness, projectKey, SOON_DAYS, withoutOrdered } from './status.js';
import { can } from './session.js';
import { departmentFilter, inDepartment } from './departments.js';
import { orderDialog } from './orders.js';
import { followPill } from './follow-ui.js';
import { foldedNote, noteField } from './buy-note.js';
import { withTag } from './set-ui.js';

const UNAPPROVED = { none: 'chưa gửi duyệt', sent: 'chờ duyệt', returned: 'bị trả lại', changed: 'đã sửa sau khi duyệt' };

const STATUS = [['todo', 'Chưa mua'], ['ordered', 'Đã đặt, chờ về'], ['part', 'Về thiếu'], ['', 'Tất cả']];
export const latePill = (dues, day = today()) => {
  const { late, soon } = lateness(dues, day);
  if (late) return h('span', { class: 'pill bad', title: `${late} món đã quá ngày giao` }, icon('alert'), `${late} món trễ`);
  return soon ? h('span', { class: 'pill warn', title: `${soon} món đến hạn trong ${SOON_DAYS} ngày tới` }, icon('calendar'), `${soon} món sắp đến hạn`) : null;
};

const GROUPS = [['brand', 'Theo hãng'], ['supplier', 'Theo nhà cung cấp'], ['due', 'Theo ngày cần'], ['project', 'Theo dự án']];
const PILLS = 6;
// Vẽ dần từng đợt, để danh sách cả nghìn món vẫn gõ tìm, tích chọn nhanh.
const BATCH = 120;
const FIRST = 25;
// Mục đang xem, chữ đang tìm, các dòng đã tích và chỗ đang cuộn: mở một phiếu rồi quay lại thì còn nguyên.
const kept = { status: 'todo', late: false, department: '', query: '', top: 0, limit: BATCH, chosen: new Set() };
const savedGroup = () => { const by = localStorage.getItem('dnmh-gom'); return GROUPS.some(([x]) => x === by) ? by : 'brand'; };

/** Danh sách cần mua của mọi dự án đang làm, gom theo hãng, nhà cung cấp, ngày cần hoặc dự án. */
export async function toBuyView(root, { openFile }) {
  const here = staying();
  let lines = await api('GET', '/api/to-buy');
  if (!here()) return;
  let { status, late: onlyLate, department, query } = kept;
  if (!lines.some((l) => inDepartment(l.department, department))) department = '';
  let by = savedGroup();
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'buy-list' });
  const note = h('p');
  const isLate = (l) => isOverdue(l, today());
  // Các dòng đã tích để tạo đơn. Tích rồi đổi mục, tìm món khác vẫn giữ.
  const keyOf = (l) => `${l.requestId}|${l.uid}`;
  const { chosen } = kept;
  for (const key of chosen) if (!lines.some((l) => keyOf(l) === key)) chosen.delete(key);
  const open = (l) => ['todo', 'part'].includes(l.status);
  const picked = () => lines.filter((l) => open(l) && chosen.has(keyOf(l)));
  /** Bộ ghi một giá chung phải nằm trọn trong một đơn, nên tích một món là lấy cả bộ. */
  const whole = (list) => list.flatMap((l) => (l.bundled ? lines.filter((x) => x.requestId === l.requestId && x.set === l.set) : [l]));
  const pick = (list, on) => { for (const l of whole(list).filter(open)) if (on) chosen.add(keyOf(l)); else chosen.delete(keyOf(l)); draw(); };
  const makeOrder = h('button', { type: 'button', class: 'btn primary', hidden: !can.buy, onclick: async () => {
    try {
      const order = await orderDialog(picked());
      if (order) { for (const x of order.lines) chosen.delete(`${x.requestId}|${x.line}`); toast(`Đã tạo đơn ${order.number}`); location.hash = `#/order/${order.id}`; } else { lines = await api('GET', '/api/to-buy'); draw(); }
    } catch (e) { toast(e.message, { bad: true }); }
  } });
  const chip = (on, label, n, onclick) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick }, label, ' ', h('b', {}, n));

  const mark = (item, on) => async (e) => {
    e.currentTarget.disabled = true;
    const picked = item.lines.filter((l) => (l.status === 'todo') === on && l.status !== 'part');
    try {
      lines = await api('POST', '/api/to-buy/order', { on, lines: picked.map(({ requestId, index, name, code, spec }) => ({ requestId, index, name, code, spec })) });
      toast(on ? `Đã đánh dấu đặt "${item.name}" ở ${picked.length} dòng` : 'Đã bỏ dấu đặt', on ? { action: 'Hoàn tác', onAction: () => undo(picked) } : {});
    } catch (x) { toast(x.message, { bad: true }); lines = await api('GET', '/api/to-buy').catch(() => lines); }
    draw();
  };
  const undo = async (picked) => {
    try { lines = await api('POST', '/api/to-buy/order', { on: false, lines: picked }); draw(); } catch (x) { toast(x.message, { bad: true }); }
  };
  const reload = async () => { lines = await api('GET', '/api/to-buy'); draw(); };
  /** Món có ở quá nhiều phiếu thì chỉ hiện vài phiếu cần sớm nhất. */
  const short = (pills) => (pills.length <= PILLS + 1 ? pills : [...pills.slice(0, PILLS), h('button', { type: 'button', class: 'pill act', onclick: (e) => e.currentTarget.replaceWith(...pills.slice(PILLS)) }, `và ${pills.length - PILLS} phiếu nữa`)]);
  const saveNote = async (picked, v) => {
    try {
      await api('POST', '/api/to-buy/note', { lines: picked.map(({ requestId, uid }) => ({ requestId, uid })), note: v });
      const keys = new Set(picked.map(keyOf));
      for (const l of lines) if (keys.has(keyOf(l))) l.buyNote = v;
      toast('Đã lưu ghi chú');
    } catch (e) { toast(e.message, { bad: true }); }
  };
  const oneNote = (x) => new Set(x.lines.map((l) => l.buyNote || '')).size === 1;
  /** Chưa ai ghi gì thì chỉ là một nút đứng cạnh các nhãn, bấm mới hiện ô. */
  const emptyNote = (x) => {
    const own = [...new Map(x.lines.map((l) => [keyOf(l), l])).values()];
    return can.buy && oneNote(x) && !own[0].buyNote && foldedNote(x.name, () => own[0].buyNote, null, { onchange: (v) => saveNote(own, v) });
  };
  /** Người đề nghị ghi gì thì chỉ xem, người mua ghi ở ô bên dưới. Món gộp nhiều phiếu mà ghi chú khác nhau thì mỗi phiếu một ô, để không đè mất. */
  const notes = (x) => {
    const own = [...new Map(x.lines.map((l) => [keyOf(l), l])).values()];
    const said = own.map((l) => [l, withoutOrdered(l.note).join('. ')]).filter(([, text]) => text);
    const input = (picked, label) => (can.buy ? noteField(x.name, picked[0].buyNote, null, { label, onchange: (v) => saveNote(picked, v) })
      : picked[0].buyNote && h('p', { class: 'said' }, icon('note'), h('b', {}, `${label || 'Người mua'}:`), ` ${picked[0].buyNote}`));
    return [...said.map(([l, text]) => h('p', { class: 'said' }, icon('user'), h('b', {}, `${l.requester || `Phiếu #${l.requestId}`}:`), ` ${text}`)),
      ...(oneNote(x) ? [x.lines[0].buyNote && input(own)] : own.map((l) => input([l], `#${l.requestId} ${l.requester || ''}`.trim())))].filter(Boolean);
  };
  const row = (x) => {
    // Dòng nằm trong đơn thì đặt thêm hay bỏ đặt đều làm ở đơn, không bấm "Đặt" ở đây.
    const quick = !x.lines.some((l) => l.partly || l.orders.length);
    const waiting = quick && x.lines.some((l) => l.status === 'todo');
    const ordered = quick && !waiting && x.lines.some((l) => l.status === 'ordered');
    const coming = x.lines.filter((l) => l.status === 'ordered' || (l.status === 'part' && !l.partly));
    const { device, variant } = findVariant(x.lines.find((l) => l.variantId)?.variantId);
    const inStock = device && stockOf(nameOf(device, variant), variant);
    const free = x.lines.filter(open);
    const arrived = [...new Map(x.lines.map((l) => [keyOf(l), l.issued])).values()].reduce((n, v) => Math.round((n + v) * 1e6) / 1e6, 0);
    const on = free.length > 0 && free.every((l) => chosen.has(keyOf(l)));
    return h('article', { class: `buy-row${can.buy ? ' pickable' : ''}${on ? ' picked' : ''}` },
      can.buy && (free.length ? h('input', { type: 'checkbox', checked: on, 'aria-label': `Chọn ${x.name} để tạo đơn`, onchange: (e) => pick(free, e.target.checked) }) : h('span')), thumb(x.image, '', x.name),
      h('div', { class: 'info' },
        h('div', { class: 'nm' }, x.name),
        h('div', { class: 'ident' }, by !== 'brand' && x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code), x.code && h('button', { type: 'button', class: 'icon tiny', title: 'Chép mã', 'aria-label': `Chép mã ${x.code}`, onclick: () => copyText(x.code, 'Đã chép mã') }, icon('copy'))),
        x.spec && h('div', { class: 'sub', title: x.spec }, x.spec),
        h('div', { class: 'pills' }, stockTag(inStock, () => stockDialog(inStock)), short(x.lines.map((l) => h('a', { class: `pill${isLate(l) ? ' bad' : ''}`, href: `#/request/${l.requestId}`, title: ['Mở phiếu', isLate(l) && 'đã quá ngày giao', UNAPPROVED[l.approval?.state]].filter(Boolean).join(' · ') },
          `${fromOf(l)}: ${l.left}`, l.due && ` · cần ${dmy(l.due).slice(0, 5)}`, l.promised && ` · hẹn ${dmy(l.promised).slice(0, 5)}`, UNAPPROVED[l.approval?.state] && ` · ${UNAPPROVED[l.approval.state]}`))),
          x.set && x.lines.every((l) => l.setName === x.setName) && withTag(x, null, x.setName), x.bundled && can.price && h('span', { class: 'pill' }, x.lead ? 'Giá cả bộ' : 'Trong giá bộ'),
          followPill(x.lines.find((l) => l.was) || x),
          arrived > 0 && h('span', { class: 'pill' }, icon('truck'), `Đã về ${arrived}`),
          [...new Map(x.lines.flatMap((l) => l.orders).map((o) => [o.id, o])).values()].map((o) => h('a', { class: 'pill', href: `#/order/${o.id}`, title: 'Mở đơn đặt hàng' }, icon('sheet'), o.number)), emptyNote(x)),
        notes(x)),
      h('div', { class: 'need-qty' }, h('b', {}, x.left), h('small', {}, x.unit)),
      h('div', { class: 'buy-acts' }, /^https?:/.test(x.link || '') && buyLink(x.link),
        can.buy && (waiting || ordered) && h('button', { type: 'button', class: `state${ordered ? ' on' : ''}`, 'aria-pressed': String(ordered), onclick: mark(x, waiting) }, icon('cart'), 'Đặt'),
        can.buy && coming.length > 0 && h('button', { type: 'button', class: 'state', title: 'Ghi số đã về và ngày về', onclick: () => arriveDialog(`Hàng về: ${x.name}`, coming, reload) }, icon('truck'), 'Về')));
  };
  const asText = (g) => g.items.map((x) => [x.name, x.code, x.brand, x.spec.replace(/\s+/g, ' '), x.left, x.unit].join('\t')).join('\n');

  const titleOf = (g) => {
    if (by === 'due') return g.title ? `Cần ${dmy(g.title)}${g.title < today() ? ' (quá ngày)' : ''}` : 'Chưa ghi ngày cần';
    return g.title || { brand: 'Chưa ghi hãng', supplier: 'Chưa ghi nhà cung cấp', project: 'Chưa ghi dự án' }[by];
  };

  function draw() {
    const of = (s) => lines.filter((l) => inStatus(l, s) && inDepartment(l.department, department));
    const shown = filterBuying(lines, { status, department, late: onlyLate, query }, today());
    Object.assign(kept, { status, late: onlyLate, department, query });
    const groups = groupItems(shown, by);
    note.textContent = `${groups.reduce((n, g) => n + g.items.length, 0)} món từ ${new Set(shown.map((l) => projectKey(l.project))).size} dự án`;
    chips.replaceChildren(...STATUS.map(([s, label]) => chip(status === s, label, of(s).length, () => { status = s; kept.limit = BATCH; draw(); })),
      chip(onlyLate, 'Quá ngày giao', of(status).filter(isLate).length, () => { onlyLate = !onlyLate; draw(); }),
      ...[departmentFilter(lines.map((l) => l.department), department, (x) => { department = x; draw(); })].filter(Boolean));
    const n = picked().length;
    makeOrder.disabled = !n;
    makeOrder.title = n ? '' : 'Tích các món của một nhà cung cấp rồi tạo đơn';
    makeOrder.replaceChildren(icon('sheet'), n ? `Tạo đơn (${n} dòng)` : 'Tạo đơn');
    excel.href = `/api/to-buy/excel?by=${by}&status=${status}&department=${encodeURIComponent(department)}${onlyLate ? '&late' : ''}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ''}`;
    let room = kept.limit;
    const count = groups.reduce((n, g) => n + g.items.length, 0);
    const parts = groups.length ? groups.flatMap((g) => {
      if (room <= 0) return [];
      const items = g.items.slice(0, room);
      room -= items.length;
      return [
      () => h('h2', { class: `group${by === 'due' && g.title && g.title < today() ? ' late' : ''}` }, titleOf(g), h('span', {}, g.items.length),
        h('button', { type: 'button', class: 'icon', title: 'Chép danh sách nhóm này để dán vào Excel, email', 'aria-label': `Chép danh sách ${titleOf(g)}`, onclick: () => copyText(asText(g), `Đã chép ${g.items.length} món`) }, icon('copy')),
        can.buy && g.items.some((x) => x.lines.some(open)) && h('button', { type: 'button', class: 'link', onclick: () => { const all = g.items.flatMap((x) => x.lines.filter(open)); pick(all, !all.every((l) => chosen.has(keyOf(l)))); } }, 'Chọn cả nhóm')),
      ...items.map((x) => () => row(x))];
    }).concat(count > kept.limit ? () => h('button', { type: 'button', class: 'btn more', onclick: () => { kept.limit += BATCH * 2; draw(); } }, `Hiện thêm (còn ${count - kept.limit} món)`) : []) : [() => h('div', { class: 'empty' }, icon('box'), h('p', {}, lines.length ? 'Không có món nào' : 'Chưa có món nào. Nhận được file phiếu của người đề nghị thì bấm "Mở phiếu Excel" ở trên.'))];
    // Đang xem ở giữa danh sách thì vẽ đủ ngay, để trang không ngắn lại làm nhảy chỗ đang cuộn.
    drawInTurns(list, parts, kept.top > 0 || root.scrollTop > 0 ? parts.length : FIRST);
  }
  const excel = h('a', { class: 'btn excel', download: '', title: 'Xuất đúng danh sách đang hiện' }, icon('file'), 'Xuất Excel');
  root.replaceChildren(h('div', { class: 'page buyer' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Cần mua'), note),
      h('div', { class: 'right' },
        h('div', { class: 'search', style: 'width:240px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm', 'aria-label': 'Tìm món cần mua', value: query, oninput: (e) => { query = e.target.value; kept.limit = BATCH; draw(); } })),
        h('select', { class: 'in', style: 'width:auto', 'aria-label': 'Gom theo', onchange: (e) => { by = e.target.value; localStorage.setItem('dnmh-gom', by); draw(); } }, GROUPS.map(([value, label]) => h('option', { value, selected: value === by }, label))),
        can.buy && h('button', { type: 'button', class: 'btn', title: 'Mở một hoặc nhiều file phiếu người đề nghị gửi', onclick: openFile }, icon('upload'), 'Mở phiếu Excel'),
        excel, makeOrder)),
    chips, list));
  draw();
  root.scrollTop = kept.top;
  // Bấm sang phiếu hay đơn thì nhớ chỗ đang cuộn.
  list.addEventListener('click', (e) => { kept.top = e.target.closest?.('a[href^="#"]') ? root.scrollTop : 0; });
  catchUpStock(list, loadCatalog, draw);
}
