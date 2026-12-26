import { h, icon, api, toast, thumb, money, dmy, openDialog, buyLink, staying } from './util.js';
import { me, can, askForm } from './session.js';
import { costOf, dueOf, requestName, requestStatus, total } from './status.js';
import { costText } from './price.js';
import { inSetPrice } from './sets.js';
import { withTag } from './set-ui.js';
import { latePill } from './tobuy.js';

const STATE = {
  none: ['', 'Chưa gửi duyệt'], sent: ['warn', 'Chờ duyệt'], approved: ['good', 'Đã duyệt'], returned: ['bad', 'Bị trả lại'], changed: ['warn', 'Đã sửa sau khi duyệt'],
};
const ACTION = { sent: 'gửi duyệt', approved: 'duyệt', returned: 'trả lại' };
const when = (iso) => { const d = new Date(iso); return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ${d.toLocaleDateString('vi-VN')}`; };

/** Nhãn trạng thái duyệt. Chưa bật đăng nhập thì không có. */
export function approvalPill(approval, onclick) {
  if (!approval) return null;
  const [cls, label] = STATE[approval.state];
  const title = approval.by ? `${approval.by} ${ACTION[approval.state === 'changed' ? 'approved' : approval.state]} lúc ${when(approval.at)}${approval.note ? `: ${approval.note}` : ''}` : label;
  return h(onclick ? 'button' : 'span', { class: `pill ${cls}`, title, ...(onclick && { type: 'button', onclick }) }, approval.state === 'approved' ? `${label} · ${approval.by}` : label);
}

async function logDialog(id) {
  try {
    const log = await api('GET', `/api/requests/${id}/approval`);
    openDialog(`Lịch sử duyệt phiếu #${id}`, 'small', log.length ? h('div', { class: 'set-list' }, log.map((x) => h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, `${x.by} ${ACTION[x.action]}`), x.note && h('small', {}, x.note)), h('small', {}, when(x.at))))) : h('p', { class: 'muted' }, 'Chưa gửi duyệt lần nào'));
  } catch (e) { toast(e.message, { bad: true }); }
}

/** Nhãn và nút gửi duyệt ở đầu phiếu đang mở. */
export function approvalBox(request) {
  const box = h('span', { class: 'approval' });
  if (!me.enabled) return box;
  const draw = () => box.replaceChildren(...[
    approvalPill(request.approval, () => logDialog(request.id)),
    can.edit && !['sent', 'approved'].includes(request.approval.state) && h('button', { type: 'button', class: 'btn', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        await request.saver.flush();
        request.approval = await api('POST', `/api/requests/${request.id}/approval`, { action: 'sent', version: request.saver.version() });
        toast('Đã gửi duyệt');
      } catch (x) { toast(x.message, { bad: true }); }
      draw();
    } }, icon('check'), 'Gửi duyệt'),
    can.approve && h('a', { class: 'btn', href: `#/review/${request.id}` }, 'Xem để duyệt')].filter(Boolean));
  // Lưu xong thì trạng thái có thể đổi, ví dụ sửa số lượng của phiếu đã duyệt.
  request.saver.onApproval = (approval) => { if (approval && approval.state !== request.approval.state) { request.approval = approval; draw(); } };
  draw();
  return box;
}

/** Danh sách phiếu chờ người duyệt. */
export async function approveView(root) {
  const here = staying();
  const all = (await api('GET', '/api/requests')).filter((r) => r.approval);
  if (!here()) return;
  let show = 'wait';
  const of = { wait: (r) => ['sent', 'changed'].includes(r.approval.state), done: (r) => ['approved', 'returned'].includes(r.approval.state) };
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'req-list' });
  const draw = () => {
    chips.replaceChildren(...[['wait', 'Chờ duyệt'], ['done', 'Đã xử lý']].map(([k, label]) => h('button', { type: 'button', class: `chip${show === k ? ' on' : ''}`, 'aria-pressed': String(show === k), onclick: () => { show = k; draw(); } }, label, ' ', h('b', {}, all.filter(of[k]).length))));
    const shown = all.filter(of[show]);
    list.replaceChildren(...(shown.length ? shown.map((r) => h('article', { class: 'req-row' }, h('a', { class: 'req-main', href: `#/review/${r.id}` },
      thumb(r.images[0], '', r.items[0] || 'phiếu'),
      h('div', { class: 'info' }, h('div', { class: 'nm' }, `${requestName(r.id, r.header.title)} · ${r.header.project || 'Chưa ghi dự án'}`), h('div', { class: 'sub' }, r.items.slice(0, 4).join(', ')),
        h('small', {}, [r.header.requester, `${r.lineCount} món`, costText(r)].filter(Boolean).join(' · '))),
      h('div', { class: 'req-state' }, approvalPill(r.approval), latePill(r.dues))))) : [h('div', { class: 'empty' }, icon('check'), h('p', {}, show === 'wait' ? 'Không có phiếu nào chờ duyệt' : 'Chưa có phiếu nào'))]));
  };
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('h1', {}, 'Duyệt phiếu')), chips, list));
  draw();
}

/** Xem một phiếu, không sửa được. Người có quyền duyệt thì duyệt hoặc trả lại tại đây. */
export async function reviewView(root, topActions, id) {
  const here = staying();
  const request = await api('GET', `/api/requests/${id}`);
  if (!here()) return;
  const { header } = request;
  const lines = request.lines.filter((l) => l.name);
  const send = async (action, note) => { request.approval = await api('POST', `/api/requests/${id}/approval`, { action, note, version: request.version }); drawTop(); };
  const drawTop = () => topActions.replaceChildren(...[
    approvalPill(request.approval, () => logDialog(id)),
    can.edit && h('a', { class: 'btn', href: `#/request/${id}` }, icon('edit'), 'Mở để sửa'),
    can.approve && h('button', { type: 'button', class: 'btn', onclick: () => askForm('Trả lại phiếu', 'Trả lại', [['note', 'Lý do', { required: true, maxlength: 500 }]], async (x) => { await send('returned', x.note); toast('Đã trả lại phiếu'); }) }, 'Trả lại'),
    can.approve && request.approval?.state !== 'approved' && h('button', { type: 'button', class: 'btn primary', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await send('approved'); toast('Đã duyệt'); } catch (x) { toast(x.message, { bad: true }); drawTop(); }
    } }, icon('check'), 'Duyệt')].filter(Boolean));
  drawTop();
  const priced = lines.some((l) => l.price > 0);
  const summary = costText(requestStatus(lines, header));
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, `${requestName(id, header.title)} · ${header.project || 'Chưa ghi dự án'}`),
      h('p', {}, [header.requester && `Người đề xuất: ${header.requester}`, header.department, header.deliveryDate && `giao ${dmy(header.deliveryDate)}`, header.type, `${lines.length} món`, summary].filter(Boolean).join(' · ')))),
    h('div', { class: 'g-table review' }, h('table', {},
      h('thead', {}, h('tr', {}, ['', '', 'Thiết bị', 'Số lượng', 'Ngày giao', ...(priced ? ['Đơn giá', 'Thành tiền'] : []), 'Ghi chú', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, lines.map((l, i) => h('tr', {}, h('td', {}, i + 1), h('td', {}, thumb(l.image, '', l.name)),
        h('td', {}, h('div', { class: 'nm' }, l.name), h('div', { class: 'ident' }, l.brand && h('b', {}, l.brand), l.code && h('span', { class: 'code' }, l.code)), l.spec && h('small', {}, l.spec), withTag(l, lines)),
        h('td', { class: 'val' }, `${total(l)} ${l.unit}`), h('td', { class: 'val' }, dmy(dueOf(l, header))),
        priced && h('td', { class: 'val' }, l.price > 0 ? money(l.price) : inSetPrice(l) ? h('small', {}, 'trong giá bộ') : '–', l.lead && l.bundled && h('small', {}, ' cả bộ')), priced && h('td', { class: 'val' }, costOf(l) > 0 ? money(costOf(l)) : '–'),
        h('td', { class: 'spec' }, [l.reason, l.note, l.supplier].filter(Boolean).join(' · ')), h('td', {}, /^https?:/.test(l.link || '') && buyLink(l.link)))))))));
}
