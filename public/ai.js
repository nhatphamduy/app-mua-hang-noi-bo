import { h, icon, iconBtn, api, dmy, toast, fold, openDialog } from './util.js';
import { checkPick, codeKey, matchLine, nameOf, sameItem } from './match.js';
import { total } from './status.js';
import { catalog, findVariant, loadCatalog } from './catalog.js';
import { reviewList } from './import.js';
import { me, can } from './session.js';
import { unitOf } from './units.js';

const KEY_PAGE = 'https://aistudio.google.com/apikey';
const OPEN = 'dnmh-chat-open';
const SAVED = 'dnmh-chat';
const WIDTH = 'dnmh-chat-rong';
const MIN = 300;
const NORMAL = 380;
/** Kéo hẹp hơn mức này thì ẩn hẳn khung chat. */
const SHUT = 200;
const EXAMPLES = ['Tủ điện 1 PLC, 2 trục servo 750W, 8 cảm biến, nguồn 24V', 'Tạo dự án Máy đóng gói, thêm phiếu Tủ điện chính'];
const DATA_EXAMPLES = ['Dự án nào đang trễ hàng?', 'Lần gần nhất mua aptomat giá bao nhiêu?'];

/**
 * Nơi nhận món khi bấm thêm: { id, label, add(rows), lines() }. lines: các dòng phiếu đang có. Phiếu đang mở tự đăng ký; không có phiếu nào thì app tạo phiếu mới.
 * add trả về số phiếu đã thêm vào. fallback còn có header(): thông tin chung cho phiếu mới; open(số, rows): mở phiếu rồi thêm món; project(): dự án đang xem.
 */
let target = null;
let fallback = null;
export function setChatTarget(x) { target = x; draw(); }
export function setChatFallback(x) { fallback = x; }

// messages: { role: 'user' | 'ai', text, items, ask, addedTo, plan, log, read, done, dropped }. plan: bản nháp AI soạn, log: số dòng nhật ký giữ bản nháp đó.
// added: các món đã thêm vào phiếu từ cuộc chat này.
let state = { messages: [], added: [] };
let ready = null;
// Công tắc "AI đọc dữ liệu" trong Cài đặt.
let reading = false;
export function setChatReading(on) { reading = on; draw(); }
let busy = false;
let failed = '';
let turn = 0;
let panel;
let bar;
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

/** Bề rộng khung chat: không hẹp quá để còn đọc được, không rộng quá để trang bên trái còn dùng được. */
const screenWidth = () => document.defaultView.innerWidth;
const widest = () => Math.max(MIN, screenWidth() - document.querySelector('.side').offsetWidth - 420);
const widthNow = () => Math.min(widest(), Math.max(MIN, Number(localStorage.getItem(WIDTH)) || NORMAL));
function resize(width, keep = true) {
  if (keep) localStorage.setItem(WIDTH, String(Math.round(Math.min(widest(), Math.max(MIN, width)))));
  document.body.style.setProperty('--chat-w', `${widthNow()}px`);
  bar.setAttribute('aria-valuenow', String(widthNow()));
  bar.setAttribute('aria-valuemax', String(widest()));
}
const isWide = () => widthNow() > NORMAL + 20;
/** Thanh ngăn giữa trang và khung chat: kéo chuột hoặc phím mũi tên để đổi bề rộng, bấm đúp để về cỡ thường. */
const splitter = () => h('div', { class: 'splitter', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': 'Bề rộng khung chat', 'aria-valuemin': MIN, title: 'Kéo để thu hẹp, mở rộng. Bấm đúp để về cỡ thường',
  ondblclick: () => resize(NORMAL),
  onkeydown: (e) => { const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key]; if (step) { e.preventDefault(); resize(widthNow() + step); } },
  onpointerdown: (e) => {
    if (e.button) return;
    e.preventDefault();
    const before = widthNow();
    const from = e.clientX;
    let width = before;
    bar.setPointerCapture?.(e.pointerId);
    document.body.classList.add('resizing');
    const move = (x) => { width = before + from - x.clientX; resize(width); };
    const stop = () => {
      bar.removeEventListener('pointermove', move);
      document.body.classList.remove('resizing');
      if (width < SHUT) { resize(before); showChat(false); }
    };
    bar.addEventListener('pointermove', move);
    for (const end of ['pointerup', 'pointercancel']) bar.addEventListener(end, stop, { once: true });
  } });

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
  try { ({ ready, data: reading } = await api('GET', '/api/ai')); } catch (e) { toast(e.message, { bad: true }); }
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
  bar = splitter();
  panel = h('aside', { id: 'chat', class: 'chat', 'aria-label': 'Chat AI', hidden: true, onkeydown: (e) => { if (e.key === 'Escape' && !e.isComposing) { showChat(false); toggle.focus(); } } },
    bar, h('div', { class: 'chat-head' }, icon('spark'), h('h2', {}, 'Chat AI'),
      iconBtn('plus', 'Chat mới', () => { turn += 1; busy = false; failed = ''; state = { messages: [], added: [] }; save(); draw(); input.focus(); }),
      can.admin && iconBtn('key', 'Đổi khóa AI', () => { ready = false; draw(); }),
      iconBtn('wide', 'Mở rộng hoặc thu nhỏ khung chat', () => resize(isWide() ? NORMAL : screenWidth() * 0.42)),
      iconBtn('close', 'Ẩn chat', () => showChat(false))),
    log, h('div', { class: 'chat-foot' }, input, send));
  document.body.append(panel);
  resize(0, false);
  addEventListener('resize', () => resize(0, false));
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
    const answer = await api('POST', '/api/ai/chat', {
      // Danh sách đã thêm vào một phiếu khác thì coi như xong, không mang sang phiếu đang mở.
      messages: state.messages.map(({ role, text: t, items, ask: questions, log: id, addedTo }) => ({ role, text: t, items: addedTo && addedTo !== target?.id ? [] : items, ask: questions, log: id })), open: { project: fallback?.project() || '', request: target?.id || 0 },
    });
    if (mine !== turn) return;
    const every = [...answer.items, ...answer.plan.flatMap((p) => p.items || [])];
    if (every.some((x) => x.variantId && !findVariant(x.variantId).variant)) await loadCatalog().catch(() => {});
    if (mine !== turn) return;
    state.messages.push({ role: 'ai', text: answer.reply, items: answer.items.map(named), ask: answer.ask, plan: answer.plan.map((p) => (p.items ? { ...p, items: p.items.map(named) } : p)), log: answer.log, read: answer.read });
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
  return variant ? { ...x, name: nameOf(device, variant), brand: variant.brand, code: variant.code, spec: variant.spec, unit: unitOf(device.unit || x.unit) } : { ...x, variantId: null };
}

const keyOf = (x) => (x.variantId ? `#${x.variantId}` : codeKey(x.code) || fold(x.name).trim());
/**
 * Mở bảng xem lại rồi mới thêm. items: danh sách đang soạn; món đã thêm vào chính phiếu này ở lượt trước thì chỉ lấy phần chênh, để không cộng hai lần.
 * exact: các món của một lệnh "thêm vào phiếu", số lượng là số thêm vào; món người dùng không nhắc tới thì để ngỏ, không tự lấy.
 */
async function review(message, to = target || fallback, add = to.add, exact = false) {
  if (!catalog.devices.length) await loadCatalog();
  const now = to.id ? (to.id === target?.id && target.lines ? target.lines() : (await api('GET', `/api/requests/${to.id}`)).lines) : [];
  const rows = message.items.map((x) => {
    const { device, variant } = findVariant(x.variantId);
    const before = exact ? 0 : state.added.filter((a) => a.requestId === to.id && a.key === keyOf(x)).reduce((n, a) => n + a.qty, 0);
    const left = Math.round((x.qty - before) * 1e6) / 1e6;
    const line = { name: x.name, brand: x.brand, code: x.code, spec: x.spec, unit: x.unit, qty: before && left > 0 ? left : x.qty, sets: 1 };
    const known = before ? { skip: left <= 0, why: left > 0 ? `Phiếu đã có ${before}, thêm phần còn thiếu` : left < 0 ? `Phiếu đã có ${before}, muốn bớt thì sửa trong phiếu` : `Đã thêm ${before} ở lượt trước` } : { why: x.why };
    const inside = now.filter((l) => sameItem(l, { ...line, variantId: x.variantId })).reduce((n, l) => n + total(l), 0);
    const notes = [x.old ? 'Món này bạn nhắc ở câu trước, không phải câu vừa rồi' : x.want ? `Bạn nhắn: "${x.want}"` : 'Bạn không nhắc tới món này, AI tự đề xuất', known.why, !before && inside > 0 && `Phiếu đang có ${inside}, thêm vào thành ${Math.round((inside + line.qty) * 1e6) / 1e6}`];
    Object.assign(known, { edit: true, skip: known.skip || (exact && (!x.want || x.old)), why: notes.filter(Boolean).join('. ') });
    if (variant) {
      const chosen = { d: device, v: variant };
      const m = x.want ? checkPick(x, catalog.devices) : { state: 'ask', options: [chosen], pick: chosen };
      return { line, ...known, ...m, label: m.state === 'ok' ? 'Khớp' : 'AI chọn' };
    }
    const m = x.want && !x.code ? checkPick(x, catalog.devices) : matchLine(line, catalog.devices);
    // Kể cả khi trùng mã, món AI tự viết ra vẫn để người dùng xác nhận.
    return { line, ...known, state: m.options.length ? 'ask' : 'new', options: m.options, pick: m.options.length ? undefined : null };
  });
  const body = h('div', { class: 'ai' });
  const dlg = openDialog(`Thêm vào ${to.label}`, '', body);
  // rows giữ nguyên thứ tự với message.items, nên tìm lại được món của từng dòng đã chọn.
  reviewList(dlg, body, '', async (chosen) => {
    try {
      const requestId = await add({ rows: chosen });
      for (const { line } of chosen) {
        const item = message.items[rows.findIndex((x) => x.line === line)];
        state.added.push({ requestId, key: keyOf(item), qty: line.qty });
      }
      message.addedTo = requestId;
      save();
      draw();
    } catch (e) { toast(e.message, { bad: true }); }
  }).set(rows, 'Danh sách đang trống');
  if (exact && rows.some((x) => x.skip)) toast('Món không có trong câu vừa rồi đang bỏ tích, cần thì bạn tích vào');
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
const warning = () => h('p', { class: 'warn-text' }, icon('alert'), reading
  ? 'AI đang được đọc dự án, phiếu, đơn hàng, giá, tồn kho: phần liên quan tới câu hỏi được gửi sang Google. Gói miễn phí: Google có thể dùng nội dung này và cho người của họ đọc. Quản trị tắt được trong Cài đặt.'
  : 'Gói miễn phí: Google có thể dùng nội dung bạn gửi và cho người của họ đọc. Đừng ghi tên khách hàng hay thông tin mật. App gửi kèm tên, hãng, mã, quy cách trong danh mục, không gửi tồn kho, giá, phiếu.');

const needsList = (p) => p.type === 'request' || p.type === 'add';
/** Bản nháp đang chờ đồng ý, chỉ tính câu trả lời mới nhất: nhắn tiếp thì bản cũ hết hiệu lực. */
const pending = (m) => m === state.messages.findLast((x) => x.role === 'ai') && m.plan?.length > 0 && !m.done && !m.dropped;
const PLAN_TEXT = {
  project: (p) => (p.exists ? `Dự án "${p.project}" đã có sẵn` : `Tạo dự án "${p.project}"`),
  request: (p, n) => `Tạo phiếu ${p.title ? `"${p.title}"` : 'mới'}${p.project ? ` trong dự án "${p.project}"${p.fresh ? ' (dự án mới)' : ''}` : ', chưa ghi dự án'}${p.department ? `, bộ phận ${p.department}` : ''}${p.due ? `, cần ngày ${dmy(p.due)}` : ''}${p.contract ? `, mã PO ${p.contract}` : ''}${n ? `, ${n} món` : ''}`,
  add: (p, n) => `Thêm ${n || ''} món vào ${p.label}`.replace('  ', ' '),
  device: (p) => `${p.exists ? 'Danh mục đã có' : 'Thêm vào danh mục'}: ${[p.name, p.brand, p.code, p.spec, p.department].filter(Boolean).join(' · ')}`,
};

/** Người dùng đồng ý: có món thì xem lại trước, rồi server làm theo đúng bản nháp đã lưu, cuối cùng màn hình phiếu thêm các món. */
async function agree(m) {
  const main = m.plan.find(needsList);
  // Chỉ lấy món nằm trong chính bản nháp này, không lấy danh sách của các lượt trước.
  const list = main?.items?.length ? { items: main.items } : null;
  const run = async (rows) => {
    const { done, requestId } = await api('POST', '/api/ai/agree', { log: m.log, count: rows.length, header: fallback.header() });
    m.done = done;
    save();
    draw();
    if (m.plan.some((p) => p.type === 'device')) await loadCatalog().catch(() => {});
    if (!requestId) { fallback.refresh(); toast('Đã ghi vào app'); return null; }
    if (target?.id === requestId) return rows.length ? target.add({ rows }) : requestId;
    fallback.open(requestId, rows);
    return requestId;
  };
  if (!list) { await run([]); return; }
  await review(list, main.type === 'add' ? { id: main.request, label: main.label } : { id: null, label: 'phiếu mới' }, ({ rows }) => run(rows), main.type === 'add');
}

function planCard(m) {
  const items = m.plan.find(needsList)?.items || [];
  const n = items.length;
  if (m.done) {
    return h('div', { class: 'plan done' }, h('b', {}, 'Đã ghi vào app'), h('ul', {}, m.done.map((d) => h('li', {}, icon('check'),
      d.request ? h('a', { href: `#/request/${d.request}` }, d.text) : d.project ? h('a', { href: `#/project/${encodeURIComponent(d.project)}` }, d.text) : d.text))));
  }
  const live = pending(m);
  const names = { project: 'box', request: 'sheet', add: 'plus', device: 'kit' };
  const go = async (e) => { e.currentTarget.disabled = true; try { await agree(m); } catch (x) { toast(x.message, { bad: true }); } draw(); };
  return h('div', { class: `plan${live ? '' : ' old'}` }, h('b', {}, live ? 'Bản nháp, chưa ghi vào app' : m.dropped ? 'Bản nháp đã bỏ' : 'Bản nháp cũ, chưa ghi vào app'),
    h('ul', {}, m.plan.map((p) => h('li', {}, icon(names[p.type]), PLAN_TEXT[p.type](p, n)))),
    n > 0 && h('ul', { class: 'plan-items' }, items.map((x) => h('li', {}, h('b', { class: x.qty > 0 ? '' : 'bad' }, x.qty || '?'), h('span', {}, x.name, h('small', {}, [x.brand, x.code].filter(Boolean).join(' · '), !x.variantId && ' · chưa có trong danh mục', (!x.want || x.old) && ' · không có trong câu vừa rồi'))))),
    live && h('div', { class: 'plan-foot' }, h('button', { type: 'button', class: 'btn primary', onclick: go }, icon('check'), m.plan.some(needsList) && n ? 'Xem lại rồi đồng ý' : 'Đồng ý, ghi vào app'),
      h('button', { type: 'button', class: 'btn', onclick: () => { m.dropped = true; save(); draw(); } }, 'Bỏ')));
}

function listCard(m, latest) {
  const to = target || fallback;
  const rows = h('ul', {}, m.items.map((x) => h('li', {}, h('b', { class: x.qty > 0 ? '' : 'bad' }, x.qty || '?'), h('span', {}, x.name, h('small', {}, [x.brand, x.code].filter(Boolean).join(' · '), !x.variantId && ' · chưa có trong danh mục')))));
  return h('details', { class: 'chat-list', open: latest }, h('summary', {}, `${m.items.length} món${latest ? '' : ', bản cũ'}`), rows,
    m.addedTo ? h('a', { class: 'chat-done', href: `#/request/${m.addedTo}` }, icon('check'), `Đã thêm vào phiếu #${m.addedTo}`)
      : latest && to && !state.messages.some((x) => pending(x) && x.plan.some(needsList)) && h('button', { type: 'button', class: 'btn primary', onclick: () => review(m).catch((e) => toast(e.message, { bad: true })) }, icon('plus'), `Xem lại, thêm vào ${to.label}`));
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
    !messages.length && h('div', { class: 'chat-start' }, h('p', {}, 'Mô tả thứ bạn cần mua, rồi nhắn tiếp để thêm, bớt, đổi món. AI cũng soạn được dự án, phiếu và thiết bị mới, bạn đồng ý thì app mới ghi.'),
      [...EXAMPLES, ...(reading ? DATA_EXAMPLES : [])].map((x) => h('button', { type: 'button', class: 'btn', onclick: () => { input.value = x; input.focus(); } }, x))),
    ...messages.map((m) => h('div', { class: `msg ${m.role}` }, m.text && h('p', {}, m.text), m.read?.length > 0 && h('small', { class: 'chat-read' }, `Đã đọc: ${m.read.join(', ')}`), m.items?.length > 0 && listCard(m, m === latest), m.plan?.length > 0 && planCard(m), m.ask?.length > 0 && h('ul', { class: 'chat-ask' }, m.ask.map((q) => h('li', {}, q))))),
    busy && h('div', { class: 'msg ai wait' }, h('p', {}, 'Đang nghĩ…')),
    failed && h('div', { class: 'msg fail' }, h('p', {}, failed), h('button', { type: 'button', class: 'btn', onclick: () => ask(true) }, icon('refresh'), 'Thử lại')),
  ].filter(Boolean));
  log.scrollTop = log.scrollHeight;
}
