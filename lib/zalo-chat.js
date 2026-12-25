import { matchLine, nameOf } from '../public/match.js';
import { factsOf } from '../public/follow.js';
import { unitOf } from '../public/units.js';
import { projectKey, requestName } from '../public/status.js';
import { LEAD, brakeOf, newSetId, roleOf, wattOf } from '../public/sets.js';
import { brandKey } from '../public/brands.js';
import { ZaloError } from './zalo.js';
import { readAsk } from './zalo-ask.js';
import { readExtra, readOrder, readProject } from './zalo-order.js';
import { byCodeIn, cablesFor, distance, facetsOf, filterOptions, findItems, findSets, readNeed, refineNeed, saysMore } from './find.js';
import { FILE_ASK, HI, KEEP_PAIR, MORE, NO, NONE, ORDERING, RESET, RIGHT, SKIP, YES, flat, plainFix, readChange, readCode, readFind, readPick, readQty, readRemove, readSwap } from './zalo-words.js';

const HELP = `Nhắn món cần mua, tôi tìm mã trong app rồi soạn phiếu. Ví dụ:
• 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, dự án Máy đóng gói
• 1 bộ servo 750W có phanh
• thêm 3 rơ le Omron vào phiếu 12
• có những loại rơ le nào?
• hàng nào trễ? rơ le về chưa?
• giá aptomat, tồn kho rơ le
• gửi file phiếu 12

Chụp tem gửi vào đây tôi cũng đọc được mã.`;
/** Lâu không nhắn thì coi là việc mới, không kéo theo món của lần trước. */
const IDLE_MS = 3 * 60 * 60_000;
const OLD_MS = 10 * 60_000;
/** Mỗi lần hỏi đưa ngần này lựa chọn: vừa một màn hình điện thoại, và mỗi ảnh tốn một tin trong hạn mức của bot. */
const PAGE = 4;
const MAX_FOUND = 8;
const RECENT_PROJECTS = 3;
const UNLINKED = { deviceId: null, variantId: null, sid: '' };
const AGREE = 'Nhắn "đồng ý" là tôi ghi phiếu và gửi file Excel.';
/** Nói về một món mà không gọi tên nó ra. */
const VAGUE = /\b(hom|truoc|vua|giong|nhu|kia|ay|tuong tu|lan|khoan|a nham|nham|cu|loai|gap doi|khoi|thoi|chung|tam|khoang)\b|^(?:doi|sua|chuyen|thay|bo|xoa|huy)\b/;
const DROPPED = 'Phiếu nháp không còn món nào nên tôi bỏ luôn. App chưa ghi gì.';

const dm = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const round = (n) => Math.round(n * 1e6) / 1e6;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const up = (s) => s && s[0].toUpperCase() + s.slice(1);
const join = (...x) => x.filter(Boolean).join(' ');
const has = (text, part) => !part || flat(text).includes(flat(part));
/** "phiếu Tủ chính", "phiếu #12". */
const called = (id, title) => `phiếu ${requestName(id, title).replace(/^phiếu\s+/i, '')}`;
/** Quy cách ngắn để đọc trên điện thoại, bỏ phần chép lại mã hàng. */
const specOf = (v, n = 60) => cut(String(v.spec || '').replace(v.code || '\0', '').replace(/\s+/g, ' ').trim(), n);
const inBrackets = (s) => (s ? ` (${s})` : '');
const itemText = ({ d, v }) => `${join(nameOf(d, v), v.brand, v.code)}${inBrackets(specOf(v))}`;
const shortOf = ({ d, v }) => join(nameOf(d, v), v.code);
/** "servo Leadshine 750W có phanh" */
const setLabel = ({ d, v }) => join(roleOf(d, v) === LEAD ? 'servo' : 'động cơ và driver', v.brand, wattOf(d, v) && `${wattOf(d, v)}W`, { true: 'có phanh', false: 'không phanh' }[brakeOf(d, v)]);
const isSet = (r) => Boolean(r.mates || r.typed?.length > 1 || r.parts || r.need.set);
const noCode = (r) => !r.pick && !r.code && !r.typed;

/**
 * Cuộc chat qua Zalo của người đã ghép. Mọi bước do app làm bằng hàm có sẵn: đọc câu, tìm mã, ghép bộ, đối chiếu dự án, ghi phiếu, xuất Excel, tra tình trạng.
 * AI chỉ được gọi khi app không đọc nổi câu nhắn, và chỉ để tách câu thành món, hãng, thông số, số lượng; nó không chọn mã và không viết câu trả lời.
 * Cuộc chat chỉ giữ trong bộ nhớ, tắt app là hết.
 *
 * parse({ text, draft, before }): nhờ AI tách câu, xem parseMessage trong ai.js. save({ plan, lines, count }): ghi phiếu, trả về số phiếu.
 * catalog(), request(số), project(tên): tra danh mục, phiếu, tên dự án đang có. projects(): các dự án gần đây. usage(dự án): { rank(v), tag(v) }.
 * status(câu hỏi), price(món, chữ), stock(món, chữ): câu trả lời từ dữ liệu của app. remember(động cơ, các món đi cùng): nhớ một bộ.
 * excelOf(số phiếu), imageOf(tên ảnh): { name, data }. readPhoto(link): { codes, brand, name } đọc trên tem.
 */
export function createZaloChat({ parse, save, status, price, stock, usage, projects, remember, excelOf, imageOf, readPhoto, catalog, request, project, today, clock = () => Date.now() }) {
  let state;
  const reset = () => { state = { draft: null, asking: null, asked: null, focus: null, found: null, last: state?.last || 0, done: null, pair: null, forProject: '', said: [], at: 0 }; };
  reset();
  const forget = () => { const { last, said, at } = state; reset(); Object.assign(state, { last, said, at }); };
  function blankDraft() {
    const draft = { kind: 'new', project: '', fresh: false, near: null, title: '', due: '', contract: '', rows: [] };
    if (state.forProject) setProject(draft, state.forProject);
    return draft;
  }
  /** Dự án đang có được nêu ở cuối câu mà không kèm chữ "dự án": "2 contactor cho máy A", "2 contactor, máy A". Viết lại cho rõ để các hàm đọc câu hiểu. */
  function withProject(text) {
    const [all, lead, name] = /^(.*?)(?:\s*[,.;\n]\s*(?:cho\s+|của\s+)?|\s+(?:cho|của|cua)\s+)([^,;\n]{2,60})$/isu.exec(text.normalize('NFC').trim().replace(/\s+(?:nhé|nha|nhe|ạ|đi|với|luôn)[.!]*$/iu, '').replace(/\s+(?:nhé|nha|ạ)\s+(?=\S)/iu, ', ')) || [];
    const { project: said } = readProject(text);
    if (said && !project(said)) {
      // "dự án máy A 2 contactor" không có dấu phẩy: cắt ở tên dự án đang có, không thì ở con số đứng trước một món.
      const words = said.split(' ');
      const at = words.findIndex((w, i) => i > 0 && (project(words.slice(0, i).join(' ')) || (/^\d+$/.test(w) && readNeed(words.slice(i + 1).join(' '), catalog()).type)));
      if (at > 0 && !readAsk(text)) return text.normalize('NFC').replace(said, `${words.slice(0, at).join(' ')}, ${words.slice(at).join(' ')}`);
    }
    if (!all || said || !project(name)) return text;
    // "không phải máy A, máy đóng gói": chỉ sửa lại dự án.
    return /^(?:không phải|khong phai|nhầm|sai|à|đổi|k phải|ko phải)(?!\p{L})/iu.test(lead) ? `dự án ${name}` : `${lead}, dự án ${name}`;
  }
  const usedIn = () => usage(state.draft?.project || '');

  // ---------- Từ lời nói tới mã trong danh mục ----------
  const choose = (r, { d, v, mates = null, guess = false, newPair = false }) => Object.assign(r, { pick: { d, v }, mates, guess, newPair, cables: !r.noCables, options: null, parts: null, typed: null });
  /** Đưa các lựa chọn cho người dùng. Danh mục không có gì gần thì ghi theo lời họ, không hỏi. */
  function offer(r, { full = [], near = [] }) {
    const options = full.length ? full : near;
    Object.assign(r, { pick: null, mates: null, parts: null, options: options.length ? options : null, page: 0, exact: full.length > 0 });
  }
  const look = (need, devices, rank) => (need.set ? findSets : findItems)(need, devices, rank);
  /** Ghép động cơ và driver thành bộ khi đã biết cả hai, kèm cáp của hãng đó nếu chỉ có một loại hợp. */
  function pairUp(r) {
    const [motor, driver] = r.parts || [];
    if (!motor?.pick || !driver.pick) return;
    choose(r, { ...motor.pick, mates: [{ role: 'Driver', ...driver.pick }, ...cablesFor(motor.pick, catalog()).mates], newPair: true });
  }
  function findSetFor(r, devices, rank) {
    const { full, near } = findSets(r.need, devices, rank);
    if (full.length === 1) { choose(r, full[0]); return; }
    const { brand } = r.need;
    if (!full.length && (!brand || brand.have)) {
      // Danh mục chưa ghi driver nào đi với động cơ nào: tìm riêng từng món, đúng loại.
      const rest = r.need.words.filter((w) => !['dongco', 'driver'].includes(w));
      const parts = [['Động cơ', 'dongco'], ['Driver', 'driver']].map(([name, type]) => {
        const p = { name: join(name, brand?.name), want: name, qty: 1, unit: '', part: type, pick: null, options: null, page: 0, need: { ...r.need, set: false, type, brake: type === 'dongco' ? r.need.brake : null, words: [type, ...rest] } };
        const found = findItems(p.need, devices, rank).full;
        if (found.length === 1) p.pick = found[0]; else if (found.length) offer(p, { full: found });
        return p;
      });
      if (parts.every((p) => p.pick || p.options)) { r.parts = parts; pairUp(r); return; }
    }
    offer(r, { full, near });
  }
  /**
   * Một món người dùng nhắn: { want: nguyên văn, name, qty, unit, need: chữ để tìm, code, set }.
   * Chỉ tự lấy mã khi họ ghi đúng mã đó, hoặc cả danh mục chỉ có một món khớp mọi điều kiện.
   */
  function rowOf(x, devices, rank) {
    const r = { want: x.want, name: up(x.name), brand: x.brand || '', code: x.code || '', unit: x.unit || '', qty: x.qty || 0, pick: null, mates: null, options: null, page: 0, exact: false, parts: null, typed: null };
    // "không lấy cáp" là chuyện của bộ, không phải tên món.
    const less = r.name.replace(/[, ]*(?<!\p{L})(?:không|ko|khỏi|khong)\s+(?:lấy |cần |kèm |có |lay |can )?(?:dây |day )?(?:cáp|cap)(?!\p{L})/iu, '');
    if (less !== r.name) { Object.assign(r, { name: less, noCables: true }); x = { ...x, name: less, need: x.need && less }; }
    r.need = readNeed(x.need || join(x.unit, x.name), devices);
    if (x.set) r.need.set = true;
    if (!r.brand && r.need.brand) r.brand = r.need.brand.name;
    if (r.need.set) { r.qty ||= 1; r.name = up(join(/^bộ\s/i.test(r.name) ? '' : 'bộ', x.name)); findSetFor(r, devices, rank); return r; }
    const coded = byCodeIn(x.code || x.want, devices);
    if (coded.length === 1) { choose(r, coded[0]); return r; }
    if (coded.length) { offer(r, { full: coded }); return r; }
    const code = x.code || readCode(x.name, { strict: true });
    if (code) {
      // Mã danh mục chưa có: gần giống một mã đang có thì hỏi, không thì ghi đúng như họ nhắn.
      const m = matchLine({ name: '', code, brand: '', spec: '' }, devices);
      if (m.options.length) offer(r, { near: m.options }); else Object.assign(r, { code, name: flat(r.name) === flat(code) ? 'Thiết bị' : r.name });
      return r;
    }
    const { full, near } = findItems(r.need, devices, rank);
    if (full.length === 1) choose(r, full[0]); else offer(r, { full, near });
    return r;
  }

  // ---------- Chữ trong câu trả lời ----------
  const unitText = (r) => (isSet(r) ? 'bộ' : (unitOf(r.pick ? r.pick.d.unit || r.unit : r.unit) || 'cái').toLowerCase());
  const matesIn = (r) => (r.mates || []).filter((m) => r.cables || m.role === 'Driver');
  const nameText = (r) => (r.mates ? setLabel(r.pick) : r.pick ? itemText(r.pick) : r.typed ? join('servo', r.brand) : join(isSet(r) ? r.name.replace(/^Bộ /, '') : r.name, !has(r.name, r.brand) && r.brand, !has(r.name, r.code) && r.code));
  const brief = (r) => (r.pick && !r.mates ? shortOf(r.pick) : cut(nameText(r), 60));
  function rowText(r, mark, full = true) {
    const line = `${mark} ${r.qty > 0 ? num(r.qty) : '?'} ${unitText(r)} ${nameText(r)}`;
    if (!full) return line;
    if (r.mates) return [line, ...[r.pick, ...matesIn(r)].map((o) => `   • ${shortOf(o)}`), ...notesOf(r).map((x) => `   ${x}`)].join('\n');
    if (r.typed) return [line, ...r.typed.map((t) => `   • ${t.hit ? shortOf(t.hit) : join(t.name, t.code)}`)].join('\n');
    return r.pick ? line : `${line} (danh mục chưa có${r.code ? ' mã này' : ''})`;
  }
  /** Điều người dùng cần biết về một bộ. Không bao giờ tự nói hai mã hợp nhau khi danh mục chưa ghi vậy. */
  function notesOf(r) {
    const cables = r.mates.length > 1;
    return [
      r.newPair && 'Danh mục chưa ghi hai mã này đi với nhau, bạn xem lại giúp.',
      r.guess && 'Driver và cáp tôi ghép theo công suất, bạn xem lại giúp.',
      cables ? (r.cables ? 'Không lấy cáp thì nhắn "bỏ cáp".' : 'Đã bỏ cáp.') : cablesFor(r.pick, catalog()).all.length ? 'Chưa kèm cáp vì có nhiều loại, cần thì nhắn "thêm cáp".' : `Danh mục chưa có cáp ${r.pick.v.brand}, cần cáp thì nhắn mã cho tôi.`,
    ].filter(Boolean);
  }
  function headText({ kind, request: id, title, project: name, fresh, due, contract }) {
    if (kind === 'add') return `Thêm vào ${called(id, request(id)?.header.title)}:`;
    const more = [title && `tên "${title}"`, due && `cần ngày ${dm(due)}`, contract && `PO ${contract}`].filter(Boolean).join(', ');
    return `Phiếu nháp${name ? ` cho dự án ${name}${fresh ? ' (dự án mới)' : ''}` : ''}${more ? `, ${more}` : ''}:`;
  }
  /** Phần cuối của phiếu nháp: nhắn gì thì app làm gì. */
  function endText({ ask, recent, near, project: name, fresh }, again) {
    if (near) return `Chưa có dự án "${near.given}". Bạn chọn giúp, tôi ghi phiếu và gửi file Excel luôn:\n${near.list.map((p, i) => `${i + 1}) ${p}`).join('\n')}\n${near.list.length + 1}) Tạo dự án mới "${near.given}"`;
    if (!ask) return again && fresh ? `Chưa có dự án "${name}" nên tôi sẽ tạo mới. ${AGREE}` : AGREE;
    return recent.length ? `Cho dự án nào? Nhắn tên hoặc số là tôi ghi phiếu và gửi file Excel:\n${recent.map((p, i) => `${i + 1}) ${p}`).join('\n')}\nKhông ghi dự án thì nhắn "đồng ý".`
      : 'Cho dự án nào? Nhắn tên dự án là tôi ghi phiếu và gửi file Excel. Không ghi dự án thì nhắn "đồng ý".';
  }
  /** Các món không đổi so với lần vừa hiện thì không chép lại cả phiếu. */
  function draftText(draft) {
    const { rows } = draft;
    const body = [rows.map((r, i) => rowText(r, `${i + 1}.`)).join('\n'), rows.some(noCode) && 'Món chưa có mã, bạn biết mã thì nhắn tôi ghi thêm.', draft.due, draft.contract, draft.title];
    const again = draft.body === body.join('|');
    draft.body = body.join('|');
    return again ? endText(draft, true) : [headText(draft), ...body.slice(0, 2), `\n${endText(draft, false)}`].filter(Boolean).join('\n');
  }

  // ---------- Còn thiếu gì thì hỏi đúng một câu ----------
  function question() {
    const { draft } = state;
    for (const r of draft.rows) {
      const target = r.parts?.find((p) => p.options) || (r.options && r);
      if (target) return { kind: 'pick', row: target, own: r };
      if (!(r.qty > 0)) return { kind: 'qty', row: r, own: r };
    }
    return draft.near ? { kind: 'near' } : null;
  }
  const shown = (r) => r.options.slice(r.page * PAGE, (r.page + 1) * PAGE);
  function optionTexts(options, tag) {
    const same = !options[0].mates && new Set(options.map((o) => nameOf(o.d, o.v))).size === 1;
    return options.map((o, i) => {
      const driver = o.mates?.find((m) => m.role === 'Driver');
      const text = driver ? `${up(setLabel(o))}: ${o.v.code} + ${driver.v.code}${o.mates.length > 1 ? ' + cáp' : ''}` : same && o.v.code ? `${join(o.v.brand, o.v.code)}${inBrackets(specOf(o.v))}` : itemText(o);
      const t = tag(o.v);
      return `${i + 1}. ${text}${t ? `, ${t}` : ''}`;
    }).join('\n');
  }
  function pickText({ row: r, own }, photos) {
    const name = cut(r.name, 60);
    const rest = r.options.length - (r.page + 1) * PAGE;
    const facets = r.options.length > 1 ? facetsOf(r.options) : [];
    const { brand } = r.need;
    const missing = brand && !brand.have && !r.options.some((o) => brandKey(o.v.brand) === brand.key);
    const taken = own.parts?.find((p) => p.pick);
    const head = r.exact ? (r.options.length === 1 ? `${name} là mã này phải không?` : `${name} có ${r.options.length} loại, bạn lấy số mấy?`)
      : missing ? `Danh mục chưa có hãng ${brand.name}. Hàng tương tự đang có:` : `Danh mục không có đúng "${name}". Gần giống có:`;
    const more = [rest > 0 && `Còn ${rest} loại nữa, nhắn "xem thêm".`, r.options.length > 2 && facets.length > 0 && `Lọc nhanh: ${facets.join(', ')}.`,
      r.exact ? 'Không có loại đúng thì nhắn mã bạn cần.' : `Không lấy thì nhắn mã bạn cần, hoặc "bỏ qua" để tôi ghi "${name}".`].filter(Boolean).join(' ');
    return [taken && `${taken.name} tôi lấy ${taken.pick.v.code}.`, head, optionTexts(shown(r), usedIn().tag), photos, more].filter(Boolean).join('\n');
  }
  function questionText(q, photos) {
    const { draft } = state;
    if (q.kind === 'qty') return `Bạn cần mấy ${unitText(q.row)} ${q.row.pick && !q.row.mates ? shortOf(q.row.pick) : nameText(q.row)}${draft.kind === 'new' && !draft.project ? ', cho dự án nào' : ''}?`;
    return pickText(q, photos);
  }
  /** Ảnh của các lựa chọn, món chung ảnh thì gửi một lần. Trả về câu giải thích khi không gửi được, để người dùng khỏi thắc mắc. */
  async function sendPhotos(r, options, to) {
    if (!to.photo) return '';
    r.seen ||= new Set();
    const groups = Map.groupBy(options.map((o, i) => ({ o, n: i + 1 })).filter(({ o }) => o.v.image), ({ o }) => o.v.image);
    if (!groups.size) return '(Mấy mã này chưa có ảnh trong app.)';
    let lost = 0;
    for (const [image, same] of groups) {
      // Lọc bớt rồi hỏi lại thì ảnh đã gửi vẫn còn ở trên, đỡ tốn hạn mức.
      if (r.seen.has(image)) continue;
      r.seen.add(image);
      const file = await imageOf(image);
      if (!file) { lost += 1; continue; }
      try { await to.photo({ ...file, caption: `${same.map((x) => x.n).join(', ')}. ${join(same[0].o.v.brand, same.map((x) => x.o.v.code).filter(Boolean).join(', ')) || nameOf(same[0].o.d, same[0].o.v)}${same.length === 1 ? inBrackets(specOf(same[0].o.v)) : ''}` }); } catch (e) {
        if (!(e instanceof ZaloError) || e.code === 429 || e.code === 'network') throw e;
        console.error('Zalo:', e.code, e.message);
        return `(Không gửi được ảnh: ${e.message})`;
      }
    }
    return lost ? '(Có ảnh chưa tải về máy đang chạy app.)' : '';
  }
  /** Đi tiếp: còn điều chưa rõ thì hỏi đúng một câu, đủ rồi thì hiện phiếu nháp. */
  async function next(to, before = '') {
    const { draft } = state;
    const q = question();
    state.asking = q;
    const lead = before ? `${before}\n\n` : '';
    if (!q || q.kind === 'near') {
      draft.ask = draft.kind === 'new' && !draft.project && !draft.near;
      draft.recent = draft.ask ? projects().slice(0, RECENT_PROJECTS) : [];
      draft.sentAt = await to.say(lead + draftText(draft));
      return;
    }
    let photos = '';
    if (q.own) state.focus = q.own;
    if (q.kind === 'pick') {
      state.asked = { row: q.row, own: q.own, options: shown(q.row) };
      photos = await sendPhotos(q.row, state.asked.options, to);
    }
    // Món nào app đã tự nhận thì nói ngay ở câu hỏi đầu tiên, để người dùng biết app hiểu đúng chưa.
    const sure = draft.told ? [] : draft.rows.filter((r) => r.qty > 0 && !r.options && !r.parts);
    draft.told = true;
    await to.say(`${lead}${sure.length ? `Đã rõ:\n${sure.map((r) => rowText(r, '•', false)).join('\n')}\n\n` : ''}${questionText(q, photos)}`);
  }
  const go = (to, before) => next(to, before).then(() => true);

  // ---------- Dự án ----------
  /** Dự án đang có mà tên gần giống: chứa đủ các chữ, hoặc sai một hai chữ cái. */
  function similar(name) {
    const words = projectKey(name).split(' ');
    // Chữ ngắn và con số phải đúng y: "Máy A" với "Máy B" là hai dự án khác nhau, không phải gõ nhầm.
    const letters = (w) => [...w].sort().join('');
    const near = (a, b) => a === b || (a.length >= 3 && !/\d/.test(a + b) && (distance(a, b, 2) <= (a.length >= 8 ? 2 : 1) || letters(a) === letters(b)));
    return projects().filter((p) => {
      const own = projectKey(p).split(' ');
      return words.every((w) => own.includes(w)) || own.every((w) => words.includes(w)) || (own.length === words.length && words.every((w, i) => near(w, own[i])));
    }).slice(0, 3);
  }
  /** Trả về true khi đó đúng là một dự án đang có. Gần giống thì để hỏi lại, không có thì là dự án mới. */
  function setProject(draft, given) {
    const known = project(given);
    const near = known ? [] : similar(given);
    Object.assign(draft, { project: known || (near.length ? '' : given), fresh: !known && !near.length, near: near.length ? { given, list: near } : null });
    return Boolean(known);
  }

  // ---------- Trả lời câu đang hỏi ----------
  /** Lọc hoặc đổi theo yêu cầu mới: "loại có phanh", "750W", "hãng Schneider". ok: danh mục có món khớp; more: điều kiện vừa đọc được. */
  function narrow(r, text, devices) {
    const more = readNeed(text, devices);
    if (!saysMore(more)) return null;
    const set = isSet(r) && !r.parts;
    // Bộ servo chỉ tìm theo hãng, công suất, phanh; câu không có điều nào trong đó thì không phải để lọc.
    if (set && !more.brand && !more.watt && more.brake === null) return { more, ok: false };
    // Đang có danh sách thì lọc trong đó trước. Hãng danh mục không có thì đừng tính, vì người dùng đang chọn trong hàng của hãng khác.
    const left = r.options ? filterOptions(r.options, more, devices) : [];
    const base = { ...r.need, brand: r.need.brand?.have ? r.need.brand : null };
    // Đổi từ món đã chọn: giữ hãng, công suất, phanh của món đó, chỉ thay điều vừa nói.
    if (r.pick) Object.assign(base, { brand: readNeed(r.pick.v.brand, devices).brand, ...(roleOf(r.pick.d, r.pick.v) && { watt: wattOf(r.pick.d, r.pick.v), brake: brakeOf(r.pick.d, r.pick.v) }) });
    const need = { ...refineNeed(base, more), set };
    const found = left.length ? { full: left } : look(need, devices, usedIn().rank);
    if (!found.full.length) return { more, ok: false };
    if (r.options?.length === left.length) return { more, ok: false, same: true };
    r.need = left.length ? { ...refineNeed(r.need, more), set } : need;
    if (found.full.length > 1) offer(r, r.exact || !left.length ? found : { near: left });
    else if (r.part) Object.assign(r, { pick: found.full[0], options: null }); else choose(r, found.full[0]);
    return { more, ok: true };
  }
  /** Mã người dùng tự gõ cho món r. Có trong danh mục thì nối với danh mục, không thì ghi đúng như họ gõ. */
  function typeCode(r, text, devices, strict = false) {
    const { brand } = readNeed(text, devices);
    const isBrand = (w) => { const k = brandKey(w); return Boolean(brand) && !/\d/.test(k) && k.length > 1 && (brand.key.startsWith(k) || distance(k, brand.key, 2) <= 1); };
    const codes = (isSet(r) ? text.split(/\s*[,;+\n]\s*|\s+(?:và|va)\s+/iu) : [text]).map((t) => readCode(t, { strict, isBrand })).filter(Boolean);
    if (!codes.length) return false;
    const found = codes.map((code) => { const m = matchLine({ name: '', code, brand: '', spec: '' }, devices); return m.state === 'ok' ? m.options[0] : null; });
    r.brand = brand?.name || r.brand || '';
    if (codes.length === 1) {
      if (found[0]) { choose(r, found[0]); r.need = { ...r.need, set: false }; } else Object.assign(leaveAsIs(r), { code: codes[0] });
      return true;
    }
    Object.assign(leaveAsIs(r), { typed: codes.slice(0, 4).map((code, i) => ({ code, name: ['Động cơ servo', 'Driver servo', 'Cáp encoder servo', 'Cáp nguồn servo'][i], hit: found[i] })) });
    return true;
  }
  /** Ghi món theo lời người dùng, không có mã. */
  const leaveAsIs = (r) => Object.assign(r, { options: null, parts: null, pick: null, mates: null, need: { ...r.need, set: false } });

  /** Trả lời câu đang hỏi. Trả về false khi câu này không phải câu trả lời. */
  async function answer(text, to, agree) {
    const { asking, draft } = state;
    const s = flat(text);
    if (asking.kind === 'near') {
      const { given, list } = draft.near;
      const pick = readPick(text);
      if (!pick && !/^(?:tao|moi|dong y|ok)\b/.test(s)) return false;
      if (pick && pick.at > list.length) { await to.say(`Bạn nhắn số từ 1 đến ${list.length + 1} nhé.`); return true; }
      const known = pick && list.at(pick.at);
      Object.assign(draft, { project: known || given, fresh: !known, near: null });
      return agree();
    }
    if (asking.kind === 'whose') {
      const pick = readPick(text);
      const r = pick ? draft.rows.filter(noCode).at(pick.at) : rowNamed(text, catalog());
      if (!r) return false;
      typeCode(r, asking.code, catalog(), true);
      return go(to);
    }
    const { row: r, own } = asking;
    if (asking.kind === 'qty') {
      const n = readQty(text) || readQty(`${text} cái`);
      if (n) Object.assign(r, { qty: n.qty, ...(n.unit && !r.pick && { unit: n.unit }) });
      return n || YES.test(s) ? go(to) : false;
    }
    // Đang chọn mã.
    const devices = catalog();
    const take = (o) => { if (r.part) { Object.assign(r, { pick: o, options: null }); pairUp(own); } else choose(r, o); };
    const options = shown(r);
    const range = `Bạn nhắn số từ 1 đến ${options.length} nhé, hoặc nhắn thẳng mã hàng.`;
    // Món chỉ gần giống thì phải nhắn số, "ok" chưa đủ rõ là đồng ý lấy món khác với món mình cần.
    if (r.options.length === 1 && !r.exact && YES.test(s)) { await to.say(`Lấy ${options[0].v.code || nameOf(options[0].d, options[0].v)} thì nhắn 1, không thì nhắn "bỏ qua" để tôi ghi "${cut(own.name, 60)}".`); return true; }
    if (r.options.length === 1 && (YES.test(s) || RIGHT.test(s))) { take(r.options[0]); return go(to); }
    if (YES.test(s)) { await to.say(range); return true; }
    if (NONE.test(s)) { await to.say(`Vậy bạn nhắn ${isSet(own) && !r.part ? 'mã động cơ và mã driver' : 'mã hàng'} giúp tôi, hoặc "bỏ qua" để tôi ghi "${cut(own.name, 60)}" không kèm mã.`); return true; }
    if (SKIP.test(s)) { leaveAsIs(own); return go(to); }
    if (MORE.test(s)) {
      if ((r.page + 1) * PAGE >= r.options.length) return go(to, 'Danh mục chỉ có mấy loại này.');
      r.page += 1;
      return go(to);
    }
    const pick = readPick(text);
    if (pick) {
      const o = options.at(pick.at);
      if (!o) { await to.say(range); return true; }
      take(o);
      if (pick.qty) own.qty = pick.qty;
      return go(to);
    }
    const n = readQty(text);
    // Chỉ nhắn "400" khi các loại khác nhau ở công suất thì là 400W, không phải số lượng.
    if (n?.bare && r.options.some((o) => wattOf(o.d, o.v) === n.qty)) { narrow(r, `${n.qty}W`, devices); pairUp(own); return go(to); }
    if (n?.bare) { await to.say(range); return true; }
    if (/[?]/.test(text) || /\b(them|mua|dat)\b.*\d|\bphieu\b/.test(s)) return false;
    const coded = byCodeIn(text, devices);
    if (coded.length === 1) { take(r.options.find((o) => o.v.id === coded[0].v.id) || coded[0]); return go(to); }
    const out = narrow(r, readSwap(text) || text, devices);
    if (out?.ok) { pairUp(own); return go(to); }
    if (!r.part && typeCode(own, text, devices, true)) return go(to);
    if (out && !out.more.words.length) return go(to, out.same ? 'Mấy loại này đều như vậy, bạn chọn số giúp.' : `Trong nhóm này không có loại ${cut(text.trim(), 40)}.`);
    return false;
  }

  // ---------- Sửa phiếu nháp bằng câu ngắn ----------
  /** Dòng của phiếu nháp mà cụm chữ này nói tới, null nếu không rõ là dòng nào. */
  function rowNamed(text, devices, rows = state.draft.rows) {
    const at = /^(?:mon|dong|cai|so)(?: thu| so)? (\d{1,2})$/.exec(flat(text))?.[1];
    if (at) return rows[at - 1] || null;
    const need = readNeed(text, devices);
    if (!need.words.length && !need.brand && !need.watt) return null;
    const hits = rows.filter((r) => (r.pick && filterOptions([r.pick], { ...need, brake: null }, devices).length > 0) || has(join(r.want, r.name, r.brand, r.code), text));
    return hits.length === 1 ? hits[0] : null;
  }
  async function dropRow(r, to) {
    const { rows } = state.draft;
    rows.splice(rows.indexOf(r), 1);
    if (rows.length) return go(to, state.asking ? `Đã bỏ ${brief(r)}.` : '');
    forget();
    await to.say(DROPPED);
    return true;
  }
  const focused = () => { const { rows } = state.draft; return rows.includes(state.focus) ? state.focus : rows.length === 1 ? rows[0] : null; };
  async function editCables(s, to) {
    const { rows } = state.draft;
    const sets = rows.filter((x) => x.mates);
    if (!sets.length) return false;
    if (/^(?:bo|khong(?: lay| can)?|khoi) (?:day )?cap(?: di| ra| nhe)?$/.test(s)) { for (const x of sets) x.cables = false; return go(to); }
    if (!/^(?:them|lay|kem|co)(?: ca| them| luon)? (?:day )?cap(?: vao| nua| nhe| luon)?$/.test(s)) return false;
    const own = sets.filter((x) => x.mates.length > 1);
    for (const x of own) x.cables = true;
    if (own.length) return go(to);
    const { all } = cablesFor(sets[0].pick, catalog());
    const { brand } = sets[0].pick.v;
    if (!all.length) { await to.say(`Danh mục chưa có cáp ${brand}. Bạn nhắn mã cáp, tôi ghi vào phiếu.`); return true; }
    const cable = rowOf({ want: 'cáp', name: `Cáp ${brand}`, qty: sets[0].qty }, catalog(), usedIn().rank);
    offer(cable, { full: all });
    rows.push(cable);
    return go(to);
  }
  async function edit(text, to) {
    const { draft, asking } = state;
    const { rows } = draft;
    const s = flat(text);
    const devices = catalog();
    const said = text.normalize('NFC').trim();
    if (await editCables(s, to)) return true;
    const gone = readRemove(text);
    if (gone && (!asking || asking.kind === 'qty' || /\bmon\b/.test(s))) {
      const target = gone.focus ? focused() : rows.at(gone.at);
      if (!target) { await to.say(`Phiếu nháp có ${rows.length} món, bạn muốn bỏ món số mấy?`); return true; }
      return dropRow(target, to);
    }
    // "bỏ nút nhấn", "thôi không lấy rơ le nữa"
    const [, named] = /^(?:thôi\s+)?(?:bỏ|xóa|xoá|không (?:lấy|mua|cần|đặt)|khỏi(?: lấy| mua)?|bo|xoa|khong (?:lay|mua|can))\s+(?:bớt\s+|món\s+|cái\s+)?(.{2,40}?)(?:\s+(?:đi|ra|nữa|nhé|nha|di|nua|nhe))*$/iu.exec(said) || [];
    const lost = named && !SKIP.test(s) && rowNamed(named, devices);
    if (lost) return dropRow(lost, to);
    // "đổi aptomat thành 4 cái", "rơ le lấy 5 cái"
    const [, whom, count] = /^(?:(?:đổi|sửa|cho|lấy|doi|sua|lay)\s+)?(.{2,40}?)\s+(?:thành|còn|lên|xuống|lấy|là|sang|thanh|con|len|xuong|lay|la)\s+(\d{1,5}(?:\s*\p{L}{1,5})?)(?:\s+(?:thôi|nhé|nha|thoi|nhe))*$/iu.exec(said) || [];
    const mine = whom && readQty(count) && rowNamed(whom, devices);
    const changed = (x) => (state.asking && x.qty > 0 ? `Đã ghi ${num(x.qty)} ${unitText(x)} ${brief(x)}.` : '');
    if (mine) { mine.qty = readQty(count).qty; state.focus = mine; return go(to, changed(mine)); }
    const r = focused();
    if (!r) return false;
    const change = readChange(text);
    if (change) {
      if (r.qty + change <= 0) { await to.say(`Món này đang là ${num(r.qty)} ${unitText(r)}, bớt vậy là hết. Muốn bỏ hẳn thì nhắn "bỏ món này".`); return true; }
      r.qty = round(r.qty + change);
      return go(to, changed(r));
    }
    const n = readQty(text);
    if (!n || n.bare) return false;
    const had = r.qty > 0;
    Object.assign(r, { qty: n.qty, ...(n.unit && !r.pick && { unit: n.unit }) });
    return go(to, had ? changed(r) : '');
  }
  /** Đang chờ đồng ý mà nhắn tiếp: chọn lại số khác, đổi loại, nhắn mã cho món chưa có mã. */
  async function revise(text, to) {
    const { rows } = state.draft;
    const devices = catalog();
    const pick = readPick(text);
    if (pick && !pick.bare && state.asked && rows.includes(state.asked.own) && !state.asked.row.part) {
      const { own, options } = state.asked;
      const o = options.at(pick.at);
      if (!o) return false;
      choose(own, o);
      if (pick.qty) own.qty = pick.qty;
      return go(to);
    }
    const blank = rows.filter(noCode);
    if (blank.length > 1 && typeCode({ ...blank[0] }, text, devices, true)) {
      state.asking = { kind: 'whose', code: text };
      await to.say(`${text.trim()} là mã của món nào?\n${blank.map((x, i) => `${i + 1}. ${x.name}`).join('\n')}`);
      return true;
    }
    if (blank.length === 1 && typeCode(blank[0], text, devices, true)) return go(to);
    const r = focused();
    const swap = readSwap(text);
    return Boolean(swap && r?.pick && !ORDERING.test(flat(swap)) && narrow(r, swap, devices)?.ok && await go(to));
  }

  // ---------- Ghi vào app ----------
  const linked = ({ d, v }) => ({ ...factsOf(d, v), base: factsOf(d, v), deviceId: d.id, variantId: v.id, sid: v.sid });
  function linesOf(r) {
    const count = { qty: r.qty, sets: 1 };
    const parts = r.typed ? r.typed.map((t) => (t.hit ? linked(t.hit) : { ...UNLINKED, name: t.name, brand: r.brand, code: t.code, spec: '', unit: 'Cái' }))
      : r.pick ? [r.pick, ...matesIn(r)].map(linked) : [{ ...UNLINKED, name: r.name, brand: r.brand, code: r.code, spec: '', unit: unitOf(r.unit) || 'Cái' }];
    if (parts.length < 2) return [{ ...parts[0], ...count }];
    const set = newSetId();
    return parts.map((p, i) => ({ ...p, ...count, set, lead: i === 0, bundled: false }));
  }
  /** Món trong nhật ký, để sau này biết phiếu này do Zalo ghi những gì. */
  const listFor = (rows) => rows.map((r) => ({ variantId: r.pick?.v.id ?? null, name: r.pick && !r.mates ? nameOf(r.pick.d, r.pick.v) : up(nameText(r)), brand: r.pick?.v.brand ?? r.brand, code: r.pick?.v.code ?? r.code, spec: r.pick?.v.spec ?? '', unit: unitText(r), qty: r.qty, want: cut(r.want || '', 200), why: '' }));
  async function sendExcel(id, to, caption) {
    try {
      await to.file({ ...await excelOf(id), caption });
    } catch (e) {
      if (!e.code) console.error('Zalo:', e);
      await to.say(`${caption}\n\nNhưng file Excel chưa gửi được${e.code ? `: ${e.message}` : '.'} Nhắn "gửi lại file" để tôi thử lại, hoặc xuất từ app.`);
    }
  }
  async function accept(to) {
    const { draft } = state;
    const { rows, kind, title, due, contract, fresh } = draft;
    const plan = kind === 'add' ? { type: 'add', request: draft.request, items: listFor(rows) }
      : { type: 'request', project: draft.project, title, department: '', ...(due && { due }), ...(contract && { contract }), fresh, items: listFor(rows) };
    const id = save({ plan: [plan], count: rows.length, lines: rows.flatMap(linesOf) });
    const pair = rows.find((r) => r.newPair);
    forget();
    // Nhớ phiếu vừa ghi và các món, để hiểu câu "thêm 3 cái nữa" ngay sau đó.
    Object.assign(state, { last: id, done: rows, pair });
    const r = request(id);
    const text = kind === 'add'
      ? `Đã thêm ${rows.length} món vào ${called(id, r.header.title)}.${r.sentAt ? ' Phiếu này đã gửi mua hàng, nhớ gửi file mới cho người mua.' : ''}`
      : `Xong ${called(id, title)}${draft.project ? `, dự án ${draft.project}${fresh ? ' (vừa tạo)' : ''}` : ''}. Phiếu nằm ở mục Đang soạn trong app.`;
    await sendExcel(id, to, `${text}${pair ? `\n\nMuốn app nhớ ${pair.pick.v.code} đi với ${pair.mates[0].v.code} là một bộ thì nhắn "nhớ".` : ''}`);
  }
  /** Vừa ghi xong một món mà nhắn "thêm 3 cái nữa": thêm chính món đó vào phiếu vừa ghi. */
  async function addMore(text, to) {
    if (!state.done || !request(state.last)) return false;
    const asked = state.adding;
    const qty = asked || readChange(text);
    state.adding = 0;
    if (!(qty > 0)) return false;
    const row = asked ? rowNamed(text, catalog(), state.done) || state.done.at(readPick(text)?.at ?? state.done.length) : state.done.length === 1 && state.done[0];
    if (!row && asked) return false;
    if (!row) { state.adding = qty; await to.say(`Thêm ${num(qty)} cái của món nào?\n${state.done.map((r, i) => `${i + 1}. ${nameText(r)}`).join('\n')}`); return true; }
    state.draft = { kind: 'add', request: state.last, rows: [{ ...row, qty }] };
    [state.focus] = state.draft.rows;
    return go(to);
  }

  // ---------- Câu đặt hàng ----------
  /** order: { items, project, due, contract, title, request } do app hoặc AI đọc ra. */
  async function take(order, to, before = '') {
    const id = order.request < 0 ? state.last : order.request || 0;
    if (order.request && !request(id)) { await to.say(id > 0 ? `Không có phiếu #${id}.` : 'Bạn muốn thêm vào phiếu số mấy?'); return; }
    if (!state.draft || (id && state.draft.request !== id)) state.draft = id ? { kind: 'add', request: id, rows: [] } : blankDraft();
    const { draft } = state;
    if (draft.kind === 'new') {
      for (const k of ['due', 'contract', 'title']) if (order[k]) draft[k] = order[k];
      if (order.project) setProject(draft, order.project);
    }
    const devices = catalog();
    const { rank } = usedIn();
    for (const x of order.items) {
      const row = rowOf(x, devices, rank);
      // Nhắn lại đúng món đang có thì cộng thêm, không thành hai dòng.
      const twin = row.pick && draft.rows.find((r) => r.pick?.v.id === row.pick.v.id && Boolean(r.mates) === Boolean(row.mates));
      if (twin) twin.qty = round(twin.qty + row.qty); else draft.rows.push(row);
      state.focus = twin || row;
    }
    draft.told = false;
    await next(to, before);
  }
  /** App có đọc chắc câu này không: mọi chữ đều quen, hoặc là mã hàng. Không chắc mới nhờ AI. */
  const sureOf = (order, devices) => order.items.every((x) => {
    if (byCodeIn(x.want, devices).length || readCode(x.name, { strict: true })) return true;
    const n = readNeed(join(x.unit, x.name), devices);
    if (order.bare && !n.type && !n.set && !n.brand && !n.words.some((w) => w.length > 3)) return false;
    if (!n.unknown.length) return Boolean(n.type || n.set || findItems(n, devices).full.length);
    // "2 van khí SMC": có số lượng và tên ngắn gọn thì đã rõ, chỉ là danh mục chưa có. Nói vòng vo mới cần AI.
    return x.name.split(' ').length <= (x.qty > 0 ? 6 : order.bare ? 0 : 4) && (x.qty > 0 || order.items.length === 1) && !VAGUE.test(flat(x.name));
  });
  const familiar = (x, devices) => { const n = readNeed(join(x.unit, x.name), devices); return Boolean(n.type || n.brand || n.set || byCodeIn(x.want, devices).length); };
  /** Áp dụng kết quả AI tách ra vào phiếu nháp đang có. */
  async function change(items, to) {
    const { rows } = state.draft;
    const devices = catalog();
    const targets = items.map((x) => rows[x.target - 1] || rowNamed(x.name, devices));
    const lost = [];
    const drop = new Set();
    items.forEach((x, i) => {
      const r = targets[i];
      if (x.action === 'add') { rows.push(rowOf(x, devices, usedIn().rank)); state.focus = rows.at(-1); return; }
      if (!r) { lost.push(x.name || x.want); return; }
      if (x.action === 'remove') { drop.add(r); return; }
      state.focus = r;
      if (x.qty > 0) r.qty = x.qty;
      if (x.more && saysMore(readNeed(x.more, devices)) && !narrow(r, x.more, devices)?.ok) lost.push(x.more);
    });
    state.draft.rows = rows.filter((r) => !drop.has(r));
    if (!state.draft.rows.length) { forget(); await to.say(DROPPED); return; }
    await next(to, lost.length ? `Danh mục không có loại "${lost.join('", "')}" nên phần đó tôi giữ nguyên.` : '');
  }

  // ---------- Câu hỏi ----------
  async function find(words, to) {
    const devices = catalog();
    const need = readNeed(words, devices);
    const { full, near } = look(need, devices, usage('').rank);
    const list = full.length ? full : near;
    if (!list.length) { await to.say(`Danh mục chưa có "${words}"${need.brand && !need.brand.have ? `, cũng chưa có hãng ${need.brand.name}` : ''}.`); return; }
    const some = list.slice(0, MAX_FOUND);
    state.found = some;
    await to.say(`${full.length ? `Danh mục có ${list.length} loại` : `Danh mục không có đúng "${words}". Gần giống có`}:\n${optionTexts(some, usage('').tag)}${list.length > some.length ? `\nCòn ${list.length - some.length} loại nữa, nhắn rõ thông số để tôi lọc.` : ''}\n\nMuốn đặt thì nhắn số và số lượng, ví dụ "số 1, 3 cái".`);
  }
  const itemsFor = (words) => { const devices = catalog(); const { full } = look(readNeed(words, devices), devices, usage('').rank); return full.length ? full : byCodeIn(words, devices); };
  const inform = async ({ kind, words }, to) => { if (kind === 'find') await find(words, to); else await to.say(await (kind === 'price' ? price : stock)(itemsFor(words), words)); };

  async function understand(text, to) {
    const devices = catalog();
    // "rơ le omron" không kèm chữ mua hay số lượng: vẫn là món cần mua, app hỏi số lượng sau.
    const own = readOrder(text, today()) || (!/[?\n]/.test(text) && text.length < 60 ? { items: [{ want: text, name: text, qty: 0, unit: '' }], request: 0, bare: true } : null);
    // Vừa ghi xong mà nhắn "thêm 5 nút nhấn" là thêm vào chính phiếu đó.
    if (own && !own.request && !own.project && !state.draft && state.done && request(state.last) && /^thêm|^them\b/iu.test(text.normalize('NFC').trim())) own.request = -1;
    if (own && sureOf(own, devices)) { await take(own, to); return; }
    to.typing();
    let out;
    try {
      out = await parse({ text, before: state.said.slice(-3, -1), draft: (state.draft?.rows || []).map((r, i) => rowText(r, `${i + 1}.`, false)) });
    } catch (e) {
      if (!e.status) throw e;
      if (own && !own.bare && own.items.some((x) => familiar(x, devices))) { await take(own, to, `${e.message} Tôi tự đọc câu này, bạn xem lại giúp.`); return; }
      const note = `Tôi chưa hiểu "${cut(text, 60)}". ${e.message}${/khóa AI/i.test(e.message) ? ' Mở app, bấm Chat AI để dán khóa.' : ''}`;
      if (state.draft) await next(to, note); else await to.say(`${note}\nBạn nhắn kiểu "2 aptomat 10A, 5 nút nhấn đỏ" thì tôi đọc được ngay.`);
      return;
    }
    const { intent, items, words, request: id } = out;
    if (intent === 'edit' && state.draft && items.length) { if (out.project && state.draft.kind === 'new') setProject(state.draft, out.project); await change(items, to); return; }
    if ((intent === 'order' || intent === 'edit') && items.length) { await take({ ...out, request: id || own?.request || 0 }, to); return; }
    if (state.draft?.kind === 'new' && (out.project || out.due || out.contract || out.title)) { await take({ ...out, items: [], request: 0 }, to); return; }
    if (intent === 'file') { await sendFile(id || state.last, to); return; }
    if (['find', 'price', 'stock'].includes(intent) && words) { await inform({ kind: intent, words }, to); return; }
    if (intent === 'status') { await to.say(status({ late: !words, came: true, waiting: true, todo: true, request: id, words: flat(words).split(' ').filter(Boolean) }).text); return; }
    const note = 'Câu này tôi chưa làm được. Tôi giúp được: đặt hàng, tìm mã, xem hàng về, hàng trễ, giá đã mua, tồn kho, gửi file phiếu.';
    if (state.draft) await next(to, note); else await to.say(note);
  }

  async function sendFile(id, to) {
    const r = id && request(id);
    if (!r) { await to.say(id ? `Không có phiếu #${id}.` : 'Bạn cần file của phiếu số mấy?'); return; }
    await sendExcel(id, to, `${up(called(id, r.header.title))}${r.header.title ? ` (#${id})` : ''}${r.header.project ? `, dự án ${r.header.project}` : ''}`);
  }

  /** Đặt món vừa xem trong danh sách. */
  async function takeFound(o, qty, to) {
    state.draft = { ...blankDraft(), rows: [choose(rowOf({ want: nameOf(o.d, o.v), name: nameOf(o.d, o.v), qty }, catalog(), () => 0), o)] };
    await next(to);
  }
  /** Ảnh tem hoặc ảnh món: đọc mã trên ảnh, tìm trong danh mục, luôn hỏi lại trước khi lấy. */
  async function photo(link, caption, to) {
    to.typing();
    let out;
    try { out = await readPhoto(link, caption); } catch (e) {
      if (!e.status) console.error('Zalo:', e.message);
      await to.say(`Tôi chưa đọc được ảnh này${e.status ? `: ${e.message}` : '.'}\nBạn nhắn giúp mã hàng ghi trên tem nhé.`);
      return;
    }
    const { codes, brand } = out;
    if (!codes.length) { await to.say('Tôi không đọc được mã nào trên ảnh. Bạn chụp gần chỗ có mã hàng, hoặc nhắn mã giúp tôi.'); return; }
    const devices = catalog();
    const hits = [...new Map(codes.flatMap((code) => matchLine({ name: '', code, brand: '', spec: '' }, devices).options).map((o) => [o.v.id, o])).values()];
    const { project: given, rest } = readProject(caption);
    const r = rowOf({ want: '', name: out.name || 'Thiết bị trong ảnh', brand, code: codes[0], qty: Number(/(\d{1,5})\s*(?:cái|bộ|con|chiếc|cai|bo|chiec)(?!\p{L})/iu.exec(rest)?.[1]) || readQty(rest)?.qty || 0 }, devices, usedIn().rank);
    r.need = readNeed('', devices);
    if (hits.length) { r.name = `Mã ${codes[0]}`; r.code = ''; offer(r, { full: hits }); }
    state.draft ||= blankDraft();
    if (given && state.draft.kind === 'new') setProject(state.draft, given);
    state.draft.rows.push(r);
    state.focus = r;
    await next(to, `Trên ảnh tôi đọc được ${join(brand, codes.slice(0, 3).join(', '))}.${hits.length ? '' : ' Đọc sai thì bạn nhắn lại mã đúng.'}`);
  }

  /** Tin nhắn khi đang có phiếu nháp. Trả về false khi đó là một câu mới, không phải trả lời hay sửa phiếu nháp. */
  async function reply(raw, date, to) {
    const { draft } = state;
    // Tin gửi trước khi phiếu nháp này tới nơi là nói về bản khác. Hai giờ này cùng lấy từ đồng hồ của Zalo.
    const agree = async () => { if (date && draft.sentAt && date < draft.sentAt) await to.say('Phiếu nháp ở trên vừa được sửa, bạn xem lại rồi nhắn "đồng ý" lần nữa nhé.'); else await accept(to); return true; };
    const waiting = !state.asking && draft.ask;
    let text = raw;
    const { project: given, rest } = readProject(raw);
    if (draft.kind === 'new') {
      // Kèm món hàng thì cả câu là một lần đặt nữa, để phần đọc câu đặt hàng lo.
      if (given && rest && !state.asking && readOrder(raw, today())) return false;
      if (given) {
        const known = setProject(draft, given);
        if (!rest) return known && waiting ? agree() : go(to);
        text = rest;
      }
    }
    const s = flat(text);
    if (draft.kind === 'new' && !waiting && !given && project(text)) { setProject(draft, text); return go(to); }
    const extra = draft.kind === 'new' && readExtra(text, today());
    if (extra) { Object.assign(draft, { due: extra.due || draft.due, contract: extra.contract || draft.contract }); return go(to); }
    if (await edit(plainFix(text), to)) return true;
    if (state.asking) return answer(text, to, agree);
    if (YES.test(s) || (waiting && (SKIP.test(s) || RIGHT.test(s) || NONE.test(s)))) return agree();
    if (waiting) {
      const pick = readPick(text);
      if (pick?.bare && draft.recent.length) {
        const name = draft.recent.at(pick.at);
        if (!name) { await to.say(`Có ${draft.recent.length} dự án thôi, bạn nhắn số hoặc tên nhé.`); return true; }
        setProject(draft, name);
        return agree();
      }
      const name = text.normalize('NFC').trim().replace(/^cho\s+/iu, '');
      if (project(name)) { setProject(draft, name); return agree(); }
      if (await revise(text, to)) return true;
      // Nhắn thẳng tên dự án, không có chữ "dự án". "rơ le omron", "5 nút nhấn" là món hàng, không phải tên dự án.
      const plain = name.length <= 60 && !/[?,;:\n]/.test(name) && !ORDERING.test(s) && !readQty(name) && !pick && !readFind(name) && !readAsk(name);
      const devices = catalog();
      const need = readNeed(name, devices);
      const goods = !similar(name).length && ((need.type && !need.unknown.length) || byCodeIn(name, devices).length || /^\d/.test(name));
      if (!plain || goods) return false;
      setProject(draft, name);
      return go(to);
    }
    if (SKIP.test(s)) return go(to);
    return revise(text, to);
  }

  async function handle({ text: raw, event, date, photo: link }, to) {
    const text = raw && withProject(raw);
    if (state.at && clock() - state.at > IDLE_MS) forget();
    state.at = clock();
    if (link) { await photo(link, text, to); return; }
    if (!text) {
      await to.say(event === 'message.unsupported.received' ? 'Zalo không chuyển nội dung tin này cho bot. Bạn nhắn bằng chữ nhé. Nếu tin chữ nào cũng bị vậy thì tài khoản Zalo này không dùng được với bot.' : 'Tôi chỉ đọc được chữ và ảnh chụp tem. Bạn nhắn tên hoặc mã món cần mua nhé.');
      return;
    }
    const s = flat(text);
    state.said.push(text);
    if (HI.test(s) || !s) { await to.say(HELP); return; }
    if (RESET.test(s)) { reset(); await to.say('Đã bỏ hết, mình làm lại từ đầu. Bạn cần mua gì?'); return; }
    if (state.draft && NO.test(s)) { forget(); await to.say('Đã bỏ phiếu nháp, app chưa ghi gì.'); return; }
    if (!state.draft && state.pair && KEEP_PAIR.test(s)) {
      const { pick, mates } = state.pair;
      state.pair = null;
      remember(pick, mates);
      await to.say(`Đã nhớ. Lần sau mua bộ có ${pick.v.code}, tôi lấy kèm ${mates.map((m) => m.v.code).join(', ')}.`);
      return;
    }
    if (s.length < 60 && FILE_ASK.test(s) && !ORDERING.test(s)) { await sendFile(Number(/\bphieu (?:so )?(\d{1,7})\b/.exec(s)?.[1]) || state.last, to); return; }
    if (state.draft ? await reply(text, date, to) : await addMore(text, to)) return;
    if (YES.test(s)) { await to.say(state.done ? 'Phiếu vừa rồi đã ghi xong. Cần mua gì thêm thì bạn nhắn tôi.' : 'Không có phiếu nháp nào đang chờ. Nếu app vừa mở lại thì phiếu nháp cũ đã mất, bạn nhắn lại các món nhé.'); return; }
    const pick = state.found && !state.draft && readPick(text);
    if (pick && state.found.at(pick.at)) {
      await takeFound(state.found.at(pick.at), pick.qty, to);
      return;
    }
    // "có driver moons không" rồi "lấy 2 cái": chỉ có một loại thì là loại đó.
    const many = state.found && !state.draft && readQty(text);
    if (many && state.found.length === 1) { await takeFound(state.found[0], many.qty, to); return; }
    if (many && !many.bare) { await to.say(`Bạn lấy ${num(many.qty)} cái loại số mấy?`); return; }
    if (!state.draft && (NO.test(s) || /^(?:huy|xoa|bo) (?:cai )?phieu\b/.test(s))) { await to.say(state.done ? `${up(called(state.last, request(state.last)?.header.title))} đã ghi vào app. Muốn xóa thì bạn mở phiếu đó trong app nhé.` : 'Không có phiếu nháp nào đang chờ.'); return; }
    const quick = readAsk(text);
    if (quick) { await to.say(status(quick).text); return; }
    const forProject = !state.draft && (project(text) || (!readProject(text).rest && (project(readProject(text).project) || readProject(text).project)));
    if (forProject) { state.forProject = forProject; await to.say(`Bạn cần mua gì cho dự án ${state.forProject}?`); return; }
    const q = readFind(text);
    // "có gì vui không" có dạng câu hỏi danh mục nhưng không nói tới món nào.
    if (q && familiar({ want: q.words, name: q.words }, catalog()) && readNeed(q.words, catalog()).unknown.length < 2) { await inform(q, to); return; }
    if (date && clock() - date > OLD_MS) await to.say(`App vừa mở nên giờ tôi mới trả lời tin lúc ${new Date(date).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}: "${text.slice(0, 80)}"`);
    await understand(text, to);
  }

  return async function onMessage(message, to) {
    try {
      await handle(message, to);
    } catch (e) {
      // Lỗi gửi tin thì nơi gọi ghi lại; lỗi khác thì báo cho người dùng biết, đừng để họ chờ.
      if (e instanceof ZaloError) throw e;
      if (!e.status) console.error('Zalo:', e);
      await to.say(e.status ? e.message : 'App gặp lỗi khi làm việc này. Bạn thử lại, hoặc làm trong app giúp.');
    }
  };
}
