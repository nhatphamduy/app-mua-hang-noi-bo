// Thẻ Phiếu mua ở trang của một dự án. Thủ kho không thấy thẻ này.
import { h, icon, textBtn, moreMenu, api, toast, dmy, today, confirmBox, download, fileLink, openDialog } from './util.js';
import { projectTotal } from './project-total.js';
import { projectItems } from './group-items.js';
import { latePill } from './tobuy.js';
import { costText } from './price.js';
import { byFile, can } from './session.js';
import { departmentFilter, inDepartment } from './departments.js';
import { approvalPill } from './approve.js';
import { chip, empty, guard, has, searchBox } from './kho-parts.js';
import { projectKey, requestName, shownStatus, withoutOrdered, REQUEST_STATUS } from './status.js';

const nameOf = (r) => (r.header.title ? `"${r.header.title}" (#${r.id})` : `phiếu #${r.id}`);
export const textOf = (r) => [`#${r.id}`, ...Object.values(r.header), ...r.items].join(' ');
export const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
export const costOfAll = (list) => costText({ cost: sum(list, 'cost'), unpriced: sum(list, 'unpriced') });
export const progress = (done, need) => h('div', { class: 'progress', role: 'img', 'aria-label': `Đã về ${done} trên ${need} món` }, h('i', { style: `width:${need ? (done / need) * 100 : 0}%` }));

/** Hỏi một cái tên, mặc định là tên dự án. submit báo lỗi thì hộp thoại vẫn mở. note: câu giải thích dưới ô nhập. */
export function askName(title, action, value, submit, props = {}, note = '') {
  const input = h('input', { class: 'in', value, required: true, maxlength: 300, 'aria-label': 'Tên dự án', placeholder: 'Tên dự án', oninput: () => { err.textContent = ''; }, ...props });
  const err = h('span', { class: 'err', role: 'alert' });
  const dlg = openDialog(title, 'small', h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (input.required && !input.value.trim()) return;
      try { await submit(input.value.trim()); dlg.close(); } catch (x) { err.textContent = x.message; }
    },
  }, input, note && h('p', { class: 'muted ask-note' }, note), h('div', { class: 'ask-foot' }, err, h('button', { class: 'btn primary' }, action))));
  input.focus();
  input.select();
}

/** ctx: { project, projects, full, role, add, reload }; full: mọi phiếu của dự án kèm các món, cho thẻ Tổng hợp. */
export function papersTab(ctx) {
  const { role, add } = ctx;
  let by = 'all';
  const opened = new Set();
  let status = 'all';
  let department = '';
  let query = '';
  const box = h('div', { class: 'req-list' });
  const chips = h('div', { class: 'chips' });

  const copy = guard(async (r) => {
    const full = await api('GET', `/api/requests/${r.id}`);
    // Bản sao là một lần mua mới, nên bỏ ngày giao và mọi dấu đã đặt, đã về.
    const lines = full.lines.map((l) => ({ ...l, deliveryDate: '', actualDate: '', issued: 0, price: 0, buyNote: '', note: withoutOrdered(l.note).join('. ') }));
    const made = await api('POST', '/api/requests', { header: { ...full.header, title: full.header.title && `${full.header.title} (bản sao)`, date: today(), number: '', deliveryDate: '' }, lines });
    location.hash = `#/request/${made.id}`;
    toast('Đã tạo bản sao, hãy chọn lại ngày giao');
  });
  const move = (r) => askName(`Chuyển ${nameOf(r)}`, 'Chuyển', '', async (to) => {
    const full = await api('GET', `/api/requests/${r.id}`);
    const same = ctx.projects.find((p) => projectKey(p.name) === projectKey(to));
    await api('PUT', `/api/requests/${r.id}`, { ...full, header: { ...full.header, project: same?.name || to } });
    await ctx.reload();
    toast(`Đã chuyển sang ${same?.name || to}`);
  }, { list: 'dl-project' });
  const renameRequest = (r) => askName(`Đổi tên phiếu #${r.id}`, 'Lưu', r.header.title || '', async (title) => {
    const full = await api('GET', `/api/requests/${r.id}`);
    await api('PUT', `/api/requests/${r.id}`, { ...full, header: { ...full.header, title } });
    await ctx.reload();
    toast(title ? 'Đã đổi tên phiếu' : 'Đã bỏ tên phiếu');
  }, { required: false, maxlength: 200, 'aria-label': 'Tên phiếu', placeholder: `Phiếu #${r.id}` });
  const remove = guard(async (r) => {
    if (!await confirmBox('Xóa phiếu này?', `${requestName(r.id, r.header.title)}, ${r.lineCount} món. Phiếu vào thùng rác trong mục Cài đặt.`, 'Xóa')) return;
    await api('DELETE', `/api/requests/${r.id}`);
    await ctx.reload();
    toast(`Đã xóa ${nameOf(r)}`, { action: 'Hoàn tác', onAction: guard(async () => { await api('POST', `/api/trash/${r.id}/restore`, {}); await ctx.reload(); }) });
  });
  // Người đề nghị bấm vào thẻ: phiếu đang soạn thì mở để sửa, phiếu đã gửi thì xem hàng tới đâu. Người mua luôn vào màn hình mua hàng.
  const openLink = (r) => `#/${role !== 'buy' && can.edit && r.sentAt ? 'track' : 'request'}/${r.id}`;
  const actLink = (name, label, title, href) => h('a', { class: 'act', href, title, 'aria-label': title }, icon(name), label);
  // Người mua ở máy riêng không bao giờ thấy sổ "Đã nhận" của người đề nghị, nên không báo thiếu cho họ.
  let noReceipts = false;
  const row = (r) => h('article', { class: 'req-row' },
    h('a', { class: 'req-main', href: openLink(r) },
      h('div', { class: 'info' },
        h('div', { class: 'nm' }, requestName(r.id, r.header.title), h('small', {}, [r.header.title && ` · #${r.id}`, r.header.number && ` · Số ${r.header.number}`].filter(Boolean).join(''))),
        h('div', { class: 'pills' }, [!ctx.project.closed && latePill(r.dues), !noReceipts && r.sentAt && r.unreceived > 0 && h('span', { class: 'pill warn', title: 'Người mua đã ghi về, người đề nghị chưa ghi nhận đủ' }, icon('truck'), `${r.unreceived} món về chưa nhận`)].filter(Boolean)),
        h('small', {}, [r.header.requester, r.header.department, costText(r), r.header.date && `lập ${dmy(r.header.date)}`, r.header.deliveryDate && `giao ${dmy(r.header.deliveryDate)}`].filter(Boolean).join(' · '))),
      h('div', { class: 'req-state' }, h('span', { class: `pill st-${shownStatus(r)}` }, REQUEST_STATUS[shownStatus(r)]),
        r.status !== 'empty' && progress(r.done, r.need), h('small', {}, r.sentAt && r.need ? (noReceipts ? `Về ${r.done} / ${r.need} món` : `Về ${r.done} · Nhận ${r.received} / ${r.need} món`) : `${r.lineCount} món`))),
    h('div', { class: 'acts' }, approvalPill(r.approval),
      can.edit && role !== 'buy' && actLink('edit', 'Sửa', 'Mở phiếu để sửa', `#/request/${r.id}`),
      r.sentAt && actLink('truck', 'Theo dõi', 'Xem hàng tới đâu và ghi nhận hàng', `#/track/${r.id}`),
      r.lineCount > 0 && h('a', { class: 'act', href: fileLink(`/api/requests/${r.id}/excel`), title: `Xuất Excel phiếu #${r.id}`, 'aria-label': `Xuất Excel phiếu #${r.id}` }, icon('file'), 'Xuất Excel'),
      can.edit && moreMenu([textBtn('edit', 'Đổi tên', 'Đổi tên phiếu', () => renameRequest(r)),
        textBtn('copy', 'Tạo bản sao', 'Tạo bản sao', () => copy(r)),
        textBtn('move', 'Chuyển dự án', 'Chuyển dự án', () => move(r)),
        textBtn('trash', 'Xóa', 'Xóa phiếu', () => remove(r), 'del')], { label: '', title: 'Đổi tên, tạo bản sao, chuyển dự án, xóa' })));

  const draw = () => {
    const { project, full } = ctx;
    noReceipts = role === 'buy' && byFile() && !project.requests.some((r) => r.received > 0);
    data.disabled = !project.requests.length;
    data.title = project.requests.length ? `Mọi phiếu và thiết bị của dự án trong một file Excel.${can.price ? ' Có đơn giá, chỉ dùng nội bộ' : ''}` : 'Dự án chưa có phiếu nào để xuất';
    const values = project.requests.map((r) => r.header.department);
    const inside = (r) => inDepartment(r.header.department, department);
    const all = project.requests.filter(inside);
    const picked = full.filter(inside);
    const n = (s) => all.filter((r) => shownStatus(r) === s).length;
    const merged = projectItems(picked).reduce((total, g) => total + g.items.length, 0);
    if (status === 'total' ? !merged : status !== 'all' && !n(status)) status = 'all';
    chips.replaceChildren(chip(status === 'all', 'Tất cả', all.length, () => { status = 'all'; draw(); }),
      ...Object.entries(REQUEST_STATUS).filter(([s]) => n(s)).map(([s, label]) => chip(status === s, label, n(s), () => { status = s; draw(); })),
      ...(merged ? [chip(status === 'total', 'Tổng hợp', merged, () => { status = 'total'; draw(); })] : []),
      ...[departmentFilter(values, department, (x) => { department = x; draw(); })].filter(Boolean));
    box.classList.toggle('sums', status === 'total');
    if (status === 'total') { box.replaceChildren(...projectTotal({ name: project.name, requests: picked, department, values, query, by, setBy: (x) => { by = x; draw(); }, opened })); return; }
    const shown = all.filter((r) => (status === 'all' || shownStatus(r) === status) && has(query, textOf(r)));
    const none = !project.requests.length;
    box.replaceChildren(...(shown.length ? shown.map(row) : [empty(none ? 'sheet' : 'search', none ? 'Dự án chưa có phiếu nào' : 'Không tìm thấy',
      none && can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Phiếu mới'))]));
  };
  const data = h('button', { type: 'button', class: 'btn', onclick: () => download(`/api/projects/excel?name=${encodeURIComponent(ctx.project.name)}`, can.price ? 'Đang tải file Excel. File có đơn giá, chỉ dùng nội bộ' : undefined) }, icon('file'), 'Xuất dữ liệu');
  return { tools: [searchBox('Tìm phiếu trong dự án', (v) => { query = v; draw(); }), data], node: h('div', {}, chips, box), draw };
}
