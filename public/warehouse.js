// Phần kho: Hàng còn trong kho, Xuất hàng. Trang Nhập hàng ở receive.js. Chỉ có số lượng, không có giá.
import { h, icon, textBtn, api, toast, dmy, openDialog, download, staying, whenFree } from './util.js';
import { me, can } from './session.js';
import { projectKey } from './status.js';
import { unitOf } from './units.js';
import { printIssue } from './issue-print.js';
import { NO_PROJECT, chip, empty, field, formDialog, guard, has, ident, moment, myName, nowLocal, num, pic, projectFilter, searchBox, stamp } from './kho-parts.js';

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
