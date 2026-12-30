// Danh sách dự án và trang của một dự án. Mọi việc nhập, xuất, xem hàng còn đều nằm trong dự án, không có danh sách kho chung cho cả app.
import { h, icon, textBtn, moreMenu, api, toast, thumb, today, confirmBox, money, staying } from './util.js';
import { loadProject } from './load-project.js';
import { latePill } from './tobuy.js';
import { can } from './session.js';
import { unitOf } from './units.js';
import { receiptsTab, receiveDialog } from './receive.js';
import { slipPanel } from './slip-inbox.js';
import { countIssues, isPast, issuesTab, stockTab, waitText } from './warehouse.js';
import { askName, costOfAll, papersTab, progress, sum, textOf } from './project-papers.js';
import { NO_PROJECT, chip, empty, guard, has, num, onKho, searchBox } from './kho-parts.js';
import { groupProjects, lateness, projectKey, projectLink, shownStatus, REQUEST_STATUS } from './status.js';

/** Nút từ phiếu về dự án. Tên dự án có thể vừa được sửa trong phiếu, nên lấy lúc bấm. */
export const backToProject = (header, cls = '') => h('a', { class: `back ${cls}`, href: projectLink(header.project), onclick: (e) => { e.currentTarget.href = projectLink(header.project); } }, icon('back'), 'Dự án');
/** read: [phiếu, dự án, kho] vừa đọc xong ở nơi gọi, để khỏi đọc hai lần khi mở trang. */
async function load(read) {
  const [requests, saved, kho] = read || await Promise.all([api('GET', '/api/requests'), api('GET', '/api/projects'), api('GET', '/api/kho')]);
  const list = groupProjects(requests, saved, kho.projects);
  if (!list.some((p) => !projectKey(p.name))) list.push({ name: '', closed: false, at: '', requests: [] });
  const [rows, waits] = [Map.groupBy(kho.rows, (r) => projectKey(r.project)), new Map(kho.waits.map((w) => [projectKey(w.project), w]))];
  return { kho, projects: list.map((p) => ({ ...p, rows: rows.get(projectKey(p.name)) || [], wait: waits.get(projectKey(p.name)) || null })) };
}
const duesOf = (list) => list.flatMap((r) => r.dues);
const isLate = (list) => lateness(duesOf(list), today()).late > 0;

/** Trang đầu: mỗi dự án một thẻ. */
export async function projectsView(root, tools) {
  const { role, openFile } = tools;
  const here = staying();
  let { projects, kho } = await load(tools.read);
  if (!here()) return;
  // Vẽ lại sau khi nạp dự án thì phải đọc lại.
  tools.read = null;
  let query = '';
  /** Đang xem nhóm nào: open, done, gone (đã xóa mà sổ kho còn ghi), late. */
  let group = 'open';
  const cards = h('div', { class: 'cards' });
  const hits = h('div', { class: 'kho-hits' });
  const chips = h('div', { class: 'chips' });
  const add = () => askName('Dự án mới', 'Tạo', '', async (name) => { await api('POST', '/api/projects', { name }); location.hash = projectLink(name); });

  const stockLine = (p) => (p.rows.length ? `${p.rows.length} món còn trong kho` : can.papers ? '' : 'Không còn hàng trong kho');
  const card = (p) => {
    const need = sum(p.requests, 'need');
    const done = sum(p.requests, 'done');
    const cost = sum(p.requests, 'cost');
    const papers = can.papers && !p.gone && (p.name || p.requests.length > 0);
    const images = [...new Set((papers ? p.requests.flatMap((r) => r.images) : p.rows.map((r) => r.image)).filter(Boolean))].slice(0, 4);
    return h('article', { class: 'card' }, h('a', { class: 'card-main', href: projectLink(p.name) },
      h('div', { class: 'card-top' }, h('b', {}, p.name || NO_PROJECT), p.gone ? h('span', { class: 'pill' }, 'Đã xóa') : p.closed ? h('span', { class: 'pill good' }, 'Đã xong') : papers && latePill(duesOf(p.requests))),
      !p.name && h('small', {}, 'Hàng không thuộc dự án nào'),
      images.length > 0 ? h('div', { class: 'strip' }, images.map((x) => thumb(x))) : can.keep && p.rows.length > 0 ? h('div', { class: 'strip' }, thumb('')) : papers && h('div', { class: 'strip' }, h('small', {}, p.requests.length ? 'Các món chưa có ảnh' : 'Chưa có phiếu nào')),
      papers && progress(done, need),
      h('div', { class: 'card-foot' }, papers && h('small', {}, `${p.requests.length} phiếu · về ${done} / ${need} món${sum(p.requests, 'unpriced') ? ` · ${sum(p.requests, 'unpriced')} món chưa có giá` : ''}`), stockLine(p) && h('small', {}, stockLine(p)), cost > 0 && h('small', { class: 'cost' }, money(cost)))),
    p.wait && h('a', { class: `card-wait${isPast(p.wait.needAt) ? ' late' : ''}`, href: projectLink(p.name, 'xuat') }, icon('truck'), waitText(p.wait)));
  };
  /** Món đang tìm nằm ở dự án nào, còn bao nhiêu. */
  const HITS = 20;
  const hit = (r) => h('a', { class: 'kho-hit', href: projectLink(r.project, 'kho', r.code || r.name) }, (r.image || can.keep) && thumb(r.image, '', r.name),
    h('span', { class: 'grow' }, h('b', {}, r.name), h('small', {}, [r.brand, r.code].filter(Boolean).join(' · '))),
    h('span', { class: 'hit-at' }, h('b', {}, r.project || NO_PROJECT), h('small', {}, r.places.join(', '))),
    h('strong', {}, `còn ${num(r.left)} ${unitOf(r.unit)}`, r.waiting > 0 && h('small', {}, `chờ xuất ${num(r.waiting)}`)));
  const draw = () => {
    // Thủ kho: yêu cầu xuất gấp nhất đứng trước, và không bao giờ bị giấu ở nhóm khác.
    const urgent = (p) => can.keep && Boolean(p.wait);
    const of = { open: (p) => urgent(p) || (!p.closed && !p.gone), done: (p) => p.closed, gone: (p) => Boolean(p.gone), late: (p) => !p.closed && isLate(p.requests) };
    const count = (k) => projects.filter(of[k]).length;
    if (['gone', 'late'].includes(group) && !count(group)) group = 'open';
    chips.replaceChildren(...[['open', 'Đang làm'], ['done', 'Đã xong'], ['late', 'Trễ hàng'], ['gone', 'Đã xóa, còn sổ kho']]
      .filter(([k]) => ['open', 'done'].includes(k) || (count(k) && (k !== 'late' || can.papers))).map(([k, label]) => chip(group === k, label, count(k), () => { group = k; draw(); })));
    const asked = query.trim();
    // Khi tìm thì tìm trong mọi dự án, kể cả đã xong.
    const shown = asked ? projects.filter((p) => has(query, p.name || NO_PROJECT, ...(can.papers ? p.requests.map(textOf) : []))) : projects.filter(of[group]);
    if (can.keep) shown.sort((a, b) => (a.wait?.needAt || '9').localeCompare(b.wait?.needAt || '9'));
    const found = asked ? kho.rows.filter((r) => has(query, r.name, r.code, r.brand, r.spec)) : [];
    hits.replaceChildren(...(found.length ? [h('h2', {}, 'Còn trong kho'), ...found.slice(0, HITS).map(hit), found.length > HITS && h('p', { class: 'muted' }, `Còn ${found.length - HITS} dòng nữa, gõ rõ hơn để thu hẹp.`), shown.length > 0 && h('h2', {}, 'Dự án')].filter(Boolean) : []));
    cards.replaceChildren(...shown.map(card));
    if (!shown.length && !found.length) cards.replaceChildren(empty(asked ? 'search' : 'box', asked ? 'Không tìm thấy' : 'Chưa có dự án nào đã xong'));
    else if (!asked && group === 'open' && !projects.some((p) => p.name)) cards.prepend(empty('box', can.edit ? 'Chưa có dự án nào. Bấm "Dự án mới", rồi lập phiếu trong dự án.' : 'Chưa có dự án nào'));
  };
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Dự án'),
      h('div', { class: 'right' }, searchBox(can.papers ? 'Tìm dự án, phiếu, thiết bị' : 'Tìm dự án, tên món, mã hàng', (v) => { query = v; draw(); }),
        can.edit && moreMenu([textBtn('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Mở file Excel', 'Tạo phiếu từ file, hoặc cập nhật phiếu đã có', guard(() => openFile())),
          textBtn('upload', 'Nạp dự án', 'Nạp lại một dự án từ file "Xuất dữ liệu"', guard(async () => { const name = await loadProject(); if (name === null) return; if (name) location.hash = projectLink(name); else await projectsView(root, tools); }))], { cls: 'btn' }),
        role !== 'buy' && can.ask && h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Dự án mới'))),
    slipPanel(), chips, hits, cards));
  draw();
  onKho(cards, guard(async () => { ({ projects, kho } = await load()); draw(); }));
}

const TABS = { phieu: ['Phiếu mua', papersTab], kho: ['Hàng còn', stockTab], nhap: ['Nhập hàng', receiptsTab], xuat: ['Xuất hàng', issuesTab] };

/** Trang một dự án, mỗi thẻ một việc: phiếu mua, hàng còn, nhập hàng, xuất hàng. name trống là Kho chung. */
export async function projectView(root, name, tab, { role, newRequest, openFile, read, find = '' }) {
  const here = staying();
  const q = encodeURIComponent(name);
  const head = h('div', { class: 'page-head' });
  const bar = h('nav', { class: 'tabs', 'aria-label': 'Các phần của dự án' });
  const ctx = { name, role, find, add: guard(() => newRequest('', null, ctx.name)) };
  const read1 = async (first) => {
    const [{ projects, kho }, full, docs, outs] = await Promise.all([load(first), can.papers ? api('GET', `/api/projects/requests?name=${q}`) : [], api('GET', `/api/kho/in?project=${q}`), api('GET', `/api/kho/out?project=${q}`)]);
    const found = projects.find((p) => projectKey(p.name) === projectKey(name));
    // Dự án vừa đổi tên ở máy khác, hay mở bằng địa chỉ cũ: sang trang theo tên mới.
    const now = !found && kho.renamed?.[projectKey(name)];
    if (now) { toast(`Dự án này đã đổi tên thành ${now}`); location.replace(projectLink(now, tab)); return false; }
    const project = found || { name, closed: false, requests: [], rows: [], wait: null };
    Object.assign(ctx, { project, projects, name: project.name, gone: Boolean(project.gone), rows: project.rows, full, docs, outs, sheets: kho.sheets.filter((s) => s.on && !kho.opened.some((o) => o.source === s.id)) });
    return true;
  };
  ctx.reload = async () => { if (await read1()) draw(); };

  const receive = guard(async () => { if (!await receiveDialog({ project: ctx.name })) return; if (at === 'nhap') await ctx.reload(); else location.hash = projectLink(ctx.name, 'nhap'); });
  const rename = () => askName('Đổi tên dự án', 'Lưu', ctx.name, async (to) => {
    await api('PUT', '/api/projects/name', { name: ctx.name, newName: to });
    if (to !== ctx.name) toast(`Đã đổi tên thành ${to}`);
    location.replace(projectLink(to, tab));
  }, {}, can.papers ? 'Phiếu mua, số tồn và phiếu nhập, xuất của dự án đổi theo tên mới.' : 'Số tồn và phiếu nhập, xuất của dự án đổi theo tên mới.');
  const close = guard(async () => {
    await api('PUT', '/api/projects', { name: ctx.name, closed: !ctx.project.closed });
    await ctx.reload();
    toast(ctx.project.closed ? 'Đã chuyển vào mục Đã xong' : 'Đã mở lại dự án');
  });
  const restore = guard(async () => {
    const old = (await api('GET', '/api/trash/projects')).find((p) => projectKey(p.name) === projectKey(ctx.name));
    if (!old) throw new Error('Dự án này không có trong thùng rác.');
    await api('POST', `/api/trash/projects/${old.id}/restore`, {});
    await ctx.reload();
    toast('Đã khôi phục dự án');
  });
  const remove = guard(async () => {
    if (!await read1()) return;
    const { requests: list, rows, wait } = ctx.project;
    const states = Object.entries(REQUEST_STATUS).map(([s, label]) => [list.filter((r) => shownStatus(r) === s).length, label]).filter(([n]) => n).map(([n, label]) => `${n} ${label.toLowerCase()}`).join(', ');
    const message = h('div', { class: 'kho-stack' }, h('p', {}, h('b', {}, ctx.name)),
      rows.length > 0 && h('p', {}, `Kho còn ${rows.length} món của dự án này. Số hàng và lịch sử nhập xuất giữ nguyên, xem ở danh sách dự án, mục "Đã xóa, còn sổ kho".`),
      wait && h('p', { class: 'warn-text' }, icon('alert'), `Có ${wait.count} yêu cầu xuất đang chờ, xóa dự án không hủy các yêu cầu này.`),
      list.length > 0 && h('p', {}, `${list.length} phiếu mua của dự án (${states}) cũng vào thùng rác, và không còn trong Cần mua.`),
      h('p', { class: 'muted' }, 'Khôi phục được ở Cài đặt, mục Thùng rác.'));
    if (!await confirmBox('Xóa dự án này?', message, list.length ? `Xóa dự án và ${list.length} phiếu mua` : 'Xóa dự án')) return;
    await api('DELETE', '/api/projects', { name: ctx.name, withRequests: list.length > 0 });
    toast('Đã xóa dự án', { action: 'Hoàn tác', onAction: guard(async () => { await restore(); location.hash = projectLink(ctx.name); }) });
    location.hash = '#/';
  });

  if (!await read1(read) || !here()) return;
  const papers = can.papers && !ctx.gone && Boolean(ctx.name || ctx.project.requests.length);
  const at = TABS[tab] && (tab !== 'phieu' || papers) ? tab : papers ? 'phieu' : 'kho';
  const part = TABS[at][1](ctx);
  const draw = () => {
    const { project, rows, docs } = ctx;
    const { requests } = project;
    const counts = { phieu: requests.length, kho: rows.length, nhap: docs.filter((d) => !d.cancelledAt).length, xuat: project.wait?.count || 0 };
    const got = requests.some((r) => r.received > 0) || role !== 'buy' ? ` · nhận ${sum(requests, 'received')}` : '';
    head.replaceChildren(
      h('div', {}, h('a', { class: 'back', href: '#/' }, icon('back'), 'Dự án'),
        h('h1', {}, ctx.name || NO_PROJECT),
        h('p', {}, ctx.gone ? 'Dự án đã xóa, sổ kho vẫn còn.' : !ctx.name ? 'Hàng không thuộc dự án nào, gồm tồn đầu lấy từ Google Sheet.' : papers ? `${requests.length} phiếu · về ${sum(requests, 'done')}${got} / ${sum(requests, 'need')} món${costOfAll(requests) && ` · ${costOfAll(requests)}`}` : project.closed ? 'Đã đánh dấu xong.' : '')),
      h('div', { class: 'right' }, part.tools,
        ctx.gone && can.ask && h('button', { type: 'button', class: 'btn', onclick: restore }, icon('history'), 'Khôi phục dự án'),
        !ctx.gone && moreMenu([can.edit && textBtn('sheet', role === 'buy' ? 'Mở phiếu Excel' : 'Mở file Excel', 'Tạo phiếu từ file, hoặc cập nhật phiếu đã có', guard(() => openFile(ctx.name))),
          ...(part.more || []), ...(ctx.name ? [can.ask && textBtn('edit', 'Đổi tên', 'Đổi tên dự án', rename), can.edit && textBtn('check', project.closed ? 'Mở lại' : 'Đánh dấu xong', project.closed ? 'Mở lại dự án' : 'Đánh dấu xong dự án', close), can.ask && textBtn('trash', 'Xóa dự án', 'Xóa dự án', remove, 'del')] : [])].filter(Boolean), { cls: `btn${can.edit || (can.ask && ctx.name) ? '' : ' phone-only'}` }),
        !ctx.gone && can.store && h('button', { type: 'button', class: 'btn primary', title: 'Nhập hàng nhà cung cấp vừa giao', onclick: receive }, icon('truck'), 'Nhập hàng'),
        at === 'phieu' && can.edit && h('button', { type: 'button', class: 'btn primary', onclick: ctx.add }, icon('plus'), 'Phiếu mới')));
    bar.replaceChildren(...Object.entries(TABS).filter(([k]) => k !== 'phieu' || papers).map(([k, [label]]) => h('a', { href: projectLink(ctx.name, k), class: k === at ? 'on' : '', 'aria-current': k === at ? 'page' : null }, label, counts[k] > 0 && h('b', { class: k === 'xuat' ? 'wait' : '', title: k === 'xuat' ? 'Yêu cầu đang chờ xuất' : null }, counts[k]))));
    part.draw();
  };
  draw();
  root.replaceChildren(h('div', { class: 'page' }, head, bar, at === 'nhap' && slipPanel(ctx.name), part.node));
  // Máy khác vừa nhập, vừa gửi yêu cầu xuất: lấy số mới. Thẻ phiếu mua giữ như trước, chỉ đọc lại khi mở trang.
  if (at !== 'phieu') onKho(bar, guard(ctx.reload));
}
