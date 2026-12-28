// Hai thẻ Hàng còn và Xuất hàng ở trang của một dự án. Thẻ Nhập hàng ở receive.js. Chỉ có số lượng, không có giá.
import { h, icon, textBtn, api, toast, dmy, fold, openDialog, download, enterMovesDown } from './util.js';
import { me, can } from './session.js';
import { projectKey, projectLink } from './status.js';
import { unitOf } from './units.js';
import { printIssue } from './issue-print.js';
import { NO_PROJECT, chip, empty, field, formDialog, guard, has, ident, moment, myName, nowLocal, num, pic, searchBox, stamp, writer, khoChanged } from './kho-parts.js';

const badge = document.getElementById?.('nav-issues');
let seen = '';
/** Số yêu cầu xuất đang chờ của mọi dự án, hiện cạnh mục Dự án cho Thủ kho. Dữ liệu có thay đổi, kể cả từ máy khác, thì trang kho đang mở tự lấy số mới. */
export async function countIssues() {
  let got;
  try { got = await api('GET', '/api/kho/waiting'); } catch { return; }
  badge.textContent = (can.keep && got.waiting) || '';
  const fresh = seen && seen !== got.mark;
  seen = got.mark;
  if (fresh) khoChanged();
}

/** Dòng nhắc ở thẻ dự án. wait: { count, needAt }, needAt là giờ cần sớm nhất. */
export const waitText = ({ count, needAt }) => `${count} yêu cầu chờ xuất · ${isPast(needAt) ? 'quá giờ' : 'cần'} ${moment(needAt)}`;
export const isPast = (needAt) => new Date(needAt) < new Date();

// ---------------------------------------------------------------- Thẻ Hàng còn của một dự án

/** ctx: { name, gone, rows, sheets, reload }, đổi mỗi lần đọc lại. Trả về { tools, node, draw } cho trang dự án. */
export function stockTab(ctx) {
  let query = ctx.find;
  /** Các dòng đang chọn để xuất: id -> số đã gõ ở dòng đó, trống là chọn mà chưa gõ số. */
  const chosen = new Map();
  const list = h('div', { class: 'kho-list' });
  const bar = h('div', { class: 'kho-bar', hidden: true });
  const issue = guard(async () => {
    const made = await askIssue(ctx.rows.filter((r) => chosen.has(r.id)), chosen);
    if (!made) return;
    chosen.clear();
    await ctx.reload();
    countIssues();
    toast(made.now ? 'Đã xuất kho' : 'Đã gửi yêu cầu cho thủ kho', { action: 'Xem', onAction: () => { location.hash = projectLink(ctx.name, 'xuat'); } });
  });
  const drawBar = () => {
    bar.hidden = !chosen.size;
    bar.replaceChildren(h('span', { class: 'grow' }, `Đã chọn ${chosen.size} món`), h('button', { type: 'button', class: 'btn', onclick: () => { chosen.clear(); draw(); } }, 'Bỏ chọn'), h('button', { type: 'button', class: 'btn primary', onclick: issue }, icon('truck'), can.keep ? 'Xuất hàng' : 'Yêu cầu xuất'));
  };
  const row = (r) => {
    const free = Math.round((r.left - r.waiting) * 1e6) / 1e6;
    const tick = h('input', { type: 'checkbox', 'aria-label': `Chọn ${r.name} ${r.code} để xuất`, onchange: () => pick(tick.checked) });
    const qty = h('input', { class: 'in', type: 'number', min: 0, step: 'any', value: chosen.get(r.id) || '', placeholder: 'Số xuất', 'data-col': 'qty', 'aria-label': `Số xuất của ${r.name} ${r.code}`, oninput: () => { if (qty.value) chosen.set(r.id, qty.value); else chosen.delete(r.id); show(); } });
    const pick = (on) => { if (on) chosen.set(r.id, qty.value); else { chosen.delete(r.id); qty.value = ''; } show(); };
    // Chỉ đổi đúng dòng này, không vẽ lại cả danh sách, để đang gõ không mất con trỏ.
    const show = () => {
      const on = chosen.has(r.id);
      tick.checked = on;
      el.classList.toggle('picked', on);
      qty.classList.toggle('over', Number(qty.value) > r.left);
      qty.title = Number(qty.value) > r.left ? `Chỉ còn ${num(r.left)}` : '';
      drawBar();
    };
    // Bấm chỗ nào của dòng cũng là chọn rồi gõ số luôn, trừ khi bấm vào nút, ô nhập hoặc đang bôi đen chữ.
    const el = h('article', { class: `kho-row${can.ask ? ' pickable' : ''}`, onclick: can.ask ? (e) => { if (!e.target.closest('button,a,input') && !String(getSelection())) { pick(!chosen.has(r.id)); if (chosen.has(r.id)) qty.focus(); } } : null },
      can.ask && tick, pic(r), h('div', { class: 'info' }, ident(r)),
      h('div', { class: 'kho-where' }, h('small', {}, `Về ${r.days.length > 1 ? `${r.days.length} lần, gần nhất ` : ''}${dmy(r.days.at(-1))}${r.places.length ? ` · ${r.places.join(', ')}` : ''}`)),
      h('div', { class: 'need-qty' }, h('b', {}, num(r.left)), h('small', {}, unitOf(r.unit)), r.waiting > 0 && h('span', { class: `pill ${free < 0 ? 'bad' : 'warn'}`, title: free < 0 ? 'Yêu cầu đang chờ nhiều hơn số còn' : 'Số đang có người yêu cầu, chưa xuất' }, `chờ xuất ${num(r.waiting)}`)),
      can.ask && h('div', { class: 'kho-take' }, qty),
      h('div', { class: 'acts' }, textBtn('history', 'Lịch sử', `Các lần nhập và xuất của ${r.name}`, guard(() => movesDialog(r)))));
    show();
    return el;
  };
  const start = (s) => guard(async () => { if (await openingDialog(s)) { await ctx.reload(); toast('Đã lấy tồn đầu. Từ giờ app dùng số trong kho của app.'); } });
  const draw = () => {
    for (const id of chosen.keys()) if (!ctx.rows.some((r) => r.id === id)) chosen.delete(id);
    // Tìm đúng một mã thì món mang đúng mã đó đứng trước các mã dài hơn.
    const exact = (r) => fold(r.code) === fold(query.trim());
    const shown = ctx.rows.filter((r) => has(query, r.name, r.code, r.brand, r.spec)).sort((a, b) => exact(b) - exact(a));
    excel.hidden = !ctx.rows.length;
    // Tồn đầu từ Google Sheet không ghi dự án nên nằm ở Kho chung.
    const offer = can.keep && !ctx.name ? ctx.sheets.map((s) => h('div', { class: 'kho-open' }, icon('sheet'), h('span', { class: 'grow' }, `Chưa lấy tồn đầu từ Google Sheet "${s.name}". App lấy số một lần, sau đó chỉ dùng số trong app.`), h('button', { type: 'button', class: 'btn', onclick: start(s) }, 'Lấy tồn đầu'))) : [];
    list.replaceChildren(...offer, ...(shown.length ? shown.map(row) : [ctx.rows.length ? empty('search', 'Không tìm thấy món nào') : empty('box', ctx.name ? 'Dự án không còn hàng nào trong kho' : 'Kho chung chưa có hàng')]));
    drawBar();
  };
  const save = () => download(`/api/kho/excel?project=${encodeURIComponent(ctx.name)}`);
  const excel = h('button', { type: 'button', class: 'btn excel wide-only', onclick: save }, icon('file'), 'Xuất Excel');
  enterMovesDown(list);
  return {
    tools: [searchBox('Tìm tên món, mã hàng', (v) => { query = v; draw(); }, query), excel], node: h('div', {}, list, bar), draw,
    // Điện thoại hẹp nên nút này nằm trong mục Khác.
    more: [textBtn('file', 'Xuất Excel', 'Xuất hàng còn ra Excel', save, 'phone-only')],
  };
}

/** Các lần nhập, xuất của một dòng. */
async function movesDialog(r) {
  const list = await api('GET', `/api/kho/moves?id=${encodeURIComponent(r.id)}`);
  const what = (m) => ({ open: 'Tồn đầu', in: 'Nhập', out: `Xuất cho ${m.taker}`, wait: `Chờ xuất cho ${m.taker}` })[m.kind];
  openDialog(r.name, 'mid', h('p', { class: 'muted' }, [r.code, r.project || NO_PROJECT, `còn ${num(r.left)} ${unitOf(r.unit)}`].filter(Boolean).join(' · ')),
    h('div', { class: 'hist' }, list.map((m) => h('div', { class: `kho-move${m.off ? ' off' : ''}` }, h('time', {}, dmy(m.at)), h('span', { class: 'grow' }, h('b', {}, what(m)), h('small', {}, [m.by, m.note, m.off && 'đã hủy'].filter(Boolean).join(' · ')), m.edits?.map((e) => h('small', {}, `Sửa từ ${num(e.from)} thành ${num(e.to)} · ${e.by} · ${stamp(e.at)}`))), h('strong', {}, `${m.qty > 0 ? '+' : ''}${num(m.qty)}`)))));
}

/** Lập yêu cầu xuất cho các dòng đã chọn. typed: id -> số đã gõ sẵn ở danh sách. Trả về null nếu thôi, { now } nếu đã gửi. */
function askIssue(rows, typed) {
  const who = myName();
  const write = writer();
  const own = [...new Set(rows.map((r) => projectKey(r.project)).filter(Boolean))];
  const project = h('input', { class: 'in', list: 'dl-project', maxlength: 300, value: own.length === 1 ? rows.find((r) => projectKey(r.project) === own[0]).project : '', placeholder: 'Tên dự án' });
  const taker = h('input', { class: 'in', required: true, maxlength: 200, list: 'dl-person', placeholder: 'Người hoặc tổ nhận hàng' });
  const needAt = h('input', { class: 'in', type: 'datetime-local', required: true, value: nowLocal() });
  const note = h('textarea', { class: 'in', maxlength: 1000, rows: 2, placeholder: 'Ví dụ: xuất lúc 14 giờ, giao tận xưởng' });
  const now = h('input', { type: 'checkbox' });
  const inputs = rows.map((r) => ({ r, input: h('input', { class: 'in', type: 'number', min: 0, max: r.left, step: 'any', required: true, value: typed.get(r.id) || '', placeholder: 'Số', 'data-col': 'qty', 'aria-label': `Số xuất của ${r.name}` }), warn: h('small', { class: 'gap' }) }));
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
    await write('/api/kho/out', { ...who.value, project: project.value, taker: taker.value, needAt: needAt.value, note: note.value, now: now.checked, lines: inputs.map(({ r, input }) => ({ id: r.id, qty: Number(input.value) })) });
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

// ---------------------------------------------------------------- Thẻ Xuất hàng của một dự án

const STATES = [['wait', 'Đang chờ'], ['done', 'Đã xuất'], ['cancel', 'Đã hủy']];

/** ctx: { name, outs, reload }. Yêu cầu nằm ở dự án đang giữ hàng; dự án nhận hàng của nơi khác thì xem ở "Nhận từ nơi khác". */
export function issuesTab(ctx) {
  const here = projectKey(ctx.name);
  const holds = (d) => d.lines.some((l) => projectKey(l.project) === here);
  const held = () => ctx.outs.filter(holds);
  const came = () => ctx.outs.filter((d) => !holds(d) && projectKey(d.project) === here);
  let state = held().some((d) => d.state === 'wait') ? 'wait' : held().some((d) => d.state === 'done') ? 'done' : came().length ? 'came' : 'wait';
  let query = '';
  const chips = h('div', { class: 'chips' });
  const list = h('div', { class: 'kho-list' });
  const act = (fn) => guard(async (d) => { if (await fn(d)) { await ctx.reload(); countIssues(); } });
  const finish = act(async (d) => {
    const who = myName();
    const write = writer();
    const ok = await formDialog(`Đã xuất phiếu #${d.id}?`, 'mid', { icon: 'check', label: 'Đã xuất' }, () => h('div', {},
      h('p', {}, `Giao cho ${d.taker}${d.project ? `, dự án ${d.project}` : ''}. Bấm xong thì số còn trong kho trừ ngay.`), lines(d), who.input && field('Người xuất', who.input)),
    () => write(`/api/kho/out/${d.id}/done`, who.value));
    if (ok) toast('Đã xuất kho', { action: 'In phiếu', onAction: () => print(d.id) });
    return ok;
  });
  const cancel = act(async (d) => {
    const who = myName();
    const write = writer();
    const reason = h('input', { class: 'in', maxlength: 500, placeholder: 'Không bắt buộc' });
    const ok = await formDialog(d.state === 'done' ? `Hủy phiếu xuất #${d.id}?` : `Hủy yêu cầu #${d.id}?`, 'small', { icon: 'trash', label: d.state === 'done' ? 'Hủy phiếu xuất' : 'Hủy yêu cầu', danger: true },
      () => h('div', { class: 'kho-stack' }, h('p', {}, d.state === 'done' ? 'Số hàng của phiếu này trở lại kho. Phiếu vẫn còn trong lịch sử.' : 'Yêu cầu chưa xuất nên số còn không đổi.'), field('Lý do', reason), who.input && field('Người hủy', who.input)),
      () => write(`/api/kho/out/${d.id}/cancel`, { ...who.value, reason: reason.value }));
    if (ok) toast('Đã hủy');
    return ok;
  });
  const print = (id) => { const d = ctx.outs.find((x) => x.id === id); if (d) printIssue(d); };
  const mine = (d) => !me.user || d.userId === me.user.id;
  const lines = (d) => h('ul', { class: 'kho-lines' }, d.lines.map((l) => h('li', {}, h('span', { class: 'grow' }, h('b', {}, l.name), ` ${l.code}`,
    projectKey(l.project) !== here && h('small', { class: 'gap' }, l.project ? `Lấy của dự án ${l.project}` : `Lấy từ ${NO_PROJECT}`), d.state === 'wait' && l.short > 0 && h('small', { class: 'gap' }, `Kho chỉ còn ${num(Math.round((l.qty - l.short) * 1e6) / 1e6)}`)), h('strong', {}, `${num(l.qty)} ${unitOf(l.unit)}`))));
  const card = (d) => {
    const late = d.state === 'wait' && isPast(d.needAt);
    // Hàng của nơi khác thì xác nhận hay hủy ở nơi đang giữ hàng.
    const from = d.lines[0].project;
    const own = holds(d);
    return h('article', { class: `kho-doc${d.state === 'cancel' ? ' off' : ''}` },
      h('div', { class: 'kho-doc-head' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, `#${d.id} · ${d.taker}`), h('small', {}, [projectKey(d.project) !== here && (d.project ? `Cho dự án ${d.project}` : 'Không ghi cho dự án nào'), `${d.by} yêu cầu`, stamp(d.createdAt)].filter(Boolean).join(' · '))),
        d.state === 'wait' ? h('span', { class: `pill ${late ? 'bad' : 'warn'}` }, icon('calendar'), `${late ? 'Quá giờ: ' : 'Cần '}${moment(d.needAt)}`)
          : d.state === 'done' ? h('span', { class: 'pill good' }, icon('check'), `Xuất ${stamp(d.doneAt)}`) : h('span', { class: 'pill' }, `Hủy ${stamp(d.endedAt)}`)),
      d.note && h('p', { class: 'kho-note' }, icon('note'), d.note), lines(d),
      d.state === 'cancel' && (d.reason || d.endedBy) && h('small', {}, [d.endedBy && `${d.endedBy} hủy`, d.reason].filter(Boolean).join(': ')),
      h('div', { class: 'kho-acts' }, d.state === 'done' && d.doneBy && h('small', { class: 'grow' }, `${d.doneBy} xuất`),
        !own && h('a', { class: 'act', href: projectLink(from, 'xuat') }, icon('truck'), `Mở ở ${from || NO_PROJECT}`),
        own && (d.state === 'done' ? can.keep : d.state === 'wait' && (can.keep || (can.ask && mine(d)))) && textBtn('trash', 'Hủy', d.state === 'done' ? 'Hủy phiếu xuất, trả hàng về kho' : 'Hủy yêu cầu này', () => cancel(d), 'del'),
        d.state !== 'cancel' && textBtn('file', 'Excel', 'Xuất phiếu xuất kho ra Excel theo mẫu', () => download(`/api/kho/out/${d.id}/excel`)),
        d.state !== 'cancel' && textBtn('sheet', 'In phiếu', 'In phiếu xuất kho theo mẫu', () => print(d.id)),
        own && d.state === 'wait' && can.keep && h('button', { type: 'button', class: 'btn primary', onclick: () => finish(d) }, icon('check'), 'Đã xuất')));
  };
  const draw = () => {
    const of = (x) => (x === 'came' ? came() : held().filter((d) => d.state === x));
    chips.replaceChildren(...[...STATES, ...(came().length || state === 'came' ? [['came', 'Nhận từ nơi khác']] : [])].map(([x, label]) => chip(state === x, label, of(x).length, () => { state = x; draw(); })));
    const shown = of(state).filter((d) => has(query, `#${d.id}`, d.taker, d.project, d.by, d.note, ...d.lines.flatMap((l) => [l.name, l.code])));
    if (state === 'wait') shown.sort((a, b) => a.needAt.localeCompare(b.needAt) || a.id - b.id);
    list.replaceChildren(...(state === 'wait' && shown.length ? [h('p', { class: 'muted kho-hint' }, can.keep ? 'Giao hàng xong thì bấm "Đã xuất", lúc đó số còn mới trừ.' : 'Thủ kho bấm "Đã xuất" thì số còn mới trừ.')] : []),
      ...(shown.length ? shown.map(card) : [query ? empty('search', 'Không tìm thấy') : empty('truck', { wait: 'Không có yêu cầu nào đang chờ', done: 'Chưa xuất phiếu nào', cancel: 'Chưa hủy phiếu nào', came: 'Chưa nhận hàng từ nơi khác' }[state])]));
  };
  return { tools: [searchBox('Tìm phiếu xuất', (v) => { query = v; draw(); }), can.ask && ctx.rows.length > 0 && h('a', { class: 'btn wide-only', href: projectLink(ctx.name, 'kho') }, icon('plus'), 'Chọn hàng để xuất')].filter(Boolean), node: h('div', {}, chips, list), draw };
}
