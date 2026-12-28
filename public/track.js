// "Theo dõi": người đề nghị xem từng món đang mua tới đâu và tự tích khi hàng tới tay. Trang này không sửa phiếu.
import { h, icon, api, toast, dmy, today, thumb, stepper, downloadExcel, staying } from './util.js';
import { byFile, can } from './session.js';
import { openOwnFile, pickExcel } from './open-file.js';
import { opensProduct } from './product.js';
import { isLateLine, orderPills } from './orders.js';
import { backToProject } from './projects.js';
import { followBar, followPill } from './follow-ui.js';
import { withTag } from './set-ui.js';
import { batchText, dueOf, isPending, isUnreceived, receiptGap, receivedOf, requestName, requestStatus, statusOf, total, LINE_STATUS } from './status.js';

const SAVE_MS = 500;
const day = (iso) => dmy(iso).slice(0, 5);

export async function trackView(root, topActions, id, { refresh }) {
  const here = staying();
  const request = await api('GET', `/api/requests/${id}`);
  if (!here()) return null;
  const { header } = request;
  const lines = request.lines.filter((l) => l.name);
  const got = (l) => receivedOf(l, request.receipts);
  // Chỉ người đề nghị ghi nhận hàng. Chưa bật đăng nhập thì ai cũng ghi được.
  const mayTick = can.request && Boolean(request.sentAt);
  const problem = h('span', { class: 'saved', role: 'status' });
  const redraw = new Map();
  let filter = 'all';

  // Số đang gõ được gộp lại rồi lưu một lần; lưu lỗi thì giữ lại để thử tiếp, không mất số vừa ghi.
  const waiting = new Map();
  let timer = null;
  let saving = Promise.resolve();
  const flush = () => {
    clearTimeout(timer);
    saving = saving.catch(() => {}).then(async () => {
      if (!waiting.size) return;
      const sent = new Map(waiting);
      try {
        const receipts = await api('POST', `/api/requests/${id}/receive`, { lines: [...sent].map(([uid, qty]) => ({ uid, qty })) });
        for (const [uid, qty] of sent) if (waiting.get(uid) === qty) waiting.delete(uid);
        // Số vừa gõ thêm trong lúc chờ thì giữ nguyên trên màn hình.
        for (const uid of waiting.keys()) if (request.receipts[uid]) receipts[uid] = request.receipts[uid]; else delete receipts[uid];
        request.receipts = receipts;
        problem.textContent = 'Đã lưu';
        problem.classList.remove('bad');
        for (const fn of redraw.values()) fn();
      } catch (e) {
        problem.textContent = 'Chưa lưu được';
        problem.classList.add('bad');
        throw e;
      }
    });
    return saving;
  };
  const save = () => flush().catch((e) => toast(e.message, { bad: true, action: 'Thử lại', onAction: save }));
  const setGot = (l, qty) => {
    if (qty > 0) request.receipts[l.uid] = { ...request.receipts[l.uid], qty, day: request.receipts[l.uid]?.day || today() };
    else delete request.receipts[l.uid];
    waiting.set(l.uid, qty);
    problem.textContent = 'Đang lưu…';
  };
  /** Tích một cái là nhận đủ. Người mua đã ghi về một phần thì lấy đúng số đó. */
  const fullOf = (l) => (l.issued > 0 && l.issued < total(l) ? l.issued : total(l) || 1);

  const row = (l) => {
    const status = statusOf(l);
    const due = dueOf(l, header);
    const placed = request.orders[l.uid];
    const late = isPending(l) && Boolean(due) && isLateLine(l, header);
    const gap = h('p', { class: 'gap' });
    const by = h('small');
    const count = h('b');
    const tick = h('input', { type: 'checkbox', disabled: !mayTick, 'aria-label': `Đã nhận ${l.name}`, onchange: () => { setGot(l, tick.checked ? fullOf(l) : 0); drawTop(); drawRow(); save(); } });
    // Xóa trống ô số không phải là bỏ nhận: muốn bỏ thì bỏ dấu tích.
    const amount = h('div', { class: 'received', onchange: (e) => { if (!(Number(e.target.value) > 0)) e.target.value = got(l); } });
    const node = h('article', { class: 'buy-row track-row' },
      thumb(l.image, '', l.name),
      h('div', { class: 'info opens', onclick: opensProduct(() => l) },
        h('div', { class: 'nm' }, l.name),
        h('div', { class: 'ident' }, l.brand && h('b', {}, l.brand), l.code && h('span', { class: 'code' }, l.code)),
        l.spec && h('div', { class: 'sub', title: l.spec }, l.spec),
        h('div', { class: 'pills' }, [
          h('span', { class: `pill line-${status}` }, LINE_STATUS[status], l.issued > 0 && status === 'part' && ` ${l.issued} / ${total(l)}`, l.issued > 0 && l.actualDate && ` · ${day(l.actualDate)}`),
          batchText(l) && h('span', { class: 'pill' }, icon('truck'), batchText(l)),
          isPending(l) && due && h('span', { class: `pill${late ? ' bad' : ''}`, title: late ? 'Đã quá ngày cần' : 'Ngày cần hàng' }, icon('calendar'), `Cần ${day(due)}`),
          withTag(l, lines), followPill(l), ...orderPills(l, header, placed)].filter(Boolean)),
        l.buyNote && h('p', { class: 'said' }, icon('note'), h('b', {}, 'Người mua ghi:'), ` ${l.buyNote}`),
        gap),
      h('div', { class: 'need-qty' }, h('b', {}, total(l)), h('small', {}, l.unit)),
      h('div', { class: 'buy-acts' }, h('label', { class: 'tick' }, tick, 'Đã nhận', count), amount, by));
    // Chỉ vẽ lại phần số liệu, để ô đang gõ không bị mất con trỏ.
    const drawRow = () => {
      const n = got(l);
      const { day: at, by: who } = request.receipts[l.uid] || {};
      tick.checked = n > 0;
      node.classList.toggle('done', n > 0 && n >= total(l));
      count.textContent = n > 0 ? `${n} / ${total(l)}` : '';
      by.textContent = n > 0 ? [at && `Nhận ${dmy(at)}`, who].filter(Boolean).join(' · ') : '';
      gap.replaceChildren(...(receiptGap(l, n) ? [icon('alert'), receiptGap(l, n)] : []));
      if (!mayTick || !(n > 0)) amount.replaceChildren();
      else if (!amount.firstChild) amount.replaceChildren(stepper(() => got(l), (x) => { if (!(x > 0)) return; setGot(l, x); count.textContent = `${x} / ${total(l)}`; drawTop(); clearTimeout(timer); timer = setTimeout(save, SAVE_MS); }, `số lượng nhận của ${l.name}`));
    };
    redraw.set(l.uid, drawRow);
    drawRow();
    return node;
  };

  const FILTERS = [['all', 'Tất cả', () => true], ['arrived', 'Về nhưng chưa nhận', (l) => isUnreceived(l, got(l))], ['wait', 'Chưa về', (l) => isPending(l)], ['got', 'Đã nhận', (l) => got(l) > 0]];
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'buy-list' });
  const bars = h('div', { class: 'track-sum' });
  const all = h('button', { type: 'button', class: 'btn primary', onclick: () => {
    for (const l of lines) if (isUnreceived(l, got(l))) setGot(l, Number(l.issued));
    draw();
    save();
  } });
  const bar = (label, n, need) => h('div', {}, h('span', {}, label, ' ', h('b', {}, `${n} / ${need}`), ' món'), h('div', { class: 'progress', role: 'img', 'aria-label': `${label} ${n} trên ${need} món` }, h('i', { style: `width:${need ? (n / need) * 100 : 0}%` })));
  function drawTop() {
    const s = requestStatus(lines, header, request.receipts);
    bars.replaceChildren(bar('Hàng đã về', s.done, s.need), bar('Bạn đã nhận', s.received, s.need));
    all.hidden = !mayTick || !s.unreceived;
    all.replaceChildren(icon('check'), `Nhận hết ${s.unreceived} món đã về`);
    chips.replaceChildren(...FILTERS.map(([key, label, test]) => h('button', { type: 'button', class: `chip${filter === key ? ' on' : ''}`, 'aria-pressed': String(filter === key), onclick: () => { filter = key; draw(); } }, label, ' ', h('b', {}, lines.filter(test).length))));
  }
  function draw() {
    drawTop();
    redraw.clear();
    const shown = lines.filter(FILTERS.find(([key]) => key === filter)[2]);
    list.replaceChildren(...(shown.length ? shown.map(row) : [h('div', { class: 'empty' }, icon('box'), h('p', {}, 'Không có món nào'))]));
  }

  // Máy khác thì tiến độ về theo file người mua gửi lại: mở ngay tại đây, không phải đi tìm nút nhập file.
  const update = async () => {
    try {
      const [file] = await pickExcel();
      if (!file) return;
      await flush();
      const opened = await openOwnFile(file, await api('GET', '/api/requests'));
      if (!opened) throw new Error('Đây không phải file phiếu xuất từ app.');
      if (opened === id) await refresh(); else location.hash = `#/track/${opened}`;
    } catch (e) { toast(e.message, { bad: true }); }
  };
  topActions.replaceChildren(problem,
    ...(can.edit && request.sentAt && byFile() ? [h('button', { type: 'button', class: 'btn', title: 'Mở file Excel người mua gửi lại để biết hàng tới đâu', onclick: update }, icon('upload'), 'Cập nhật từ Excel')] : []),
    ...(can.edit ? [h('a', { class: 'btn', href: `#/request/${id}` }, icon('edit'), 'Sửa')] : []),
    h('button', { type: 'button', class: 'btn excel', onclick: () => downloadExcel(id) }, icon('file'), 'Xuất Excel'));
  root.replaceChildren(h('div', { class: 'page buyer' },
    h('div', { class: 'page-head' }, h('div', {}, backToProject(header), h('h1', {}, requestName(id, header.title)),
      h('p', { class: 'sum' }, h('span', {}, header.project || 'Chưa ghi dự án'), h('span', {}, icon('user'), header.requester || '?'), header.deliveryDate && h('span', {}, icon('calendar'), `Cần ${dmy(header.deliveryDate)}`))),
    h('div', { class: 'right' }, all)),
    !request.sentAt && h('p', { class: 'warn-text draft-note' }, icon('alert'), 'Phiếu đang soạn, chưa gửi mua hàng. Bấm Sửa để xem lại và gửi.'),
    can.edit && Boolean(request.sentAt) && byFile() && h('p', { class: 'muted hand-note' }, 'Người mua dùng máy khác: gửi họ file "Xuất Excel". Khi họ gửi file về, bấm "Cập nhật từ Excel" để biết hàng tới đâu.'),
    Boolean(request.sentAt) && followBar(lines, { byFile: byFile(), excel: () => downloadExcel(id) }),
    bars, chips, list));
  draw();
  return async (force) => { clearTimeout(timer); if (force) waiting.clear(); else await flush(); };
}
