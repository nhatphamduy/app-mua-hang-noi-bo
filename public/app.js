import { h, icon, api, toast, today, openDialog } from './util.js';
import { loadCatalog, catalogView, fillDatalist, fetchPendingImages } from './catalog.js';
import { findLostImages, lostDialog, lostImages } from './lost-images.js';
import { loadStock } from './stock.js';
import { loadHistory, suppliers } from './history.js';
import { editorView } from './editor.js';
import { buyerView } from './buyer.js';
import { projectsView, projectView } from './projects.js';
import { mountChat, setChatFallback } from './ai.js';
import { me, can, loadMe, askLogin, logout } from './session.js';
import { approvalBox, approveView, reviewView } from './approve.js';
import { toBuyView } from './tobuy.js';
import { settingsView } from './settings.js';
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

// Vai trò chỉ đổi cách hiển thị, không phải phân quyền.
let role = localStorage.getItem('dnmh-role') === 'buy' ? 'buy' : 'request';
/** Người mua mở app hay đổi vai ở trang đầu thì vào thẳng Cần mua; mục Dự án vẫn bấm được. */
const toBuyIfHome = () => { if (role === 'buy' && ['', '#', '#/'].includes(location.hash)) history.replaceState(null, '', '#/to-buy'); };
const drawRole = () => { for (const b of document.querySelectorAll('[data-role]')) b.setAttribute('aria-pressed', String(b.dataset.role === role)); };
for (const b of document.querySelectorAll('[data-role]')) {
  b.prepend(icon(b.dataset.role === 'buy' ? 'cart' : 'pen'));
  b.addEventListener('click', async () => {
    if (role === b.dataset.role) return;
    const before = role;
    role = b.dataset.role;
    drawRole();
    // Trang Theo dõi là của người đề nghị; sang vai trò mua thì mở phiếu đó ở màn hình mua hàng.
    if (role === 'buy' && location.hash.startsWith('#/track/')) history.replaceState(null, '', location.hash.replace('track', 'request'));
    toBuyIfHome();
    if (await route() === false) role = before;
    localStorage.setItem('dnmh-role', role);
    drawRole();
  });
}
drawRole();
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
    const results = await openMany(files, { buying: role === 'buy' });
    await route();
    await openedDialog(results);
    return;
  }
  const [file] = files;
  if (!file) return;
  const id = await openOwnFile(file, await api('GET', '/api/requests'), { buying: role === 'buy' });
  // Phiếu đã gửi mà mở lại file là để xem người mua làm tới đâu.
  if (id) location.hash = `#/${role !== 'buy' && (await api('GET', `/api/requests/${id}`)).sentAt ? 'track' : 'request'}/${id}`;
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
    drafts.length > 0 && (role === 'buy' ? h('div', { class: 'ask-foot' }, send) : h('p', { class: 'muted' }, 'Phiếu mới mở đang ở mức soạn. Bấm "Gửi mua hàng" trong phiếu thì món mới vào Cần mua.')));
}

const PAGES = new Set(['catalog', 'to-buy', 'orders', 'approve', 'settings']);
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
  const [, page, id, action] = location.hash.split('/');
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('on', a.dataset.nav === (page === 'review' ? 'approve' : page === 'order' ? 'orders' : PAGES.has(page) ? page : 'requests'));
  try {
    await loadDepartments();
    if (page === 'catalog') {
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
      const buying = role === 'buy' && !action && request.lines.some((l) => l.name);
      leave = buying ? buyerView(view, topActions, request) : editorView(view, topActions, request, config, action === 'ai' ? pendingRows : action === 'import' && (pendingFile || true));
      project = request.header.project;
      pendingFile = null;
      pendingRows = null;
      // Người mua chỉ đánh dấu đặt, về được sau khi phiếu đã gửi, nên gửi xong thì vẽ lại màn hình.
      topActions.prepend(sendBox(request, () => { if (buying) route(); }, buying), approvalBox(request));
    } else {
      const tools = { role, newRequest, openFile };
      project = page === 'project' ? decodeURIComponent(id || '') : '';
      tools.read = await rememberPeople();
      if (turn !== routing) return;
      if (page === 'project') await projectView(view, decodeURIComponent(id || ''), tools);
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

/** Hiện đúng phần người này được dùng. Chỉ có một trong hai vai trò thì không cần nút đổi. */
function applyRights() {
  if (!can.buy) role = 'request'; else if (!can.request) role = 'buy';
  document.querySelector('.role').hidden = !(can.buy && can.request);
  document.querySelector('[data-nav=approve]').hidden = !can.approve;
  drawRole();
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
toBuyIfHome();
await route();

// Đọc kho một lần để danh mục đủ món, rồi tải ảnh mẫu ở nền.
await api('GET', '/api/stock').catch(() => {});
const added = !can.edit ? 0 : await fetchPendingImages().catch(() => 0);
if (added) {
  await loadCatalog().catch(() => {});
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) catalogView(view);
  toast(`Đã tải ${added} ảnh mẫu`);
}

if (can.edit && await findLostImages().catch(() => 0)) {
  const redraw = () => { if (location.hash === '#/catalog') catalogView(view); };
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) redraw();
  toast(`Tìm lại được ảnh cho ${lostImages.length} món đang thiếu ảnh`, { action: 'Xem', onAction: () => lostDialog(redraw) });
}

watchUpdates(async () => {
  await loadCatalog().catch(() => {});
  if (location.hash === '#/catalog' && !document.querySelector('dialog[open]') && !view.contains(document.activeElement)) catalogView(view);
});
