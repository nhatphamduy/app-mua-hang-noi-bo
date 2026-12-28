// Phần kho: Hàng còn trong kho, Nhập hàng, Xuất hàng. Chỉ có số lượng, không có giá.
import { h, icon, textBtn, moreMenu, api, toast, thumb, dmy, today, fold, openDialog, download, enterMovesDown, staying, whenFree } from './util.js';
import { me, can, work } from './session.js';
import { WORK } from './roles.js';
import { catalog } from './catalog.js';
import { nameOf } from './match.js';
import { projectKey, requestName } from './status.js';
import { unitOf } from './units.js';
import { printIssue } from './issue-print.js';
import { linkedLines, planHands, waitKey } from './receive-plan.js';

/** Tên nhớ riêng cho từng vai trò: một máy có thể vừa gửi yêu cầu vừa xác nhận xuất, và hai việc là của hai người. */
const nameKey = () => `dnmh-kho-ten-${work.role}`;
const NO_PROJECT = 'Không thuộc dự án';
const num = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, { bad: true }); return undefined; } };
const roleName = (role) => WORK.find(([k]) => k === role)?.[1] || '';
/** "14:30 ngày 05/01" cho giờ cần hàng dạng 2027-01-05T14:30. */
const moment = (v) => (v ? `${v.slice(11, 16)} ngày ${dmy(v)}` : '');
const stamp = (iso) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const has = (query, ...texts) => { const all = fold(texts.join(' ')); return fold(query).split(/\s+/).filter(Boolean).every((w) => all.includes(w)); };
const chip = (on, label, n, onclick) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick }, label, ' ', h('b', {}, n));
const searchBox = (label, onInput) => h('div', { class: 'search', style: 'width:240px' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm', 'aria-label': label, oninput: (e) => onInput(e.target.value) }));
const empty = (img, text, ...more) => h('div', { class: 'empty' }, icon(img), h('p', {}, text), more);
/** Ảnh lấy theo mã. Không có ảnh thì để trống, không vẽ hình thay. */
const pic = (x) => (x.image ? thumb(x.image, '', x.name) : h('span', { class: 'no-pic' }));
const ident = (x) => [h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code)), x.spec && h('div', { class: 'sub', title: x.spec }, x.spec)];
const field = (label, input, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, label), input);

/** Tên người làm. Đã đăng nhập thì máy chủ tự ghi tên tài khoản; chưa thì hỏi một lần rồi nhớ trên trình duyệt này. */
function myName() {
  let last = '';
  try { last = localStorage.getItem(nameKey()) || (work.role === 'request' && JSON.parse(localStorage.getItem('dnmh-me'))?.requester) || ''; } catch { /* chưa lập phiếu lần nào */ }
  const input = me.user ? null : h('input', { class: 'in', value: last, required: true, maxlength: 100, list: 'dl-person', placeholder: 'Họ tên của bạn' });
  return {
    input,
    get value() { if (input) localStorage.setItem(nameKey(), input.value.trim()); return { by: input?.value.trim() || '', role: work.role }; },
  };
}
/** Hộp thoại có biểu mẫu: gửi được thì đóng và trả về kết quả, lỗi thì báo ngay trong hộp. */
function formDialog(title, cls, action, make, submit) {
  return new Promise((resolve) => {
    let result = null;
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { class: `btn ${action.danger ? 'danger' : 'primary'}` }, icon(action.icon), action.label);
    const form = h('form', { class: 'kho-form', onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try { result = await submit() ?? true; dlg.close(); } catch (x) { err.textContent = x.message; go.disabled = false; }
    } }, make({ go, err }), h('div', { class: 'ask-foot sticky' }, err, go));
    enterMovesDown(form);
    const dlg = openDialog(title, cls, form);
    dlg.addEventListener('close', () => resolve(result));
  });
}
/** Lọc theo dự án. names: tên dự án của mọi dòng, có thể trống. */
function projectFilter(names, value, change) {
  const list = [...new Map(names.map((n) => [projectKey(n), n])).entries()].sort((a, b) => (a[0] === '') - (b[0] === '') || a[1].localeCompare(b[1], 'vi'));
  if (list.length < 2) return null;
  return h('select', { class: 'in kho-project', 'aria-label': 'Lọc theo dự án', onchange: (e) => change(e.target.value === '*' ? null : e.target.value) },
    h('option', { value: '*' }, 'Mọi dự án'), list.map(([k, n]) => h('option', { value: k, selected: value === k }, n || NO_PROJECT)));
}

const badge = document.getElementById?.('nav-issues');
let seen = -1;
const listeners = new Set();
/** Số yêu cầu xuất đang chờ, hiện cạnh mục Xuất hàng. Có thay đổi thì trang Xuất hàng đang mở tự vẽ lại. */
export async function countIssues() {
  let n;
  try { ({ waiting: n } = await api('GET', '/api/kho/waiting')); } catch { return; }
  badge.textContent = n || '';
  if (seen !== -1 && seen !== n) for (const f of listeners) f();
  seen = n;
}

// ---------------------------------------------------------------- Hàng còn trong kho

export async function stockView(root) {
  const here = staying();
  let data = await api('GET', '/api/kho');
  if (!here()) return;
  let query = '';
  let project = null;
  /** Các dòng đang chọn để xuất: id. */
  const chosen = new Set();
  const list = h('div', { class: 'kho-list' });
  const head = h('div', { class: 'page-head' });
  const chips = h('div', { class: 'chips' });
  const bar = h('div', { class: 'kho-bar', hidden: true });
  const reload = guard(async () => { data = await api('GET', '/api/kho'); for (const id of chosen) if (!data.rows.some((r) => r.id === id)) chosen.delete(id); countIssues(); draw(); });
  const search = searchBox('Tìm hàng trong kho', (v) => { query = v; draw(); });
  const issue = async () => {
    const made = await askIssue(data.rows.filter((r) => chosen.has(r.id)));
    if (!made) return;
    chosen.clear();
    await reload();
    toast(made.now ? 'Đã xuất kho' : 'Đã gửi yêu cầu cho thủ kho', { action: 'Xem', onAction: () => { location.hash = '#/xuat'; } });
  };
  const row = (r) => {
    const on = chosen.has(r.id);
    const free = Math.round((r.left - r.waiting) * 1e6) / 1e6;
    return h('article', { class: `kho-row${can.ask ? ' pickable' : ''}${on ? ' picked' : ''}` },
      can.ask && h('input', { type: 'checkbox', checked: on, 'aria-label': `Chọn ${r.name} ${r.code} để xuất`, onchange: (e) => { if (e.target.checked) chosen.add(r.id); else chosen.delete(r.id); draw(); } }),
      pic(r), h('div', { class: 'info' }, ident(r)),
      h('div', { class: 'kho-where' }, h('b', {}, r.project || NO_PROJECT), h('small', {}, `Về ${r.days.length > 1 ? `${r.days.length} lần, gần nhất ` : ''}${dmy(r.days.at(-1))}${r.places.length ? ` · ${r.places.join(', ')}` : ''}`)),
      h('div', { class: 'need-qty' }, h('b', {}, num(r.left)), h('small', {}, unitOf(r.unit)), r.waiting > 0 && h('span', { class: `pill ${free < 0 ? 'bad' : 'warn'}`, title: free < 0 ? 'Yêu cầu đang chờ nhiều hơn số còn' : 'Số đang có người yêu cầu, chưa xuất' }, `chờ xuất ${num(r.waiting)}`)),
      h('div', { class: 'acts' }, textBtn('history', 'Lịch sử', `Các lần nhập và xuất của ${r.name}`, guard(() => movesDialog(r)))));
  };
  const sheets = () => data.sheets.filter((s) => s.on && !data.opened.some((o) => o.source === s.id));
  const start = (s) => guard(async () => { if (await openingDialog(s)) { await reload(); toast('Đã lấy tồn đầu. Từ giờ app dùng số trong kho của app.'); } });
  const draw = () => {
    const names = data.rows.map((r) => r.project);
    if (project !== null && !names.some((n) => projectKey(n) === project)) project = null;
    const shown = data.rows.filter((r) => (project === null || projectKey(r.project) === project) && has(query, r.name, r.code, r.brand, r.spec, r.project));
    head.replaceChildren(h('div', {}, h('h1', {}, 'Hàng còn trong kho'), h('p', {}, `${data.rows.length} dòng${data.waiting ? ` · ${data.waiting} yêu cầu xuất đang chờ` : ''}`)),
      h('div', { class: 'right' }, search,
        data.rows.length > 0 && h('button', { type: 'button', class: 'btn excel', onclick: () => download(`/api/kho/excel${project === null ? '' : `?project=${encodeURIComponent(project)}`}`) }, icon('file'), 'Xuất Excel'),
        can.store && h('a', { class: 'btn primary', href: '#/nhap' }, icon('plus'), 'Nhập hàng')));
    chips.replaceChildren(...[projectFilter(names, project, (x) => { project = x; draw(); })].filter(Boolean));
    chips.hidden = !chips.children.length;
    const offer = can.keep && sheets().map((s) => h('div', { class: 'kho-open' }, icon('sheet'), h('span', { class: 'grow' }, `Chưa lấy tồn đầu từ Google Sheet "${s.name}". App lấy số một lần, sau đó chỉ dùng số trong app.`), h('button', { type: 'button', class: 'btn', onclick: start(s) }, 'Lấy tồn đầu')));
    list.replaceChildren(...(offer || []), ...(shown.length ? shown.map(row) : [data.rows.length ? empty('search', 'Không tìm thấy món nào') : empty('box', 'Kho chưa có hàng', can.store && h('a', { class: 'btn primary', href: '#/nhap' }, 'Nhập hàng về'))]));
    bar.hidden = !chosen.size;
    bar.replaceChildren(h('span', { class: 'grow' }, `Đã chọn ${chosen.size} món`), h('button', { type: 'button', class: 'btn', onclick: () => { chosen.clear(); draw(); } }, 'Bỏ chọn'), h('button', { type: 'button', class: 'btn primary', onclick: issue }, icon('truck'), 'Yêu cầu xuất'));
  };
  draw();
  root.replaceChildren(h('div', { class: 'page' }, head, chips, list, bar));
}

/** Các lần nhập, xuất của một dòng. */
async function movesDialog(r) {
  const list = await api('GET', `/api/kho/moves?id=${encodeURIComponent(r.id)}`);
  const what = (m) => ({ open: 'Tồn đầu', in: 'Nhập', out: `Xuất cho ${m.taker}`, wait: `Chờ xuất cho ${m.taker}` })[m.kind];
  openDialog(r.name, 'mid', h('p', { class: 'muted' }, [r.code, r.project || NO_PROJECT, `còn ${num(r.left)} ${unitOf(r.unit)}`].filter(Boolean).join(' · ')),
    h('div', { class: 'hist' }, list.map((m) => h('div', { class: `kho-move${m.off ? ' off' : ''}` }, h('time', {}, dmy(m.at)), h('span', { class: 'grow' }, h('b', {}, what(m)), h('small', {}, [m.by, m.note, m.off && 'đã hủy'].filter(Boolean).join(' · '))), h('strong', {}, `${m.qty > 0 ? '+' : ''}${num(m.qty)}`)))));
}

/** Lập yêu cầu xuất cho các dòng đã chọn. Trả về null nếu thôi, { now } nếu đã gửi. */
function askIssue(rows) {
  const who = myName();
  const own = [...new Set(rows.map((r) => projectKey(r.project)).filter(Boolean))];
  const project = h('input', { class: 'in', list: 'dl-project', maxlength: 300, value: own.length === 1 ? rows.find((r) => projectKey(r.project) === own[0]).project : '', placeholder: 'Tên dự án' });
  const taker = h('input', { class: 'in', required: true, maxlength: 200, list: 'dl-person', placeholder: 'Người hoặc tổ nhận hàng' });
  const needAt = h('input', { class: 'in', type: 'datetime-local', required: true, value: nowLocal() });
  const note = h('textarea', { class: 'in', maxlength: 1000, rows: 2, placeholder: 'Ví dụ: xuất lúc 14 giờ, giao tận xưởng' });
  const now = h('input', { type: 'checkbox' });
  const inputs = rows.map((r) => ({ r, input: h('input', { class: 'in', type: 'number', min: 0, max: r.left, step: 'any', required: true, value: '', placeholder: 'Số', 'data-col': 'qty', 'aria-label': `Số xuất của ${r.name}` }), warn: h('small', { class: 'gap' }) }));
  const check = () => {
    const to = projectKey(project.value);
    for (const { r, input, warn } of inputs) {
      warn.textContent = [Number(input.value) > r.left && `Chỉ còn ${num(r.left)}`, r.waiting > 0 && `Đang có yêu cầu khác chờ ${num(r.waiting)}`, projectKey(r.project) && to !== projectKey(r.project) && `Hàng này về cho dự án ${r.project}`].filter(Boolean).join('. ');
    }
  };
  return formDialog(can.keep ? 'Xuất hàng' : 'Yêu cầu xuất hàng', 'wide', { icon: 'truck', label: can.keep ? 'Lập phiếu xuất' : 'Gửi yêu cầu' }, () => {
    const body = h('div', { oninput: check },
      h('div', { class: 'kho-fields' }, field('Xuất cho ai', taker), field('Cho dự án', project), field('Cần lúc', needAt), who.input && field('Người yêu cầu', who.input), field('Ghi chú cho thủ kho', note, 'full')),
      h('div', { class: 'kho-acts' }, textBtn('check', 'Lấy hết số còn', 'Ghi số xuất bằng số còn cho mọi món', () => { for (const { r, input } of inputs) input.value = r.left; check(); })),
      h('div', { class: 'order-items' }, inputs.map(({ r, input, warn }) => h('article', { class: 'order-item' }, pic(r), h('div', { class: 'info' }, ident(r)), h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, r.project || NO_PROJECT), input, h('small', {}, `/ ${num(r.left)} ${unitOf(r.unit)}`), warn))))),
      can.keep ? h('label', { class: 'check' }, now, 'Đã giao hàng rồi, trừ kho luôn') : h('p', { class: 'muted' }, 'Số còn chỉ trừ khi thủ kho bấm "Đã xuất".'));
    check();
    return body;
  }, async () => {
    await api('POST', '/api/kho/out', { ...who.value, project: project.value, taker: taker.value, needAt: needAt.value, note: note.value, now: now.checked, lines: inputs.map(({ r, input }) => ({ id: r.id, qty: Number(input.value) })) });
    return { now: now.checked };
  });
}

/** Lấy tồn đầu từ một kho Google Sheet: xem trước, bỏ được các món Sheet ghi chưa chắc. */
async function openingDialog(s) {
  const look = await api('POST', '/api/kho/open', { source: s.id });
  const who = myName();
  const boxes = look.doubt.map((x) => ({ x, input: h('input', { type: 'checkbox', checked: true }) }));
  return formDialog(`Lấy tồn đầu từ "${look.name}"`, 'mid', { icon: 'check', label: 'Lấy tồn đầu' }, () => h('div', {},
    h('p', {}, `Sheet có ${look.count} món còn hàng${look.empty ? `, ${look.empty} món hết hoặc chưa ghi số thì app bỏ qua` : ''}. App chỉ đọc Sheet, không sửa gì ở đó.`),
    h('p', { class: 'muted' }, 'Lấy xong, số tồn ở mọi trang là số trong app. Sửa Google Sheet sau đó không còn làm đổi số trong app.'),
    boxes.length > 0 && [h('p', { class: 'warn-text' }, icon('alert'), `${boxes.length} món Sheet chỉ ghi số nhập, chưa ghi số còn lại. Bỏ dấu món nào không đúng rồi nhập tay sau.`),
      h('div', { class: 'kho-doubt' }, boxes.map(({ x, input }) => h('label', {}, input, h('span', { class: 'grow' }, h('b', {}, x.name), h('small', {}, [x.code, x.note].filter(Boolean).join(' · '))), h('strong', {}, `${num(x.qty)} ${unitOf(x.unit)}`))))],
    who.input && h('div', { class: 'kho-fields' }, field('Người lấy', who.input))),
  () => api('POST', '/api/kho/open', { ...who.value, source: s.id, go: true, skip: boxes.filter(({ input }) => !input.checked).map(({ x }) => x.id) }));
}

// ---------------------------------------------------------------- Nhập hàng

export async function receiveView(root) {
  const here = staying();
  const load = () => Promise.all([api('GET', '/api/kho/coming'), api('GET', '/api/kho/in')]);
  let [coming, docs] = await load();
  if (!here()) return;
  let tab = coming.some((x) => x.left > 0) || !coming.length ? 'left' : 'ready';
  let query = '';
  let project = null;
  const chosen = new Set();
  const head = h('div', { class: 'page-head' });
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'kho-list' });
  const bar = h('div', { class: 'kho-bar', hidden: true });
  const reload = guard(async () => { [coming, docs] = await load(); chosen.clear(); draw(); });
  const search = searchBox('Tìm món, số phiếu, số PO', (v) => { query = v; draw(); });
  const receive = async (items) => { if (await receiveDialog(items, tab, coming)) { await reload(); toast('Đã nhập kho', { action: 'Xem kho', onAction: () => { location.hash = '#/kho'; } }); } };
  const cancel = guard(async (d) => {
    const who = myName();
    const linked = d.lines.some((l) => l.requestId);
    const ok = await formDialog(`Hủy phiếu nhập #${d.id}?`, 'small', { icon: 'trash', label: 'Hủy phiếu nhập', danger: true }, () => h('div', {}, h('p', {}, `${d.lines.length} món của phiếu này ra khỏi kho${linked ? ', dấu "Về" ở phiếu mua cũng trả lại như trước' : ''}. Phiếu vẫn còn trong lịch sử.`), who.input && field('Người hủy', who.input)),
      () => api('POST', `/api/kho/in/${d.id}/cancel`, who.value));
    if (ok) { await reload(); toast('Đã hủy phiếu nhập'); }
  });
  const row = (x) => {
    const on = chosen.has(waitKey(x));
    return h('article', { class: `kho-row pickable${on ? ' picked' : ''}` },
      h('input', { type: 'checkbox', checked: on, 'aria-label': `Chọn ${x.name} ${x.code} để nhập`, onchange: (e) => { if (e.target.checked) chosen.add(waitKey(x)); else chosen.delete(waitKey(x)); draw(); } }),
      pic(x), h('div', { class: 'info' }, ident(x)),
      h('div', { class: 'kho-where' }, h('b', {}, x.project || 'Chưa ghi dự án'), h('small', {}, [requestName(x.requestId, x.title), x.contract && `PO ${x.contract.replace(/^po\s*:?\s*/i, '')}`, x.requester].filter(Boolean).join(' · '))),
      h('div', { class: 'need-qty' }, h('b', {}, num(x[tab])), h('small', {}, unitOf(x.unit)), tab === 'left' && x.issued > 0 && h('span', { class: 'pill' }, `đã về ${num(x.issued)} / ${num(x.need)}`)),
      h('div', { class: 'acts' }, textBtn('box', 'Nhập', `Nhập kho ${x.name}`, () => receive([x]))));
  };
  const doc = (d) => h('article', { class: `kho-doc${d.cancelledAt ? ' off' : ''}` },
    h('div', { class: 'kho-doc-head' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, `${d.kind === 'open' ? 'Tồn đầu' : 'Phiếu nhập'} #${d.id} · ${dmy(d.day)}`), h('small', {}, [d.by, roleName(d.role), d.note].filter(Boolean).join(' · '))),
      d.cancelledAt ? h('span', { class: 'pill bad' }, `Đã hủy${d.cancelledBy ? `, ${d.cancelledBy}` : ''}`) : can.keep && moreMenu([textBtn('trash', 'Hủy phiếu', 'Hủy phiếu nhập ghi nhầm', () => cancel(d), 'del')], { label: '', title: 'Hủy phiếu' })),
    h('ul', { class: 'kho-lines' }, d.lines.slice(0, 30).map((l) => h('li', {}, h('span', { class: 'grow' }, h('b', {}, l.name), ` ${l.code}`, h('small', {}, [l.project || NO_PROJECT, l.requestId && `phiếu #${l.requestId}`, l.used > 0 && `đã xuất ${num(l.used)}`].filter(Boolean).join(' · '))), h('strong', {}, `${num(l.qty)} ${unitOf(l.unit)}`))), d.lines.length > 30 && h('li', {}, `và ${d.lines.length - 30} món nữa`)));
  const draw = () => {
    const of = (t) => coming.filter((x) => x[t] > 0);
    const names = (tab === 'docs' ? docs.flatMap((d) => d.lines) : of(tab)).map((x) => x.project);
    if (project !== null && !names.some((n) => projectKey(n) === project)) project = null;
    const inside = (x) => project === null || projectKey(x.project) === project;
    head.replaceChildren(h('div', {}, h('h1', {}, 'Nhập hàng'), h('p', {}, 'Chọn món của phiếu mua vừa về, hoặc ghi tay món không có trong phiếu.')),
      h('div', { class: 'right' }, search, h('button', { type: 'button', class: 'btn primary', onclick: () => receive([]) }, icon('plus'), 'Ghi tay')));
    const go = (t) => () => { tab = t; chosen.clear(); draw(); };
    chips.replaceChildren(...[chip(tab === 'left', 'Đang chờ về', of('left').length, go('left')),
      (of('ready').length > 0 || tab === 'ready') && chip(tab === 'ready', 'Đã ghi về, chưa nhập kho', of('ready').length, go('ready')),
      chip(tab === 'docs', 'Phiếu nhập', docs.length, go('docs')), projectFilter(names, project, (x) => { project = x; draw(); })].filter(Boolean));
    const shown = tab === 'docs' ? docs.filter((d) => d.lines.some(inside) && has(query, `#${d.id}`, d.by, d.note, ...d.lines.flatMap((l) => [l.name, l.code, l.project])))
      : of(tab).filter((x) => inside(x) && has(query, x.name, x.code, x.brand, x.spec, x.project, x.title, `#${x.requestId}`, x.contract, x.requester)).sort((a, b) => a.project.localeCompare(b.project, 'vi') || b.requestId - a.requestId);
    list.replaceChildren(...(shown.length ? shown.map(tab === 'docs' ? doc : row) : [query || project !== null ? empty('search', 'Không tìm thấy') : empty(tab === 'docs' ? 'sheet' : 'truck', { left: 'Không có món nào đang chờ về', ready: 'Mọi món đã về đều đã nhập kho', docs: 'Chưa có phiếu nhập nào' }[tab])]));
    bar.hidden = !chosen.size;
    bar.replaceChildren(h('span', { class: 'grow' }, `Đã chọn ${chosen.size} món`), h('button', { type: 'button', class: 'btn', onclick: () => { chosen.clear(); draw(); } }, 'Bỏ chọn'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => receive(coming.filter((x) => chosen.has(waitKey(x)))) }, icon('box'), 'Nhập kho'));
  };
  draw();
  root.replaceChildren(h('div', { class: 'page' }, head, chips, list, bar));
}

/** Hộp nhập kho. items: món của phiếu mua đã chọn; thêm được món ghi tay. part: 'left' là hàng vừa về, 'ready' là hàng người mua đã ghi về. coming: mọi món các phiếu đang chờ, để món ghi tay gắn được vào phiếu. */
function receiveDialog(items, part, coming) {
  const who = myName();
  const day = h('input', { class: 'in', type: 'date', required: true, value: today(), max: today() });
  const note = h('input', { class: 'in', maxlength: 1000, placeholder: 'Ví dụ: số phiếu giao hàng' });
  const linked = items.map((x) => ({ x, input: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: x[part] || x.left || x.ready, 'data-col': 'qty', 'aria-label': `Số nhập của ${x.name}` }), warn: h('small', { class: 'gap' }) }));
  const extra = [];
  const box = h('div', { class: 'order-items' });
  const flat = catalog.devices.flatMap((d) => d.variants.map((v) => ({ name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit, sid: v.sid, image: v.image })));
  const text = (value, label, props = {}) => h('input', { class: 'in', value, maxlength: 300, 'aria-label': label, placeholder: label, ...props });
  const add = (from = null) => {
    const last = extra.at(-1)?.project.value || (new Set(items.map((x) => x.project)).size === 1 ? items[0].project : '');
    const x = { from, picks: new Map(), links: h('div', { class: 'kho-links' }), project: text(last, 'Dự án', { list: 'dl-project' }), qty: h('input', { class: 'in', type: 'number', min: 0, step: 'any', required: true, value: '', 'data-col': 'qty', placeholder: 'Số', 'aria-label': 'Số nhập' }) };
    if (!from) Object.assign(x, { name: text('', 'Tên món', { required: true }), code: text('', 'Mã hàng'), brand: text('', 'Hãng', { list: 'dl-brand' }), unit: text('Cái', 'Đơn vị', { list: 'dl-unit', maxlength: 50 }) });
    extra.push(x);
    draw();
    (x.name || x.qty).focus();
  };
  const chosen = new Set(items.map(waitKey));
  const plan = () => planHands(extra.map((x) => ({ item: x.from || { name: x.name.value, code: x.code.value, unit: x.unit.value }, project: x.project.value, qty: x.qty.value, picks: x.picks })), coming, chosen);
  /** Món ghi tay mà phiếu đang chờ: cho thấy phiếu nào, gắn bao nhiêu, còn bao nhiêu không thuộc phiếu. Bỏ dấu được. */
  const showLinks = () => plan().forEach(({ offers, rest }, i) => {
    const x = extra[i];
    const unit = unitOf(x.from ? x.from.unit : x.unit.value);
    const asked = Number(x.qty.value) > 0;
    x.links.replaceChildren(...offers.map((o) => {
      const where = `${requestName(o.x.requestId, o.x.title)} (#${o.x.requestId}${projectKey(x.project.value) ? '' : `, ${o.x.project || 'chưa ghi dự án'}`})`;
      const wait = o.x.left > 0 ? `đang chờ ${num(o.room)} ${unitOf(o.x.unit)}` : `đã ghi về ${num(o.room)} ${unitOf(o.x.unit)}, chưa nhập kho`;
      if (o.unit) return h('p', { class: 'warn-text' }, icon('alert'), `Phiếu ${where} ${wait} món này. Khác đơn vị tính nên app không gắn được, hãy nhập ở thẻ "Đang chờ về".`);
      return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.on, onchange: (e) => { x.picks.set(waitKey(o.x), e.target.checked); showLinks(); } }),
        h('span', {}, h('b', {}, `Phiếu ${where} ${wait} món này.`), ' ', !o.on ? 'Không gắn thì phiếu vẫn coi là chưa về.' : asked ? `Ghi ${num(o.qty)} vào phiếu này.` : 'Hàng nhập sẽ ghi vào phiếu này.'));
    }), ...(asked && rest > 0 && offers.some((o) => o.on) ? [h('p', { class: 'muted' }, `Còn ${num(rest)} ${unit} dư, vào kho mà không thuộc phiếu nào.`)] : []));
  });
  const draw = () => { box.replaceChildren(
    ...linked.map(({ x, input, warn }) => h('article', { class: 'order-item' }, pic(x), h('div', { class: 'info' }, ident(x)),
      h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, `${x.project || 'Chưa ghi dự án'} · #${x.requestId}`), input, h('small', {}, `/ ${num(x[part] || x.left || x.ready)} ${unitOf(x.unit)}`), warn)))),
    ...extra.map((x) => h('article', { class: 'order-item kho-hand' }, x.from ? pic(x.from) : h('span', { class: 'no-pic' }),
      x.from ? h('div', { class: 'info' }, ident(x.from)) : h('div', { class: 'kho-hand-item' }, x.name, x.code, x.brand),
      h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, x.project), x.qty, x.from ? h('small', {}, unitOf(x.from.unit)) : h('span', { class: 'kho-unit' }, x.unit),
        h('button', { type: 'button', class: 'icon del', title: 'Bỏ dòng này', 'aria-label': 'Bỏ dòng này', onclick: () => { extra.splice(extra.indexOf(x), 1); draw(); } }, icon('close'))), x.links))));
    showLinks(); };
  const found = h('div', { class: 'kho-found' });
  const find = h('input', { class: 'in', type: 'search', placeholder: 'Thêm món khác: gõ tên hoặc mã', 'aria-label': 'Tìm trong danh sách thiết bị', oninput: () => look() });
  const look = () => {
    const q = find.value.trim();
    found.replaceChildren(...(!q ? [] : [
      ...flat.filter((v) => has(q, v.name, v.code, v.brand, v.spec)).slice(0, 6).map((v) => h('button', { type: 'button', class: 'kho-hit', onclick: () => { find.value = ''; look(); add(v); } }, v.image && thumb(v.image, '', v.name), h('span', { class: 'grow' }, h('b', {}, v.name), h('small', {}, [v.brand, v.code, v.spec].filter(Boolean).join(' · '))))),
      h('button', { type: 'button', class: 'kho-hit new', onclick: () => { const v = find.value.trim(); find.value = ''; look(); add(); extra.at(-1).name.value = v; showLinks(); } }, icon('plus'), `Ghi tay "${q}", món chưa có trong danh sách`)]));
  };
  if (!items.length) queueMicrotask(() => find.focus());
  draw();
  return formDialog('Nhập kho', 'wide', { icon: 'box', label: 'Nhập kho' }, () => h('div', { oninput: () => { for (const { x, input, warn } of linked) { const most = x[part] || x.left || x.ready; warn.textContent = Number(input.value) > most ? `Nhiều hơn số đang chờ (${num(most)})` : ''; } showLinks(); } },
    h('div', { class: 'kho-fields' }, field('Ngày về', day), who.input && field('Người nhập', who.input), field('Ghi chú', note)),
    box, h('div', { class: 'kho-add' }, h('div', { class: 'search' }, icon('search'), find), found),
    items.length > 0 && h('p', { class: 'muted' }, part === 'ready' ? 'Người mua đã ghi "Về" các món này, app chỉ đưa vào kho.' : 'App tự ghi "Về" ở phiếu mua, không phải đánh dấu lại.')),
  () => {
    const plans = plan();
    const lines = [...linked.map(({ x, input }) => ({ requestId: x.requestId, uid: x.uid, from: x.issued, stocked: x.stocked, qty: Number(input.value) })).filter((x) => x.qty > 0), ...linkedLines(plans),
      ...extra.map((x, i) => ({ x, qty: Number(x.qty.value) > 0 ? plans[i].rest : Number(x.qty.value), whole: plans[i].offers.some((o) => o.qty > 0) })).filter(({ qty, whole }) => qty > 0 || !whole).map(({ x, qty }) => ({ project: x.project.value, qty, ...(x.from ? { name: x.from.name, code: x.from.code, brand: x.from.brand, spec: x.from.spec, unit: x.from.unit, sid: x.from.sid } : { name: x.name.value, code: x.code.value, brand: x.brand.value, unit: x.unit.value }) }))];
    if (!lines.length) throw new Error('Chưa có món nào để nhập.');
    return api('POST', '/api/kho/in', { ...who.value, day: day.value, note: note.value, lines });
  });
}

// ---------------------------------------------------------------- Xuất hàng

const STATES = [['wait', 'Đang chờ'], ['done', 'Đã xuất'], ['cancel', 'Đã hủy']];

export async function issuesView(root) {
  const here = staying();
  let docs = await api('GET', '/api/kho/out');
  if (!here()) return;
  let state = docs.some((d) => d.state === 'wait') || !docs.length ? 'wait' : 'done';
  let query = '';
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'kho-list' });
  const reload = guard(async () => { docs = await api('GET', '/api/kho/out'); draw(); });
  const act = (fn) => guard(async (d) => { if (await fn(d)) { await reload(); countIssues(); } });
  const finish = act(async (d) => {
    const who = myName();
    const ok = await formDialog(`Đã xuất phiếu #${d.id}?`, 'mid', { icon: 'check', label: 'Đã xuất' }, () => h('div', {},
      h('p', {}, `Giao cho ${d.taker}${d.project ? `, dự án ${d.project}` : ''}. Bấm xong thì số còn trong kho trừ ngay.`), lines(d), who.input && field('Người xuất', who.input)),
    () => api('POST', `/api/kho/out/${d.id}/done`, who.value));
    if (ok) toast('Đã xuất kho', { action: 'In phiếu', onAction: () => print(d.id) });
    return ok;
  });
  const cancel = act(async (d) => {
    const who = myName();
    const reason = h('input', { class: 'in', maxlength: 500, placeholder: 'Không bắt buộc' });
    const ok = await formDialog(d.state === 'done' ? `Hủy phiếu xuất #${d.id}?` : `Hủy yêu cầu #${d.id}?`, 'small', { icon: 'trash', label: d.state === 'done' ? 'Hủy phiếu xuất' : 'Hủy yêu cầu', danger: true },
      () => h('div', { class: 'kho-stack' }, h('p', {}, d.state === 'done' ? 'Số hàng của phiếu này trở lại kho. Phiếu vẫn còn trong lịch sử.' : 'Yêu cầu chưa xuất nên số còn không đổi.'), field('Lý do', reason), who.input && field('Người hủy', who.input)),
      () => api('POST', `/api/kho/out/${d.id}/cancel`, { ...who.value, reason: reason.value }));
    if (ok) toast('Đã hủy');
    return ok;
  });
  const print = (id) => { const d = docs.find((x) => x.id === id); if (d) printIssue(d); };
  const mine = (d) => !me.user || d.userId === me.user.id;
  const lines = (d) => h('ul', { class: 'kho-lines' }, d.lines.map((l) => h('li', {}, h('span', { class: 'grow' }, h('b', {}, l.name), ` ${l.code}`,
    l.cross && h('small', { class: 'gap' }, `Lấy của dự án ${l.project}`), d.state === 'wait' && l.short > 0 && h('small', { class: 'gap' }, `Kho chỉ còn ${num(Math.round((l.qty - l.short) * 1e6) / 1e6)}`)), h('strong', {}, `${num(l.qty)} ${unitOf(l.unit)}`))));
  const card = (d) => {
    const late = d.state === 'wait' && d.needAt < nowLocal().slice(0, 16) && new Date(d.needAt) < new Date();
    return h('article', { class: `kho-doc${d.state === 'cancel' ? ' off' : ''}` },
      h('div', { class: 'kho-doc-head' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, `#${d.id} · ${d.taker}`), h('small', {}, [d.project || NO_PROJECT, `${d.by} yêu cầu`, stamp(d.createdAt)].filter(Boolean).join(' · '))),
        d.state === 'wait' ? h('span', { class: `pill ${late ? 'bad' : 'warn'}` }, icon('calendar'), `${late ? 'Quá giờ: ' : 'Cần '}${moment(d.needAt)}`)
          : d.state === 'done' ? h('span', { class: 'pill good' }, icon('check'), `Xuất ${stamp(d.doneAt)}`) : h('span', { class: 'pill' }, `Hủy ${stamp(d.endedAt)}`)),
      d.note && h('p', { class: 'kho-note' }, icon('note'), d.note), lines(d),
      d.state === 'cancel' && (d.reason || d.endedBy) && h('small', {}, [d.endedBy && `${d.endedBy} hủy`, d.reason].filter(Boolean).join(': ')),
      h('div', { class: 'kho-acts' }, d.state === 'done' && d.doneBy && h('small', { class: 'grow' }, `${d.doneBy} xuất`),
        (d.state === 'done' ? can.keep : d.state === 'wait' && (can.keep || (can.ask && mine(d)))) && textBtn('trash', 'Hủy', d.state === 'done' ? 'Hủy phiếu xuất, trả hàng về kho' : 'Hủy yêu cầu này', () => cancel(d), 'del'),
        d.state !== 'cancel' && textBtn('file', 'Excel', 'Xuất phiếu xuất kho ra Excel theo mẫu', () => download(`/api/kho/out/${d.id}/excel`)),
        d.state !== 'cancel' && textBtn('sheet', 'In phiếu', 'In phiếu xuất kho theo mẫu', () => print(d.id)),
        d.state === 'wait' && can.keep && h('button', { type: 'button', class: 'btn primary', onclick: () => finish(d) }, icon('check'), 'Đã xuất')));
  };
  const draw = () => {
    const of = (s) => docs.filter((d) => d.state === s);
    chips.replaceChildren(...STATES.map(([s, label]) => chip(state === s, label, of(s).length, () => { state = s; draw(); })));
    const shown = of(state).filter((d) => has(query, `#${d.id}`, d.taker, d.project, d.by, d.note, ...d.lines.flatMap((l) => [l.name, l.code])));
    if (state === 'wait') shown.sort((a, b) => a.needAt.localeCompare(b.needAt) || a.id - b.id);
    list.replaceChildren(...(shown.length ? shown.map(card) : [query ? empty('search', 'Không tìm thấy') : empty('truck', { wait: 'Không có yêu cầu nào đang chờ', done: 'Chưa xuất phiếu nào', cancel: 'Chưa hủy phiếu nào' }[state])]));
  };
  draw();
  root.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Xuất hàng'), h('p', {}, can.keep ? 'Giao hàng xong thì bấm "Đã xuất", lúc đó số còn mới trừ.' : 'Yêu cầu chờ thủ kho xác nhận. Thủ kho bấm "Đã xuất" thì số còn mới trừ.')),
    h('div', { class: 'right' }, searchBox('Tìm phiếu xuất', (v) => { query = v; draw(); }), can.ask && h('a', { class: 'btn primary', href: '#/kho' }, icon('plus'), 'Chọn hàng để xuất'))), chips, list));
  // Rời trang thì danh sách này không còn trong trang, lần báo sau tự thôi theo dõi.
  const again = () => { if (list.isConnected) whenFree(list, reload); else listeners.delete(again); };
  listeners.add(again);
}
