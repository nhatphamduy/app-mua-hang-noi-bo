// Phiếu thủ kho chụp gửi qua Zalo: trang đang mở ở vai trò Thủ kho tự hỏi có phiếu mới không, rồi tự mở cửa sổ Nhập hàng với ảnh đó.
import { h, icon, textBtn, moreMenu, api, toast, fold, openDialog, confirmBox } from './util.js';
import { can } from './session.js';
import { groupProjects, projectLink } from './status.js';
import { receiveDialog } from './receive.js';
import { NO_PROJECT, empty, guard, khoChanged } from './kho-parts.js';

const EVERY_MS = 3000;
/** Chưa nối bot và không có phiếu nào chờ thì hỏi thưa hơn. */
const QUIET_MS = 20_000;
const TYPING_MS = 15_000;
/** Mã của màn hình này, đổi mỗi lần tải trang: để máy chủ chỉ cho một màn hình mở một phiếu. */
const SCREEN = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const fileOf = (id) => `/api/kho/slips/${id}/file`;
const clock = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const dayOf = (ms) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? '' : ` ngày ${d.getDate()}/${d.getMonth() + 1}`; };
const sentBy = (x) => `${x.sender || 'Thủ kho'} gửi lúc ${clock(x.at)}${dayOf(x.at)}`;

let list = [];
/** Phiếu màn hình này đang mở: { id, project, move(dự án mới) }. */
let now = null;
let telling = false;
let touched = Date.now();
let timer = null;
let asking = false;
const seen = new Set();
const panels = new Set();
const title = document.title;

const typing = () => document.activeElement?.matches?.('input,textarea,select') && Date.now() - touched < TYPING_MS;
const busy = () => Boolean(now || document.querySelector('dialog[open]') || typing());
const tell = (path, body) => fetch(`/api/kho/slips/${path}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ screen: SCREEN, ...body }) }).catch(() => {});
const drawPanels = () => { for (const p of [...panels]) p(); };

async function poll() {
  clearTimeout(timer);
  if (asking) return;
  let every = QUIET_MS;
  if (can.keep) {
    asking = true;
    telling = true;
    try {
      const q = new URLSearchParams({ screen: SCREEN, idle: Date.now() - touched, ...(busy() && { busy: '' }), ...(document.hidden && { hidden: '' }), ...(now && { hold: now.id }) });
      const got = await api('GET', `/api/kho/slips?${q}`);
      if (got.on || got.list.length) every = EVERY_MS;
      take(got);
    } catch { /* mất mạng, chưa đăng nhập hay app đang mở lại: lần sau hỏi tiếp */ } finally { asking = false; }
  } else if (telling) {
    telling = false;
    list = [];
    drawPanels();
    tell('bye');
  }
  clearTimeout(timer);
  timer = setTimeout(poll, every);
}

function take(got) {
  const changed = JSON.stringify(list) !== JSON.stringify(got.list);
  list = got.list;
  const ready = list.filter((x) => x.project !== null && !x.parked && x.held !== 'other');
  const fresh = ready.filter((x) => !seen.has(x.id));
  for (const x of fresh) seen.add(x.id);
  if (fresh.length && document.hidden) document.title = 'Có phiếu mới từ Zalo';
  if (changed) drawPanels();
  if (now) {
    const mine = list.find((x) => x.id === now.id);
    // Thủ kho nhắn "đổi sang" trong Zalo khi cửa sổ đang mở: đổi ngay trong cửa sổ, các dòng đã sửa còn nguyên.
    if (mine && mine.project !== null && mine.project !== now.project) { now.project = mine.project; now.move?.(mine.project); toast(`Phiếu chuyển sang ${mine.project || NO_PROJECT}`); }
  }
  const x = got.open && list.find((y) => y.id === got.open);
  if (x && !busy()) open(x);
  else if (fresh.length && busy() && fresh.some((y) => y.id !== now?.id)) toast('Có phiếu mới từ Zalo, xong việc này thì app mở');
}

/** Mở cửa sổ Nhập hàng cho một phiếu, đúng dự án của nó, và đọc ảnh luôn. */
async function open(x) {
  now = { id: x.id, project: x.project, move: null };
  let ok = false;
  try {
    location.hash = projectLink(x.project, 'nhap');
    const res = await fetch(fileOf(x.id));
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Không tải được ảnh phiếu.');
    const file = new File([await res.blob()], x.pdf ? 'phieu.pdf' : 'phieu', { type: res.headers.get('content-type') || '' });
    ok = await receiveDialog({
      project: now.project,
      slip: {
        id: x.id, file, from: `Ảnh từ Zalo, ${sentBy(x)}`,
        onMove(fn) { now.move = fn; },
        async move() {
          const to = await pickProject(now.project);
          if (to === undefined || to === now.project) return;
          await api('POST', `/api/kho/slips/${x.id}/project`, { project: to });
          now.project = to;
          now.move?.(to);
        },
      },
    });
  } catch (e) { toast(e.message, { bad: true }); }
  const { id, project } = now;
  now = null;
  if (ok) { list = list.filter((y) => y.id !== id); if (location.hash !== projectLink(project, 'nhap')) location.hash = projectLink(project, 'nhap'); } else await tell(`${id}/leave`);
  drawPanels();
  khoChanged();
  poll();
}

/** Chọn dự án trong app. Trả về tên, '' là Kho chung, undefined là không chọn. */
async function pickProject(current = null) {
  const [requests, saved] = await Promise.all([api('GET', '/api/requests'), api('GET', '/api/projects')]);
  const names = [...groupProjects(requests, saved).filter((p) => p.name).sort((a, b) => a.closed - b.closed).map((p) => p.name), ''];
  return new Promise((resolve) => {
    let picked;
    const box = h('div', { class: 'kho-found' });
    const find = h('input', { class: 'in', type: 'search', placeholder: 'Gõ tên dự án', 'aria-label': 'Tìm dự án', oninput: () => draw() });
    const dlg = openDialog('Phiếu này của dự án nào?', 'mid', h('div', { class: 'kho-stack' }, h('div', { class: 'search' }, icon('search'), find), box));
    const draw = () => {
      const q = fold(find.value).split(/\s+/).filter(Boolean);
      const shown = names.filter((n) => q.every((w) => fold(n || NO_PROJECT).includes(w)));
      box.replaceChildren(...(shown.length ? shown.slice(0, 60).map((n) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { picked = n; dlg.close(); } }, h('span', { class: 'grow' }, h('b', {}, n || NO_PROJECT)), n === current && h('span', { class: 'pill' }, 'Đang chọn'))) : [empty('search', 'Không có dự án này')]));
    };
    dlg.addEventListener('close', () => resolve(picked));
    draw();
    if (matchMedia('(pointer: fine)').matches) find.focus();
  });
}

const row = (x) => {
  const place = guard(async () => {
    const to = await pickProject(x.project);
    if (to === undefined || to === x.project) return;
    await api('POST', `/api/kho/slips/${x.id}/project`, { project: to });
    seen.add(x.id);
    await poll();
  });
  const enter = guard(async () => {
    if (now) return;
    now = { id: x.id, project: x.project, move: null };
    try { await api('POST', `/api/kho/slips/${x.id}/take`, { screen: SCREEN }); } catch (e) { now = null; throw e; }
    await open(x);
  });
  const drop = guard(async () => {
    if (!await confirmBox('Bỏ phiếu này?', 'App xóa ảnh này khỏi danh sách chờ, không ghi gì vào kho. Muốn nhập thì phải gửi lại ảnh.', 'Bỏ phiếu')) return;
    await api('DELETE', `/api/kho/slips/${x.id}`);
    await poll();
  });
  const other = x.held === 'other';
  return h('div', { class: 'zslip' },
    x.pdf ? h('a', { class: 'zslip-pic', href: fileOf(x.id), target: '_blank', rel: 'noopener', title: 'Xem file PDF' }, icon('file')) : h('button', { type: 'button', class: 'zslip-pic', title: 'Xem ảnh', 'aria-label': 'Xem ảnh phiếu', onclick: () => openDialog('Ảnh phiếu giao hàng', 'wide', h('img', { class: 'slip-full', src: fileOf(x.id), alt: 'Ảnh phiếu giao hàng' })) }, h('img', { src: fileOf(x.id), alt: '', loading: 'lazy' })),
    h('div', { class: 'grow' }, h('b', {}, x.project === null ? 'Chưa có dự án' : x.project || NO_PROJECT), h('small', {}, sentBy(x)),
      other && h('small', {}, 'Đang mở ở máy khác'), x.small && h('small', { class: 'warn-text' }, 'Ảnh nhỏ, app có thể đọc sai')),
    !other && (x.project === null ? h('button', { type: 'button', class: 'btn primary', onclick: place }, 'Chọn dự án') : h('button', { type: 'button', class: 'btn primary', onclick: enter }, icon('truck'), 'Nhập hàng')),
    !other && moreMenu([x.project !== null && textBtn('box', 'Đổi dự án', 'Chuyển phiếu sang dự án khác', place), textBtn('trash', 'Bỏ phiếu', 'Bỏ ảnh này, không nhập', drop, 'del')].filter(Boolean), { label: '', title: 'Việc khác với phiếu này' }));
};
/** Khung các phiếu đang chờ. project: chỉ của dự án đó; không ghi thì mọi phiếu. Không có phiếu nào thì khung ẩn. */
export function slipPanel(project) {
  const box = h('section', { class: 'zslips', hidden: true });
  let last = '';
  const draw = () => {
    if (last && !box.isConnected) { panels.delete(draw); return; }
    const shown = can.keep ? list.filter((x) => x.held !== 'here' && (project === undefined || x.project === project)) : [];
    const key = JSON.stringify(shown);
    if (key === last) return;
    last = key;
    box.hidden = !shown.length;
    box.replaceChildren(h('h2', {}, icon('image'), `Phiếu từ Zalo đang chờ nhập (${shown.length})`), ...shown.map(row));
  };
  panels.add(draw);
  draw();
  return box;
}

/** Gọi một lần khi mở trang. */
export function watchSlips() {
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = Date.now(); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { document.title = title; touched = Date.now(); } poll(); });
  addEventListener('pagehide', () => { if (telling) tell('bye', { hold: now?.id }); });
  // Đổi vai trò, vừa đăng nhập: hỏi lại ngay.
  addEventListener('dnmh-rights', () => poll());
  poll();
}
