import { matchLine, nameOf } from '../public/match.js';
import { factsOf } from '../public/follow.js';
import { unitOf } from '../public/units.js';
import { requestName } from '../public/status.js';
import { brakeOf, newSetId, roleOf, wattOf } from '../public/sets.js';
import { brandKey } from '../public/brands.js';
import { ZaloError } from './zalo.js';
import { readAsk } from './zalo-ask.js';
import { againstNeed, byCodeIn, distance, facetsOf, filterOptions, findItems, findSets, readNeed, refineNeed, saysMore } from './find.js';
import { FILE_ASK, HI, MORE, NO, NONE, ORDERING, RESET, RIGHT, SKIP, SKIP_ALL, YES, flat, readChange, readCode, readPick, readPlain, readQty, readRemove, readSwap } from './zalo-words.js';

/** Dặn thêm cho AI khi người dùng nhắn qua Zalo, vì ở đó không có bảng xem lại hay nút bấm. */
export const ZALO_RULES = `- Người dùng đang nhắn qua Zalo, hay viết tắt, không dấu, sai chính tả: hiểu theo nghĩa hợp lý nhất trong nghề điện, tự động hóa (đcơ = động cơ, svo = servo, cb = aptomat, ko/k = không).
- App tự làm phần còn lại: tìm mã, hỏi chọn mã kèm ảnh, hỏi số lượng, hỏi dự án, hiện bản nháp, hỏi đồng ý. Nên để ask rỗng, đừng hỏi những điều đó, đừng liệt kê lại món, đừng nhắc tới nút bấm.
- Người dùng nêu món cần mua hay cần đặt tức là muốn lập phiếu mới: điền plan một việc request, để mọi món trong items của việc đó, items ngoài plan để rỗng. Chưa rõ mã hay hãng thì vẫn điền món, id = 0.
- need: viết lại đầy đủ yêu cầu về món đó cho đúng chính tả, gồm loại hàng, hãng, thông số, gộp cả điều người dùng nói ở các câu trước. Chỉ ghi điều người dùng nói, không tự thêm mã hay thông số. Ví dụ "dco moon 750 co phanh" thành "động cơ servo MOONS 750W có phanh".
- options: id các dòng trong danh mục có thể là món đó, tối đa 6, hợp nhất đứng trước.
- set: true khi người dùng mua động cơ kèm driver ("1 bộ driver và động cơ", "bộ servo"). Khi đó chỉ ghi MỘT món cho cả bộ, id là động cơ nếu biết.
- Câu nói tắt như "cái thứ 2", "loại có phanh", "con kia" là nói về món vừa hỏi hoặc vừa thêm trong cuộc chat.
- Đang có bản nháp mà người dùng sửa hay thêm: trả lại đúng việc đó với ĐẦY ĐỦ các món sau khi sửa, giữ nguyên id và mã của món không bị sửa. Chỉ sửa dự án, ngày cần hay mã PO thì items để rỗng, app giữ các món cũ.`;

const HELP = `Nhắn các món cần đặt, tôi tìm mã trong app, soạn phiếu rồi gửi lại file Excel. Ví dụ:
• "Dự án Máy đóng gói: 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, cần ngày 30/12"
• "1 bộ driver và động cơ 750W có phanh"
• "Thêm 3 rơ le Omron vào phiếu 12"
• "Gửi file phiếu 12"
• "Hàng nào đã về?", "Món nào trễ?", "Phiếu nào chưa đặt?"

Có nhiều loại thì tôi đưa mã kèm ảnh để bạn chọn số. Gửi ảnh chụp tem cũng được, tôi đọc mã trên đó.
"đồng ý" để ghi, "bỏ" để hủy.`;
/** Lâu không nhắn thì coi là việc mới, không kéo theo món của lần trước. */
const IDLE_MS = 3 * 60 * 60_000;
const OLD_MS = 10 * 60_000;
/** Mỗi lần hỏi đưa ngần này lựa chọn: vừa một màn hình điện thoại, và mỗi ảnh tốn một tin trong hạn mức của bot. */
const PAGE = 4;
const MAX_PROJECT = 80;
const UNLINKED = { deviceId: null, variantId: null, sid: '' };

const dmy = (iso) => iso.split('-').reverse().join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const round = (n) => Math.round(n * 1e6) / 1e6;
/** "phiếu Tủ chính", "phiếu #12". */
const called = (name) => `phiếu ${name.replace(/^phiếu\s+/i, '')}`;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const up = (s) => s && s[0].toUpperCase() + s.slice(1);
const list = (...x) => x.filter(Boolean).join(' · ');
const mainOf = (plan) => plan.find((p) => p.type === 'request' || p.type === 'add');
const label = ({ d, v }) => list(nameOf(d, v), v.brand, v.code, v.spec);
const shortOf = ({ d, v }) => [nameOf(d, v), v.code].filter(Boolean).join(' ');
const setLabel = ({ d, v }) => ['Bộ servo', wattOf(d, v) && `${wattOf(d, v)}W`, { true: 'có phanh', false: 'không phanh' }[brakeOf(d, v)]].filter(Boolean).join(' ');
/** Lời người dùng về món đó, bỏ số lượng và chữ "mua", "đặt" ở đầu. */
const wish = (r) => String(r.want || r.name).normalize('NFC').replace(/^\s*(?:(?:mua|đặt|cần|lấy|thêm|cho|tôi|dat|can|lay|them)\s+)*\d+(?:[.,]\d+)?\s*(?:(?:cái|chiếc|con|bộ|cuộn|hộp|set|cai|chiec|bo)(?!\p{L}))?\s*/iu, '').trim() || r.name;
const isSet = (r) => Boolean(r.mates || r.typed?.length > 1 || r.need.set);

/**
 * Cuộc chat qua Zalo của người đã ghép: nhắn món, chọn mã, xem nháp, đồng ý, nhận file Excel. Chỉ giữ trong bộ nhớ, tắt app là hết.
 * Mỗi lúc app chỉ hỏi một câu. Câu trả lời ngắn thì app tự hiểu, câu khác mới hỏi AI. AI không bao giờ là nơi quyết định mã hàng:
 * app tự tìm trong danh mục, chỉ một mã đúng thì lấy, còn lại người dùng chọn.
 * turn({ messages, open, adjust }): một lượt AI, adjust sửa kết quả trước khi ghi nhật ký. keep(plan, log): ghi bản nháp vào nhật ký, trả về số.
 * agree({ log, lines, header }): ghi bản nháp vào app. usage(dự án): { rank(v), tag(v) } món hay mua. projects(): các dự án gần đây.
 * status(câu hỏi): trả lời nhanh về tình trạng hàng. excelOf(số phiếu), imageOf(tên ảnh): { name, data }. readPhoto(link, chú thích): { codes, brand, name } đọc trên tem.
 */
export function createZaloChat({ turn, keep, agree, status, reading, usage, projects, excelOf, imageOf, readPhoto, catalog, request, project, clock = () => Date.now() }) {
  let state;
  const reset = () => { state = { messages: [], draft: null, asking: null, asked: null, focus: null, picked: new Map(), kept: new Set(), last: state?.last || 0, noProject: false, at: 0 }; };
  reset();
  const usedIn = () => usage(mainOf(state.draft?.plan || [])?.project || '');

  // ---------- Tìm mã cho từng món ----------
  const choose = (r, { d, v, mates = null, guess = false }) => {
    state.picked.set(v.id, { mates, guess });
    Object.assign(r, { pick: { d, v }, mates, guess, cables: true, options: null, needCode: false, typed: null });
  };
  /** Đưa các lựa chọn cho người dùng, hoặc hỏi mã khi danh mục không có gì gần. */
  function offer(r, { full = [], near = [] }) {
    const options = full.length ? full : near;
    Object.assign(r, { pick: null, mates: null, options: options.length ? options : null, page: 0, exact: full.length > 0, needCode: !options.length });
  }
  const look = (need, devices, rank) => (need.set ? findSets : findItems)(need, devices, rank);
  /**
   * Món AI nêu thành dòng của bản nháp. Chỉ tự lấy mã khi người dùng ghi đúng mã đó, đã chọn nó trước đó, hoặc cả danh mục chỉ có một món khớp mọi điều kiện.
   */
  function rowsOf(x, devices, byId, rank) {
    const r = { name: x.name, brand: x.brand, code: x.code, spec: x.spec, unit: x.unit, qty: x.qty, want: x.want, pick: null, options: null, page: 0, exact: false, needCode: false, typed: null };
    r.need = readNeed(x.need || x.want || x.name, devices);
    if (x.set) r.need.set = true;
    const hit = byId.get(x.variantId);
    const before = hit && state.picked.get(hit.v.id);
    if (before && !againstNeed(r.need, hit)) { choose(r, { ...hit, ...before }); return [r]; }
    if (!hit && state.kept.has(flat(x.name))) return [r];
    // Người dùng ghi thẳng mã hàng thì theo mã đó.
    const coded = r.need.set ? [] : byCodeIn(x.want || x.code || '', devices);
    if (coded.length) { if (coded.length === 1) choose(r, coded[0]); else offer(r, { full: coded }); return [r]; }
    // AI tự đề xuất món người dùng không nhắc: giữ, bản nháp có ghi chú.
    if (hit && !x.want && !r.need.set) { r.pick = hit; return [r]; }
    let { full, near } = look(r.need, devices, rank);
    if (!full.length && x.want && x.need) {
      // Câu AI viết lại có thể thêm chữ lạ, thử lại bằng đúng lời người dùng.
      const need = { ...readNeed(x.want, devices), set: r.need.set };
      const again = saysMore(need) ? look(need, devices, rank) : { full: [] };
      if (again.full.length) { ({ full, near } = again); r.need = need; }
    }
    // AI viết thêm điều người dùng chưa nói mà nhờ vậy mới còn một món: không tự lấy, đưa các loại đúng lời người dùng ra để chọn.
    if (full.length === 1 && x.need && x.want && saysMore(readNeed(x.want, devices))) {
      const mine = readNeed(state.messages.filter((m) => m.role === 'user').map((m) => m.text).join(' '), devices);
      const own = look({ ...readNeed(x.want, devices), set: r.need.set }, devices, rank).full;
      const added = r.need.words.some((w) => !mine.words.includes(w)) || (r.need.watt > 0 && !mine.watt) || (r.need.brake !== null && mine.brake === null) || (r.need.brand && !mine.brand);
      if (added && own.length > 1) { offer(r, { full: [full[0], ...own.filter((o) => o.v.id !== full[0].v.id)] }); return [r]; }
    }
    if (r.need.set) {
      const { brand } = r.need;
      if (full.length === 1) { choose(r, full[0]); return [r]; }
      if (!full.length && brand?.have && !near.some((o) => brandKey(o.v.brand) === brand.key)) {
        // Hãng này có động cơ, driver nhưng danh mục chưa ghi món nào đi với món nào: hỏi từng món.
        const parts = [['Động cơ', 'driver'], ['Driver', 'dongco']].map(([name, drop]) => ({ name, need: { ...r.need, set: false, brake: drop === 'driver' ? r.need.brake : null, words: r.need.words.filter((w) => w !== drop) } }))
          .map((p) => ({ ...p, found: findItems(p.need, devices, rank) }));
        if (parts.every((p) => p.found.full.length)) return parts.map((p) => { const own = { ...r, name: `${p.name} ${brand.name}`, want: `${p.name} ${brand.name}`, need: p.need, split: true }; if (p.found.full.length === 1) choose(own, p.found.full[0]); else offer(own, p.found); return own; });
      }
      offer(r, { full, near });
      return [r];
    }
    const ideas = [hit, ...(x.options || []).map((id) => byId.get(id))].filter((o) => o && !againstNeed(r.need, o));
    const join = (a, b) => [...a, ...b.filter((o, i) => !a.some((y) => y.v.id === o.v.id) && b.findIndex((y) => y.v.id === o.v.id) === i)];
    if (full.length === 1 && (!hit || hit.v.id === full[0].v.id)) { choose(r, full[0]); return [r]; }
    if (full.length) { offer(r, { full: join(full, ideas.slice(0, hit && ideas[0] === hit ? 1 : 0)) }); return [r]; }
    if (x.code && readCode(x.code)) {
      // Người dùng ghi mã mà danh mục chưa có: mã gần giống thì hỏi, không thì ghi đúng như họ nhắn.
      const m = matchLine(r, devices);
      if (m.options.length) offer(r, { near: m.options });
      return [r];
    }
    offer(r, { near: join(ideas, near) });
    return [r];
  }

  // ---------- Chữ hiện cho người dùng ----------
  const optionText = (o) => {
    if (!o.mates) return cut(label(o), 140);
    const driver = o.mates.find((m) => m.role === 'Driver');
    return `${setLabel(o)} · ${[o.v.brand, o.v.code].filter(Boolean).join(' ')} + driver ${driver.v.code}${o.mates.length > 1 ? ' + cáp' : ''}`;
  };
  function partsOf(r) {
    if (r.typed) return r.typed.map((t) => list(t.name, r.brand, t.code));
    return [r.pick, ...(r.mates || []).filter((m) => r.cables || m.role === 'Driver')].map(label);
  }
  function rowText(r, i) {
    const qty = r.qty > 0 ? num(r.qty) : '?';
    if (r.mates || r.typed) {
      return [`${i + 1}. ${qty} Bộ × ${r.pick ? setLabel(r.pick) : ['Bộ servo', r.brand].filter(Boolean).join(' ')}${r.typed?.some((t) => !t.hit) ? ' (có mã chưa có trong danh mục)' : ''}`, ...partsOf(r).map((t) => `   • ${t}`)].join('\n');
    }
    const unit = unitOf(r.pick ? r.pick.d.unit || r.unit : r.unit);
    const notes = [!r.pick && 'chưa có trong danh mục', !r.want && 'AI đề xuất, bạn không nhắc'].filter(Boolean).join(', ');
    return `${i + 1}. ${qty}${unit ? ` ${unit}` : ''} × ${r.pick ? label(r.pick) : list(r.name, r.brand, r.code, r.spec)}${notes ? ` (${notes})` : ''}`;
  }
  function draftText(draft, header) {
    const { plan, rows } = draft;
    const main = mainOf(plan);
    const others = plan.flatMap((p) => (p.type === 'project' && !p.exists ? [`Tạo dự án "${p.project}"`] : p.type === 'device' ? [`${p.exists ? 'Danh mục đã có' : 'Thêm vào danh mục'}: ${list(p.name, p.brand, p.code, p.spec)}`] : []));
    const head = !main ? [] : main.type === 'add' ? [`Thêm vào ${called(main.label)}`] : [
      `Dự án: ${main.project ? `${main.project}${main.fresh ? ' (dự án mới)' : ''}` : 'chưa ghi'}`, main.title && `Tên phiếu: ${main.title}`, main.due && `Cần ngày: ${dmy(main.due)}`, main.contract && `Mã PO: ${main.contract}`,
      main.department && `Bộ phận: ${main.department}`, header.requester && `Người đề nghị: ${header.requester}`].filter(Boolean);
    const cables = rows.filter((r) => r.mates?.some((m) => m.role !== 'Driver'));
    const notes = [cables.some((r) => r.cables) && 'Bộ có kèm cáp, không lấy thì nhắn "bỏ cáp".', cables.some((r) => !r.cables) && 'Đã bỏ cáp khỏi bộ, cần lại thì nhắn "thêm cáp".',
      rows.some((r) => r.guess) && 'Driver, cáp đi kèm do app ghép theo công suất, bạn xem lại giúp.', rows.some((r) => r.split) && 'Danh mục chưa ghi driver nào đi với động cơ này nên app để hai dòng mua lẻ, bạn xem có hợp nhau không.',
      draft.dropped > 0 && `Đã bỏ ra ${draft.dropped} món bạn không nhắc ở câu vừa rồi.`].filter(Boolean);
    return ['BẢN NHÁP, chưa ghi vào app', ...others, ...head, rows.length > 0 && `\n${rows.map(rowText).join('\n')}`, notes.length > 0 && `\n${notes.join('\n')}`,
      `\nTrả lời "đồng ý"${main ? ' để nhận file Excel' : ''}, "bỏ" để hủy, hoặc nhắn chỗ cần sửa.`].filter(Boolean).join('\n');
  }
  /** Danh sách AI thấy ở lượt sau phải đúng với các món người dùng vừa chọn. */
  const listFor = (rows) => rows.map((r) => ({ variantId: r.pick?.v.id ?? null, name: r.mates ? setLabel(r.pick) : r.pick ? nameOf(r.pick.d, r.pick.v) : r.name, brand: r.pick?.v.brand ?? r.brand, code: r.pick?.v.code ?? (r.typed ? r.typed.map((t) => t.code).join(', ') : r.code), spec: r.pick?.v.spec ?? r.spec, unit: r.unit, qty: r.qty, ...(isSet(r) && { set: true }) }));

  // ---------- Hỏi từng câu một ----------
  function question() {
    const { rows, plan } = state.draft;
    const kindOf = (r) => (r.options ? 'pick' : r.needCode ? 'code' : r.qty > 0 ? '' : 'qty');
    const at = rows.findIndex(kindOf);
    if (at >= 0) return { kind: kindOf(rows[at]), row: rows[at], at };
    const main = mainOf(plan);
    return main?.type === 'request' && !main.project && !state.noProject ? { kind: 'project', list: projects().slice(0, PAGE) } : null;
  }
  const shown = (r) => r.options.slice(r.page * PAGE, (r.page + 1) * PAGE);
  /** Câu hỏi cho người dùng (text) và bản cho AI (ai): AI không cần biết món nào hay mua, và không thấy tên dự án. */
  function questionText({ kind, row: r, at, list: names }) {
    if (kind === 'project') {
      const text = names.length ? `Phiếu này cho dự án nào?\n${names.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\nNhắn số, hoặc nhắn tên dự án khác. Không ghi dự án thì nhắn "bỏ qua".` : 'Phiếu này cho dự án nào? Không ghi dự án thì nhắn "bỏ qua".';
      return { text, ai: 'App hỏi phiếu này cho dự án nào.' };
    }
    const { rows } = state.draft;
    const which = rows.length > 1 ? `Món ${at + 1}: ` : '';
    const own = cut(wish(r), 60);
    const both = (text) => ({ text: which + (which ? text : up(text)), ai: which + text });
    if (kind === 'qty') return both(`cần mấy ${isSet(r) ? 'bộ' : (unitOf(r.pick ? r.pick.d.unit || r.unit : r.unit) || 'cái').toLowerCase()} ${r.mates ? setLabel(r.pick) : r.pick ? shortOf(r.pick) : own}?`);
    const brand = r.need.brand && !r.need.brand.have ? r.need.brand.name : '';
    if (kind === 'code') {
      const many = rows.filter((x) => x.needCode).length > 1 ? ' Bỏ qua mọi món như vậy thì nhắn "bỏ qua hết".' : '';
      return both(`${r.told ? '' : `app chưa có "${own}"${brand ? `, cũng chưa có mã ${brand} nào` : ''}. `}Bạn nhắn ${isSet(r) ? 'mã động cơ và mã driver, cách nhau bằng dấu phẩy' : 'mã hàng'}. Chưa có mã thì nhắn "bỏ qua", tôi ghi tên không kèm mã.${many}`);
    }
    const options = shown(r);
    const rest = r.options.length - (r.page + 1) * PAGE;
    const facets = r.options.length > 1 ? facetsOf(r.options) : [];
    const other = brand && !r.options.some((o) => brandKey(o.v.brand) === r.need.brand.key);
    const head = r.exact ? (r.options.length === 1 ? `"${own}" là món này phải không?` : `"${own}" có ${r.options.length} loại, bạn lấy số nào?`)
      : other ? `app chưa có mã ${brand} nào. Cùng loại có của hãng khác:` : `app không có đúng "${own}". Gần giống có:`;
    const { tag } = usedIn();
    const lines = options.map((o, i) => { const t = tag(o.v); return `${i + 1}. ${optionText(o)}${t ? ` (${t})` : ''}`; });
    const foot = `Nhắn số để chọn${facets.length ? `, hoặc nhắn thông số để lọc: ${facets.join(', ')}` : ''}.${rest > 0 ? ` Còn ${rest} loại nữa, nhắn "xem thêm".` : ''}`;
    return { text: `${both(head).text}\n\n${lines.join('\n')}\n0. Không có loại đúng, tôi tự nhập mã${other ? ` ${brand}` : ''}\n\n${foot}`, ai: `${which}${head}\n${options.map((o, i) => `${i + 1}. [id ${o.v.id}] ${optionText(o)}`).join('\n')}` };
  }
  /** Ảnh của các lựa chọn, món chung ảnh thì gửi một lần. Gửi ảnh lỗi thì thôi, câu hỏi bằng chữ vẫn đủ để chọn. */
  async function sendPhotos(r, options, to) {
    if (!to.photo) return;
    r.seen ||= new Set();
    const groups = Map.groupBy(options.map((o, i) => ({ o, n: i + 1 })).filter(({ o }) => o.v.image), ({ o }) => o.v.image);
    for (const [image, same] of groups) {
      // Lọc bớt rồi hỏi lại thì ảnh đã gửi vẫn còn ở trên, đỡ tốn hạn mức.
      if (r.seen.has(image)) continue;
      r.seen.add(image);
      const file = await imageOf(image);
      if (!file) continue;
      try { await to.photo({ ...file, caption: `${same.map((x) => x.n).join(', ')}. ${[same[0].o.v.brand, same.map((x) => x.o.v.code).filter(Boolean).join(', ')].filter(Boolean).join(' ')}${same.length === 1 && same[0].o.v.spec ? ` · ${cut(same[0].o.v.spec, 60)}` : ''}` }); } catch (e) {
        if (!(e instanceof ZaloError) || e.code === 429 || e.code === 'network') throw e;
        console.error('Zalo:', e.code, e.message);
      }
    }
  }
  /** Đi tiếp: còn điều chưa rõ thì hỏi đúng một câu, đủ rồi thì hiện bản nháp. */
  async function next(to, header, before = '') {
    const { draft } = state;
    const lead = before ? `${before}\n\n` : '';
    const message = state.messages.findLast((m) => m.role === 'ai');
    if (message) message.items = listFor(draft.rows);
    const q = question();
    state.asking = q;
    if (!q) {
      if (message) message.text = 'App đã hiện bản nháp, đang chờ người dùng đồng ý.';
      draft.sentAt = await to.say(`${lead}${draftText(draft, header)}`);
      return;
    }
    if (q.row) state.focus = q.row;
    if (q.kind === 'pick') {
      state.asked = { row: q.row, options: shown(q.row) };
      await sendPhotos(q.row, state.asked.options, to);
    }
    const { text, ai } = questionText(q);
    if (message) message.text = ai;
    await to.say(`${lead}${text}`);
  }

  /** Lọc hoặc đổi theo yêu cầu mới: "loại có phanh", "750W", "hãng Schneider". ok: danh mục có món khớp; more: điều kiện vừa đọc được. */
  function narrow(r, text, devices) {
    const more = readNeed(text, devices);
    if (!saysMore(more)) return null;
    // Bộ servo chỉ tìm theo hãng, công suất, phanh; câu không có điều nào trong đó thì không phải để lọc.
    if (isSet(r) && !more.brand && !more.watt && more.brake === null) return { more, ok: false };
    // Đang có danh sách thì lọc trong đó trước. Hãng danh mục không có thì đừng tính, vì người dùng đang chọn trong hàng của hãng khác.
    const left = r.options ? filterOptions(r.options, more, devices) : [];
    const base = { ...r.need, brand: r.need.brand?.have ? r.need.brand : null };
    // Đổi từ món đã chọn: giữ hãng, công suất, phanh của món đó, chỉ thay điều vừa nói.
    if (r.pick) Object.assign(base, { brand: readNeed(r.pick.v.brand, devices).brand, ...(roleOf(r.pick.d, r.pick.v) && { watt: wattOf(r.pick.d, r.pick.v), brake: brakeOf(r.pick.d, r.pick.v) }) });
    const need = { ...refineNeed(base, more), set: isSet(r) };
    const found = left.length ? { full: left } : look(need, devices, usedIn().rank);
    if (!found.full.length) return { more, ok: false };
    if (r.options?.length === left.length) return { more, ok: false, same: true };
    r.need = left.length ? { ...refineNeed(r.need, more), set: need.set } : need;
    if (found.full.length === 1) choose(r, found.full[0]); else offer(r, r.exact || !left.length ? found : { near: left });
    return { more, ok: true };
  }
  const said = (r) => (r.pick ? `Đã chọn ${r.mates ? `${setLabel(r.pick)} ${r.pick.v.code}` : shortOf(r.pick)}.` : '');

  /** Mã người dùng tự gõ. Có trong danh mục thì nối với danh mục, không thì ghi đúng như họ gõ. */
  function typeCode(r, text, devices, strict = false) {
    const { brand } = readNeed(text, devices);
    const isBrand = (w) => { const k = brandKey(w); return Boolean(brand) && !/\d/.test(k) && k.length > 1 && (brand.key.startsWith(k) || distance(k, brand.key, 2) <= 1); };
    const codes = (isSet(r) ? text.split(/\s*[,;+\n]\s*|\s+(?:và|va)\s+/iu) : [text]).map((t) => readCode(t, { strict, isBrand })).filter(Boolean);
    if (!codes.length) return false;
    const found = codes.map((code) => { const m = matchLine({ name: '', code, brand: '', spec: '' }, devices); return m.state === 'ok' ? m.options[0] : null; });
    if (codes.length === 1 && found[0]) { r.need.set = false; choose(r, found[0]); return true; }
    const set = isSet(r);
    Object.assign(r, { options: null, needCode: false, pick: null, mates: null, brand: brand?.name || r.brand || r.need.brand?.name || '' });
    if (codes.length === 1) { Object.assign(r, { code: codes[0], name: set ? 'Bộ servo' : up(wish(r)), spec: '', unit: set ? 'Bộ' : r.unit }); r.need.set = false; state.kept.add(flat(r.name)); return true; }
    r.typed = codes.slice(0, 4).map((code, i) => ({ code, name: ['Động cơ servo', 'Driver servo', 'Cáp encoder servo', 'Cáp nguồn servo'][i], hit: found[i] }));
    return true;
  }
  /** Ghi món theo lời người dùng, không có mã. */
  const leaveAsIs = (r) => { Object.assign(r, { options: null, needCode: false, pick: null, mates: null, name: up(wish(r)), brand: r.brand || r.need.brand?.name || '' }); r.need.set = false; state.kept.add(flat(r.name)); };

  /** Trả lời câu đang hỏi. Trả về false khi câu này phải để AI hiểu. */
  async function answer(text, to, header) {
    const { asking, draft } = state;
    const { kind, row: r } = asking;
    const s = flat(text);
    const devices = catalog();
    const go = (before) => next(to, header, before).then(() => true);
    if (kind === 'project') {
      const main = mainOf(draft.plan);
      const pick = readPick(text);
      if (SKIP.test(s) || NONE.test(s)) { state.noProject = true; return go(); }
      if (pick && !asking.list.length) { await to.say('Bạn nhắn tên dự án, hoặc "bỏ qua" nếu không ghi.'); return true; }
      if (pick && !asking.list.at(pick.at)) { await to.say(`Danh sách chỉ có ${asking.list.length} dự án. Bạn nhắn số hoặc tên dự án nhé.`); return true; }
      if (!pick && (!s || YES.test(s) || text.length > MAX_PROJECT || /[?,;:\n]/.test(text) || ORDERING.test(s) || readQty(text) || readRemove(text) || readChange(text))) return false;
      const given = pick ? asking.list.at(pick.at) : text.normalize('NFC').trim().replace(/^(?:cho\s+)?d[ựu]\s?[áa]n\s+(?:là\s+)?/iu, '');
      Object.assign(main, { project: project(given) || given, fresh: !project(given) });
      return go();
    }
    if (YES.test(s) && !(kind === 'pick' && r.options.length === 1)) return go('Còn câu này nữa rồi mới ghi được.');
    if (kind === 'qty') {
      const n = readQty(text) || readQty(`${text} cái`);
      if (!n) return false;
      r.qty = n.qty;
      return go();
    }
    if (kind === 'code') {
      if (SKIP_ALL.test(s)) { for (const x of draft.rows) if (x.needCode) leaveAsIs(x); return go(); }
      if (SKIP.test(s) || NONE.test(s)) { leaveAsIs(r); return go(); }
      if (/[?]/.test(text)) return false;
      if (typeCode(r, text, devices)) return go(said(r));
      if (!ORDERING.test(s) && narrow(r, text, devices)?.ok) return go(said(r));
      return false;
    }
    // Đang chọn mã.
    const options = shown(r);
    if (r.options.length === 1 && (YES.test(s) || RIGHT.test(s))) { choose(r, r.options[0]); return go(said(r)); }
    if (NONE.test(s)) { Object.assign(r, { options: null, needCode: true, told: true }); return go(); }
    if (SKIP.test(s)) { leaveAsIs(r); return go(); }
    if (MORE.test(s)) {
      if ((r.page + 1) * PAGE >= r.options.length) return go('Hết rồi, app chỉ có các loại này.');
      r.page += 1;
      return go();
    }
    const pick = readPick(text);
    if (pick) {
      const o = options.at(pick.at);
      if (!o) { await to.say(`Chỉ có số 1 đến ${options.length}. Nhắn 0 nếu không có loại đúng.`); return true; }
      choose(r, o);
      if (pick.qty) r.qty = pick.qty;
      return go(said(r));
    }
    const n = readQty(text);
    // Chỉ nhắn "400" khi các loại khác nhau ở công suất thì là 400W, không phải số lượng.
    if (n?.bare && r.options.some((o) => wattOf(o.d, o.v) === n.qty)) { narrow(r, `${n.qty}W`, devices); return go(said(r)); }
    if (n) { if (n.bare) return false; r.qty = n.qty; return go(`Đã ghi số lượng ${num(n.qty)}.`); }
    const coded = byCodeIn(text, devices);
    if (coded.length === 1) { choose(r, r.options.find((o) => o.v.id === coded[0].v.id) || coded[0]); return go(said(r)); }
    if (/[?]/.test(text) || /\b(them|mua|dat)\b.*\d|\bdu an\b|\bphieu\b/.test(s)) return false;
    const out = narrow(r, readSwap(text) || text, devices);
    if (out?.ok) return go(said(r));
    if (typeCode(r, text, devices, true)) return go(said(r));
    if (out?.same && !out.more.words.length) return go('Các loại này đều như vậy, bạn chọn số giúp.');
    if (out && !out.more.words.length) return go(`App không có "${cut(text.trim(), 60)}" trong nhóm này.`);
    return false;
  }

  /** Sửa bản nháp bằng câu ngắn: "thêm 3 cái nữa", "bỏ cáp", "bỏ món 2", "lấy cái thứ 2", "đổi sang loại có phanh". */
  async function tweak(text, to, header) {
    const { draft, asking } = state;
    const { rows } = draft;
    const s = flat(text);
    const r = rows.includes(state.focus) ? state.focus : rows.length === 1 ? rows[0] : null;
    const go = (before) => next(to, header, before).then(() => true);
    if (rows.some((x) => x.mates)) {
      const off = /^(?:bo|khong(?: lay| can)?|khoi) (?:day )?cap(?: di| ra| nhe)?$/.test(s);
      if (off || /^(?:them|lay|kem)(?: ca| them)? (?:day )?cap(?: vao| nua| nhe)?$/.test(s)) { for (const x of rows) if (x.mates) x.cables = !off; return go(); }
    }
    const gone = readRemove(text);
    if (gone && (!asking || /\bmon\b/.test(s))) {
      const at = gone.focus ? rows.indexOf(r) : gone.at < 0 ? rows.length - 1 : gone.at;
      if (!rows[at]) { await to.say(`Bản nháp có ${rows.length} món. Bạn muốn bỏ món số mấy?`); return true; }
      rows.splice(at, 1);
      if (rows.length) return go();
      cancel();
      await to.say('Bản nháp không còn món nào nên tôi bỏ luôn, app chưa ghi gì.');
      return true;
    }
    // "đổi dự án thành Máy B"
    const [, name] = /^(?:(?:đổi|sửa|chuyển|ghi|cho|vào|sang|doi|sua|cho) (?:lại |sang |lai )?)*d[ựu]\s?[áa]n (?:(?:là|thành|sang|la|thanh) )?([^:;,?\n]{2,60})$/iu.exec(text.normalize('NFC').trim()) || [];
    const main = mainOf(draft.plan);
    if (name && main?.type === 'request' && !ORDERING.test(flat(name)) && !readAsk(text)) { Object.assign(main, { project: project(name) || name, fresh: !project(name) }); return go(); }
    if (!r) return false;
    const change = readChange(text);
    if (change) {
      if (r.qty + change <= 0) { await to.say(`Món này đang là ${num(r.qty)}, bớt vậy là hết. Muốn bỏ hẳn thì nhắn "bỏ món này".`); return true; }
      r.qty = round(r.qty + change);
      return go(asking ? `Đã đổi thành ${num(r.qty)} ${isSet(r) ? 'bộ' : 'cái'}.` : '');
    }
    const n = readQty(text);
    if (n && !n.bare) { r.qty = n.qty; return go(asking ? `Đã đổi thành ${num(r.qty)} ${isSet(r) ? 'bộ' : 'cái'}.` : ''); }
    if (asking) return false;
    // Món đang ghi không mã mà nhắn riêng một mã thì đó là mã của món này.
    if (!r.pick && !r.code && !r.typed && typeCode(r, text, catalog(), true)) return go(said(r));
    const pick = readPick(text);
    if (pick && !pick.bare && state.asked && rows.includes(state.asked.row)) {
      const { row, options } = state.asked;
      const o = options.at(pick.at);
      if (!o) return false;
      choose(row, o);
      if (pick.qty) row.qty = pick.qty;
      return go(said(row));
    }
    const swap = r.pick && readSwap(text);
    if (swap && narrow(r, swap, catalog())?.ok) return go(said(r));
    return false;
  }

  // ---------- Ghi vào app ----------
  const cancel = () => { const { last } = state; reset(); state.last = last; };
  const linked = ({ d, v }) => ({ ...factsOf(d, v), base: factsOf(d, v), deviceId: d.id, variantId: v.id, sid: v.sid });
  function linesOf(r) {
    const count = { qty: r.qty, sets: 1 };
    const parts = r.typed ? r.typed.map((t) => (t.hit ? linked(t.hit) : { ...UNLINKED, name: t.name, brand: r.brand, code: t.code, spec: '', unit: 'Cái' }))
      : r.pick ? [r.pick, ...(r.mates || []).filter((m) => r.cables || m.role === 'Driver')].map(linked)
        : [{ ...UNLINKED, name: r.name, brand: r.brand, code: r.code, spec: r.spec, unit: unitOf(r.unit) }];
    if (parts.length < 2) return [{ ...parts[0], ...count }];
    const set = newSetId();
    return parts.map((p, i) => ({ ...p, ...count, set, lead: i === 0, bundled: false }));
  }
  async function sendExcel(id, to, caption) {
    try {
      await to.file({ ...await excelOf(id), caption });
    } catch (e) {
      if (!e.code) console.error('Zalo:', e);
      await to.say(`${caption}\n\nChưa gửi được file Excel${e.code ? `: ${e.message}` : '.'} Nhắn "gửi lại file" để thử lại, hoặc xuất từ app.`);
    }
  }
  /** Vừa ghi xong một món mà nhắn "thêm 3 cái nữa": thêm chính món đó vào phiếu vừa ghi. */
  async function addMore(text, to, header) {
    const qty = readChange(text);
    const r = state.done?.length === 1 && request(state.last);
    if (!(qty > 0) || !r || (state.at && clock() - state.at > IDLE_MS)) return false;
    const rows = [{ ...state.done[0], qty }];
    const plan = [{ type: 'add', request: state.last, label: list(requestName(state.last, r.header.title), r.header.title && `#${state.last}`, r.header.project), items: listFor(rows) }];
    state.draft = { plan, log: keep(plan), rows, dropped: 0, sentAt: 0 };
    state.focus = rows[0];
    await next(to, header);
    return true;
  }
  async function accept(to, header) {
    const { draft, picked } = state;
    const main = mainOf(draft.plan);
    if (main) main.items = listFor(draft.rows).map((x, i) => ({ ...x, want: draft.rows[i].want, why: '' }));
    keep(draft.plan, draft.log);
    const { done, requestId } = agree({ log: draft.log, header, count: draft.rows.length, lines: draft.rows.flatMap(linesOf) });
    const about = draft.rows.map((r) => `${num(r.qty)} ${r.mates ? setLabel(r.pick) : r.pick ? shortOf(r.pick) : r.name}`).join(', ');
    cancel();
    const text = done.map((d) => d.text).join('\n');
    if (!requestId) { await to.say(text); return; }
    // Nhớ phiếu vừa ghi và các mã đã chọn, để hiểu câu "thêm 3 cái nữa" ngay sau đó.
    Object.assign(state, { last: requestId, picked, done: draft.rows, at: clock() });
    state.messages.push({ role: 'user', text: 'đồng ý' }, { role: 'ai', text: `App đã ghi xong phiếu ${requestId}: ${about}. Việc này đã xong. "Thêm nữa" là thêm vào phiếu ${requestId}, món khác là phiếu mới.`, items: [], ask: [] });
    const r = request(requestId);
    await sendExcel(requestId, to, `${text}${main.type === 'request' ? '\nTrong app, phiếu đang ở trạng thái Đang soạn, chưa gửi mua hàng.' : r.sentAt ? '\nPhiếu này đã gửi mua hàng, nhớ gửi file mới cho người mua.' : ''}`);
  }

  // ---------- Câu cần hiểu ----------
  /** AI để món ở danh sách chung, hoặc chỉ sửa đầu phiếu: vẫn thành một việc đầy đủ, để nhật ký và bản nháp khớp nhau. */
  function complete(out) {
    const old = state.draft && mainOf(state.draft.plan);
    let main = mainOf(out.plan);
    if (!main && out.items.length) {
      main = old ? { ...old, items: out.items } : { type: 'request', project: '', title: '', department: '', fresh: false, items: out.items };
      out.plan.push(main);
    }
    if (main?.type === 'request' && old?.type === 'request') {
      for (const k of ['title', 'department', 'due', 'contract']) if (!main[k] && old[k]) main[k] = old[k];
      if (!main.project && old.project) Object.assign(main, { project: old.project, fresh: old.fresh });
    }
    if (main) out.items = [];
    // Dự án mới thì để app tạo cùng lúc với phiếu, tên lấy theo phiếu.
    if (main?.type === 'request' && main.project) main.project = project(main.project) || main.project;
    return out;
  }
  async function understand(out, to, header, before) {
    const main = mainOf(out.plan);
    const old = state.draft && mainOf(state.draft.plan);
    const had = state.draft?.rows || [];
    // AI chỉ sửa dự án, ngày hay mã PO: giữ nguyên các món.
    const same = main && !main.items.length && old?.type === main.type;
    const devices = catalog();
    const byId = new Map(devices.flatMap((d) => d.variants.map((v) => [v.id, { d, v }])));
    // Lệnh thêm vào phiếu: món AI chép lại từ câu trước hay tự nghĩ ra thì bỏ, trừ khi nó đang nằm trong bản nháp.
    const stays = (x) => main.type === 'request' || (x.want && !x.old) || had.some((r) => (r.pick ? r.pick.v.id === x.variantId : flat(r.name) === flat(x.name)));
    const items = (main?.items || []).filter(stays);
    const { rank } = usage(main?.project || '');
    const key = (r) => `${r.pick?.v.id ?? flat(r.name)}|${r.qty}`;
    const rows = same ? had : items.flatMap((x) => {
      // Món đang có sẵn trong bản nháp, câu này không đụng tới: giữ nguyên cả cáp đã bỏ, mã tự gõ.
      const kept = had.find((r) => !r.options && !r.needCode && (r.pick ? r.pick.v.id === x.variantId : !x.variantId && flat(r.name) === flat(x.name)));
      const [r, ...rest] = rowsOf(x, devices, byId, rank);
      if (kept && !rest.length && !r.options && !r.needCode && kept.pick?.v.id === r.pick?.v.id) return [{ ...kept, qty: x.qty || kept.qty }];
      return [r, ...rest];
    });
    if (main && !rows.length) { await to.say(before || 'Bạn cần những món nào, mỗi món bao nhiêu?'); return; }
    // Món vừa thêm hay vừa đổi là món đang nói tới ở câu sau.
    const known = new Set(had.map(key));
    state.focus = rows.findLast((r) => !known.has(key(r))) || rows.at(-1) || null;
    state.draft = { plan: out.plan, log: out.log, rows, dropped: (main?.items.length || 0) - items.length, sentAt: 0 };
    await next(to, header, before);
  }
  /** AI hết lượt, chưa có khóa hay mất mạng: câu dạng danh sách đơn giản thì app tự đọc. */
  function plain(text) {
    const read = readPlain(text);
    if (!read) return null;
    const devices = catalog();
    const items = read.items.map((x) => ({ variantId: null, name: up(x.name), want: x.want, need: `${x.unit} ${x.name}`.trim(), brand: '', code: readCode(x.name, { strict: true }), spec: '', unit: x.unit || 'cái', qty: x.qty, why: '' }));
    const known = (x) => { if (x.code || byCodeIn(x.want, devices).length) return true; const n = readNeed(x.need, devices); const f = look(n, devices); return Boolean(n.brand) || f.full.length + f.near.length > 0; };
    if (!items.some(known)) return null;
    // Đang soạn dở thì thêm vào các món đang có.
    const had = state.draft ? listFor(state.draft.rows).map((x, i) => ({ ...x, want: state.draft.rows[i].want, why: '' })) : [];
    const out = complete({ reply: '', ask: [], plan: read.project ? [{ type: 'request', project: read.project, title: '', department: '', fresh: !project(read.project), items: [...had, ...items] }] : [], items: [...had, ...items] });
    return { ...out, log: keep(out.plan) };
  }
  async function ask(text, to, header) {
    if (state.at && clock() - state.at > IDLE_MS) reset();
    state.messages.push({ role: 'user', text });
    to.typing();
    let out;
    let before = '';
    try {
      const recent = !state.draft && /\bphieu (nay|do|vua roi|vua xong|vua tao)\b|\bnua\b/.test(flat(text)) ? state.last : 0;
      out = await turn({ messages: state.messages, open: { project: '', request: recent }, adjust: complete });
    } catch (e) {
      out = e.status && plain(text);
      if (!out) {
        state.messages.pop();
        if (!e.status) throw e;
        if (state.draft) { await next(to, header, `Tôi chưa hiểu "${cut(text, 60)}". ${e.message}`); return; }
        await to.say(`${e.message}${/khóa AI/i.test(e.message) ? ' Mở app, bấm Chat AI để dán khóa.' : ''}\n\nTrong lúc đó tôi vẫn đọc được danh sách đơn giản, mỗi món một dòng, ví dụ:\n2 aptomat 2 cực 10A\n5 nút nhấn đỏ`);
        return;
      }
      before = `${e.message} Tôi tự đọc câu này, bạn xem kỹ giúp.`;
    }
    state.at = clock();
    state.messages.push({ role: 'ai', text: '', ask: [], items: [], log: out.log });
    const main = mainOf(out.plan);
    // Có món thì app tự hỏi tiếp từng câu, không chép lời dẫn của AI; người dùng có hỏi thì vẫn phải trả lời.
    if (!before && (!main || /\?/.test(text))) before = [out.reply, ...(main ? [] : out.ask)].filter(Boolean).join('\n');
    if (out.plan.length) { await understand(out, to, header, before); return; }
    if (state.draft) { await next(to, header, before); return; }
    state.messages.at(-1).text = before;
    await to.say(before || 'Bạn cần đặt món gì, mỗi món bao nhiêu?');
  }

  /** Ảnh tem hoặc ảnh món: đọc mã trên ảnh, tìm trong danh mục, luôn hỏi lại trước khi lấy. */
  async function photo(link, caption, to, header) {
    if (state.at && clock() - state.at > IDLE_MS) reset();
    to.typing();
    let out;
    try { out = await readPhoto(link, caption); } catch (e) {
      if (!e.status) console.error('Zalo:', e.message);
      await to.say(`Tôi chưa đọc được ảnh này${e.status ? `: ${e.message}` : '.'}\nBạn nhắn giúp mã hàng ghi trên tem nhé.`);
      return;
    }
    const { codes, brand } = out;
    if (!codes.length) { await to.say('Tôi không đọc được mã nào trên ảnh. Bạn chụp gần phần tem có mã hàng, hoặc nhắn mã giúp tôi.'); return; }
    const devices = catalog();
    const hits = [...new Map(codes.flatMap((code) => matchLine({ name: '', code, brand: '', spec: '' }, devices).options).map((o) => [o.v.id, o])).values()];
    const count = Number(/(\d{1,5})\s*(?:cái|bộ|con|chiếc|cai|bo|chiec)(?!\p{L})/iu.exec(caption)?.[1]) || readQty(caption)?.qty || 0;
    const name = out.name || 'Thiết bị trong ảnh';
    const r = { name, brand, code: hits.length ? '' : codes[0], spec: '', unit: '', qty: count, want: hits.length ? `Mã ${codes[0]} trên ảnh` : name, pick: null, options: null, page: 0, exact: true, needCode: false, typed: null, need: readNeed('', devices) };
    if (hits.length) offer(r, { full: hits });
    if (!state.draft) {
      const plan = [{ type: 'request', project: '', title: '', department: '', fresh: false, items: [] }];
      state.draft = { plan, log: keep(plan), rows: [], dropped: 0, sentAt: 0 };
    }
    state.messages.push({ role: 'user', text: `(gửi ảnh có mã ${codes.join(', ')}) ${caption}`.trim() }, { role: 'ai', text: '', items: [], ask: [] });
    state.at = clock();
    state.draft.rows.push(r);
    state.focus = r;
    await next(to, header, `Trên ảnh tôi đọc được: ${[brand, codes.slice(0, 3).join(', ')].filter(Boolean).join(' ')}.${hits.length ? '' : ' Mã này chưa có trong danh mục, đọc sai thì bạn nhắn lại mã đúng.'}`);
  }

  /** header: thông tin chung ghi vào phiếu mới. */
  async function handle({ text, event, date, photo: link }, to, header) {
    if (link) { await photo(link, text, to, header); return; }
    if (!text) {
      await to.say(event === 'message.unsupported.received' ? 'Zalo không chuyển nội dung tin này cho bot. Hãy nhắn bằng chữ. Nếu tin chữ nào cũng bị vậy thì tài khoản Zalo này không dùng được với bot.' : 'Tôi chỉ đọc được tin chữ và ảnh chụp tem. Bạn gõ tên hoặc mã các món cần đặt nhé.');
      return;
    }
    const s = flat(text);
    const { draft } = state;
    if (HI.test(s) || !s) { await to.say(HELP); return; }
    if (RESET.test(s)) { reset(); await to.say('Đã bỏ bản nháp và cuộc chat trước. Bạn cần đặt gì?'); return; }
    if (draft && NO.test(s)) { cancel(); await to.say('Đã bỏ bản nháp, app chưa ghi gì.'); return; }
    if (state.asking && await answer(text, to, header)) return;
    if (YES.test(s)) {
      if (!draft) { await to.say('Không có bản nháp nào đang chờ. Nếu app vừa mở lại thì bản nháp cũ đã mất, bạn nhắn lại các món nhé.'); return; }
      // Tin "đồng ý" gửi trước khi bản nháp này tới nơi thì là đồng ý với bản khác. Hai giờ này cùng lấy từ đồng hồ của Zalo.
      if (state.asking) { await next(to, header, 'Còn câu này nữa rồi mới ghi được.'); return; }
      if (date && draft.sentAt && date < draft.sentAt) { await to.say('Bản nháp ở trên vừa được sửa. Bạn xem lại rồi trả lời "đồng ý" lần nữa nhé.'); return; }
      await accept(to, header);
      return;
    }
    if (draft ? await tweak(text, to, header) : await addMore(text, to, header)) return;
    if (s.length < 60 && FILE_ASK.test(s) && !ORDERING.test(s)) {
      const id = Number(/\bphieu (?:so )?(\d{1,7})\b/.exec(s)?.[1]) || state.last;
      const r = id && request(id);
      if (!r) { await to.say(id ? `Không có phiếu #${id}.` : 'Bạn cần file của phiếu số mấy? Ví dụ nhắn "gửi file phiếu 12".'); return; }
      await sendExcel(id, to, `${up(called(requestName(id, r.header.title)))}${r.header.title ? ` (#${id})` : ''}${r.header.project ? `, dự án ${r.header.project}` : ''}`);
      return;
    }
    const quick = readAsk(text);
    if (quick) {
      const { text: reply, found } = status(quick);
      // Không khớp chữ nào mà AI được đọc dữ liệu thì để AI tìm kỹ hơn.
      if (found || !reading()) { await to.say(reply); return; }
    }
    if (date && clock() - date > OLD_MS) await to.say(`Giờ app mới mở, tôi trả lời tin bạn gửi lúc ${new Date(date).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}: "${text.slice(0, 80)}"`);
    await ask(text, to, header);
  }
  return async function onMessage(message, to, header = {}) {
    try {
      await handle(message, to, header);
    } catch (e) {
      // Lỗi gửi tin thì nơi gọi ghi lại; lỗi khác thì báo cho người dùng biết, đừng để họ chờ.
      if (e instanceof ZaloError) throw e;
      if (!e.status) console.error('Zalo:', e);
      await to.say(e.status ? e.message : 'App gặp lỗi khi làm việc này. Hãy thử lại, hoặc làm trong app.');
    }
  };
}
