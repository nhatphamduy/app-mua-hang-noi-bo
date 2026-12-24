import { h, icon, textBtn, api, toast, thumb, dmy, today, confirmBox, download, fold, openDialog } from './util.js';
import { loadProject } from './load-project.js';
import { projectTotal } from './project-total.js';
import { projectItems } from './group-items.js';
import { latePill } from './tobuy.js';
import { costText } from './price.js';
import { can } from './session.js';
import { departmentFilter, inDepartment } from './departments.js';
import { approvalPill } from './approve.js';
import { groupProjects, lateness, projectKey, requestName, shownStatus, withoutOrdered, REQUEST_STATUS } from './status.js';

export const projectLink = (name) => `#/project/${encodeURIComponent(name)}`;
/** Nút từ phiếu về dự án. Tên dự án có thể vừa được sửa trong phiếu, nên lấy lúc bấm. */
export const backToProject = (header, cls = '') => h('a', { class: `back ${cls}`, href: projectLink(header.project), onclick: (e) => { e.currentTarget.href = projectLink(header.project); } }, icon('back'), 'Dự án');
const NO_PROJECT = 'Chưa ghi dự án';
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, { bad: true }); } };
const load = async () => { const [requests, saved] = await Promise.all([api('GET', '/api/requests'), api('GET', '/api/projects')]); return groupProjects(requests, saved); };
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
const start = (name, label, onclick) => h('button', { type: 'button', class: 'btn', onclick: guard(onclick) }, icon(name), label);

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
  const { role, openFile, showChat } = tools;
  const projects = await load();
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
      h('div', { class: 'pics' }, (images.length ? images : ['']).map((x) => thumb(x, 'mid'))),
      h('b', {}, p.name || NO_PROJECT), progress(done, need),
      h('small', {}, `${p.requests.length} phiếu · về ${done} / ${need} món`),
      costOfAll(p.requests) && h('small', {}, costOfAll(p.requests)),
      !p.closed && h('div', { class: 'pills' }, latePill(duesOf(p.requests)))));
  };
  const draw = () => {
    const of = (x) => projects.filter((p) => p.closed === x);
    chips.replaceChildren(...[[false, 'Đang làm'], [true, 'Đã xong']].map(([x, label]) => chip(!late && closed === x, label, of(x).length, () => { closed = x; late = false; draw(); })),
      ...[of(false).filter((p) => isLate(p.requests))].filter((x) => x.length || late).map((x) => chip(late, 'Trễ hàng', x.length, () => { late = !late; closed = false; draw(); })));
    // Khi tìm thì tìm trong mọi dự án, kể cả đã xong.
    const shown = query.trim() ? projects.filter((p) => matches(query, p.name, ...p.requests.map(textOf))) : of(closed).filter((p) => !late || isLate(p.requests));
    const create = h('button', { type: 'button', class: 'card new', onclick: add }, icon('plus'), 'Dự án mới');
    cards.replaceChildren(...(query.trim() || closed || late || role === 'buy' || !can.edit ? [] : [create]), ...shown.map(card));
    if (!cards.children.length) cards.replaceChildren(h('div', { class: 'empty' }, icon(query ? 'search' : 'box'), h('p', {}, query ? 'Không tìm thấy' : 'Chưa có dự án nào')));
  };
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Dự án'),
      h('div', { class: 'right' }, searchBox('Tìm dự án, phiếu, thiết bị', (v) => { query = v; draw(); }),
        role !== 'buy' && can.edit && start('spark', 'Nhờ AI', () => showChat()),
        can.edit && start('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Từ file Excel', () => openFile()),
        can.edit && h('button', { type: 'button', class: 'btn', title: 'Nạp lại một dự án từ file "Xuất dữ liệu"', onclick: guard(async () => { const name = await loadProject(); if (name === null) return; if (name) location.hash = projectLink(name); else await projectsView(root, tools); }) }, icon('upload'), 'Nạp dự án'))),
    chips, cards));
  draw();
}

/** Trang một dự án: danh sách phiếu mua hàng của dự án đó. */
export async function projectView(root, name, { role, newRequest, openFile }) {
  let project;
  // Mọi phiếu của dự án kèm các món, cho thẻ Tổng hợp.
  let full = [];
  let by = 'all';
  const opened = new Set();
  let status = 'all';
  let department = '';
  let query = '';
  const box = h('div', { class: 'req-list' });
  const chips = h('div', { class: 'chips' });
  const head = h('div', { class: 'page-head' });
  const reload = async () => {
    const [all, lists] = await Promise.all([load(), api('GET', `/api/projects/requests?name=${encodeURIComponent(name)}`)]);
    project = all.find((p) => projectKey(p.name) === projectKey(name)) || { name, closed: false, requests: [] };
    full = lists;
    draw();
  };

  const copy = guard(async (r) => {
    const full = await api('GET', `/api/requests/${r.id}`);
    // Bản sao là một lần mua mới, nên bỏ ngày giao và mọi dấu đã đặt, đã về.
    const lines = full.lines.map((l) => ({ ...l, deliveryDate: '', actualDate: '', issued: 0, price: 0, note: withoutOrdered(l.note).join('. ') }));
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
    if (project.requests.length) throw new Error(`Dự án còn ${project.requests.length} phiếu. Hãy xóa hoặc chuyển phiếu trước.`);
    if (!await confirmBox('Xóa dự án này?', project.name, 'Xóa')) return;
    await api('DELETE', '/api/projects', { name: project.name });
    location.hash = '#/';
  });

  // Người đề nghị bấm vào thẻ: phiếu đang soạn thì mở để sửa, phiếu đã gửi thì xem hàng tới đâu. Người mua luôn vào màn hình mua hàng.
  const openLink = (r) => `#/${role !== 'buy' && can.edit && r.sentAt ? 'track' : 'request'}/${r.id}`;
  const actLink = (name, label, title, href) => h('a', { class: 'act', href, title, 'aria-label': title }, icon(name), label);
  const row = (r) => h('article', { class: 'req-row' },
    h('a', { class: 'req-main', href: openLink(r) },
      h('div', { class: 'info' },
        h('div', { class: 'nm' }, requestName(r.id, r.header.title), h('small', {}, [r.header.title && ` · #${r.id}`, r.header.number && ` · Số ${r.header.number}`].filter(Boolean).join(''))),
        h('div', { class: 'pills' }, [!project.closed && latePill(r.dues), r.sentAt && r.unreceived > 0 && h('span', { class: 'pill warn', title: 'Người mua đã ghi về, người đề nghị chưa ghi nhận đủ' }, icon('truck'), `${r.unreceived} món về chưa nhận`)].filter(Boolean)),
        h('small', {}, [r.header.requester, r.header.department, costText(r), r.header.date && `lập ${dmy(r.header.date)}`, r.header.deliveryDate && `giao ${dmy(r.header.deliveryDate)}`].filter(Boolean).join(' · '))),
      h('div', { class: 'req-state' }, h('span', { class: `pill st-${shownStatus(r)}` }, REQUEST_STATUS[shownStatus(r)]),
        r.status !== 'empty' && progress(r.done, r.need), h('small', {}, r.sentAt && r.need ? `Về ${r.done} · Nhận ${r.received} / ${r.need} món` : `${r.lineCount} món`))),
    h('div', { class: 'acts' }, approvalPill(r.approval),
      can.edit && role !== 'buy' && actLink('edit', 'Sửa', 'Mở phiếu để sửa', `#/request/${r.id}`),
      r.sentAt && actLink('truck', 'Theo dõi', 'Xem hàng tới đâu và ghi nhận hàng', `#/track/${r.id}`),
      r.lineCount > 0 && h('a', { class: 'act', href: `/api/requests/${r.id}/excel`, title: `Xuất Excel phiếu #${r.id}`, 'aria-label': `Xuất Excel phiếu #${r.id}` }, icon('file'), 'Xuất Excel'),
      can.edit && [textBtn('edit', 'Đổi tên', 'Đổi tên phiếu', () => renameRequest(r)),
        textBtn('copy', 'Tạo bản sao', 'Tạo bản sao', () => copy(r)),
        textBtn('move', 'Chuyển dự án', 'Chuyển dự án', () => move(r)),
        textBtn('trash', 'Xóa', 'Xóa phiếu', () => remove(r), 'del')]));

  const drawList = () => {
    const values = project.requests.map((r) => r.header.department);
    const inside = (r) => inDepartment(r.header.department, department);
    const all = project.requests.filter(inside);
    const picked = full.filter(inside);
    const n = (s) => all.filter((r) => shownStatus(r) === s).length;
    const merged = projectItems(picked).reduce((sum, g) => sum + g.items.length, 0);
    if (status === 'total' ? !merged : status !== 'all' && !n(status)) status = 'all';
    chips.replaceChildren(chip(status === 'all', 'Tất cả', all.length, () => { status = 'all'; drawList(); }),
      ...Object.entries(REQUEST_STATUS).filter(([s]) => n(s)).map(([s, label]) => chip(status === s, label, n(s), () => { status = s; drawList(); })),
      ...(merged ? [chip(status === 'total', 'Tổng hợp', merged, () => { status = 'total'; drawList(); })] : []),
      ...[departmentFilter(values, department, (x) => { department = x; drawList(); })].filter(Boolean));
    box.classList.toggle('sums', status === 'total');
    if (status === 'total') { box.replaceChildren(...projectTotal({ name: project.name, requests: picked, department, values, query, by, setBy: (x) => { by = x; drawList(); }, opened })); return; }
    const shown = all.filter((r) => (status === 'all' || shownStatus(r) === status) && matches(query, textOf(r)));
    // Đang tìm, đang lọc hoặc dự án đã xong thì không chen ô tạo mới vào kết quả.
    const create = can.edit && !project.closed && status === 'all' && !department && !query.trim() && h('button', { type: 'button', class: 'req-new', onclick: add }, icon('plus'), 'Phiếu mới');
    box.replaceChildren(...(create ? [create] : []), ...(shown.length || (create && !all.length) ? shown.map(row) : [h('div', { class: 'empty' }, icon(project.requests.length ? 'search' : 'sheet'), h('p', {}, project.requests.length ? 'Không tìm thấy' : 'Dự án chưa có phiếu nào'))]));
  };
  const draw = () => {
    const { requests } = project;
    head.replaceChildren(
      h('div', {}, h('a', { class: 'back', href: '#/' }, icon('back'), 'Dự án'),
        h('h1', {}, project.name || NO_PROJECT),
        h('p', {}, `${requests.length} phiếu · về ${sum(requests, 'done')} · nhận ${sum(requests, 'received')} / ${sum(requests, 'need')} món${costOfAll(requests) && ` · ${costOfAll(requests)}`}`)),
      h('div', { class: 'acts' }, ...(project.name && can.edit ? [textBtn('edit', 'Đổi tên', 'Đổi tên dự án', rename), textBtn('check', project.closed ? 'Mở lại' : 'Đánh dấu xong', project.closed ? 'Mở lại dự án' : 'Đánh dấu xong dự án', close, project.closed ? 'on' : ''), textBtn('trash', 'Xóa', 'Xóa dự án', removeProject, 'del')] : [])),
      h('div', { class: 'right' }, search,
        h('button', { type: 'button', class: 'btn', disabled: !requests.length, title: requests.length ? 'Mọi phiếu và thiết bị của dự án trong một file Excel. Có đơn giá, chỉ dùng nội bộ' : 'Dự án chưa có phiếu nào để xuất',
          onclick: () => download(`/api/projects/excel?name=${encodeURIComponent(project.name)}`, 'Đang tải file Excel. File có đơn giá, chỉ dùng nội bộ') }, icon('file'), 'Xuất dữ liệu'),
        can.edit && start('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Từ file Excel', () => openFile(project.name)),
        can.edit && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Phiếu mới')));
    drawList();
  };
  const search = searchBox('Tìm phiếu trong dự án', (v) => { query = v; drawList(); });
  await reload();
  root.replaceChildren(h('div', { class: 'page' }, head, chips, box));
}
