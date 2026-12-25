import { fold } from './stock.js';
import { checkPick, matchLine, nameOf } from '../public/match.js';
import { factsOf } from '../public/follow.js';
import { unitOf } from '../public/units.js';
import { requestName } from '../public/status.js';
import { ZaloError } from './zalo.js';
import { readAsk } from './zalo-ask.js';

/** Dặn thêm cho AI khi người dùng nhắn qua Zalo, vì ở đó không có bảng xem lại hay nút bấm. */
export const ZALO_RULES = `- Người dùng đang nhắn qua Zalo. App tự hiện bản nháp bằng chữ kèm từng món, người dùng trả lời "đồng ý" thì app mới ghi. Đừng nhắc tới nút bấm.
- Người dùng nêu món cần mua hay cần đặt tức là muốn lập phiếu mới: điền plan một việc request, để mọi món trong items của việc đó, items ngoài plan để rỗng.
- Bản nháp chưa được đồng ý mà người dùng sửa: trả lại đúng việc đó với ĐẦY ĐỦ các món sau khi sửa, giữ nguyên id và mã của món không bị sửa. Chỉ sửa dự án, ngày cần hay mã PO thì items để rỗng, app giữ các món cũ.`;

const HELP = `Nhắn các món cần đặt, tôi soạn phiếu rồi gửi lại file Excel. Ví dụ:
• "Dự án Máy đóng gói: 2 aptomat A9F74210, 5 nút nhấn, cần ngày 30/12"
• "Thêm 3 rơ le MY2N vào phiếu 12"
• "Gửi file phiếu 12"
• "Hàng nào đã về?", "Món nào trễ?", "Phiếu nào chưa đặt?"

Có bản nháp thì nhắn chỗ cần sửa, "đồng ý" để ghi, "bỏ" để hủy.`;
const YES = /^(dong y|ok|oke|okay|okie|chot|xac nhan|dong y ghi|ok dong y)$/;
const NO = /^(bo|huy|thoi|khong dong y|huy bo|bo di|huy di|thoi bo)$/;
const HI = /^(help|huong dan|tro giup|menu|bat dau|start|xin chao|chao|chao bot|hello|hi|alo)$/;
const RESET = /^(chat moi|lam lai|lam lai tu dau|bat dau lai)$/;
/** "gửi file phiếu 12", "xuất excel phiếu 12", "gửi lại file". Câu có ý đặt mua thì không phải. */
const FILE_ASK = /^(?:cho toi |cho minh |cho )?(?:gui|xuat|lay|tai|xin|file|excel)\b(?=.*\b(?:file|excel|phieu)\b)/;
const ORDERING = /\b(them|dat|mua|can|bo sung|lap|tao|sua|doi)\b/;
/** Lâu không nhắn thì coi là việc mới, không kéo theo món của lần trước. */
const IDLE_MS = 3 * 60 * 60_000;
const OLD_MS = 10 * 60_000;
const MAX_OPTIONS = 5;
const UNLINKED = { deviceId: null, variantId: null, sid: '' };

const flat = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const dmy = (iso) => iso.split('-').reverse().join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const letter = (i) => String.fromCharCode(97 + i);
const label = ({ d, v }) => [nameOf(d, v), v.brand, v.code, v.spec].filter(Boolean).join(' · ');

/** "1a", "1a 3b", "2=5": chọn mã hoặc ghi số lượng cho món trong bản nháp. Có chữ khác thì không phải. */
export function readPicks(text) {
  const parts = fold(text).replace(/\s*=\s*/g, '=').split(/[\s;]+|,(?!\d)|,(?=\d+[a-h=])/).filter(Boolean);
  const out = parts.map((p) => {
    const [, at, pick] = /^(\d{1,3})([a-h])$/.exec(p) || [];
    if (at) return { at: Number(at) - 1, option: pick.charCodeAt(0) - 97 };
    const [, row, qty] = /^(\d{1,3})=(\d{1,6}(?:[.,]\d{1,3})?)$/.exec(p) || [];
    return row ? { at: Number(row) - 1, qty: Number(qty.replace(',', '.')) } : null;
  });
  return out.length && out.every(Boolean) ? out : null;
}

/**
 * Cuộc chat qua Zalo của người đã ghép: nhắn món, xem nháp, đồng ý, nhận file Excel. Chỉ giữ trong bộ nhớ, tắt app là hết.
 * turn({ messages, open, adjust }): một lượt AI, adjust sửa kết quả trước khi ghi nhật ký. agree({ log, lines, header }): ghi bản nháp vào app.
 * status(câu hỏi): trả lời nhanh về tình trạng hàng, xem zalo-ask.js; reading(): AI có được đọc dữ liệu không. excelOf(số phiếu): { name, data }. catalog(): danh mục. request(số): phiếu, null nếu không có.
 */
export function createZaloChat({ turn, agree, status, reading, excelOf, catalog, request, project, clock = () => Date.now() }) {
  let state;
  const reset = () => { state = { messages: [], draft: null, picked: new Set(), kept: new Set(), last: state?.last || 0, at: 0 }; };
  reset();

  /** Món AI chọn có chắc không. Không chắc thì để người dùng chọn, không tự lấy. */
  function rowOf(x, devices, byId) {
    const row = { name: x.name, brand: x.brand, code: x.code, spec: x.spec, unit: x.unit, qty: x.qty, want: x.want, pick: null, options: [], more: 0 };
    const hit = byId.get(x.variantId);
    if (hit && (state.picked.has(x.variantId) || !x.want)) return { ...row, pick: hit };
    if (!hit && state.kept.has(flat(x.name))) return row;
    const m = hit || (x.want && !x.code) ? checkPick(x, devices) : matchLine(row, devices);
    if (m.state === 'ok') return { ...row, pick: m.pick || m.options[0] };
    return { ...row, options: m.options.slice(0, MAX_OPTIONS), more: Math.max(0, m.options.length - MAX_OPTIONS) };
  }

  const rowText = (r, i) => {
    const unit = r.pick ? unitOf(r.pick.d.unit || r.unit) : unitOf(r.unit);
    const what = r.pick ? label(r.pick) : [r.name, r.brand, r.code, r.spec].filter(Boolean).join(' · ');
    const notes = [!r.pick && !r.options.length && 'chưa có trong danh mục', !r.want && 'AI đề xuất, bạn không nhắc'].filter(Boolean).join(', ');
    return [`${i + 1}. ${r.qty > 0 ? num(r.qty) : '?'}${unit ? ` ${unit}` : ''} × ${what}${notes ? ` (${notes})` : ''}`,
      ...r.options.map((o, k) => `   ${i + 1}${letter(k)}) ${label(o)}`),
      r.options.length > 0 && `   ${i + 1}${letter(r.options.length)}) Để nguyên như trên, không lấy mã${r.more ? `. Còn ${r.more} loại nữa, nhắn rõ thông số để lọc` : ''}`].filter(Boolean).join('\n');
  };
  /** Việc còn phải làm trước khi đồng ý được. */
  function blockers({ rows }) {
    const pick = rows.flatMap((r, i) => (r.options.length ? [i + 1] : []));
    const qty = rows.flatMap((r, i) => (r.qty > 0 ? [] : [i + 1]));
    return [pick.length > 0 && `Món ${pick.join(', ')} có nhiều loại, hãy chọn, ví dụ nhắn "${pick[0]}a".`, qty.length > 0 && `Món ${qty.join(', ')} chưa có số lượng, ví dụ nhắn "${qty[0]}=5".`].filter(Boolean);
  }
  function draftText(draft, header) {
    const { plan, rows } = draft;
    const main = plan.find((p) => p.type === 'request' || p.type === 'add');
    const others = plan.flatMap((p) => (p.type === 'project' && !p.exists ? [`Tạo dự án "${p.project}"`] : p.type === 'device' ? [`${p.exists ? 'Danh mục đã có' : 'Thêm vào danh mục'}: ${[p.name, p.brand, p.code, p.spec].filter(Boolean).join(' · ')}`] : []));
    const head = !main ? [] : main.type === 'add' ? [`Thêm vào phiếu ${main.label}`] : [
      `Dự án: ${main.project ? `${main.project}${main.fresh ? ' (dự án mới)' : ''}` : 'chưa ghi'}`, main.title && `Tên phiếu: ${main.title}`, main.due && `Cần ngày: ${dmy(main.due)}`, main.contract && `Mã PO: ${main.contract}`,
      main.department && `Bộ phận: ${main.department}`, header.requester && `Người đề nghị: ${header.requester}`].filter(Boolean);
    const todo = blockers(draft);
    return ['BẢN NHÁP, chưa ghi vào app', ...others, ...head, rows.length > 0 && `\n${rows.map(rowText).join('\n')}`, draft.dropped > 0 && `(Bỏ ra ${draft.dropped} món bạn không nhắc ở câu vừa rồi)`,
      `\n${todo.length ? `${todo.join('\n')}\n` : ''}${todo.length ? 'Xong thì trả lời' : 'Trả lời'} "đồng ý"${main ? ' để nhận file Excel' : ''}, "bỏ" để hủy, hoặc nhắn chỗ cần sửa.`].filter(Boolean).join('\n');
  }
  /** Danh sách AI thấy ở lượt sau phải đúng với các món người dùng vừa chọn. */
  const listFor = (rows) => rows.map((r) => (r.pick ? { variantId: r.pick.v.id, name: nameOf(r.pick.d, r.pick.v), brand: r.pick.v.brand, code: r.pick.v.code, spec: r.pick.v.spec, unit: r.unit, qty: r.qty } : { variantId: null, name: r.name, brand: r.brand, code: r.code, spec: r.spec, unit: r.unit, qty: r.qty }));
  async function showDraft(draft, header, say, before = '') {
    const message = state.messages.findLast((m) => m.role === 'ai');
    if (message) message.items = listFor(draft.rows);
    draft.sentAt = await say(`${before ? `${before}\n\n` : ''}${draftText(draft, header)}`);
  }

  const lineOf = (r) => (r.pick
    ? { ...factsOf(r.pick.d, r.pick.v), base: factsOf(r.pick.d, r.pick.v), deviceId: r.pick.d.id, variantId: r.pick.v.id, sid: r.pick.v.sid, qty: r.qty, sets: 1 }
    : { ...UNLINKED, name: r.name, brand: r.brand, code: r.code, spec: r.spec, unit: unitOf(r.unit), qty: r.qty, sets: 1 });

  async function sendExcel(id, to, caption) {
    try {
      await to.file({ ...await excelOf(id), caption });
    } catch (e) {
      if (!e.code) console.error('Zalo:', e);
      await to.say(`${caption}\n\nChưa gửi được file Excel${e.code ? `: ${e.message}` : '.'} Nhắn "gửi lại file" để thử lại, hoặc xuất từ app.`);
    }
  }

  async function accept(to, header) {
    const { draft } = state;
    const todo = blockers(draft);
    if (todo.length) { draft.sentAt = await to.say(`Chưa ghi được.\n${todo.join('\n')}`); return; }
    const main = draft.plan.find((p) => p.type === 'request' || p.type === 'add');
    const { done, requestId } = agree({ log: draft.log, header, lines: draft.rows.map(lineOf) });
    const last = requestId || state.last;
    reset();
    state.last = last;
    const text = done.map((d) => d.text).join('\n');
    if (!requestId) { await to.say(text); return; }
    const r = request(requestId);
    await sendExcel(requestId, to, `${text}${main.type === 'request' ? '\nTrong app, phiếu đang ở trạng thái Đang soạn, chưa gửi mua hàng.' : r.sentAt ? '\nPhiếu này đã gửi mua hàng, nhớ gửi file mới cho người mua.' : ''}`);
  }

  /** AI để món ở danh sách chung, hoặc chỉ sửa đầu phiếu: vẫn thành một việc đầy đủ, để nhật ký và bản nháp khớp nhau. */
  function complete(out) {
    const old = state.draft?.plan.find((p) => p.type === 'request' || p.type === 'add');
    const items = state.draft ? listFor(state.draft.rows).map((x, i) => ({ ...x, want: state.draft.rows[i].want, why: '' })) : [];
    let main = out.plan.find((p) => p.type === 'request' || p.type === 'add');
    if (!main && out.items.length) {
      main = old ? { ...old, items: out.items } : { type: 'request', project: '', title: '', department: '', fresh: false, items: out.items };
      out.plan.push(main);
    }
    if (main?.type === 'request' && old?.type === 'request') {
      for (const k of ['title', 'department', 'due', 'contract']) if (!main[k] && old[k]) main[k] = old[k];
      if (!main.project && old.project) Object.assign(main, { project: old.project, fresh: old.fresh });
    }
    if (main && !main.items.length && old?.type === main.type) main.items = items;
    if (main) out.items = [];
    // Dự án mới thì để app tạo cùng lúc với phiếu, tên lấy theo phiếu.
    if (main?.type === 'request' && main.project) main.project = project(main.project) || main.project;
    return out;
  }

  async function ask(text, to, header) {
    if (state.at && clock() - state.at > IDLE_MS) reset();
    state.messages.push({ role: 'user', text });
    to.typing();
    let out;
    try {
      const recent = /\bphieu (nay|do|vua roi|vua xong|vua tao)\b/.test(flat(text)) ? state.last : 0;
      out = await turn({ messages: state.messages, open: { project: '', request: recent }, adjust: complete });
    } catch (e) {
      state.messages.pop();
      if (!e.status) throw e;
      await to.say(`${e.message}${/khóa AI/i.test(e.message) ? ' Mở app, bấm Chat AI để dán khóa.' : ''}`);
      return;
    }
    state.at = clock();
    const before = [out.reply, ...out.ask].filter(Boolean).join('\n');
    state.messages.push({ role: 'ai', text: out.reply, ask: out.ask, items: [], log: out.log });
    if (!out.plan.length) { await to.say(before); return; }
    const devices = catalog();
    const byId = new Map(devices.flatMap((d) => d.variants.map((v) => [v.id, { d, v }])));
    const main = out.plan.find((p) => p.items);
    const had = state.draft?.rows || [];
    // Lệnh thêm vào phiếu: món AI chép lại từ câu trước hay tự nghĩ ra thì bỏ, trừ khi nó đang nằm trong bản nháp.
    const stays = (x) => main.type === 'request' || (x.want && !x.old) || had.some((r) => (r.pick ? r.pick.v.id === x.variantId : flat(r.name) === flat(x.name)));
    const items = (main?.items || []).filter(stays);
    const draft = { plan: out.plan, log: out.log, rows: items.map((x) => rowOf(x, devices, byId)), dropped: (main?.items.length || 0) - items.length, sentAt: 0 };
    if (main && !draft.rows.length) { await to.say(before || 'Bạn cần những món nào, mỗi món bao nhiêu?'); return; }
    state.draft = draft;
    await showDraft(draft, header, to.say, before);
  }

  async function choose(picks, to, header) {
    const { draft } = state;
    for (const { at, option, qty } of picks) {
      const r = draft.rows[at];
      if (!r || (option !== undefined && option > r.options.length)) { await to.say(`Bản nháp không có ${r ? `lựa chọn ${at + 1}${letter(option)}` : `món ${at + 1}`}.`); return; }
      if (qty !== undefined) r.qty = qty;
      else if (!r.options.length) continue;
      else {
        r.pick = r.options[option] || null;
        if (r.pick) state.picked.add(r.pick.v.id); else state.kept.add(flat(r.name));
        Object.assign(r, { options: [], more: 0 });
      }
    }
    await showDraft(draft, header, to.say);
  }

  /** header: thông tin chung ghi vào phiếu mới. */
  async function handle({ text, event, date }, to, header) {
    if (!text) {
      await to.say(event === 'message.unsupported.received' ? 'Zalo không chuyển nội dung tin này cho bot. Hãy nhắn bằng chữ. Nếu tin chữ nào cũng bị vậy thì tài khoản Zalo này không dùng được với bot.' : 'Tôi chỉ đọc được tin chữ. Bạn gõ tên hoặc mã các món cần đặt nhé.');
      return;
    }
    const said = flat(text);
    const { draft } = state;
    if (HI.test(said) || !said) { await to.say(HELP); return; }
    if (RESET.test(said)) { reset(); await to.say('Đã bỏ bản nháp và cuộc chat trước. Bạn cần đặt gì?'); return; }
    if (YES.test(said)) {
      if (!draft) { await to.say('Không có bản nháp nào đang chờ. Nếu app vừa mở lại thì bản nháp cũ đã mất, bạn nhắn lại các món nhé.'); return; }
      // Tin "đồng ý" gửi trước khi bản nháp này tới nơi thì là đồng ý với bản khác. Hai giờ này cùng lấy từ đồng hồ của Zalo.
      if (date && draft.sentAt && date < draft.sentAt) { await to.say('Bản nháp ở trên vừa được sửa. Bạn xem lại rồi trả lời "đồng ý" lần nữa nhé.'); return; }
      await accept(to, header);
      return;
    }
    if (draft && NO.test(said)) { reset(); await to.say('Đã bỏ bản nháp, app chưa ghi gì.'); return; }
    const picks = draft && readPicks(text);
    if (picks) { await choose(picks, to, header); return; }
    if (said.length < 60 && FILE_ASK.test(said) && !ORDERING.test(said)) {
      const id = Number(/\bphieu (?:so )?(\d{1,7})\b/.exec(said)?.[1]) || state.last;
      const r = id && request(id);
      if (!r) { await to.say(id ? `Không có phiếu #${id}.` : 'Bạn cần file của phiếu số mấy? Ví dụ nhắn "gửi file phiếu 12".'); return; }
      await sendExcel(id, to, `Phiếu ${requestName(id, r.header.title)}${r.header.title ? ` (#${id})` : ''}${r.header.project ? `, dự án ${r.header.project}` : ''}`);
      return;
    }
    const question = readAsk(text);
    if (question) {
      const { text: answer, found } = status(question);
      // Không khớp chữ nào mà AI được đọc dữ liệu thì để AI tìm kỹ hơn.
      if (found || !reading()) { await to.say(answer); return; }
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
