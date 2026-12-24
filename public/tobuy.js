import { h, icon, api, toast, thumb, buyLink, dmy, today, fold } from './util.js';
import { groupItems } from './group-items.js';
import { lateness, projectKey, SOON_DAYS } from './status.js';
import { copyText } from './buyer.js';
import { can } from './session.js';
import { departmentFilter, inDepartment } from './departments.js';
import { orderDialog } from './orders.js';

const UNAPPROVED = { none: 'chưa gửi duyệt', sent: 'chờ duyệt', returned: 'bị trả lại', changed: 'đã sửa sau khi duyệt' };

const STATUS = [['todo', 'Chưa mua'], ['ordered', 'Đã đặt, chờ về'], ['part', 'Về thiếu'], ['', 'Tất cả']];
export const latePill = (dues, day = today()) => {
  const { late, soon } = lateness(dues, day);
  if (late) return h('span', { class: 'pill bad', title: `${late} món đã quá ngày giao` }, icon('alert'), `${late} món trễ`);
  return soon ? h('span', { class: 'pill warn', title: `${soon} món đến hạn trong ${SOON_DAYS} ngày tới` }, icon('calendar'), `${soon} món sắp đến hạn`) : null;
};

/** Danh sách cần mua của mọi dự án đang làm, gom theo hãng hoặc nhà cung cấp. */
export async function toBuyView(root) {
  let lines = await api('GET', '/api/to-buy');
  let status = 'todo';
  let by = 'brand';
  let onlyLate = false;
  let department = '';
  let query = '';
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'buy-list' });
  const note = h('p');
  const isLate = (l) => [l.due, l.promised].some((d) => Boolean(d) && d < today());
  // Các dòng đã tích để tạo đơn. Tích rồi đổi mục, tìm món khác vẫn giữ.
  const chosen = new Set();
  const keyOf = (l) => `${l.requestId}|${l.uid}`;
  const open = (l) => ['todo', 'part'].includes(l.status);
  const picked = () => lines.filter((l) => open(l) && chosen.has(keyOf(l)));
  const pick = (list, on) => { for (const l of list.filter(open)) if (on) chosen.add(keyOf(l)); else chosen.delete(keyOf(l)); draw(); };
  const makeOrder = h('button', { type: 'button', class: 'btn primary', hidden: !can.buy, onclick: async () => {
    try {
      const order = await orderDialog(picked());
      if (order) { toast(`Đã tạo đơn ${order.number}`); location.hash = `#/order/${order.id}`; } else { lines = await api('GET', '/api/to-buy'); draw(); }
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
  const row = (x) => {
    // Dòng nằm trong đơn thì đặt thêm hay bỏ đặt đều làm ở đơn, không bấm "Đặt" ở đây.
    const quick = !x.lines.some((l) => l.partly || l.orders.length);
    const waiting = quick && x.lines.some((l) => l.status === 'todo');
    const ordered = quick && !waiting && x.lines.some((l) => l.status === 'ordered');
    const free = x.lines.filter(open);
    const on = free.length > 0 && free.every((l) => chosen.has(keyOf(l)));
    return h('article', { class: `buy-row${can.buy ? ' pickable' : ''}${on ? ' picked' : ''}` },
      can.buy && (free.length ? h('input', { type: 'checkbox', checked: on, 'aria-label': `Chọn ${x.name} để tạo đơn`, onchange: (e) => pick(free, e.target.checked) }) : h('span')), thumb(x.image, '', x.name),
      h('div', { class: 'info' },
        h('div', { class: 'nm' }, x.name),
        h('div', { class: 'ident' }, by !== 'brand' && x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code), x.code && h('button', { type: 'button', class: 'icon tiny', title: 'Chép mã', 'aria-label': `Chép mã ${x.code}`, onclick: () => copyText(x.code, 'Đã chép mã') }, icon('copy'))),
        x.spec && h('div', { class: 'sub', title: x.spec }, x.spec),
        h('div', { class: 'pills' }, x.lines.map((l) => h('a', { class: `pill${isLate(l) ? ' bad' : ''}`, href: `#/request/${l.requestId}`, title: [l.project, l.requester, isLate(l) && 'đã quá ngày giao', UNAPPROVED[l.approval?.state]].filter(Boolean).join(' · ') },
          `#${l.requestId} ${l.project || 'Chưa ghi dự án'}: ${l.left}`, l.due && ` · cần ${dmy(l.due).slice(0, 5)}`, l.promised && ` · hẹn ${dmy(l.promised).slice(0, 5)}`, UNAPPROVED[l.approval?.state] && ` · ${UNAPPROVED[l.approval.state]}`)),
          [...new Map(x.lines.flatMap((l) => l.orders).map((o) => [o.id, o])).values()].map((o) => h('a', { class: 'pill', href: `#/order/${o.id}`, title: 'Mở đơn đặt hàng' }, icon('sheet'), o.number)))),
      h('div', { class: 'need-qty' }, h('b', {}, x.left), h('small', {}, x.unit)),
      h('div', { class: 'buy-acts' }, /^https?:/.test(x.link || '') && buyLink(x.link),
        can.buy && (waiting || ordered) && h('button', { type: 'button', class: `state${ordered ? ' on' : ''}`, 'aria-pressed': String(ordered), onclick: mark(x, waiting) }, icon('cart'), 'Đặt')));
  };
  const asText = (g) => g.items.map((x) => [x.name, x.code, x.brand, x.spec.replace(/\s+/g, ' '), x.left, x.unit].join('\t')).join('\n');

  const titleOf = (g) => {
    if (by === 'due') return g.title ? `Cần ${dmy(g.title)}${g.title < today() ? ' (quá ngày)' : ''}` : 'Chưa ghi ngày cần';
    return g.title || { brand: 'Chưa ghi hãng', supplier: 'Chưa ghi nhà cung cấp', project: 'Chưa ghi dự án' }[by];
  };

  function draw() {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const of = (s) => lines.filter((l) => (!s || l.status === s) && inDepartment(l.department, department));
    const shown = of(status).filter((l) => (!onlyLate || isLate(l)) && words.every((w) => fold([l.name, l.code, l.brand, l.spec, l.project, l.supplier, `#${l.requestId}`].join(' ')).includes(w)));
    const groups = groupItems(shown, by);
    note.textContent = `${groups.reduce((n, g) => n + g.items.length, 0)} món từ ${new Set(shown.map((l) => projectKey(l.project))).size} dự án`;
    chips.replaceChildren(...STATUS.map(([s, label]) => chip(status === s, label, of(s).length, () => { status = s; draw(); })),
      chip(onlyLate, 'Quá ngày giao', of(status).filter(isLate).length, () => { onlyLate = !onlyLate; draw(); }),
      ...[departmentFilter(lines.map((l) => l.department), department, (x) => { department = x; draw(); })].filter(Boolean));
    const n = picked().length;
    makeOrder.disabled = !n;
    makeOrder.title = n ? '' : 'Tích các món của một nhà cung cấp rồi tạo đơn';
    makeOrder.replaceChildren(icon('sheet'), n ? `Tạo đơn (${n} dòng)` : 'Tạo đơn');
    excel.href = `/api/to-buy/excel?by=${by}&status=${status}&department=${encodeURIComponent(department)}`;
    list.replaceChildren(...(groups.length ? groups.flatMap((g) => [
      h('h2', { class: `group${by === 'due' && g.title && g.title < today() ? ' late' : ''}` }, titleOf(g), h('span', {}, g.items.length),
        h('button', { type: 'button', class: 'icon', title: 'Chép danh sách nhóm này để dán vào Excel, email', 'aria-label': `Chép danh sách ${titleOf(g)}`, onclick: () => copyText(asText(g), `Đã chép ${g.items.length} món`) }, icon('copy')),
        can.buy && g.items.some((x) => x.lines.some(open)) && h('button', { type: 'button', class: 'link', onclick: () => { const all = g.items.flatMap((x) => x.lines.filter(open)); pick(all, !all.every((l) => chosen.has(keyOf(l)))); } }, 'Chọn cả nhóm')),
      ...g.items.map(row)]) : [h('div', { class: 'empty' }, icon('box'), h('p', {}, lines.length ? 'Không có món nào' : 'Chưa có món nào. Phiếu đã gửi mua hàng thì các món mới vào đây.'))]));
  }
  const excel = h('a', { class: 'btn excel', download: '', title: 'Xuất danh sách theo trạng thái đang chọn' }, icon('file'), 'Xuất Excel');
  root.replaceChildren(h('div', { class: 'page buyer' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Cần mua'), note),
      h('div', { class: 'right' },
        h('div', { class: 'search', style: 'width:240px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm', 'aria-label': 'Tìm món cần mua', oninput: (e) => { query = e.target.value; draw(); } })),
        h('select', { class: 'in', style: 'width:auto', 'aria-label': 'Gom theo', onchange: (e) => { by = e.target.value; draw(); } }, h('option', { value: 'brand' }, 'Theo hãng'), h('option', { value: 'supplier' }, 'Theo nhà cung cấp'), h('option', { value: 'due' }, 'Theo ngày cần'), h('option', { value: 'project' }, 'Theo dự án')),
        excel, makeOrder)),
    chips, list));
  draw();
}
