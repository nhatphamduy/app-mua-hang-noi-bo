/**
 * Bấm nhanh hai lần thì chỉ tính một: việc của lần bấm trước chưa xong thì bỏ qua lần sau.
 * Việc dẫn sang trang khác thì chờ thêm một chút, vì nút còn nằm đó tới khi trang mới hiện ra.
 */
const LEAVING_MS = 600;
function once(fn) {
  let busy = false;
  return function run(e) {
    if (busy) { e.preventDefault(); return; }
    const from = location.hash;
    const work = fn.call(this, e);
    if (typeof work?.then !== 'function') return;
    busy = true;
    const free = () => { if (location.hash === from) busy = false; else setTimeout(() => { busy = false; }, LEAVING_MS); };
    work.then(free, free);
  };
}

/** Tạo phần tử. Chuỗi luôn đi qua text node nên dữ liệu người dùng không bao giờ thành HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'onclick' || k === 'onsubmit') el.addEventListener(k.slice(2), once(v));
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4',
  down: 'm6 9 6 6 6-6',
  file: 'M12 4v11m0 0-4-4m4 4 4-4M4 19h16',
  star: 'm12 4 2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8L7 19l1.1-5.5L4 9.7 9.6 9 12 4',
  upload: 'M12 15V4m0 0L8 8m4-4 4 4M4 19h16',
  more: 'M4 6h16M4 12h16M4 18h10',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  sliders: 'M4 7h9M17 7h3M15 4.5v5M4 17h3M11 17h9M9 14.5v5',
  wide: 'M9 5H4v14h5M15 5h5v14h-5M9 12h6M9 12l2-2M9 12l2 2M15 12l-2-2M15 12l-2 2',
  close: 'M6 6l12 12M18 6 6 18',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  minus: 'M5 12h14',
  check: 'm5 12 5 5 9-10',
  alert: 'M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01',
  box: 'm12 3 8 4.5v9L12 21l-8-4.5v-9L12 3ZM4 7.5l8 4.5 8-4.5M12 12v9',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6',
  link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17',
  filter: 'M4 6h16M7 12h10M10 18h4',
  download: 'M4 14v6h16v-6M12 4v11m0 0-4-4m4 4 4-4',
  shelf: 'M4 3v18M20 3v18M4 11h16M4 19h16M7 11V6h4v5M14 19v-5h4v5',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8v8M12 8v8M16 8v8',
  history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4l3 2',
  kit: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sheet: 'M5 3h10l4 4v14H5zM8 12h8M8 16h8M12 9v10',
  pen: 'M4 20h4L19 9l-4-4L4 16v4Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z',
  truck: 'M3 6h11v10H3zM14 9h4l3 3.5V16h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  cart: 'M3 4h3l2.4 11h9.8L21 7H7M9.5 20h.01M17 20h.01',
  spark: 'M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3ZM19 16v5M16.5 18.5h5',
  key: 'M14.5 13.5a4.5 4.5 0 1 0-4-4L4 16v4h4l1-3h2l1-2 2.5-1.5ZM16 8h.01',
  merge: 'M5 4v4a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v4M5 20v-4a4 4 0 0 1 4-4M16 17l3 3 3-3',
  split: 'M12 21v-7M12 14 5 7M12 14l7-7M5 12V7h5M19 12V7h-5',
  back: 'm15 5-7 7 7 7',
  move: 'M4 6h6l2 2h8v11H4zM9 13.5h7m0 0-2.5-2.5m2.5 2.5L13.5 16',
  up: 'm6 15 6-6 6 6',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM11 18h2',
  'no-image': 'M8 5h12v11M4 8v11h13M4 16l5-5 5 5M3 3l18 18',
  // Hình minh họa theo loại, dùng khi món chưa có ảnh.
  'm-wire': 'M12 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 7.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM12 18h9M21 16v4',
  'm-lamp': 'M3 9h18v5H3zM6 14v2M12 14v3M18 14v2M7 11.5h10M8 5v1M12 4v2M16 5v1',
  'm-terminal': 'M4 5h16v14H4zM9.3 5v14M14.6 5v14M6.6 8.5h.01M12 8.5h.01M17.4 8.5h.01M6.6 15.5h.01M12 15.5h.01M17.4 15.5h.01',
  'm-bridge': 'M4 7h16v3H4zM6 10v8M10 10v8M14 10v8M18 10v8',
  'm-cover': 'M7 4h7l3 3v13H7zM10 8v8M14 4v3h3',
  'm-stop': 'M3 18h18M6 18V9l3-3h6l3 3v9M10 10v4M14 10v4',
  'm-estop': 'M5 10c0-4 3-6 7-6s7 2 7 6zM9 10v4M15 10v4M4 14h16v6H4z',
  'm-button': 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  'm-socket': 'M4 4h16v16H4zM9 8v3M15 8v3M12 14v3',
  'm-axis': 'M2 15h20v4H2zM8 10h8v5H8zM4 15v-3M20 15v-3M10 7h4v3',
  'm-shaft': 'M4 9h16v6H4zM4 10.5H2v3h2M20 10.5h2v3h-2',
  'm-motor': 'M3 7h11v10H3zM14 9h3v6h-3M17 11h5v2h-5M6 7V5h4v2',
  'm-power': 'M5 3h14v18H5zM12.5 7 9 13h3l-.5 4L15 11h-3z',
  'm-sensor': 'M4 8h9v8H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  'm-module': 'M6 3h12v18H6zM9 7h6M9 10h6M9 15h.01M12 15h.01M15 15h.01M9 18h.01M12 18h.01M15 18h.01',
};
const KINDS = [
  [/chot chan/, 'm-stop'], [/ngan mach/, 'm-bridge'], [/nap che/, 'm-cover'], [/cau dau|terminal/, 'm-terminal'],
  [/khan cap|estop|e-stop/, 'm-estop'], [/nut (an|nhan)|cong tac/, 'm-button'], [/o cam/, 'm-socket'],
  [/\bden\b|\bled\b/, 'm-lamp'], [/\bday\b|\bcap\b|cable/, 'm-wire'], [/servo|dong co|motor/, 'm-motor'],
  [/^truc$/, 'm-shaft'], [/^truc\b|xylanh/, 'm-axis'], [/^nguon/, 'm-power'], [/cam bien|sensor/, 'm-sensor'],
  [/aptomat|contactor|ro le|driver|bien tan|khoi|plc|card|loc nhieu/, 'm-module'],
];
const kindOf = (name) => { const n = fold(name).trim(); return KINDS.find(([re]) => re.test(n))?.[1] || 'box'; };
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ d: PATHS[name], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
  svg.append(p);
  return svg;
}

/** Hình thay ảnh, có chữ. Chỉ để hiện: không ghi vào dữ liệu, nên món vẫn được tính là chưa có ảnh. */
const noImage = (cls) => h('span', { class: `thumb ${cls} none` }, icon('no-image'), h('span', {}, 'Không có ảnh'));
/** Ảnh của món. Chưa có ảnh thì vẽ hình theo loại, riêng Thủ kho thấy chữ "Không có ảnh"; ảnh tên "dong-" là cùng dòng nhưng khác mã, "mau-" chỉ là ảnh loại sản phẩm. */
export const thumb = (image, cls = '', name = '') => {
  if (!image && caller.saysNoImage()) return noImage(cls);
  if (!image) return h('span', { class: `thumb ${cls}${name ? ' drawn' : ''}`, title: name && 'Chưa có ảnh thật' }, icon(name ? kindOf(name) : 'image'));
  const [mark, title] = image.startsWith('dong-') ? ['Cùng dòng', 'Ảnh cùng dòng, có thể khác chi tiết'] : image.startsWith('mau-') ? ['Minh họa', 'Ảnh minh họa loại sản phẩm, không phải đúng món này'] : [];
  const box = h('span', { class: `thumb ${cls}`, title }, h('img', { src: `/images/${image}`, alt: '', loading: 'lazy',
    // File ảnh không còn trên máy: hiện như món chưa có ảnh, thay cho biểu tượng ảnh hỏng.
    onerror: () => { const drawn = thumb('', cls, name); drawn.title = 'File ảnh không còn trên máy này'; box.replaceWith(drawn); } }), mark && h('i', {}, mark));
  return box;
};
export const buyLink = (link, label = 'Mở trang mua hàng') => link && h('a', { class: 'icon', href: link, target: '_blank', rel: 'noopener noreferrer', title: label, 'aria-label': label }, icon('open'));

/** Ô số lượng có nút bớt, thêm. get/set làm việc với số. min = 0: được để 0, không tô đỏ. */
export function stepper(get, set, label, min = 1) {
  const input = h('input', {
    class: 'in', type: 'number', min: 0, step: 'any', value: get(), 'aria-label': label,
    onfocus: () => input.select(), oninput: () => put(Number(input.value) || 0, false),
  });
  const put = (n, write = true) => {
    set(Math.round(n * 1e6) / 1e6);
    if (write) input.value = get();
    input.classList.toggle('warn', min > 0 && !(get() > 0));
    less.disabled = get() <= min;
  };
  const less = h('button', { type: 'button', 'aria-label': `Bớt ${label}`, onclick: () => put(Math.max(min, get() - 1)) }, icon('minus'));
  const box = h('div', { class: 'stepper' }, less, input, h('button', { type: 'button', 'aria-label': `Thêm ${label}`, onclick: () => put(get() + 1) }, icon('plus')));
  input.classList.toggle('warn', min > 0 && !(get() > 0));
  less.disabled = get() <= min;
  return box;
}

/** Mở hộp thoại có tiêu đề và nút đóng. Trả về phần tử dialog, tự gỡ khi đóng. */
export function openDialog(title, cls, ...children) {
  const dlg = h('dialog', { class: cls, onclose: () => dlg.remove() },
    h('div', { class: 'dlg-col' },
      h('div', { class: 'dlg-head' }, h('h2', {}, title), iconBtn('close', 'Đóng', () => dlg.close())),
      h('div', { class: 'dlg-body' }, children)));
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

/** Thẻ ảnh của một sản phẩm, dùng ở mọi chỗ cần chọn món. */
export const tile = (d, v, { onclick, extra, badge, tag, cls = '', twin = false } = {}) => h('button', {
  type: 'button', class: `tile ${cls}`, onclick, title: [v.label || d.name, v.brand, v.code, v.spec].filter(Boolean).join(' · '),
},
thumb(v.image, 'mid', d.name), extra, badge, tag,
h('span', { class: 'tile-name' }, v.label || d.name),
h('span', { class: 'tile-id' }, v.brand && h('b', {}, v.brand), v.code),
(twin || !v.code) && v.spec && h('span', { class: 'tile-spec' }, v.spec));

/** Thẻ của thiết bị có nhiều mã. */
export const groupTile = (d, { onclick, extra, badge, tag } = {}) => h('button', { type: 'button', class: 'tile many', onclick, title: `${d.name} · ${d.variants.length} mã` },
  thumb(d.variants.find((v) => v.image)?.image, 'mid', d.name), extra, badge, tag,
  h('span', { class: 'tile-name' }, d.name),
  h('span', { class: 'tile-id' }, h('b', {}, `${d.variants.length} mã`), [...new Set(d.variants.map((v) => v.brand).filter(Boolean))].slice(0, 3).join(', ')));

export const iconBtn = (name, label, onclick, cls = '') =>
  h('button', { type: 'button', class: `icon ${cls}`, title: label, 'aria-label': label, onclick }, icon(name));

/** Nút nhỏ có hình kèm chữ. title nói rõ hơn khi chữ trên nút phải ngắn. */
export const textBtn = (name, label, title, onclick, cls = '') =>
  h('button', { type: 'button', class: `act ${cls}`, title, 'aria-label': title, onclick }, icon(name), label);

/** Nút "Khác" mở ra danh sách các việc ít dùng. items: các nút textBtn hoặc link, bỏ qua mục trống. Bấm ra ngoài, Esc hoặc chọn xong thì đóng. */
export function moreMenu(items, { label = 'Khác', title = 'Các việc khác', cls = 'act' } = {}) {
  const list = h('div', { class: 'menu-list' }, items);
  if (!list.children.length) return null;
  const outside = (e) => { if (!box.contains(e.target)) box.open = false; };
  const box = h('details', { class: 'menu',
    ontoggle: () => document[box.open ? 'addEventListener' : 'removeEventListener']('pointerdown', outside),
    onkeydown: (e) => { if (e.key === 'Escape' && box.open) { e.stopPropagation(); box.open = false; box.firstChild.focus(); } } },
  h('summary', { class: cls, title, 'aria-label': title }, icon('dots'), label), list);
  list.addEventListener('click', (e) => { if (e.target.closest('button,a')) box.open = false; });
  return box;
}

/** Hỏi mật khẩu quyền xóa. Hủy thì trả về ''. */
function askDeletePassword(message) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'password', class: 'in', 'aria-label': 'Mật khẩu quyền xóa', autocomplete: 'off', required: true });
    const dlg = h('dialog', { class: 'small', onclose: () => { dlg.remove(); resolve(dlg.returnValue === 'ok' ? input.value : ''); } },
      h('form', { method: 'dialog' },
        h('div', { class: 'dlg-head' }, h('h2', {}, 'Quyền xóa')),
        h('div', { class: 'dlg-body' }, h('p', {}, message), input),
        h('div', { class: 'dlg-foot' },
          h('button', { class: 'btn', value: 'no', formnovalidate: true }, 'Hủy'),
          h('button', { class: 'btn danger', value: 'ok', style: 'margin:0' }, 'Xóa'))));
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
  });
}

/** hidesPrice: trang đang ở vai trò không được thấy giá, xem session.js. */
export const caller = { hidesPrice: () => false, saysNoImage: () => false };
const onHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
/** Mất kết nối: ở máy chạy app thì app đã tắt, ở máy khác thì thường là mạng. */
const lost = () => Object.assign(new Error(onHost() ? 'Không kết nối được với app. Hãy kiểm tra cửa sổ chạy app còn mở không.' : 'Không kết nối được với máy chạy app. Hãy kiểm tra mạng của máy này và xem máy chạy app còn bật không.'), { status: 0 });
/** Gửi thẳng ảnh hay file lên app. */
export const upload = (url, type, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': type, ...headers }, body }).catch(() => { throw lost(); });
/** wait: chờ tối đa bao lâu, mili giây. Không ghi thì chờ như trình duyệt. */
async function send(method, url, body, headers, wait) {
  try {
    return await fetch(url, { method, headers: { ...headers, ...(caller.hidesPrice() && { 'X-Vai-Tro': 'stock' }) }, body: body && JSON.stringify(body), ...(wait && { signal: AbortSignal.timeout(wait) }) });
  } catch {
    throw lost();
  }
}
export async function api(method, url, body, password, { wait } = {}) {
  const res = await send(method, url, body, { ...(body && { 'Content-Type': 'application/json' }), ...(password && { 'X-Delete-Password': encodeURIComponent(password) }) }, wait);
  return read(res, method, url, body);
}
/** Hỏi lại một danh sách đã có. tag: dấu của lần đọc trước. Trả về null nếu từ đó tới nay không có gì đổi, không thì { data, tag }. */
export async function apiSince(url, tag) {
  const res = await send('GET', url, undefined, tag ? { 'If-None-Match': tag } : {});
  if (res.status === 304) return null;
  return { data: await read(res, 'GET', url), tag: res.headers.get('etag') || '' };
}
async function read(res, method, url, body) {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth')) dispatchEvent(new CustomEvent('dnmh-login'));
  if (data.needPassword) {
    const typed = await askDeletePassword(data.error);
    if (typed) return api(method, url, body, typed);
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'App gặp lỗi.'), { status: res.status });
  return data;
}

export function toast(message, { bad = false, action, onAction } = {}) {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}` }, message,
    action && h('button', { type: 'button', onclick: () => { el.remove(); onAction(); } }, action));
  const box = document.getElementById('toasts');
  while (box.children.length > 1) box.firstChild.remove();
  box.append(el);
  // Đưa lên lớp trên cùng để không bị hộp thoại che.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => el.remove(), action || bad ? 6000 : 2200);
}

/** Bỏ dấu, chữ thường, để gõ "ap to mat" hay "ro le" vẫn tìm ra. */
export const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd');

export const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('/') : '');
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const money = (n) => `${Math.round(n).toLocaleString('vi-VN')} đ`;

/** Link tải file. Trình duyệt tự tải nên không gửi kèm vai trò được, phải ghi vào link. */
export const fileLink = (href) => (caller.hidesPrice() ? `${href}${href.includes('?') ? '&' : '?'}vai-tro=stock` : href);
export const downloadExcel = (id, withPrice = false) => download(`/api/requests/${id}/excel${withPrice ? '?price' : ''}`);
export function download(href, message = 'Đang tải file Excel về máy') {
  const a = h('a', { href: fileLink(href), download: '' });
  document.body.append(a);
  a.click();
  a.remove();
  toast(message);
}

/** Tăng mỗi khi số tồn hay danh mục đang giữ ở trang được thay bằng bản khác. */
export const held = { turn: 0 };

/** Người dùng đang gõ, đang mở bảng chọn hay hộp thoại ở phần này thì chưa vẽ lại, kẻo mất chỗ đang làm. */
const isBusy = (box) => box.contains(document.activeElement) || Boolean(box.querySelector('details.menu[open]') || document.querySelector('dialog[open]'));
const BUSY_MS = 700;
/** Vẽ lại phần này khi người dùng rảnh tay. Đã sang trang khác thì thôi. */
export function whenFree(box, draw) {
  if (!box.isConnected) return;
  if (isBusy(box)) setTimeout(() => whenFree(box, draw), BUSY_MS); else draw();
}

/** Gọi khi bắt đầu mở một trang. Hàm trả về cho biết người dùng còn ở trang đó không, để trang tải xong muộn không đè lên trang vừa bấm sang. */
export const staying = () => { const at = location.hash; return () => location.hash === at; };

const REST_MS = 16;
const drawing = new WeakMap();
/**
 * Vẽ ngay phần đầu nhìn thấy được, phần còn lại vẽ dần ở các nhịp sau để bấm là thấy liền. makes: các hàm tạo phần tử.
 * first: số phần tử vẽ ngay, cũng là số vẽ thêm mỗi nhịp. Vẽ lại cùng chỗ thì phần đang vẽ dở của lần trước bị bỏ.
 */
export function drawInTurns(box, makes, first) {
  const turn = {};
  drawing.set(box, turn);
  const take = () => makes.splice(0, first).map((make) => make());
  box.replaceChildren(...take());
  const next = () => {
    if (drawing.get(box) !== turn || !box.isConnected) return;
    box.append(...take());
    if (makes.length) setTimeout(next, REST_MS);
  };
  if (makes.length) setTimeout(next, REST_MS);
}

const FOLD_MS = 300;
/**
 * Nhóm ô ít khi phải điền: còn trống thì thu thành một nút có chữ, bấm mới hiện ô, bỏ trống rồi rời đi thì thu lại.
 * cols: tên cột các ô bên trong, để phím Enter nhảy xuống đúng ô. make: tạo các ô. extra: thứ đứng cạnh nút khi đang thu.
 */
export function folded({ label, name, cols, filled, make, extra }) {
  const box = h('div', { class: 'folded' });
  const open = () => { box.replaceChildren(...[make()].flat().filter(Boolean)); box.classList.add('open'); };
  const shut = () => {
    box.classList.remove('open');
    box.replaceChildren(...[h('button', { type: 'button', class: 'pill act', 'data-cols': cols.join(' '), 'aria-label': `${label} cho ${name}`, onclick: () => { open(); box.querySelector('input').focus(); } }, icon('plus'), label), extra?.()].filter(Boolean));
  };
  // Chờ một nhịp mới thu, để cú bấm vào nút bên cạnh không trượt vì hàng vừa ngắn lại.
  box.addEventListener('focusout', () => setTimeout(() => { if (box.classList.contains('open') && !filled() && !box.contains(document.activeElement)) shut(); }, FOLD_MS));
  if (filled()) open(); else shut();
  return box;
}

/**
 * Phím Enter trong bảng nhiều dòng: xuống ô cùng cột ở dòng dưới như trong Excel, hết cột thì tới nút lưu.
 * Không gửi cả biểu mẫu khi mới gõ xong một ô. Ô cùng cột có cùng data-col; ô khác thì sang ô kế tiếp.
 */
export function enterMovesDown(box) {
  box.addEventListener('keydown', (e) => {
    const from = e.target;
    if (e.key !== 'Enter' || e.isComposing || from.tagName !== 'INPUT') return;
    e.preventDefault();
    const { col } = from.dataset;
    // Ô còn trống có thể đang thu thành nút: bấm nút cho ô hiện ra rồi mới nhảy tới.
    const all = () => [...box.querySelectorAll(col ? `input[data-col="${col}"],button[data-cols~="${col}"]` : 'input')];
    const at = all().indexOf(from) + 1;
    if (all()[at]?.dataset.cols) all()[at].click();
    const next = (at && all()[at]) || box.querySelector('.ask-foot .btn.primary');
    if (!next) { from.blur(); return; }
    next.focus();
    next.select?.();
  });
  return box;
}

export function confirmBox(title, message, action, { cancel = 'Hủy', danger = true } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'small', onclose: () => { dlg.remove(); resolve(dlg.returnValue === 'ok'); } },
      h('form', { method: 'dialog' },
        h('div', { class: 'dlg-head' }, h('h2', {}, title)),
        h('div', { class: 'dlg-body' }, message instanceof Node ? message : h('p', {}, message)),
        h('div', { class: 'dlg-foot' },
          h('button', { class: 'btn', value: 'no' }, cancel),
          h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, value: 'ok', style: 'margin:0' }, action))));
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Thu nhỏ ảnh còn tối đa max px rồi lưu vào app. Trả về tên file ảnh. */
export async function storeImage(source, { max = 900, url = '/api/images' } = {}) {
  const bmp = await createImageBitmap(source).catch(() => { throw new Error('Không đọc được ảnh này. Hãy dùng ảnh PNG hoặc JPG.'); });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  const res = await upload(url, 'image/jpeg', blob, { 'X-Image-Size': `${canvas.width}x${canvas.height}` });
  const data = await res.json();
  if (res.status === 401) dispatchEvent(new CustomEvent('dnmh-login'));
  if (!res.ok) throw new Error(data.error);
  return data.image;
}

// Giữ tham chiếu tới ô chọn file, nếu không trình duyệt có thể dọn mất nó trước khi người dùng chọn xong.
let fileInput;
export const chooseFile = (accept = 'image/*', { multiple = false } = {}) => new Promise((resolve) => {
  const input = h('input', { type: 'file', accept, multiple, onchange: () => resolve(multiple ? [...input.files] : input.files[0]),
    // Đóng cửa sổ chọn file mà không chọn gì thì cũng phải trả lời, kẻo nút vừa bấm khóa luôn.
    oncancel: () => resolve(multiple ? [] : undefined) });
  fileInput = input;
  fileInput.click();
});

/** Chép chữ. Máy khác mở app qua địa chỉ mạng (http) thì trình duyệt không cho dùng cách mới, nên lùi về cách cũ. */
export async function copyText(text, done) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const area = h('textarea', { value: text, style: 'position:fixed;opacity:0' });
    (document.querySelector('dialog[open]:last-of-type') || document.body).append(area);
    area.select();
    try { ok = document.execCommand('copy'); } catch { /* trình duyệt chặn */ }
    area.remove();
  }
  toast(ok ? done : 'Không chép được', { bad: !ok });
}

async function clipboardImage() {
  let items;
  try { items = await navigator.clipboard.read(); } catch { throw new Error('Trình duyệt chưa cho dán ảnh. Hãy bấm vào khung ảnh để chọn file.'); }
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type) return item.getType(type);
  }
  throw new Error('Chưa có ảnh nào được sao chép.');
}

/** Lấy ảnh từ link ảnh hoặc link trang sản phẩm. Lỗi có status 422 là link hỏng hẳn, 502 là lỗi mạng. */
export async function imageFromWeb(link) {
  const res = await fetch('/api/web-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link }) });
  if (!res.ok) throw Object.assign(new Error((await res.json()).error), { status: res.status });
  return storeImage(await res.blob());
}

/** getLink: trả về link mua hàng hiện tại, để có nút lấy ảnh từ link. */
export function imageField(get, set, getLink) {
  const box = h('div', { class: 'imgbox' });
  const draw = () => {
    const use = (load) => async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try { set(await load()); draw(); } catch (x) { toast(x.message, { bad: true }); button.disabled = false; }
    };
    box.replaceChildren(...[
      h('button', { type: 'button', class: 'pic', title: get() ? 'Đổi ảnh' : 'Chọn ảnh', 'aria-label': get() ? 'Đổi ảnh' : 'Chọn ảnh', onclick: use(async () => { const file = await chooseFile(); return file ? storeImage(file) : get(); }) }, thumb(get(), 'mid')),
      navigator.clipboard?.read && iconBtn('paste', 'Dán ảnh vừa sao chép', use(async () => storeImage(await clipboardImage()))),
      getLink && iconBtn('link', 'Lấy ảnh từ link mua hàng', use(() => {
        if (!getLink()) throw new Error('Hãy nhập link mua hàng trước.');
        return imageFromWeb(getLink());
      })),
      get() && iconBtn('close', 'Bỏ ảnh', () => { set(''); draw(); }),
    ].filter(Boolean));
  };
  draw();
  return box;
}
