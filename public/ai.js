import { h, icon, iconBtn, api, toast, fold, openDialog } from './util.js';
import { codeKey, matchLine, nameOf } from './match.js';
import { catalog, findVariant, loadCatalog } from './catalog.js';
import { reviewList } from './import.js';
import { me, can } from './session.js';

const KEY_PAGE = 'https://aistudio.google.com/apikey';
const OPEN = 'dnmh-chat-open';
const SAVED = 'dnmh-chat';
const EXAMPLES = ['Tủ điện 1 PLC, 2 trục servo 750W, 8 cảm biến, nguồn 24V', 'So sánh các loại cảm biến vùng trong danh mục'];

/**
 * Nơi nhận món khi bấm thêm: { id, label, add(rows) }. Phiếu đang mở tự đăng ký; không có phiếu nào thì app tạo phiếu mới.
 * add trả về số phiếu đã thêm vào.
 */
let target = null;
let fallback = null;
export function setChatTarget(x) { target = x; draw(); }
export function setChatFallback(x) { fallback = x; }

// messages: { role: 'user' | 'ai', text, items, ask, addedTo }. added: các món đã thêm vào phiếu từ cuộc chat này.
let state = { messages: [], added: [] };
let ready = null;
let busy = false;
let failed = '';
let turn = 0;
let panel;
let log;
let input;
let send;

const save = () => { try { sessionStorage.setItem(SAVED, JSON.stringify({ user: me.user?.id ?? null, ...state })); } catch { /* đầy bộ nhớ thì chỉ mất khi tải lại trang */ } };
/** Cuộc chat còn khi chuyển trang và tải lại trang, mất khi đóng thẻ trình duyệt hoặc khi người khác đăng nhập. */
function restore() {
  try {
    const { user, messages, added } = JSON.parse(sessionStorage.getItem(SAVED)) || {};
    if (user === (me.user?.id ?? null) && Array.isArray(messages)) state = { messages, added: added || [] };
  } catch { /* chưa chat lần nào */ }
}

export const isChatOpen = () => document.body.classList.contains('chat-open');
export function showChat(open = true) {
  if (!panel || !can.edit) return;
  document.body.classList.toggle('chat-open', open);
  panel.hidden = !open;
  document.getElementById('chat-toggle').setAttribute('aria-pressed', String(open));
  localStorage.setItem(OPEN, open ? '1' : '');
  if (!open) return;
  if (ready === null) checkKey(); else draw();
  input.focus();
}
async function checkKey() {
  try { ({ ready } = await api('GET', '/api/ai')); } catch (e) { toast(e.message, { bad: true }); }
  draw();
}

/** Gắn cửa sổ chat vào trang, gọi một lần khi mở app. */
export function mountChat() {
  const toggle = document.getElementById('chat-toggle');
  toggle.hidden = !can.edit;
  if (!can.edit) { if (panel) { panel.hidden = true; document.body.classList.remove('chat-open'); } return; }
  if (panel) return;
  toggle.prepend(icon('spark'));
  toggle.addEventListener('click', () => showChat(!isChatOpen()));
  restore();
  log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  input = h('textarea', { class: 'in', rows: 2, maxlength: 6000, placeholder: 'Nhắn cho AI…', 'aria-label': 'Nhắn cho AI', onkeydown: (e) => {
    // isComposing: đang gõ dở một chữ có dấu thì Enter là để chốt chữ, không phải để gửi.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
  } });
  send = h('button', { type: 'button', class: 'btn primary', 'aria-label': 'Gửi', title: 'Gửi (Enter), xuống dòng (Shift + Enter)', onclick: () => ask() }, icon('up'));
  panel = h('aside', { id: 'chat', class: 'chat', 'aria-label': 'Chat AI', hidden: true, onkeydown: (e) => { if (e.key === 'Escape' && !e.isComposing) { showChat(false); toggle.focus(); } } },
    h('div', { class: 'chat-head' }, icon('spark'), h('h2', {}, 'Chat AI'),
      iconBtn('plus', 'Chat mới', () => { turn += 1; busy = false; failed = ''; state = { messages: [], added: [] }; save(); draw(); input.focus(); }),
      can.admin && iconBtn('key', 'Đổi khóa AI', () => { ready = false; draw(); }),
      iconBtn('close', 'Ẩn chat', () => showChat(false))),
    log, h('div', { class: 'chat-foot' }, input, send));
  document.body.append(panel);
  // Thanh trên có thể xuống dòng khi nhiều nút, nên cửa sổ chat luôn bắt đầu ngay dưới nó.
  const bar = document.querySelector('.topbar');
  const fit = () => { panel.style.top = `${bar.offsetHeight}px`; };
  if (globalThis.ResizeObserver) new ResizeObserver(fit).observe(bar);
  if (localStorage.getItem(OPEN)) {
    const focused = document.activeElement;
    showChat(true);
    // Chat mở sẵn từ lần trước thì không giành con trỏ của trang.
    if (focused && focused !== document.body) focused.focus(); else input.blur();
  }
}

async function ask(again = false) {
  const text = input.value.trim();
  if (busy || !ready || (!again && !text)) return;
  if (!again) {
    state.messages.push({ role: 'user', text });
    input.value = '';
  }
  busy = true;
  failed = '';
  const mine = ++turn;
  save();
  draw();
  try {
    const answer = await api('POST', '/api/ai/chat', { messages: state.messages.map(({ role, text: t, items }) => ({ role, text: t, items })) });
    if (mine !== turn) return;
    if (answer.items.some((x) => x.variantId && !findVariant(x.variantId).variant)) await loadCatalog().catch(() => {});
    if (mine !== turn) return;
    state.messages.push({ role: 'ai', text: answer.reply, items: answer.items.map(named), ask: answer.ask });
  } catch (e) {
    if (mine !== turn) return;
    failed = e.message;
  }
  busy = false;
  save();
  draw();
}
/** Món có trong danh mục thì hiện đúng tên, hãng, mã của danh mục. */
function named(x) {
  const { device, variant } = findVariant(x.variantId);
  return variant ? { ...x, name: nameOf(device, variant), brand: variant.brand, code: variant.code, spec: variant.spec, unit: device.unit || x.unit } : { ...x, variantId: null };
}

const keyOf = (x) => (x.variantId ? `#${x.variantId}` : codeKey(x.code) || fold(x.name).trim());
/** Mở bảng xem lại rồi mới thêm. Món đã thêm vào chính phiếu này ở lượt trước thì chỉ lấy phần chênh, để không cộng hai lần. */
async function review(message) {
  const to = target || fallback;
  if (!catalog.devices.length) await loadCatalog();
  const rows = message.items.map((x) => {
    const { device, variant } = findVariant(x.variantId);
    const before = state.added.filter((a) => a.requestId === to.id && a.key === keyOf(x)).reduce((n, a) => n + a.qty, 0);
    const left = Math.round((x.qty - before) * 1e6) / 1e6;
    const line = { name: x.name, brand: x.brand, code: x.code, spec: x.spec, unit: x.unit, qty: before && left > 0 ? left : x.qty, sets: 1 };
    const known = before ? { skip: left <= 0, why: left > 0 ? `Phiếu đã có ${before}, thêm phần còn thiếu` : left < 0 ? `Phiếu đã có ${before}, muốn bớt thì sửa trong phiếu` : `Đã thêm ${before} ở lượt trước` } : { why: x.why };
    if (variant) return { line, ...known, state: 'ok', label: 'AI chọn', options: [], pick: { d: device, v: variant } };
    const m = matchLine(line, catalog.devices);
    // Kể cả khi trùng mã, món AI tự viết ra vẫn để người dùng xác nhận.
    return { line, ...known, state: m.options.length ? 'ask' : 'new', options: m.options, pick: m.options.length ? undefined : null };
  });
  const body = h('div', { class: 'ai' });
  const dlg = openDialog(`Thêm vào ${to.label}`, '', body);
  // rows giữ nguyên thứ tự với message.items, nên tìm lại được món của từng dòng đã chọn.
  reviewList(dlg, body, '', async (chosen) => {
    try {
      const requestId = await to.add({ rows: chosen });
      for (const { line } of chosen) {
        const item = message.items[rows.findIndex((x) => x.line === line)];
        state.added.push({ requestId, key: keyOf(item), qty: line.qty });
      }
      message.addedTo = requestId;
      save();
      draw();
    } catch (e) { toast(e.message, { bad: true }); }
  }).set(rows, 'Danh sách đang trống');
}

function keyForm() {
  if (!can.admin) return [h('p', { class: 'chat-note' }, 'App chưa có khóa AI. Hãy nhờ người quản trị mở chat và dán khóa.')];
  const key = h('input', { class: 'in', type: 'password', autocomplete: 'off', placeholder: 'Dán khóa vào đây', 'aria-label': 'Khóa Gemini' });
  return [h('form', { class: 'ai-key', onsubmit: async (e) => {
    e.preventDefault();
    try { await api('PUT', '/api/ai', { key: key.value }); ready = true; draw(); input.focus(); } catch (x) { toast(x.message, { bad: true }); }
  } },
  h('ol', {}, h('li', {}, h('a', { class: 'btn', href: KEY_PAGE, target: '_blank', rel: 'noopener noreferrer' }, icon('key'), 'Lấy khóa miễn phí')), h('li', {}, key),
    h('li', {}, h('button', { class: 'btn primary' }, icon('check'), 'Lưu'), ' ', h('button', { type: 'button', class: 'btn', onclick: checkKey }, 'Để sau'))))];
}
const warning = () => h('p', { class: 'warn-text' }, icon('alert'), 'Gói miễn phí: Google có thể đọc và dùng nội dung bạn gửi. Đừng ghi tên khách hàng, dự án hay thông tin mật. App gửi kèm tên, hãng, mã, quy cách trong danh mục, không gửi tồn kho, giá, phiếu.');

function listCard(m, latest) {
  const to = target || fallback;
  const rows = h('ul', {}, m.items.map((x) => h('li', {}, h('b', { class: x.qty > 0 ? '' : 'bad' }, x.qty || '?'), h('span', {}, x.name, h('small', {}, [x.brand, x.code].filter(Boolean).join(' · '), !x.variantId && ' · chưa có trong danh mục')))));
  return h('details', { class: 'chat-list', open: latest }, h('summary', {}, `${m.items.length} món${latest ? '' : ', bản cũ'}`), rows,
    m.addedTo ? h('a', { class: 'chat-done', href: `#/request/${m.addedTo}` }, icon('check'), `Đã thêm vào phiếu #${m.addedTo}`)
      : latest && to && h('button', { type: 'button', class: 'btn primary', onclick: () => review(m).catch((e) => toast(e.message, { bad: true })) }, icon('plus'), `Xem lại, thêm vào ${to.label}`));
}

function draw() {
  if (!panel || panel.hidden) return;
  input.disabled = !ready;
  send.disabled = !ready || busy;
  if (!ready) { log.replaceChildren(...(ready === null ? [] : keyForm()), warning()); return; }
  const { messages } = state;
  const latest = messages.findLast((m) => m.items?.length);
  log.replaceChildren(...[
    warning(),
    !messages.length && h('div', { class: 'chat-start' }, h('p', {}, 'Mô tả thứ bạn cần mua, rồi nhắn tiếp để thêm, bớt, đổi món.'),
      EXAMPLES.map((x) => h('button', { type: 'button', class: 'btn', onclick: () => { input.value = x; input.focus(); } }, x))),
    ...messages.map((m) => h('div', { class: `msg ${m.role}` }, m.text && h('p', {}, m.text), m.items?.length > 0 && listCard(m, m === latest), m.ask?.length > 0 && h('ul', { class: 'chat-ask' }, m.ask.map((q) => h('li', {}, q))))),
    busy && h('div', { class: 'msg ai wait' }, h('p', {}, 'Đang nghĩ…')),
    failed && h('div', { class: 'msg fail' }, h('p', {}, failed), h('button', { type: 'button', class: 'btn', onclick: () => ask(true) }, icon('refresh'), 'Thử lại')),
  ].filter(Boolean));
  log.scrollTop = log.scrollHeight;
}
