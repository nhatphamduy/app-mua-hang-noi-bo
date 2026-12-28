import { h, icon, textBtn, moreMenu, api, toast, thumb, dmy, today, confirmBox, download, fileLink, fold, openDialog, money, staying } from './util.js';
import { loadProject } from './load-project.js';
import { projectTotal } from './project-total.js';
import { projectItems } from './group-items.js';
import { latePill } from './tobuy.js';
import { costText } from './price.js';
import { byFile, can } from './session.js';
import { departmentFilter, inDepartment } from './departments.js';
import { approvalPill } from './approve.js';
import { receiptCard, receiveDialog } from './receive.js';
import { groupProjects, lateness, projectKey, requestName, shownStatus, withoutOrdered, REQUEST_STATUS } from './status.js';

export const projectLink = (name) => `#/project/${encodeURIComponent(name)}`;
/** Nút từ phiếu về dự án. Tên dự án có thể vừa được sửa trong phiếu, nên lấy lúc bấm. */
export const backToProject = (header, cls = '') => h('a', { class: `back ${cls}`, href: projectLink(header.project), onclick: (e) => { e.currentTarget.href = projectLink(header.project); } }, icon('back'), 'Dự án');
const NO_PROJECT = 'Chưa ghi dự án';
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, { bad: true }); } };
/** read: [phiếu, dự án] vừa đọc xong ở nơi gọi, để khỏi đọc hai lần khi mở trang. */
const load = async (read) => { const [requests, saved] = read || await Promise.all([api('GET', '/api/requests'), api('GET', '/api/projects')]); return groupProjects(requests, saved); };
const duesOf = (list) => list.flatMap((r) => r.dues);
const isLate = (list) => lateness(duesOf(list), today()).late > 0;
const costOfAll = (list) => costText({ cost: sum(list, 'cost'), unpriced: sum(list, 'unpriced') });
const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
const matches = (query, ...texts) => { const all = fold(texts.join(' ')); return fold(query).split(/\s+/).filter(Boolean).every((w) => all.includes(w)); };
const nameOf = (r) => (r.header.title ? `"${r.header.title}" (#${r.id})` : `phiếu #${r.id}`);
const textOf = (r) => [`#${r.id}`, ...Object.values(r.header), ...r.items].join(' ');
const searchBox = (label, onInput) => h('div', { class: 'search', style: 'width:260px' }, icon('search'),
  h('input', { class: 'in', type: 'search', placeholder: 'Tìm', 'aria-label': label, oninput: (e) => onInput(e.target.value) }));
const progress = (done, need) => h('div', { class: 'progress', role: 'img', 'aria-label': `Đã về ${done} trên ${need} món` }, h('i', { style: `width:${need ? (done / need) * 100 : 0}%` }));
const chip = (on, label, n, onclick) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick }, label, ' ', h('b', {}, n));

/** Hỏi một cái tên, mặc định là tên dự án. submit báo lỗi thì hộp thoại vẫn mở. */
function askName(title, action, value, submit, props = {}) {
  const input = h('input', { class: 'in', value, required: true, maxlength: 300, 'aria-label': 'Tên dự án', placeholder: 'Tên dự án', ...props });
  const err = h('span', { class: 'err', role: 'alert' });
  const dlg = openDialog(title, 'small', h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (input.required && !input.value.trim()) return;
      try { await submit(input.value.trim()); dlg.close(); } catch (x) { err.textContent = x.message; }
    },
  }, input, h('div', { class: 'ask-foot' }, err, h('button', { class: 'btn primary' }, action))));
  input.focus();
  input.select();
}

/** Trang đầu: mỗi dự án một thẻ. */
export async function projectsView(root, tools) {
  const { role, openFile } = tools;
  const here = staying();
  const projects = await load(tools.read);
  if (!here()) return;
  // Vẽ lại sau khi nạp dự án thì phải đọc lại.
  tools.read = null;
  let query = '';
  let closed = false;
  let late = false;
  const cards = h('div', { class: 'cards' });
  const chips = h('div', { class: 'chips' });
  const add = () => askName('Dự án mới', 'Tạo', '', async (name) => { await api('POST', '/api/projects', { name }); location.hash = projectLink(name); });

  const card = (p) => {
    const need = sum(p.requests, 'need');
    const done = sum(p.requests, 'done');
    const images = [...new Set(p.requests.flatMap((r) => r.images))].slice(0, 4);
    return h('article', { class: 'card' }, h('a', { class: 'card-main', href: projectLink(p.name) },
      h('div', { class: 'card-top' }, h('b', {}, p.name || NO_PROJECT), !p.closed && latePill(duesOf(p.requests))),
      h('div', { class: 'strip' }, images.length ? images.map((x) => thumb(x)) : h('small', {}, p.requests.length ? 'Các món chưa có ảnh' : 'Chưa có phiếu nào')),
      progress(done, need),
      h('div', { class: 'card-foot' }, h('small', {}, `${p.requests.length} phiếu · về ${done} / ${need} món${sum(p.requests, 'unpriced') ? ` · ${sum(p.requests, 'unpriced')} món chưa có giá` : ''}`), sum(p.requests, 'cost') > 0 && h('small', { class: 'cost' }, money(sum(p.requests, 'cost'))))));
  };
  const draw = () => {
    const of = (x) => projects.filter((p) => p.closed === x);
    chips.replaceChildren(...[[false, 'Đang làm'], [true, 'Đã xong']].map(([x, label]) => chip(!late && closed === x, label, of(x).length, () => { closed = x; late = false; draw(); })),
      ...[of(false).filter((p) => isLate(p.requests))].filter((x) => x.length || late).map((x) => chip(late, 'Trễ hàng', x.length, () => { late = !late; closed = false; draw(); })));
    // Khi tìm thì tìm trong mọi dự án, kể cả đã xong.
    const shown = query.trim() ? projects.filter((p) => matches(query, p.name, ...p.requests.map(textOf))) : of(closed).filter((p) => !late || isLate(p.requests));
    cards.replaceChildren(...shown.map(card));
    if (!cards.children.length) cards.replaceChildren(h('div', { class: 'empty' }, icon(query ? 'search' : 'box'), h('p', {}, query ? 'Không tìm thấy' : closed ? 'Chưa có dự án nào đã xong' : can.edit ? 'Chưa có dự án nào. Bấm "Dự án mới", rồi lập phiếu trong dự án.' : 'Chưa có dự án nào')));
  };
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Dự án'),
      h('div', { class: 'right' }, searchBox('Tìm dự án, phiếu, thiết bị', (v) => { query = v; draw(); }),
        can.edit && moreMenu([textBtn('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Mở file Excel', 'Tạo phiếu từ file, hoặc cập nhật phiếu đã có', guard(() => openFile())),
          textBtn('upload', 'Nạp dự án', 'Nạp lại một dự án từ file "Xuất dữ liệu"', guard(async () => { const name = await loadProject(); if (name === null) return; if (name) location.hash = projectLink(name); else await projectsView(root, tools); }))], { cls: 'btn' }),
        role !== 'buy' && can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Dự án mới'))),
    chips, cards));
  draw();
}

/** Trang một dự án: danh sách phiếu mua hàng của dự án đó. */
export async function projectView(root, name, { role, newRequest, openFile, read }) {
  const here = staying();
  let project;
  // Mọi phiếu của dự án kèm các món, cho thẻ Tổng hợp.
  let full = [];
  /** Các phiếu nhập hàng có món của dự án này. */
  let docs = [];
  let by = 'all';
  const opened = new Set();
  let status = 'all';
  let department = '';
  let query = '';
  const box = h('div', { class: 'req-list' });
  const chips = h('div', { class: 'chips' });
  const head = h('div', { class: 'page-head' });
  const reload = async (first) => {
    const [all, lists, came] = await Promise.all([load(first), api('GET', `/api/projects/requests?name=${encodeURIComponent(name)}`), api('GET', `/api/kho/in?project=${encodeURIComponent(name)}`)]);
    project = all.find((p) => projectKey(p.name) === projectKey(name)) || { name, closed: false, requests: [] };
    full = lists;
    docs = came;
    draw();
  };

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
    const same = (await load()).find((p) => projectKey(p.name) === projectKey(to));
    await api('PUT', `/api/requests/${r.id}`, { ...full, header: { ...full.header, project: same?.name || to } });
    await reload();
    toast(`Đã chuyển sang ${same?.name || to}`);
  }, { list: 'dl-project' });
  const renameRequest = (r) => askName(`Đổi tên phiếu #${r.id}`, 'Lưu', r.header.title || '', async (title) => {
    const full = await api('GET', `/api/requests/${r.id}`);
    await api('PUT', `/api/requests/${r.id}`, { ...full, header: { ...full.header, title } });
    await reload();
    toast(title ? 'Đã đổi tên phiếu' : 'Đã bỏ tên phiếu');
  }, { required: false, maxlength: 200, 'aria-label': 'Tên phiếu', placeholder: `Phiếu #${r.id}` });
  const remove = guard(async (r) => {
    if (!await confirmBox('Xóa phiếu này?', `${requestName(r.id, r.header.title)}, ${r.lineCount} món. Phiếu vào thùng rác trong mục Cài đặt.`, 'Xóa')) return;
    await api('DELETE', `/api/requests/${r.id}`);
    await reload();
    toast(`Đã xóa ${nameOf(r)}`, { action: 'Hoàn tác', onAction: guard(async () => { await api('POST', `/api/trash/${r.id}/restore`, {}); await reload(); }) });
  });
  const receive = guard(async () => { if (await receiveDialog({ project: project.name })) { status = 'came'; await reload(); } });
  const add = guard(() => newRequest('', null, project.name));
  const rename = () => askName('Đổi tên dự án', 'Lưu', project.name, async (to) => {
    await api('PUT', '/api/projects', { name: project.name, newName: to });
    location.replace(projectLink(to));
  });
  const close = guard(async () => {
    await api('PUT', '/api/projects', { name: project.name, closed: !project.closed });
    await reload();
    toast(project.closed ? 'Đã chuyển vào mục Đã xong' : 'Đã mở lại dự án');
  });
  const removeProject = guard(async () => {
    const list = project.requests;
    const states = Object.entries(REQUEST_STATUS).map(([s, label]) => [list.filter((r) => shownStatus(r) === s).length, label]).filter(([n]) => n).map(([n, label]) => `${n} ${label.toLowerCase()}`).join(', ');
    const message = list.length ? `${project.name} còn ${list.length} phiếu (${states}). Xóa dự án thì các phiếu này vào thùng rác trong mục Cài đặt, khôi phục được.` : project.name;
    if (!await confirmBox('Xóa dự án này?', message, list.length ? `Xóa dự án và ${list.length} phiếu` : 'Xóa')) return;
    await api('DELETE', '/api/projects', { name: project.name, withRequests: list.length > 0 });
    toast('Đã xóa dự án');
    location.hash = '#/';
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
        h('div', { class: 'pills' }, [!project.closed && latePill(r.dues), !noReceipts && r.sentAt && r.unreceived > 0 && h('span', { class: 'pill warn', title: 'Người mua đã ghi về, người đề nghị chưa ghi nhận đủ' }, icon('truck'), `${r.unreceived} món về chưa nhận`)].filter(Boolean)),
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

  const drawList = () => {
    const values = project.requests.map((r) => r.header.department);
    const inside = (r) => inDepartment(r.header.department, department);
    const all = project.requests.filter(inside);
    const picked = full.filter(inside);
    const n = (s) => all.filter((r) => shownStatus(r) === s).length;
    const merged = projectItems(picked).reduce((sum, g) => sum + g.items.length, 0);
    if (status === 'came' ? !docs.length : status === 'total' ? !merged : status !== 'all' && !n(status)) status = 'all';
    chips.replaceChildren(chip(status === 'all', 'Tất cả', all.length, () => { status = 'all'; drawList(); }),
      ...Object.entries(REQUEST_STATUS).filter(([s]) => n(s)).map(([s, label]) => chip(status === s, label, n(s), () => { status = s; drawList(); })),
      ...(merged ? [chip(status === 'total', 'Tổng hợp', merged, () => { status = 'total'; drawList(); })] : []),
      ...(docs.length ? [chip(status === 'came', 'Đã nhập kho', docs.length, () => { status = 'came'; drawList(); })] : []),
      ...[status !== 'came' && departmentFilter(values, department, (x) => { department = x; drawList(); })].filter(Boolean));
    box.classList.toggle('sums', status === 'total');
    if (status === 'total') { box.replaceChildren(...projectTotal({ name: project.name, requests: picked, department, values, query, by, setBy: (x) => { by = x; drawList(); }, opened })); return; }
    if (status === 'came') {
      const found = docs.filter((d) => matches(query, d.supplier, d.slip, d.by, d.note, ...d.lines.flatMap((l) => [l.name, l.code])));
      box.replaceChildren(...(found.length ? found.map((d) => receiptCard(d, () => reload())) : [h('div', { class: 'empty' }, icon('search'), h('p', {}, 'Không tìm thấy'))]));
      return;
    }
    const shown = all.filter((r) => (status === 'all' || shownStatus(r) === status) && matches(query, textOf(r)));
    const none = !project.requests.length;
    box.replaceChildren(...(shown.length ? shown.map(row) : [h('div', { class: 'empty' }, icon(none ? 'sheet' : 'search'), h('p', {}, none ? 'Dự án chưa có phiếu nào' : 'Không tìm thấy'),
      none && can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Phiếu mới'))]));
  };
  const draw = () => {
    const { requests } = project;
    noReceipts = role === 'buy' && byFile() && !requests.some((r) => r.received > 0);
    head.replaceChildren(
      h('div', {}, h('a', { class: 'back', href: '#/' }, icon('back'), 'Dự án'),
        h('h1', {}, project.name || NO_PROJECT),
        h('p', {}, `${requests.length} phiếu · về ${sum(requests, 'done')}${noReceipts ? '' : ` · nhận ${sum(requests, 'received')}`} / ${sum(requests, 'need')} món${costOfAll(requests) && ` · ${costOfAll(requests)}`}`)),
      h('div', { class: 'right' }, search,
        h('button', { type: 'button', class: 'btn', disabled: !requests.length, title: requests.length ? `Mọi phiếu và thiết bị của dự án trong một file Excel.${can.price ? ' Có đơn giá, chỉ dùng nội bộ' : ''}` : 'Dự án chưa có phiếu nào để xuất',
          onclick: () => download(`/api/projects/excel?name=${encodeURIComponent(project.name)}`, can.price ? 'Đang tải file Excel. File có đơn giá, chỉ dùng nội bộ' : undefined) }, icon('file'), 'Xuất dữ liệu'),
        can.store && project.name && h('button', { type: 'button', class: 'btn primary', title: 'Nhập hàng nhà cung cấp vừa giao cho dự án này', onclick: receive }, icon('truck'), 'Nhập hàng'),
        can.edit && moreMenu([textBtn('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Mở file Excel', 'Tạo phiếu từ file, hoặc cập nhật phiếu đã có', guard(() => openFile(project.name))),
          ...(project.name ? [textBtn('edit', 'Đổi tên', 'Đổi tên dự án', rename), textBtn('check', project.closed ? 'Mở lại' : 'Đánh dấu xong', project.closed ? 'Mở lại dự án' : 'Đánh dấu xong dự án', close), textBtn('trash', 'Xóa', 'Xóa dự án', removeProject, 'del')] : [])], { cls: 'btn' }),
        can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Phiếu mới')));
    drawList();
  };
  const search = searchBox('Tìm phiếu trong dự án', (v) => { query = v; drawList(); });
  await reload(read);
  if (!here()) return;
  root.replaceChildren(h('div', { class: 'page' }, head, chips, box));
}
