import { matchLine, nameOf } from '../public/match.js';
import { factsOf } from '../public/follow.js';
import { unitOf } from '../public/units.js';
import { fromStock, projectKey, requestName, total } from '../public/status.js';
import { LEAD, brakeOf, newSetId, roleOf, wattOf } from '../public/sets.js';
import { brandKey } from '../public/brands.js';
import { ZaloError } from './zalo.js';
import { readAsk } from './zalo-ask.js';
import { readExtra, readOrder, readProject } from './zalo-order.js';
import { LATER, MONEY, THANKS, UNDO, readArrival, readInfo, readMeant, readNick, readRepeat, readReplace, readSend, tidy, splitProjects } from './zalo-read.js';
import { shareOut } from './zalo-ledger.js';
import { byCodeIn, cablesFor, distance, facetsOf, filterOptions, findItems, findSets, readNeed, refineNeed, saysMore } from './find.js';
import { FILE_ASK, HI, KEEP_PAIR, MORE, NO, NONE, ORDERING, RESET, RIGHT, SKIP, YES, flat, plainFix, readChange, readCode, readFind, readPick, readQty, readRemove, readSwap } from './zalo-words.js';

const HELP = `Nhắn món cần mua, tôi tìm mã trong app rồi soạn phiếu. Ví dụ:
• 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, dự án Máy đóng gói
• 1 bộ servo 750W có phanh
• thêm 3 rơ le Omron vào phiếu 12
• mua lại như phiếu 12
• có những loại rơ le nào?
• hàng nào trễ? rơ le về chưa?
• giá aptomat, tồn kho rơ le
• đã nhận 3 rơ le, phiếu 12 về đủ
• phiếu 12 có gì, tình hình dự án Máy A
• gửi file phiếu 12

Dán được cả bảng chép từ Excel. Chụp tem hoặc tờ danh sách gửi vào đây tôi cũng đọc.`;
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
/** Nhắc tới lần mua trước thay cho mã. */
const PAST = /[, ]*(?:cái\s+)?(?:(?:loại|như|giống|y như|mã|hàng)\s+)*(?:hôm trước|lần trước|đợt trước|như cũ|loại cũ|mã cũ|hay (?:mua|dùng|đặt|lấy)|vẫn (?:mua|dùng|đặt|lấy)|mọi khi|thường (?:mua|dùng))(?:\s+(?:mua|đặt|ấy|đó|vậy))*/iu;
const DROPPED = 'Phiếu nháp không còn món nào nên tôi bỏ luôn. App chưa ghi gì.';

const dm = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const round = (n) => Math.round(n * 1e6) / 1e6;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const up = (s) => s && s[0].toUpperCase() + s.slice(1);
const join = (...x) => x.filter(Boolean).join(' ');
const noteStock = (l) => fromStock(l) || undefined;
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
 * Phiếu nháp được giữ trên máy trong 3 giờ, tắt app mở lại vẫn trả lời tiếp được.
 *
 * parse({ text, draft, before }): nhờ AI tách câu, xem parseMessage trong ai.js. save({ plan, lines, count }): ghi phiếu, trả về số phiếu.
 * catalog(), request(số), project(tên): tra danh mục, phiếu, tên dự án đang có. projects(): các dự án gần đây. usage(dự án): { rank(v), tag(v) }.
 * status(câu hỏi), price(món, chữ), stock(món, chữ): câu trả lời từ dữ liệu của app. remember(động cơ, các món đi cùng): nhớ một bộ.
 * ledger: xem zalo-ledger.js. nicks: cách gọi riêng, { get(chữ), set(chữ, sid), drop(chữ), list(), seen(chữ, sid): mấy lần đã chọn vậy }. arrive(kind, [{ line, qty }]): ghi hàng về, trả về hàm hoàn tác.
 * sendBuy(số, bật): gửi mua hàng. update(số, { project, title, due, contract, lines }): sửa phiếu đang soạn. titled(câu): số các phiếu có tên trong câu. keep: { load(), save(chữ) } giữ phiếu nháp khi tắt app.
 * excelOf(số phiếu), imageOf(tên ảnh): { name, data }. readPhoto(link): { codes, brand, name } đọc trên tem.
 */
/** "con rơ le to" và "rơ le to" là một cách gọi. */
const nickKey = (x) => flat(x).replace(/^(?:con|cai|chiec|cay) (?=\S{2})/, '');
const COLORED = /(?:màu\s+)?(?<!\p{L})(?:đỏ|vàng|xanh|đen|trắng|cam|xám|tím)(?!\p{L})/iu;
export function createZaloChat({ parse, save, status, price, stock, usage, projects, remember, excelOf, imageOf, readPhoto, catalog, request, project, today, clock = () => Date.now(), ledger, nicks, arrive, sendBuy, update, titled = () => [], keep = { load: () => '', save() {} } }) {
  let state;
  const reset = () => { state = { draft: null, asking: null, asked: null, focus: null, found: null, last: state?.last || 0, done: null, pair: null, forProject: '', confirm: null, undo: null, nick: null, later: [], adding: 0, said: [], at: 0 }; };
  reset();
  const forget = () => { const { last, said, at, later, undo } = state; reset(); Object.assign(state, { last, said, at, later, undo }); };
  function blankDraft() {
    const draft = { kind: 'new', project: '', fresh: false, near: null, title: '', due: '', contract: '', rows: [] };
    if (state.forProject) { setProject(draft, state.forProject); state.forProject = ''; }
    return draft;
  }
  /** "thêm 3 xanh nữa" khi phiếu nháp có nút nhấn đỏ: cùng món, khác màu. */
  function sameKind(text) {
    const [, n, color] = /^(?:(?:à|ừ|ơ|rồi)[ ,]+)?(?:(?:thêm|và|với|lấy|cho|mua)\s+)+(\d{1,5})\s*(?:cái|con|chiếc)?\s*((?:màu\s+)?(?:đỏ|vàng|xanh|đen|trắng|cam|xám|tím))(?:\s+(?:nữa|nhé|nha|đi|luôn))*$/iu.exec(plainFix(text)) || [];
    // Dòng lấy từ phiếu cũ ghi màu ở thông số, không ở tên.
    const own = n && (state.draft?.rows || state.done)?.findLast((r) => COLORED.test(r.name) || COLORED.test(r.pick?.v.spec || ''));
    return own ? `thêm ${n} ${COLORED.test(own.name) ? own.name.replace(COLORED, color) : `${own.name} ${color}`}` : text;
  }
  const PLACE = /^(?:cái\s+|con\s+)?(?:tủ(?:\s+điện)?|bên|chỗ|phần)\s+(?:của\s+)?/iu;
  /** "3 contactor 2 aptomat 5 nút nhấn đỏ": thiếu dấu phẩy thì cắt trước con số đứng ngay trước tên một loại thiết bị. */
  function splitGoods(text) {
    const devices = catalog();
    return text.split('\n').map((line) => line.replace(/(?<=\p{L}[^,;:+\n]*[\p{L}\d])(\s+(?:và\s+|với\s+)?)(?=(\d+)\s+(?:(?:cái|con|chiếc|bộ)\s+)?(\p{L}+)(?:\s+(\p{L}+))?)/giu, (gap, sp, n, a, b, at) => {
      const before = line.slice(0, at).split(/[,;:+]/).at(-1);
      const type = (w) => { const x = readNeed(w, devices); return Boolean(x.type) && !x.unknown.length; };
      return /(?:^|\s)\d+\s+\p{L}/u.test(before) && !/(?<!\p{L})(?:cần|gồm|có|lấy|mua|thêm|thiếu|còn)$/iu.test(before.trim()) && (type(a) || (b && type(`${a} ${b}`))) ? ', ' : gap;
    })).join('\n');
  }
  /** "tủ máy A đang thiếu 2 contactor", "chốt cho mình 4 aptomat": lời dẫn không nhắc món nào thì bỏ, chỉ giữ lại dự án và ngày cần. */
  function leadOff(text) {
    const devices = catalog();
    const [, lead, goods] = /^([^\d\n]{4,60}?)[\s:]+(\d+\s*\p{L}.*)$/isu.exec(text) || [];
    const known = (w) => { const x = readNeed(w, devices); return Boolean(x.type || x.brand) && !x.unknown.length; };
    const words = lead?.split(/[\s,:]+/).filter(Boolean) || [];
    if (!lead || !/(?<!\p{L})(?:cần|thiếu|mua|lấy|đặt|chốt|xin|order|hết)(?!\p{L})/iu.test(lead) || /(?<!\p{L})(?:thêm|bổ sung|bỏ|đổi|sửa|thay|bớt|giảm|về|nhận|lại|giống|như|không|đừng|giá|kho|phiếu|đơn|nhớ|mỗi|dự án)(?!\p{L})/iu.test(lead)) return text;
    if (words.some((w, i) => known(w) || (words[i + 1] && known(`${w} ${words[i + 1]}`)))) return text;
    const first = goods.replace(/^\d+\s*(?:(?:cái|con|chiếc|bộ)\s+)?/iu, '').split(/[\s,]+/);
    if (![1, 2, 3, 4].some((n) => { const x = readNeed(first.slice(0, n).join(' '), devices); return !x.unknown.length && (x.type || x.brand || x.words.length > 1); })) return text;
    const spans = words.flatMap((_, i) => words.slice(i + 1).map((__, j) => words.slice(i, i + j + 2).join(' ')));
    const at = readProject(text).project ? '' : spans.find((x) => project(x));
    const [when] = /(?:hôm nay|ngày mai|ngày kia|tuần này|tuần sau|(?<!\p{L})mai(?!\p{L}))/iu.exec(lead) || [];
    return `${when ? `cần ${when === 'mai' ? 'ngày mai' : when}, ` : ''}${goods}${at ? `, dự án ${project(at)}` : ''}`;
  }
  /** Dự án đang có được nêu ở cuối câu mà không kèm chữ "dự án": "2 contactor cho máy A", "2 contactor, máy A". Viết lại cho rõ để các hàm đọc câu hiểu. */
  function withProject(text) {
    const { project: said } = readProject(text);
    const said_ = text.normalize('NFC').trim().replace(/\s+(?:nhé|nha|nhe|ạ|đi|với|luôn)[.!]*$/iu, '').replace(/\s+(?:nhé|nha|ạ)\s+(?=\S)/iu, ', ');
    const tail = [/^(.*)(?:^|[\s,;])(?:cho|của|cua)\s+([^,;\n]{2,60})$/isu, /^(.*)(?:[,.;\n]|\s[-–])\s*([^,;\n]{2,60})$/su].map((re) => re.exec(said_)).map((m) => (m && !project(m[2]) && project(m[2].replace(PLACE, '')) ? [m[0], m[1], m[2].replace(PLACE, '')] : m)).find((m) => m && project(m[2]));
    // "Anh cần gấp cho máy đóng gói: 1 bộ servo..."
    const head = /^([^\d:\n]{0,40}?)(?:cho|của)\s+(?:dự án\s+)?([^,;:\n]{2,60})\s*[:\n](.+)$/isu.exec(said_);
    if (head && project(head[2])) return `dự án ${project(head[2])}: ${head[3].trim()}`;
    // "máy A: 2 contactor", "mua cho máy A 2 contactor"
    const own = /^(?:dự án\s+)?([^,;:\n]{2,60}?)\s*[:\n]\s*(\D{0,20}\d.*)$/isu.exec(said_);
    if (own && !said && project(own[1])) return `dự án ${project(own[1])}: ${own[2]}`;
    const mid = /^([^\d\n]{0,40}?)(?:cho|của)\s+(?:dự án\s+)?([^,;:\n]{2,60}?)\s+(\d+\s*\p{L}.*)$/isu.exec(said_);
    if (mid && !said && project(mid[2])) return `dự án ${project(mid[2])}: ${mid[1]}${mid[3]}`;
    // "2 contactor 25A máy A, giao thứ 2": tên dự án ở cuối một vế giữa câu.
    if (!said && !tail && /^\D{0,20}\d/.test(said_)) {
      const segs = said_.split(/([,;\n]+\s*)/);
      const cut_ = segs.map((seg) => { const w = seg.split(' '); const i = w.findIndex((_, k) => k > 1 && w.length - k > 1 && w.length - k < 9 && project(w.slice(k).join(' '))); return i > 0 ? { rest: w.slice(0, i).join(' ').replace(/\s+(?:cho|của)$/iu, ''), name: w.slice(i).join(' ') } : null; });
      if (segs.length > 1 && cut_.filter(Boolean).length === 1) return `${segs.map((seg, i) => cut_[i]?.rest ?? seg).join('')}, dự án ${project(cut_.find(Boolean).name)}`;
    }
    // "3 bộ nguồn 24V máy A": không có dấu phẩy thì tên dự án phải trùng khớp.
    if (!said && !tail && /^\D{0,20}\d/.test(said_) && !/\n/.test(said_)) {
      const words = said_.split(' ');
      const at = words.findIndex((w, i) => i > 1 && words.length - i > 1 && words.length - i < 9 && project(words.slice(i).join(' ')));
      if (at > 0) return `${words.slice(0, at).join(' ')}, dự án ${words.slice(at).join(' ')}`;
    }
    const [all, front = '', name] = tail || [];
    const lead = front.replace(/[\s,.;]+$/u, '');
    const [, moved] = /^(?:à\s+|nhầm[ ,]+)*(?:đổi|chuyển|sửa)\s+(?:lại\s+)?(?:sang|thành|qua)\s+(.{2,60})$/iu.exec(text.normalize('NFC').trim()) || [];
    if (moved && project(moved)) return `dự án ${moved}`;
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
    // "loại hôm trước", "như cũ": tìm lại mã đã mua lần gần nhất, không coi là tên món.
    const plain = ledger ? r.name.replace(PAST, '').replace(/^(?:giống|như|y như)\s+(?:cái\s+|con\s+)?/iu, '').trim() : r.name;
    if (plain && plain !== r.name) { Object.assign(r, { name: plain, past: true }); x = { ...x, name: plain, need: x.need?.replace(PAST, '') }; }
    // "5m cáp mạng" mà danh mục bán theo sợi thì 5m là độ dài.
    if (x.unit === 'mét' && x.qty && findItems(readNeed(x.name, devices), devices).full.some((o) => unitOf(o.d.unit) !== 'Mét')) { x = { ...x, name: `${x.name} ${num(x.qty).replace(',', '.')}m`, unit: '', qty: 0 }; Object.assign(r, { name: up(x.name), unit: '', qty: 0 }); }
    const less = r.name.replace(/[, ]*(?<!\p{L})(?:không|ko|khỏi|khong)\s+(?:lấy |cần |kèm |có |lay |can )?(?:dây |day )?(?:cáp|cap)(?!\p{L})/iu, '');
    if (less !== r.name) { Object.assign(r, { name: less, noCables: true }); x = { ...x, name: less, need: x.need && less }; }
    r.need = readNeed(x.need || join(x.unit, x.name), devices);
    if (x.set) r.need.set = true;
    // Cách gọi người dùng đã bảo nhớ.
    const nick = !x.code && nicks?.get(nickKey(x.name));
    const known = nick && devices.flatMap((d) => d.variants.map((v) => ({ d, v }))).find((o) => o.v.sid === nick);
    if (known) { choose(r, known); r.need.set = false; return r; }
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
    const last = r.past && full.length > 1 && ledger.recent(full);
    if (full.length === 1) choose(r, full[0]); else if (last) { choose(r, last.o); r.why = `Lấy đúng mã ở phiếu #${last.request}.`; } else offer(r, { full, near });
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
    if (r.mates) return [line, ...[r.pick, ...matesIn(r)].map((o) => `   • ${shortOf(o)}`), ...notesOf(r).map((x) => `   ${x}`), r.about && `   ${r.about}`].filter(Boolean).join('\n');
    if (r.typed) return [line, ...r.typed.map((t) => `   • ${t.hit ? shortOf(t.hit) : join(t.name, t.code)}`)].join('\n');
    if (r.stock) return `${line}, lấy kho`;
    if (r.pick) return r.about ? `${line}\n   ${r.about}` : line;
    return `${line} (danh mục chưa có${r.code ? ' mã này' : ''})`;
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
    if (kind === 'fix') return `Sửa ${called(id, title)}${name ? `, dự án ${name}${fresh ? ' (dự án mới)' : ''}` : ''}${due ? `, cần ngày ${dm(due)}` : ''}:`;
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
    const body = [rows.map((r, i) => rowText(r, `${i + 1}.`)).join('\n'), rows.some(noCode) && 'Món chưa có mã, bạn biết mã thì nhắn tôi ghi thêm.', draft.due, draft.contract, draft.title, draft.kind === 'fix' && draft.project];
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
  /** Lời nhắc từ dữ liệu của app cho từng món: kho còn, đang chờ về, dự án vừa mua. */
  async function lookAround(draft) {
    if (!ledger) return;
    const notes = await ledger.notes(draft.rows.map((r) => (r.pick && !r.stock ? r.pick : null)), { project: draft.project, skip: draft.request || 0 });
    draft.rows.forEach((r, i) => { r.about = [r.why, notes[i]].filter(Boolean).join(' '); });
  }
  /** Đi tiếp: còn điều chưa rõ thì hỏi đúng một câu, đủ rồi thì hiện phiếu nháp. */
  async function next(to, before = '') {
    const { draft } = state;
    // Người dùng đang nhắn tiếp nhiều tin liền nhau: đọc hết rồi trả lời một lần, đỡ rối và đỡ tốn hạn mức.
    if (to.more?.()) { Object.assign(draft, { hidden: true, lead: [draft.lead, before].filter(Boolean).join('\n') }); state.asking = null; return; }
    before = [draft.lead, before].filter(Boolean).join('\n');
    Object.assign(draft, { hidden: false, lead: '' });
    const q = question();
    state.asking = q;
    const lead = before ? `${before}\n\n` : '';
    if (!q || q.kind === 'near') {
      draft.ask = draft.kind === 'new' && !draft.project && !draft.near;
      draft.recent = draft.ask ? projects().slice(0, RECENT_PROJECTS) : [];
      await lookAround(draft);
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
      if (found[0]) { choose(r, found[0]); r.need = { ...r.need, set: false }; r.learn = 2; } else Object.assign(leaveAsIs(r), { code: codes[0] });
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
    const take = (o) => { if (!r.part && !o.mates && !r.learn) r.learn = 1; if (r.part) { Object.assign(r, { pick: o, options: null }); pairUp(own); } else choose(r, o); };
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
    const [, end] = /^(?:cai|mon|dong) (dau|dau tien|cuoi|cuoi cung)$/.exec(flat(text)) || [];
    if (end) return /^dau/.test(end) ? rows[0] : rows.at(-1);
    const need = readNeed(text, devices);
    if (!/\p{L}/u.test(text) || (!need.words.length && !need.brand && !need.watt)) return null;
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
    // "thôi rơ le để sau", "rơ le khỏi lấy"
    const [, later] = /^(?:(?:thôi|thoi)\s*,?\s+)?(?:món\s+|cái\s+)?(.{2,40}?)\s+(?:để sau|khỏi(?: lấy| mua| cần)?|thì thôi|(?:không|ko|khong) (?:lấy|mua|cần|lay|mua|can)|de sau|khoi)(?:\s+(?:nữa|đi|nhé|nha|nua))*$/iu.exec(said) || [];
    const off = later && rowNamed(later, devices);
    if (off) return dropRow(off, to);
    // "món 2 lấy kho", "aptomat lấy trong kho", "lấy kho"
    const [, whose, noStock] = /^(?:(.{2,40}?)\s+)?(?:(không|khong|ko)\s+)?(?:thì\s+)?lấy\s+(?:từ\s+|trong\s+|ở\s+)*kho(?:\s+(?:đi|nhé|nha|luôn|nữa))*$/iu.exec(said) || [];
    if (/kho/iu.test(said) && /lấy|lay/iu.test(said) && /^(?:.*\s)?lấy\s+(?:từ\s+|trong\s+|ở\s+)*kho/iu.test(said)) {
      const own = whose && !/^(?:thôi|vậy|ok)$/iu.test(whose) ? rowNamed(whose, devices) : null;
      const list = own ? [own] : rows.filter((r) => (noStock ? r.stock : /Kho còn/.test(r.about || '')));
      if (!list.length && rows.length > 1) { await to.say('Bạn lấy kho món số mấy?'); return true; }
      for (const r of list.length ? list : rows) r.stock = !noStock;
      return go(to);
    }
    // "tất cả 5 cái", "aptomat với contactor mỗi loại 5 cái"
    const [, those, each, tail] = /^(?:(?:đổi|sửa|cho|lấy)\s+)?(?:(.{2,80}?)\s+)?(?:(?:thành|là|lấy)\s+)?(?:mỗi (?:loại|món|cái|thứ)|tất cả|đều)(?:\s+(?:là|lấy|thành|đều))*\s+(\d{1,5})(?:\s+\p{L}{2,5})?$/iu.exec(said) || /^(?:(?:đổi|sửa|cho|lấy)\s+)?(?:(.{2,80}?)\s+)?(?:(?:thành|là|lấy)\s+)?(\d{1,5})(?:\s+\p{L}{2,5})?\s+(mỗi (?:loại|món|cái|thứ))$/iu.exec(said) || [];
    if (each && (tail || true) && !(those && readOrder(`lấy ${those}`, today())?.items.some((x) => x.qty))) {
      const named_ = those ? those.split(/\s*,\s*|\s+(?:và|với|cùng)\s+/iu).map((x) => rowNamed(x, devices)) : rows;
      if (named_.every(Boolean)) { for (const r of named_) r.qty = Number(each); return go(to); }
    }
    // "đổi aptomat thành 4 cái", "rơ le lấy 5 cái"
    const [, whom, count] = /^(?:(?:đổi|sửa|cho|lấy|bớt|giảm|tăng|doi|sua|lay)\s+)?(.{2,40}?)\s+(?:thành|còn|lên|xuống|lấy|là|sang|thanh|con|len|xuong|lay|la)\s+(\d{1,5}(?:\s*(?!thôi|thoi|nhé|nha)\p{L}{1,5})?)(?:\s+(?:thôi|nhé|nha|thoi|nhe))*$/iu.exec(said) || [];
    const mine = whom && readQty(count) && rowNamed(whom, devices);
    const changed = (x) => (state.asking && x.qty > 0 ? `Đã ghi ${num(x.qty)} ${unitText(x)} ${brief(x)}.` : '');
    if (mine) { mine.qty = readQty(count).qty; state.focus = mine; return go(to, changed(mine)); }
    const r = focused();
    if (!r) return false;
    // "đổi số lượng lên 10", "sửa lại thành 2"
    const [, amount] = /^(?:đổi|sửa)\s+(?:lại\s+)?(?:thành|còn|là|lên|xuống)\s+(\d{1,5})(?:\s+(?:cái|con|chiếc|bộ|sợi|cuộn))?$/iu.exec(said) || /^(?:(?:đổi|sửa|cho|tăng|giảm)\s+)?(?:số lượng|sl|so luong)\s*(?:lại\s+)?(?:là|lên|xuống|thành|còn|:|=)?\s*(\d{1,5})(?:\s+\p{L}{2,5})?$/iu.exec(said) || [];
    if (amount) { r.qty = Number(amount); return go(to, changed(r)); }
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
  /** "3 aptomat thay cho contactor", "đổi contactor lấy aptomat 10A". */
  async function swap(text, to) {
    const { rows } = state.draft;
    const meant = readMeant(text);
    const x = meant ? { into: meant } : readReplace(plainFix(text));
    if (!x) return false;
    const devices = catalog();
    const old = meant ? focused() : rowNamed(x.out, devices);
    const items = !readQty(x.into) && readOrder(`lấy ${x.into}`, today())?.items;
    if (!old || items?.length !== 1) return false;
    const row = rowOf({ ...items[0], qty: items[0].qty || old.qty }, devices, usedIn().rank);
    // "đổi rơ le sang loại 8 chân" là lọc lại món cũ, không phải thay bằng món khác.
    if (!row.pick && !row.options && !row.need.type) return false;
    rows[rows.indexOf(old)] = row;
    state.focus = row;
    return go(to);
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
  const keyOf = (r) => JSON.stringify([r.pick?.v.id, r.code, r.name, r.stock, r.cables, (r.mates || []).map((m) => m.v.id), (r.typed || []).map((t) => t.code)]);
  /** Đổi các dòng của một phiếu đã ghi thành món trong phiếu nháp. Bộ servo thì gom lại thành một món. */
  function rowsFrom(lines, fix = false) {
    const devices = catalog();
    const byId = new Map(devices.flatMap((d) => d.variants.map((v) => [v.id, { d, v }])));
    const out = [];
    for (const group of Map.groupBy(lines.filter((l) => l.name && total(l) > 0), (l) => l.set || l).values()) {
      const lead = group.find((l) => l.lead) || group[0];
      const items = [lead, ...group.filter((l) => l !== lead)].map((l) => byId.get(l.variantId));
      const base = (l) => ({ want: l.name, name: l.name, brand: l.brand || '', code: l.code || '', spec: l.spec || '', unit: l.unit || '', qty: total(l), pick: null, mates: null, options: null, page: 0, exact: false, parts: null, typed: null, stock: noteStock(l), need: readNeed('', devices) });
      const made = group.length > 1 && items.every(Boolean)
        ? [[choose(base(lead), { ...items[0], mates: items.slice(1).map((o) => ({ role: roleOf(o.d, o.v), ...o })) }), group]]
        : group.map((l) => { const o = byId.get(l.variantId); const r = base(l); return [o ? choose(r, o) : r, [l]]; });
      for (const [r, from] of made) { out.push(r); if (fix) Object.assign(r, { from, fromQty: r.qty, fromKey: keyOf(r) }); }
    }
    return out;
  }
  function linesOf(r) {
    // Phiếu cũ mở ra sửa: món nào không đổi thì giữ nguyên dòng cũ, cả giá, ghi chú và ngày giao.
    if (r.from && r.fromKey === keyOf(r)) return r.from.map((l) => (r.qty === r.fromQty ? l : { ...l, qty: round(total(l) / r.fromQty * r.qty), sets: 1 }));
    const count = { qty: r.qty, sets: 1, ...(r.stock && { note: 'Tồn kho', marked: true }) };
    const parts = r.typed ? r.typed.map((t) => (t.hit ? linked(t.hit) : { ...UNLINKED, name: t.name, brand: r.brand, code: t.code, spec: '', unit: 'Cái' }))
      : r.pick ? [r.pick, ...matesIn(r)].map(linked) : [{ ...UNLINKED, name: r.name, brand: r.brand, code: r.code, spec: r.spec || '', unit: unitOf(r.unit) || 'Cái' }];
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
    if (kind === 'fix') {
      const id = draft.request;
      update(id, { project: draft.project, title, due, contract, lines: rows.flatMap(linesOf) });
      const done = rows.map(({ from, fromKey, ...r }) => r);
      forget();
      Object.assign(state, { last: id, done });
      await sendExcel(id, to, `Đã sửa ${called(id, title)}. File này thay cho file trước.`);
      return;
    }
    const plan = kind === 'add' ? { type: 'add', request: draft.request, items: listFor(rows) }
      : { type: 'request', project: draft.project, title, department: '', ...(due && { due }), ...(contract && { contract }), fresh, items: listFor(rows) };
    const id = save({ plan: [plan], count: rows.length, lines: rows.flatMap(linesOf) });
    const pair = rows.find((r) => r.newPair);
    // Người dùng tự gõ mã, hoặc đã hai lần chọn cùng một mã cho cùng một cách gọi, thì hỏi có muốn nhớ không.
    const taught = !pair && nicks && rows.find((r) => r.learn && r.pick && !r.mates && r.want && !byCodeIn(r.want, catalog()).length && nicks.get(nickKey(r.nickOf || r.name)) !== r.pick.v.sid && nicks.seen(nickKey(r.name), r.pick.v.sid) >= (r.learn === 2 ? 1 : 2));
    forget();
    // Nhớ phiếu vừa ghi và các món, để hiểu câu "thêm 3 cái nữa" ngay sau đó.
    Object.assign(state, { last: id, done: rows, pair, nick: taught ? { say: taught.name.toLowerCase(), sid: taught.pick.v.sid, code: taught.pick.v.code } : null });
    const r = request(id);
    const text = kind === 'add'
      ? `Đã thêm ${rows.length} món vào ${called(id, r.header.title)}.${r.sentAt ? ' Phiếu này đã gửi mua hàng, nhớ gửi file mới cho người mua.' : ''}`
      : `Xong ${called(id, title)}${draft.project ? `, dự án ${draft.project}${fresh ? ' (vừa tạo)' : ''}` : ''}. ${ledger ? 'Đưa người mua rồi thì nhắn "gửi mua hàng" để tôi theo dõi hàng về.' : 'Phiếu nằm ở mục Đang soạn trong app.'}`;
    await sendExcel(id, to, `${text}${pair ? `\n\nMuốn app nhớ ${pair.pick.v.code} đi với ${pair.mates[0].v.code} là một bộ thì nhắn "nhớ".` : taught ? `\n\nMuốn từ nay nói "${taught.name.toLowerCase()}" là tôi lấy ${taught.pick.v.code} thì nhắn "nhớ".` : ''}`);
    await nextPart(to);
  }
  /** Tin đặt cho nhiều dự án: xong phiếu này thì làm tiếp phiếu sau. */
  async function nextPart(to) {
    const more = state.later.shift();
    if (more) await understand(more, to);
  }
  /** Vừa ghi xong một món mà nhắn "thêm 3 cái nữa": thêm chính món đó vào phiếu vừa ghi. */
  async function addMore(text, to) {
    if (!state.done || !request(state.last)) return false;
    const asked = state.adding;
    const qty = asked || readChange(plainFix(text));
    state.adding = 0;
    if (!(qty > 0)) return false;
    const row = asked ? (readPick(text) ? state.done.at(readPick(text).at) : rowNamed(text, catalog(), state.done)) : state.done.length === 1 && state.done[0];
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
    if (nicks?.get(nickKey(x.name)) || byCodeIn(x.want, devices).length || readCode(x.name, { strict: true })) return true;
    const n = readNeed(join(x.unit, ledger ? x.name.replace(PAST, '').replace(/^(?:giống|như|y như)\s+(?:cái\s+|con\s+)?/iu, '') : x.name), devices);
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
  /** "gửi file phiếu máy A", "file phiếu tủ chính": phiếu mới nhất của dự án hay phiếu có tên đó. */
  function fileOf(text) {
    const [named] = titled(text).toSorted((a, b) => b - a);
    const [, name] = /(?:phiếu|đơn|phieu|don|dự án)\s+(?:của\s+|cho\s+)?(?:dự án\s+)?(.{2,60}?)(?:\s+(?:nhé|nha|đi|ạ|giúp))*$/iu.exec(text.replace(/,\s*dự án/iu, ' dự án')) || [];
    const key = name && project(name) && projectKey(project(name));
    return named || (key && allRequests().filter((r) => projectKey(r.header.project) === key).map((r) => r.id).sort((a, b) => b - a)[0]) || 0;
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
    // Ảnh chụp tờ danh sách, bảng Excel: đọc thành nhiều món, rồi tra mã như câu nhắn bằng chữ.
    if (out.items?.length > 1) {
      const items = out.items.map((x) => { const name = join(x.name || x.code, !has(x.name, x.brand) && x.brand); return { want: join(name, x.code), name, need: name, code: x.code, brand: x.brand, unit: x.unit.toLowerCase(), qty: x.qty }; });
      await take({ items, project: readProject(caption).project || (project(caption) && caption) || '', request: 0 }, to, `Trên ảnh tôi đọc được ${items.length} món, bạn so lại mã và số lượng giúp.`);
      return;
    }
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
    const agree = async () => { if (draft.hidden) await next(to); else if (date && draft.sentAt && date < draft.sentAt) await to.say('Phiếu nháp ở trên vừa được sửa, bạn xem lại rồi nhắn "đồng ý" lần nữa nhé.'); else await accept(to); return true; };
    const waiting = !state.asking && draft.ask;
    let text = raw;
    const { project: given, rest } = readProject(raw);
    if (draft.kind !== 'add') {
      // Kèm món hàng thì cả câu là một lần đặt nữa, để phần đọc câu đặt hàng lo.
      if (given && rest && !state.asking && readOrder(raw, today())) return false;
      if (given) {
        const known = setProject(draft, given);
        if (!rest) return known && waiting ? agree() : go(to, state.asking ? `Dự án ${draft.project || given}.` : '');
        text = rest;
      }
    }
    const s = flat(text);
    if (draft.kind !== 'add' && !waiting && !given && project(text)) { setProject(draft, text); return go(to, state.asking ? `Dự án ${draft.project}.` : ''); }
    const extra = draft.kind !== 'add' && readExtra(text, today());
    if (extra) { Object.assign(draft, { due: extra.due || draft.due, contract: extra.contract || draft.contract }); return go(to); }
    if (MONEY.test(s) || /^(?:cai |mon |hang |may cai )*(?:nay )?gia (?:bao nhieu|the nao|sao)/.test(s)) { await to.say(costText(draft.rows)); return true; }
    // "còn hàng trong kho không" mà không nêu món: hỏi các món trong phiếu nháp.
    if (/\b(?:kho|ton)\b/.test(s) && /\b(?:khong|ko|k|bao nhieu|may)$/.test(s) && !readFind(text)) { const items = draft.rows.flatMap((r) => (r.pick ? [r.pick] : [])); await to.say(await stock(items, 'các món trong phiếu nháp')); return true; }
    if (await swap(text, to)) return true;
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
      const plain = name.length <= 60 && !/[?,;:\n]/.test(name) && !ORDERING.test(s) && !/\b(?:khong|ko|nao|gi|chua|bao nhieu|sao)$|^(?:co|con|sao|tai sao|the)\b/.test(s) && !readQty(name) && !pick && !readFind(name) && !readAsk(name);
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

  const costText = (rows) => (ledger ? ledger.cost(rows.map((r) => ({ name: nameText(r), qty: r.qty, items: r.pick ? [r.pick, ...matesIn(r)] : [] }))) : 'Tôi chưa tính được.');
  const lastId = (id) => (id > 0 ? id : state.last);

  // ---------- Mua lại, sửa phiếu đang soạn ----------
  const allRequests = () => ledger?.requests() || [];
  async function repeat(x, to) {
    const all = allRequests().filter((r) => r.lines.some((l) => l.name)).toSorted((a, b) => b.id - a.id);
    const day = x.day >= 0 && ledger.day(-x.day);
    const name = x.source && project(x.source);
    const found = x.request ? all.filter((r) => r.id === x.request) : x.source ? (name ? all.filter((r) => projectKey(r.header.project) === projectKey(name)) : all.filter((r) => titled(x.source).includes(r.id)))
      : day ? all.filter((r) => ledger.dayOf(r) === day) : all.slice(0, 1);
    if (!found.length) { await to.say(x.request ? `Không có phiếu #${x.request}.` : x.source ? `Không thấy phiếu nào của "${x.source}".` : day ? 'Hôm đó không có phiếu nào.' : 'App chưa có phiếu nào để mua lại.'); return; }
    // Nhiều phiếu cùng khớp thì lấy phiếu mới nhất, và nói rõ còn phiếu nào khác.
    const [r, ...rest] = found;
    state.draft = { ...blankDraft(), rows: rowsFrom(r.lines) };
    for (const row of state.draft.rows) { row.qty = round(row.qty * x.times); row.stock = undefined; }
    if (x.project) setProject(state.draft, x.project);
    state.draft.told = true;
    await next(to, `Theo ${called(r.id, r.header.title)}${r.header.project ? ` của ${r.header.project}` : ''}${x.times > 1 ? `, số lượng nhân ${x.times}` : ''}.${rest.length ? ` Còn ${rest.length > 3 ? `${rest.length} phiếu khác` : `phiếu ${rest.map((o) => `#${o.id}`).join(', ')}`}, muốn lấy thì nhắn số phiếu.` : ''}`);
  }
  /** Mở phiếu đang soạn ra sửa. Phiếu đã gửi mua hàng thì người khác có thể đang theo, nên chỉ sửa trong app. */
  function openFix(id) {
    const r = request(id);
    if (!r || r.sentAt) return false;
    const { project: name = '', title = '', deliveryDate = '', contract = '' } = r.header;
    state.draft = { ...blankDraft(), kind: 'fix', request: id, project: name, title, due: deliveryDate, contract, rows: rowsFrom(r.lines, true) };
    return true;
  }
  /** Vừa ghi phiếu xong mà nhắn "à nhầm, 3 cái", "đổi sang máy B", "bỏ rơ le": sửa chính phiếu đó. */
  async function fixLast(text, date, to) {
    const s = flat(text);
    const [, id] = /^(?:sua|doi|chinh)(?: lai)? (?:phieu|don)(?: so)? (\d{1,7}|vua roi|nay|do)$/.exec(s) || [];
    if (!id && (!state.done || !(/^(?:(?:a|o|u|ua|ay|thoi|khoan|nham|lon|sai|xin loi|quen) )+\S|^(?:doi|sua|thay|giam|bot|bo|khong lay|xoa) /.test(s) || (readQty(text) && !readQty(text).bare) || readReplace(text) || readMeant(text) || readExtra(text, today())) || /\bphieu\b/.test(s))) return false;
    const at = lastId(Number(id) || 0);
    if (!request(at)) { if (id) await to.say(`Không có phiếu #${at || ''}.`); return Boolean(id); }
    if (!openFix(at)) { await to.say(`${up(called(at, request(at).header.title))} đã gửi mua hàng nên bạn sửa trong app giúp, để người mua không bị lệch.`); return true; }
    if (id) return go(to);
    state.focus = state.draft.rows.length === 1 ? state.draft.rows[0] : null;
    if (await reply(text, date, to)) return true;
    state.draft = null;
    state.asking = null;
    return false;
  }

  // ---------- Hàng về, gửi mua hàng ----------
  /** Việc ghi vào sổ thì hỏi lại đúng một câu, chỉ "đồng ý" mới làm. */
  async function confirm(text, run, to) { state.confirm = { run }; state.confirm.at = await to.say(`${text}\nNhắn "đồng ý" để ghi.`); }
  async function arrival(x, to) {
    const devices = catalog();
    const id = x.request ? lastId(x.request) : 0;
    const all = ledger.lines();
    const word = x.kind === 'got' ? 'đã nhận' : 'đã về';
    if (id && request(id) && !request(id).sentAt) { await to.say(`${up(called(id, request(id).header.title))} đang soạn, chưa gửi mua hàng nên chưa ghi hàng về được. Nhắn "gửi mua hàng phiếu ${id}" trước nhé.`); return; }
    if (id && !request(id)) { await to.say(`Không có phiếu #${id}.`); return; }
    const own = id ? all.filter((l) => l.requestId === id) : all;
    const left = (l) => round(l.total - (x.kind === 'got' ? l.got : l.issued));
    const fits = (item) => {
      const coded = byCodeIn(item.name, devices);
      const need = readNeed(item.name, devices);
      const ids = new Set((coded.length ? coded : (need.set ? [] : findItems(need, devices).full)).map((o) => o.v.id));
      const hits = own.filter((l) => (l.variantId ? ids.has(l.variantId) : false) || has(join(l.name, l.brand, l.code, l.spec), item.name));
      // "bộ servo về rồi": cả bộ cùng về.
      return need.set ? own.filter((l) => l.set && (!need.brand || has(l.brand, need.brand.name))) : hits;
    };
    const items = x.items.length ? x.items : [{ name: '', qty: 0 }];
    if (!x.items.length && !id && own.filter((l) => left(l) > 0).length > 15) { await to.say('Đang chờ nhiều món quá, bạn nhắn tên món hoặc số phiếu giúp.'); return; }
    const done = [];
    const odd = [];
    for (const item of items) {
      const lines = item.name ? fits(item) : own;
      const open = lines.filter((l) => left(l) > 0);
      if (!open.length) { odd.push(lines.length ? `${up(item.name)}: các phiếu đều ghi ${word} đủ rồi.` : `Không thấy "${item.name}" trong phiếu nào đã gửi mua hàng.`); continue; }
      // Cùng một món nhưng khớp nhiều mã khác nhau thì phải hỏi, không tự chia.
      const kinds = [...new Map(open.filter((l) => !l.set).map((l) => [l.variantId || join(l.name, l.code), l])).values()];
      if (item.name && item.qty && kinds.length > 1) { odd.push(`"${item.name}" đang chờ ${kinds.length} loại: ${kinds.slice(0, 4).map((l) => join(l.name, l.code)).join('; ')}. Bạn nhắn rõ mã giúp.`); continue; }
      const { out, over } = shareOut(open, x.kind, item.qty);
      done.push(...out.filter((o) => !done.some((d) => d.line === o.line)));
      if (over > 0) odd.push(`${up(item.name)}: phiếu chỉ còn chờ ${num(round(item.qty - over))}, nhiều hơn ${num(over)} nên phần thừa tôi không ghi.`);
    }
    if (!done.length) { await to.say(odd.join('\n') || `Không còn món nào chờ ${word === 'đã về' ? 'về' : 'nhận'}.`); return; }
    const text = done.map(({ line: l, qty }) => `• ${num(qty)} ${(l.unit || 'cái').toLowerCase()} ${join(l.name, l.code || l.brand)}, phiếu #${l.requestId}${l.project ? ` (${l.project})` : ''}${left(l) > qty ? `, còn thiếu ${num(round(left(l) - qty))}` : ', đủ'}`).join('\n');
    await confirm(`${x.kind !== 'got' ? 'Ghi hàng đã về' : done.some(({ line: l, qty }) => l.issued < l.got + qty) ? 'Ghi hàng về và đã nhận' : 'Ghi đã nhận'} hôm nay:\n${text}${odd.length ? `\n${odd.join('\n')}` : ''}`, async () => {
      state.undo = arrive(x.kind, done);
      await to.say(`Đã ghi ${done.length} món ${word}. Ghi nhầm thì nhắn "hoàn tác".`);
    }, to);
  }
  async function toBuyer(x, to) {
    const id = lastId(x.request);
    const r = id && request(id);
    if (!r) { await to.say(id ? `Không có phiếu #${id}.` : 'Bạn muốn gửi phiếu số mấy?'); return; }
    if (r.sentAt) { await to.say(`${up(called(id, r.header.title))} đã gửi mua hàng rồi.`); return; }
    sendBuy(id, true);
    state.undo = () => sendBuy(id, false);
    await to.say(`${up(called(id, r.header.title))} đã chuyển sang gửi mua hàng trong app, từ giờ tôi theo dõi được hàng về. App không tự nhắn cho ai, bạn gửi file Excel cho người mua nhé.`);
  }

  // ---------- Xem phiếu, xem dự án, cách gọi riêng ----------
  /** Trả về false khi câu này không nói tới phiếu hay dự án nào có thật. */
  async function info(x, to) {
    const all = allRequests();
    if (x.kind === 'projects') { const names = projects(); await to.say(names.length ? `Đang có ${names.length} dự án:\n${names.slice(0, 15).map((n) => `• ${n}`).join('\n')}` : 'App chưa có dự án nào.'); return true; }
    if (x.kind === 'request') {
      const id = lastId(x.request);
      const r = id && request(id);
      if (r) state.last = id;
      await to.say(r ? ledger.request(r) : id ? `Không có phiếu #${id}.` : 'Bạn muốn xem phiếu số mấy?');
      return true;
    }
    if (!x.name) {
      const day = x.day >= 0 && ledger.day(-x.day);
      const rows = day ? all.filter((r) => ledger.dayOf(r) === day) : all.toSorted((a, b) => b.id - a.id).slice(0, 8);
      await to.say(ledger.list(rows, day ? `Phiếu ngày ${dm(day)}` : 'Các phiếu gần đây') || (day ? 'Ngày đó chưa có phiếu nào.' : 'App chưa có phiếu nào.'));
      return true;
    }
    const name = project(x.name);
    if (!name) return false;
    await to.say(x.kind === 'project' ? ledger.project(name, all) : ledger.list(all.filter((r) => projectKey(r.header.project) === projectKey(name)), `Phiếu của ${name}`, false) || `Dự án ${name} chưa có phiếu nào.`);
    return true;
  }
  async function nickname(x, to) {
    const devices = catalog();
    const codeOf = (sid) => devices.flatMap((d) => d.variants.map((v) => ({ d, v }))).find((o) => o.v.sid === sid);
    if (x.list) {
      const rows = nicks.list().map((n) => [n.say, codeOf(n.sid)]).filter(([, o]) => o);
      await to.say(rows.length ? `Tôi đang nhớ:\n${rows.map(([say, o]) => `• ${say}: ${shortOf(o)}`).join('\n')}\nMuốn bỏ thì nhắn "quên" kèm cách gọi.` : 'Tôi chưa nhớ cách gọi riêng nào. Bạn nhắn kiểu "nhớ rơ le nhỏ là" kèm mã là được.');
      return true;
    }
    if (x.drop) {
      if (!nicks.get(nickKey(x.drop))) { if (/[\d,]/.test(x.drop)) return false; await to.say(`Tôi chưa nhớ cách gọi nào là "${x.drop}".`); return true; }
      nicks.drop(nickKey(x.drop));
      await to.say(`Đã quên cách gọi "${x.drop}".`);
      return true;
    }
    const hits = byCodeIn(x.code, devices);
    if (!hits.length && !/\d/.test(x.code)) return false;
    if (hits.length !== 1) { await to.say(hits.length ? `Mã ${x.code} có ở ${hits.length} món, bạn ghi rõ hơn giúp.` : `Danh mục chưa có mã ${x.code} nên tôi chưa nhớ được.`); return true; }
    nicks.set(nickKey(x.say), hits[0].v.sid, x.say);
    await to.say(`Đã nhớ. Bạn nói "${x.say}" là tôi lấy ${shortOf(hits[0])}.`);
    return true;
  }

  async function handle({ text: raw, event, date, photo: link }, to) {
    // "thêm 2 contactor vào phiếu tủ điện": gọi phiếu bằng tên thì đổi ra số.
    if (raw && ledger) raw = raw.normalize('NFC').replace(/(?<=\s)(vào|vô)\s+(?:phiếu|đơn)\s+(?:của\s+)?(?!\d|số|này|đó|vừa|nháp|cũ)([^,;\n]{2,50})$/iu, (all, to_, name) => { const id = fileOf(`phiếu ${name}`); return id ? `${to_} phiếu ${id}` : all; });
    const [, lostName] = (raw && ledger && /^(?:thêm|bổ sung|ghi thêm|cho thêm).*\s(?:vào|vô)\s+(?:phiếu|đơn)\s+(?!\d|số|này|đó|vừa|nháp|cũ)([^,;\n]{2,50})$/iu.exec(raw)) || [];
    if (lostName) { await to.say(`Tôi không thấy phiếu nào tên "${lostName}". Bạn nhắn số phiếu giúp, hoặc nhắn "các phiếu gần đây" để xem.`); return; }
    if (raw && ledger) raw = leadOff(splitGoods(tidy(raw)));
    // Câu "mua lại như phiếu của máy A cho máy B" có hai dự án, phải đọc nguyên văn trước.
    const again = raw && ledger && readRepeat(raw);
    const text = raw && (again ? raw : sameKind(withProject(raw)));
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
    if (state.confirm) {
      const { run, at } = state.confirm;
      state.confirm = null;
      if (YES.test(s) && !(date && at && date < at)) { await run(); return; }
      if (NO.test(s) || NONE.test(s)) { await to.say('Vâng, tôi không ghi gì.'); return; }
    }
    if (state.draft && LATER.test(s)) { await to.say(`Vâng, phiếu nháp vẫn để đó ${IDLE_MS / 36e5} giờ. Khi nào chốt thì bạn nhắn "đồng ý".`); return; }
    if (UNDO.test(s) && state.undo) { const back = state.undo; state.undo = null; await back(); await to.say('Đã hoàn tác lần ghi vừa rồi.'); return; }
    if (state.draft && NO.test(s)) { forget(); await to.say('Đã bỏ phiếu nháp, app chưa ghi gì.'); await nextPart(to); return; }
    if (THANKS.test(s)) { if (!(state.draft && /^ok/.test(s))) { await to.say(state.draft ? 'Không có gì. Phiếu nháp vẫn chờ, nhắn "đồng ý" để ghi.' : 'Không có gì, cần mua gì bạn cứ nhắn.'); return; } }
    if (!state.draft && state.pair && KEEP_PAIR.test(s)) {
      const { pick, mates } = state.pair;
      state.pair = null;
      remember(pick, mates);
      await to.say(`Đã nhớ. Lần sau mua bộ có ${pick.v.code}, tôi lấy kèm ${mates.map((m) => m.v.code).join(', ')}.`);
      return;
    }
    if (!state.draft && state.nick && KEEP_PAIR.test(s)) { const { say, sid, code } = state.nick; state.nick = null; nicks.set(nickKey(say), sid, say); await to.say(`Đã nhớ. Bạn nói "${say}" là tôi lấy ${code}.`); return; }
    const nick = nicks && !KEEP_PAIR.test(s) && readNick(text);
    if (nick && await nickname(nick, to)) return;
    if (ledger) {
      if (again && !(state.draft && !again.last && !again.request && !again.source)) { await repeat(again, to); return; }
      const sending = readSend(text);
      if (sending) { await toBuyer(sending, to); return; }
      // "gửi đi" không nói gửi gì: hỏi lại một câu.
      if (!state.draft && state.last && /^(?:gui|chuyen|day)(?: (?:di|luon|nhe|nha|phieu|no|cho ho))*$/.test(s)) {
        state.confirm = { run: () => toBuyer({ request: -1 }, to), at: 0 };
        await to.say(`Chuyển phiếu #${state.last} sang gửi mua hàng trong app nhé? Nhắn "đồng ý" là tôi chuyển. Cần file Excel thì nhắn "gửi file".`);
        return;
      }
      const look = readInfo(raw);
      if (look && await info(look, to)) return;
      const came = readArrival(text);
      if (came) { await arrival(came, to); return; }
      if (!state.draft && MONEY.test(s)) { await to.say(state.done ? costText(state.done) : 'Chưa có phiếu nào đang soạn để tính. Bạn nhắn các món cần mua trước nhé.'); return; }
    }
    if (s.length < 60 && FILE_ASK.test(s) && !ORDERING.test(s)) { await sendFile(Number(/\bphieu (?:so )?(\d{1,7})\b/.exec(s)?.[1]) || fileOf(text) || state.last, to); return; }
    if (state.draft ? await reply(text, date, to) : await addMore(text, to) || (ledger && await fixLast(text, date, to))) return;
    if (YES.test(s)) { await to.say(state.done ? 'Phiếu vừa rồi đã ghi xong. Cần mua gì thêm thì bạn nhắn tôi.' : 'Không có phiếu nháp nào đang chờ. Nếu app vừa mở lại thì phiếu nháp cũ đã mất, bạn nhắn lại các món nhé.'); return; }
    const pick = state.found && !state.draft && readPick(readProject(text).rest);
    if (pick && state.found.at(pick.at)) {
      if (readProject(text).project) state.forProject = project(readProject(text).project) || readProject(text).project;
      await takeFound(state.found.at(pick.at), pick.qty, to);
      return;
    }
    // "có driver moons không" rồi "lấy 2 cái": chỉ có một loại thì là loại đó.
    const for_ = readProject(text);
    const many = state.found && !state.draft && readQty(for_.rest);
    if (many && for_.project) state.forProject = project(for_.project) || for_.project;
    if (many && state.found.length === 1) { await takeFound(state.found[0], many.qty, to); return; }
    if (many && !many.bare) { await to.say(`Bạn lấy ${num(many.qty)} cái loại số mấy?`); return; }
    if (!state.draft && (NO.test(s) || /^(?:huy|xoa|bo|thoi bo|thoi huy|thoi xoa|khong lay|thoi khong lay) (?:cai )?phieu\b/.test(s))) { await to.say(state.done ? `${up(called(state.last, request(state.last)?.header.title))} đã ghi vào app. Muốn xóa thì bạn mở phiếu đó trong app nhé.` : 'Không có phiếu nháp nào đang chờ.'); return; }
    const quick = readAsk(text);
    if (quick) { await to.say(status(quick).text); return; }
    const forProject = !state.draft && (project(text) || (!readProject(text).rest && (project(readProject(text).project) || readProject(text).project)));
    if (forProject) { state.forProject = forProject; await to.say(`Bạn cần mua gì cho dự án ${state.forProject}?`); return; }
    const q = readFind(text);
    // "có gì vui không" có dạng câu hỏi danh mục nhưng không nói tới món nào.
    if (q && familiar({ want: q.words, name: q.words }, catalog()) && readNeed(q.words, catalog()).unknown.length < 2) { await inform(q, to); return; }
    if (date && clock() - date > OLD_MS) await to.say(`App vừa mở nên giờ tôi mới trả lời tin lúc ${new Date(date).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}: "${text.slice(0, 80)}"`);
    const parts = !state.draft && splitProjects(text, project);
    if (parts) {
      state.later = parts.slice(1);
      await to.say(`Tin này có ${parts.length} dự án nên tôi tách thành ${parts.length} phiếu, làm từng phiếu một.`);
      await understand(parts[0], to);
      return;
    }
    await understand(text, to);
  }

  // ---------- Giữ phiếu nháp khi tắt app ----------
  /** Món trong danh mục chỉ ghi số của mã, lúc mở lại thì tra lại, để không giữ thông tin đã cũ. */
  const pack = () => JSON.stringify({ draft: state.draft, done: state.done, last: state.last, later: state.later, at: state.at }, (k, x) => (x instanceof Set ? undefined : x && typeof x === 'object' && x.d && x.v ? { ...x, d: undefined, v: undefined, $v: x.v.id } : x));
  let restored = false;
  function restore() {
    restored = true;
    try {
      const text = keep.load();
      if (!text) return;
      const byId = new Map(catalog().flatMap((d) => d.variants.map((v) => [v.id, { d, v }])));
      const old = JSON.parse(text, (k, x) => { if (!x || typeof x !== 'object' || !('$v' in x)) return x; const o = byId.get(x.$v); if (!o) throw new Error('mã không còn'); const { $v, ...rest } = x; return { ...o, ...rest }; });
      if (clock() - old.at > IDLE_MS) return;
      Object.assign(state, old);
      if (state.draft) state.asking = question();
      if (state.asking?.kind === 'pick') state.asked = { row: state.asking.row, own: state.asking.own, options: shown(state.asking.row) };
      if (state.asking?.own) state.focus = state.asking.own;
    } catch (e) { console.error('Zalo: không mở lại được phiếu nháp cũ,', e.message); }
  }

  async function onMessage(message, to) {
    if (!restored) restore();
    try {
      await handle(message, to);
      if (state.draft?.hidden && !to.more?.()) await next(to);
    } catch (e) {
      // Lỗi gửi tin thì nơi gọi ghi lại; lỗi khác thì báo cho người dùng biết, đừng để họ chờ.
      if (e instanceof ZaloError) throw e;
      if (!e.status) console.error('Zalo:', e);
      await to.say(e.status ? e.message : 'App gặp lỗi khi làm việc này. Bạn thử lại, hoặc làm trong app giúp.');
    } finally {
      try { keep.save(pack()); } catch (e) { console.error('Zalo:', e.message); }
    }
  }
  /** Ngắt Zalo hoặc ghép tài khoản khác: bỏ phiếu nháp và mọi điều đang nói dở. */
  onMessage.clear = () => { restored = true; reset(); state.last = 0; keep.save(''); };
  return onMessage;
}
