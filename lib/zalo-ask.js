import { fold } from './stock.js';
import { SOON_DAYS, requestName, statusOf, total } from '../public/status.js';

/**
 * Câu hỏi nhanh về tình trạng hàng qua Zalo: đã về, chưa về, trễ, chưa đặt. App tự trả lời từ dữ liệu trên máy,
 * không hỏi AI, nên không tốn lượt AI và không gửi dữ liệu này sang Google.
 */
const RECENT_DAYS = 14;
const MAX_ROWS = 15;
const DAY = 864e5;

const flat = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const dmy = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const shift = (day, n) => new Date(new Date(day).getTime() + n * DAY).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((new Date(b) - new Date(a)) / DAY);

// Chữ chỉ để hỏi. Chữ còn lại trong câu là tên món, hãng, mã hay dự án cần lọc.
const NOISE = new Set('ua ma day nay o hang mon phieu nao nhung gi cac co chua da ve con dang bi dat mua tre het roi khong ko the la vay nhi nhe cho toi minh xem biet thiet bi so can thieu phai du moi han hen den sap qua cai hom nay tuan bao gio khi thi di duoc hoi kiem tra du an cua trong'.split(' '));
const COMMAND = /\b(them|tao|lap|doi|sua|bo sung|ghi|danh dau|huy|xoa|gui|xuat)\b/;

/** Câu này hỏi gì: { late, came, waiting, todo, words, request }. null nếu không phải câu hỏi nhanh. */
export function readAsk(text) {
  const said = flat(text);
  if (said.length > 80 || COMMAND.test(said)) return null;
  const request = Number(/\bphieu (?:so )?(\d{1,7})\b/.exec(said)?.[1]) || 0;
  const rest = said.replace(/\bphieu (?:so )?\d{1,7}\b/, 'phieu');
  // "đặt 2 aptomat ..." là đặt hàng, không phải hỏi.
  if (/\b(?:dat|mua|can) \d/.test(rest)) return null;
  const late = /\b(tre|qua han|sap (?:den|toi) han|tre hen)\b/.test(rest);
  const both = /\bve chua\b/.test(rest);
  const lack = /\bcon thieu (?:gi|mon nao|nhung gi)\b/.test(rest);
  const waiting = both || lack || /\b(chua ve|dang cho|cho ve)\b/.test(rest);
  const came = both || (!waiting && /\b(da ve|moi ve|hang ve|ve roi|ve du|ve het)\b/.test(rest));
  const todo = /\b(chua (?:dat|mua)|con phai mua|can mua gi|con thieu gi)\b/.test(rest);
  if (!late && !waiting && !came && !todo) return null;
  return { late, came, waiting, todo, request, byRequest: /\bphieu nao\b/.test(rest), words: rest.replace(/ a$/, '').split(' ').filter((w) => !NOISE.has(w)) };
}

const list = (rows, title) => (rows.length ? `${title} (${rows.length}):\n${rows.slice(0, MAX_ROWS).map((x) => `• ${x}`).join('\n')}${rows.length > MAX_ROWS ? `\nCòn ${rows.length - MAX_ROWS} mục nữa, xem trong app.` : ''}` : '');
const thing = (l) => [l.name, l.brand, l.code].filter(Boolean).join(' · ');
const dayOf = (l) => [l.due, l.promised].filter(Boolean).sort()[0] || '';

/** toBuy: các món còn phải mua; requests: mọi phiếu; today: YYYY-MM-DD. */
export function createAsk({ toBuy, requests, today }) {
  const lateRows = (lines, day) => {
    const dated = lines.map((l) => ({ l, on: dayOf(l) })).filter((x) => x.on).sort((a, b) => a.on.localeCompare(b.on));
    const show = ({ l, on }, note) => `${thing(l)}: thiếu ${num(l.left)}${l.unit ? ` ${l.unit}` : ''}, hẹn ${dmy(on)} (${note}), phiếu #${l.requestId}${l.status === 'todo' ? ', chưa đặt' : ''}`;
    return [dated.filter((x) => x.on < day).map((x) => show(x, `trễ ${daysFrom(x.on, day)} ngày`)),
      dated.filter((x) => x.on >= day && x.on <= shift(day, SOON_DAYS)).map((x) => show(x, x.on === day ? 'hôm nay' : `còn ${daysFrom(day, x.on)} ngày`))];
  };
  return {
    /** Trả lời câu hỏi, { text, found }. found = false: không món nào khớp chữ người dùng nêu. */
    answer(ask) {
      const day = today();
      const fits = (l, r) => {
        if (ask.request && (l.requestId || r.id) !== ask.request) return false;
        if (!ask.words.length) return true;
        const text = flat([l.name, l.brand, l.code, l.spec, l.supplier, l.project ?? r.header.project, r?.header.title].filter(Boolean).join(' '));
        const own = new Set(text.split(' '));
        return ask.words.every((w) => (w.length < 3 ? own.has(w) : text.includes(w)));
      };
      const all = requests();
      const byId = new Map(all.map((r) => [r.id, r]));
      const open = toBuy().filter((l) => fits(l, byId.get(l.requestId)));
      const out = [];
      if (ask.late) { const [late, soon] = lateRows(open, day); out.push(list(late, 'Đang trễ hẹn'), list(soon, `Đến hẹn trong ${SOON_DAYS} ngày`)); }
      if (ask.came) {
        const from = shift(day, -RECENT_DAYS);
        const came = all.flatMap((r) => r.lines.filter((l) => l.name && ['part', 'done'].includes(statusOf(l)) && (!l.actualDate || l.actualDate >= from || ask.words.length || ask.request) && fits(l, r)).map((l) => ({ l, r })))
          .sort((a, b) => (b.l.actualDate || '').localeCompare(a.l.actualDate || ''));
        out.push(list(came.map(({ l, r }) => `${thing(l)}: về ${num(l.issued)}/${num(total(l))}${l.actualDate ? ` ngày ${dmy(l.actualDate)}` : ''}, phiếu #${r.id}`), ask.words.length || ask.request ? 'Đã về' : `Đã về trong ${RECENT_DAYS} ngày qua`));
      }
      if (ask.waiting) out.push(list(open.filter((l) => l.status === 'ordered' || l.status === 'part').map((l) => `${thing(l)}: chờ ${num(l.left)}${l.unit ? ` ${l.unit}` : ''}${dayOf(l) ? `, hẹn ${dmy(dayOf(l))}` : ''}, phiếu #${l.requestId}`), 'Đang chờ về'));
      // Đang hỏi một món cụ thể "về chưa" mà món đó còn chưa đặt thì cũng phải nói.
      if (ask.todo || (ask.waiting && (ask.words.length || ask.request))) {
        const todo = open.filter((l) => l.status === 'todo');
        out.push(ask.byRequest
          ? list([...Map.groupBy(todo, (l) => l.requestId)].map(([id, rows]) => `Phiếu ${requestName(id, byId.get(id)?.header.title)}${byId.get(id)?.header.title ? ` (#${id})` : ''}${rows[0].project ? `, ${rows[0].project}` : ''}: ${rows.length} món`), 'Phiếu còn món chưa đặt')
          : list(todo.map((l) => `${thing(l)}: ${num(l.left)}${l.unit ? ` ${l.unit}` : ''}, phiếu #${l.requestId}`), 'Chưa đặt'));
        const drafts = ask.words.length || ask.request ? 0 : all.filter((r) => !r.sentAt && r.lines.length).length;
        if (drafts) out.push(`Có ${drafts} phiếu đang soạn, chưa gửi mua hàng nên không tính ở trên.`);
      }
      const text = out.filter(Boolean).join('\n\n');
      const about = [ask.words.length && `"${ask.words.join(' ')}"`, ask.request && `phiếu #${ask.request}`].filter(Boolean).join(' ở ');
      if (text) return { text, found: true };
      return { found: !about, text: about ? `Không thấy món nào khớp ${about} cho câu hỏi này.` : ask.late ? 'Không món nào trễ hay sắp đến hẹn.' : ask.came ? `Không có món nào về trong ${RECENT_DAYS} ngày qua.` : ask.waiting ? 'Không có món nào đang chờ về.' : 'Không còn món nào chưa đặt.' };
    },
    /** Tin nhắc buổi sáng: món trễ và sắp đến hẹn. Không có thì để trống, không nhắn. */
    morning() {
      const [late, soon] = lateRows(toBuy(), today());
      const text = [list(late, 'Đang trễ hẹn'), list(soon, `Đến hẹn trong ${SOON_DAYS} ngày`)].filter(Boolean).join('\n\n');
      return text && `Nhắc hàng hôm nay\n\n${text}`;
    },
  };
}
