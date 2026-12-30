import { h, icon, api, toast, today, openDialog } from './util.js';
import { loadCatalog, catalogView, fillDatalist, fetchPendingImages } from './catalog.js';
import { findLostImages, lostDialog, lostImages } from './lost-images.js';
import { loadStock } from './stock.js';
import { loadHistory, suppliers } from './history.js';
import { editorView } from './editor.js';
import { buyerView } from './buyer.js';
import { projectsView, projectView } from './projects.js';
import { mountChat, setChatFallback } from './ai.js';
import { me, can, work, mayEdit, loadMe, askLogin, logout } from './session.js';
import { WORK, homeOf } from './roles.js';
import { approvalBox, approveView, reviewView } from './approve.js';
import { toBuyView } from './tobuy.js';
import { settingsView } from './settings.js';
import { countIssues } from './warehouse.js';
import { watchSlips } from './slip-inbox.js';
import { sendBox } from './send.js';
import { trackView } from './track.js';
import { loadDepartments } from './departments.js';
import { ordersView, orderView } from './orders.js';
import { mountTips } from './tip.js';
import { openOwnFile, openMany, pickExcel } from './open-file.js';
import { watchUpdates } from './updates.js';

const view = document.getElementById('view');
const topActions = document.getElementById('top-actions');
export const config = {};
let leave = null;

/** Mở app thì vào thẳng trang của vai trò đang dùng, ví dụ người mua vào Cần mua; mục Dự án vẫn bấm được. */
const startAtHome = () => { if (['', '#', '#/'].includes(location.hash)) history.replaceState(null, '', homeOf(work.role)); };
for (const a of document.querySelectorAll('[data-icon]')) a.prepend(icon(a.dataset.icon));
mountTips();

const waiting = document.getElementById('nav-waiting');
/** Trả về [phiếu, dự án] để trang nào cần thì dùng luôn. */
async function rememberPeople() {
  const [requests, projects] = await Promise.all([api('GET', '/api/requests'), api('GET', '/api/projects')]);
  waiting.textContent = requests.filter((r) => ['sent', 'changed'].includes(r.approval?.state)).length || '';
  const of = (...keys) => requests.flatMap((r) => keys.map((k) => r.header[k]));
  fillDatalist('dl-project', [...of('project'), ...projects.map((p) => p.name)]);
  fillDatalist('dl-person', of('requester', 'checker', 'approver'));
  fillDatalist('dl-position', of('position'));
  return [requests, projects];
}

/** Bao lâu hỏi lại một lần xem máy khác có đổi gì không. */
const ISSUES_MS = 20_000;
let pendingFile = null;
// Dự án của trang đang mở, để phiếu tạo từ chat AI vào đúng dự án.
let project = '';
let pendingRows = null;
/** Thông tin chung cho phiếu mới: người đề xuất, bộ phận của lần trước, ngày hôm nay. */
function newHeader(inProject = '') {
  let last = {};
  try { last = JSON.parse(localStorage.getItem('dnmh-me')) || {}; } catch { /* lần đầu dùng */ }
  return { ...last, project: inProject, date: today(), type: config.requestTypes[0] };
}
setChatFallback({
  id: null, label: 'phiếu mới', project: () => project, header: newHeader, refresh: () => { if (!leave) route(); },
  add: async ({ rows }) => { pendingRows = { rows }; return newRequest('/ai', null, project); },
  open(id, rows) { pendingRows = rows.length ? { rows } : null; location.hash = `#/request/${id}${rows.length ? '/ai' : ''}`; },
});
async function newRequest(then = '', file = null, inProject = '') {
  pendingFile = file;
  const r = await api('POST', '/api/requests', { header: newHeader(inProject), lines: [] });
  location.hash = `#/request/${r.id}${then}`;
  return r.id;
}

/** File do app xuất thì mở thẳng thành phiếu, file khác thì sang bước nhập có kiểm tra. */
async function openFile(inProject = '') {
  const files = await pickExcel();
  if (files.length > 1) {
    const results = await openMany(files, { buying: work.role === 'buy' });
    await route();
    await openedDialog(results);
    return;
  }
  const [file] = files;
  if (!file) return;
  const id = await openOwnFile(file, await api('GET', '/api/requests'), { buying: work.role === 'buy' });
  // Phiếu đã gửi mà mở lại file là để xem người mua làm tới đâu.
  if (id) location.hash = `#/${work.role !== 'buy' && (await api('GET', `/api/requests/${id}`)).sentAt ? 'track' : 'request'}/${id}`;
  else await newRequest('/import', file, inProject);
}

/** Kết quả mở nhiều file: phiếu nào mở được thì bấm vào để xem, file nào lỗi thì nói vì sao. */
async function openedDialog(results) {
  const done = results.filter((r) => r.id).length;
  const ids = new Set(results.map((r) => r.id));
  const drafts = (await api('GET', '/api/requests')).filter((r) => ids.has(r.id) && !r.sentAt);
  // Người mua nhận được file thì phiếu đã được gửi mua rồi: đưa hết vào Cần mua bằng một nút, không phải mở từng phiếu.
  const send = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    send.disabled = true;
    const failed = [];
    for (const r of drafts) try { await api('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version }); } catch (e) { failed.push(`Phiếu #${r.id}: ${e.message}`); }
    dlg.close();
    toast(failed.length ? failed.join(' ') : `Đã đưa ${drafts.length} phiếu vào Cần mua`, { bad: failed.length > 0 });
    if (location.hash === '#/to-buy') await route(); else location.hash = '#/to-buy';
  } }, icon('cart'), `Đưa ${drafts.length} phiếu vào Cần mua`);
  const dlg = openDialog(`Đã mở ${done} / ${results.length} file`, 'mid',
    h('ul', { class: 'opened' }, results.map((r) => h('li', {},
      r.id ? h('a', { href: `#/request/${r.id}`, onclick: () => dlg.close() }, r.name) : h('span', {}, r.name),
      r.error && h('small', {}, r.error)))),
    drafts.length > 0 && (work.role === 'buy' ? h('div', { class: 'ask-foot' }, send) : h('p', { class: 'muted' }, 'Phiếu mới mở đang ở mức soạn. Bấm "Gửi mua hàng" trong phiếu thì món mới vào Cần mua.')));
}

const PAGES = new Set(['catalog', 'to-buy', 'orders', 'approve', 'settings']);
/** Các trang của phiếu mua và đơn hàng, Thủ kho không dùng. Người vừa giữ kho vừa duyệt thì vẫn mở được phiếu cần duyệt. */
const PAPER_PAGES = new Set(['request', 'track', 'review', 'to-buy', 'orders', 'order']);
const noPapers = (page) => !can.papers && PAPER_PAGES.has(page) && !(page === 'review' && can.approve);
let routing = 0;
let here = location.hash;
/** Trả về false nếu phải ở lại vì phiếu đang mở chưa lưu được. */
async function route() {
  const turn = ++routing;
  const leaving = leave;
  try {
    if (leaving) await leaving();
  } catch (e) {
    if (turn !== routing) return false;
    // Rời đi lúc này là mất phần vừa sửa, nên giữ phiếu lại và để người dùng quyết định.
    const to = location.hash;
    history.replaceState(null, '', here || '#/');
    toast(`Phiếu chưa lưu được nên app giữ bạn ở lại. ${e.message}`, { bad: true, action: 'Vẫn rời đi', onAction: async () => { if (leave !== leaving) return; await leaving(true); leave = null; if (to === location.hash) route(); else location.hash = to; } });
    return false;
  }
  if (turn !== routing) return true;
  leave = null;
  const moved = here !== location.hash;
  here = location.hash;
  topActions.replaceChildren();
  const [, page, id, action, find] = location.hash.split('/');
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('on', a.dataset.nav === (page === 'review' ? 'approve' : page === 'order' ? 'orders' : PAGES.has(page) ? page : 'requests'));
  try {
    await loadDepartments();
    if (noPapers(page) || ['kho', 'nhap', 'xuat'].includes(page)) {
      // Địa chỉ cũ của ba danh sách kho chung, hay địa chỉ phiếu mua lưu từ vai trò khác.
      location.replace('#/');
    } else if (page === 'catalog') {
      // Số tồn lấy cái đang có, trang tự đọc lại Google Sheet ở nền, xem catchUpStock.
      await Promise.all([loadStock('now'), loadCatalog(), loadHistory(config.recentDays)]);
      if (turn === routing) catalogView(view);
    } else if (page === 'approve') {
      await approveView(view);
    } else if (page === 'review' && Number(id)) {
      await reviewView(view, topActions, Number(id));
    } else if (page === 'track' && Number(id)) {
      const off = await trackView(view, topActions, Number(id), { refresh: route });
      if (turn !== routing) return;
      leave = off;
    } else if (page === 'request' && Number(id) && !can.edit) {
      location.replace(`#/review/${Number(id)}`);
    } else if (page === 'to-buy') {
      // Lịch sử mua để gợi ý giá lần trước khi tạo đơn.
      await Promise.all([loadStock('now'), loadCatalog(), loadHistory(config.recentDays)]);
      fillDatalist('dl-supplier', suppliers());
      if (turn === routing) await toBuyView(view, { openFile: () => openFile().catch((e) => toast(e.message, { bad: true })) });
    } else if (page === 'orders') {
      await ordersView(view);
    } else if (page === 'order' && Number(id)) {
      // Giá lần trước và tên nhà cung cấp để gợi ý khi sửa đơn.
      await loadHistory(config.recentDays);
      fillDatalist('dl-supplier', suppliers());
      if (turn === routing) await orderView(view, topActions, Number(id));
    } else if (page === 'settings') {
      await settingsView(view, id);
    } else if (page === 'request' && Number(id)) {
      // Tên người, tên dự án để gợi ý khi gõ thì tới sau cũng được.
      rememberPeople().catch(() => {});
      const [request] = await Promise.all([api('GET', `/api/requests/${id}`), loadStock('now'), loadCatalog(), loadHistory(config.recentDays)]);
      if (turn !== routing) return;
      fillDatalist('dl-supplier', suppliers());
      if (action) { history.replaceState(null, '', `#/request/${id}`); here = location.hash; }
      // Phiếu chưa có món nào thì người mua cũng cần màn hình lập phiếu để thêm món.
      const buying = work.role === 'buy' && !action && request.lines.some((l) => l.name);
      leave = buying ? buyerView(view, topActions, request) : editorView(view, topActions, request, config, action === 'ai' ? pendingRows : action === 'import' && (pendingFile || true));
      project = request.header.project;
      pendingFile = null;
      pendingRows = null;
      // Người mua chỉ đánh dấu đặt, về được sau khi phiếu đã gửi, nên gửi xong thì vẽ lại màn hình.
      topActions.prepend(sendBox(request, () => { if (buying) route(); }, buying), approvalBox(request));
    } else {
      const tools = { role: work.role, newRequest, openFile };
      project = page === 'project' ? decodeURIComponent(id || '') : '';
      const [people, kho] = await Promise.all([rememberPeople(), api('GET', '/api/kho')]);
      tools.read = [...people, kho];
      if (turn !== routing) return;
      if (page === 'project') await projectView(view, decodeURIComponent(id || ''), action, { ...tools, find: decodeURIComponent(find || '') });
      else await projectsView(view, tools);
    }
    // Trang mới thì xem từ đầu; Cần mua tự về chỗ đang xem dở.
    if (moved && turn === routing && page !== 'to-buy') view.scrollTop = 0;
  } catch (e) {
    if (turn !== routing) return true;
    view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, h('h2', {}, 'Không mở được trang này'), h('p', {}, e.message), h('a', { class: 'btn', href: '#/' }, 'Về danh sách dự án'))));
  }
  return true;
}

/** Hiện đúng phần người này được dùng, theo quyền của tài khoản và vai trò đang chọn. */
function applyRights() {
  document.querySelector('[data-nav=approve]').hidden = !can.approve;
  for (const page of ['to-buy', 'orders']) document.querySelector(`[data-nav=${page}]`).hidden = !can.papers;
  const role = document.getElementById('role');
  role.hidden = !me.user && !work.role;
  role.lastChild.textContent = WORK.find(([k]) => k === work.role)?.[1] || (can.approve ? 'Người duyệt' : 'Chưa có');
  countIssues();
  mountChat();
  document.getElementById('account').replaceChildren(...(me.user ? [h('span', { class: 'who', title: me.user.username }, icon('user'), me.user.name), h('button', { type: 'button', class: 'link', onclick: () => logout().catch((e) => toast(e.message, { bad: true })) }, 'Đăng xuất')] : []));
}
addEventListener('dnmh-login', () => askLogin().then(() => { applyRights(); if (!leave) route(); }));
addEventListener('dnmh-rights', applyRights);
try {
  await loadMe();
  if (me.enabled && !me.user) await askLogin();
} catch (e) { toast(e.message, { bad: true }); }
applyRights();
try { Object.assign(config, await api('GET', '/api/config')); } catch (e) { toast(e.message, { bad: true }); }
addEventListener('hashchange', route);
startAtHome();
await route();
setInterval(countIssues, ISSUES_MS);
watchSlips();
// Điện thoại vừa mở khóa, hay vừa quay lại tab này, thì lấy số mới ngay.
document.addEventListener('visibilitychange', () => { if (!document.hidden) countIssues(); });

// Đọc kho một lần để danh mục đủ món, rồi tải ảnh mẫu ở nền.
await api('GET', '/api/stock').catch(() => {});
const added = !mayEdit() ? 0 : await fetchPendingImages().catch(() => 0);
if (added) {
  await loadCatalog().catch(() => {});
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) catalogView(view);
  toast(`Đã tải ${added} ảnh mẫu`);
}

if (mayEdit() && await findLostImages().catch(() => 0)) {
  const redraw = () => { if (location.hash === '#/catalog') catalogView(view); };
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) redraw();
  toast(`Tìm lại được ảnh cho ${lostImages.length} món đang thiếu ảnh`, { action: 'Xem', onAction: () => lostDialog(redraw) });
}

watchUpdates(async () => {
  await loadCatalog().catch(() => {});
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) catalogView(view);
});
