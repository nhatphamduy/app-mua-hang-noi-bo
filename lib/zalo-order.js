import { fold } from './stock.js';

/**
 * Đọc câu đặt hàng ngay trên máy, không cần AI: các món, số lượng, dự án, ngày cần, mã PO, số phiếu.
 * Chỉ tách câu thành từng phần, không chọn mã. Câu không có dạng đặt hàng thì trả về null.
 */
const NUMBER = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
const UNIT = '(?:cái|chiếc|con|bộ|cuộn|hộp|set|sợi|thanh|cặp|cây|mét|cai|chiec|bo|cuon|hop|soi|met|pcs|c)';
const VERB = '(?:mua|đặt|cần|lấy|thêm|muốn|xin|order|dat|can|lay|them|muon)';
const WHO = '(?:anh|chị|em|tôi|mình|tớ|bạn|bot|sếp|toi|minh|chi|ban)';
const LEAD = new RegExp(`^(?:(?:ê|này|alo|hi|hello|ok|à|ừ|chào|rồi|xong)[,.! ]+|${WHO} (?:ơi|oi|à|a)[,.! ]+|(?:cho|giúp|hộ|giup|ho) ${WHO}\\s+|(?:${WHO}|[eac])\\s+(?:đang |muốn |cũng )?(?=${VERB}\\s)|(?:báo|nhờ|phiền|gửi|bao|nho|phien)\\s+(?=${VERB}\\s|${WHO}\\s|giúp|hộ|giup|ho\\s)|(?:${VERB}|nữa|giúp|hộ|gấp|hàng|phiếu|sau|gồm|có|nua|giup|gap)[: ]+)+`, 'iu');
const TAIL = new RegExp(`(?:[,. ]+(?:nhé|nha|nhá|nhe|ạ|đi|với|luôn|giúp|hộ|dùm|giùm|gấp|giup|gap|nữa|nua|cảm ơn.*|cam on.*|thanks?.*|${WHO})(?: ${WHO})?)+[.!]*$`, 'iu');
const VERBS = new RegExp(`(?<!\\p{L})${VERB}(?!\\p{L})`, 'iu');

const clean = (s) => String(s).normalize('NFC').replace(/[ \t]+/g, ' ').trim();
const number = (s) => NUMBER[fold(s)] || Number(String(s).replace(',', '.')) || 0;
const COUNT = '(\\d+(?:[.,]\\d+)?|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|mot|bon|nam|sau|bay|tam|chin|muoi)';
const FIRST = new RegExp(`^${COUNT}\\s*(?:x\\s+|(${UNIT})(?!\\p{L})\\s*)?(.{2,})$`, 'iu');
const LAST = new RegExp(`^(.{2,}?)\\s*(?:[:x×*]\\s*|số lượng\\s*|so luong\\s*|sl\\s*[:=]?\\s*|=\\s*|\\s)(\\d+)\\s*(${UNIT})?$`, 'iu');

/** Tên dự án trong câu và phần còn lại: "2, dự án máy A" là { project: "máy A", rest: "2" }. */
export function readProject(text) {
  const s = clean(text);
  const m = /(^|[\s,;(])(?:(?:đổi|sửa|chuyển|ghi|doi|sua)\s+(?:lại\s+|sang\s+)?)?(?:vào\s+|cho\s+|của\s+|thuộc\s+|sang\s+|vao\s+|cua\s+)?(?:cái\s+)?d(?:ự|u|ư)\s?(?:á|a)n\s+(?:(?:mới|moi)\s+(?=[^\s,.;]))?(?:(?:là|tên|thành|sang|la|ten)\s+)?([^,;:\n?]{1,60}?)\s*(?=[,;:\n)]|$|\s(?:cần|mua|đặt|lấy|gồm|trước|giao|ngày|can|mua|dat|lay|truoc|ngay)\s)/iu.exec(s);
  if (!m || /^(?:nào|nao|gì|gi|này|nay|đó|do|mới|cũ)(?!\p{L})/iu.test(m[2])) return { project: '', rest: s };
  const project = m[2].replace(TAIL, '').trim();
  const rest = `${s.slice(0, m.index)} , ${s.slice(m.index + m[0].length)}`.replace(/^[\s,;:]+|[\s,;:]+$/g, '').replace(/\s+,\s*[,:;]?\s*/g, ', ');
  return { project, rest };
}
/** Ngày cần: chỉ nhận khi có chữ "ngày", "trước", "cần", "giao", "hạn" đứng trước. today: YYYY-MM-DD, để biết năm nào. */
function readDue(s, today) {
  const m = /[,;]?\s*(?:(?:cần|giao|lấy|có|về|hạn|can|co|ve|han)\s+)?(?:(?:hàng|gấp|hang|gap)\s+)?(?:(?:trước|vào|trong|ngày|hạn|truoc|vao|ngay|han)\s+)+(\d{1,2})\s?[/.-]\s?(\d{1,2})(?:\s?[/.-]\s?(\d{4}|\d{2}))?/iu.exec(s);
  if (!m) return { due: '', rest: s };
  const [day, month] = [Number(m[1]), Number(m[2])];
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
  const iso = () => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (!m[3] && iso() < today) year += 1;
  if (new Date(`${iso()}T00:00:00Z`).toJSON()?.slice(0, 10) !== iso()) return { due: '', rest: s };
  return { due: iso(), rest: s.replace(m[0], ' ') };
}

function readContract(s) {
  let contract = '';
  const rest = s.replace(/[,;]?\s*(?:mã\s+|số\s+|ma\s+)?(?:PO|hợp đồng|hop dong)\s*(?:số|so|[:#])?\s*([A-Z0-9][\w./-]{1,40})/iu, (all, x) => { contract = x; return ' '; });
  return { contract, rest };
}
/** Tin chỉ nói ngày cần hay mã PO: { due, contract }, null nếu còn nói gì khác. */
export function readExtra(text, today) {
  const { due, rest } = readDue(` ${clean(text)}`, today);
  const po = readContract(rest);
  const left = po.rest.replace(TAIL, '').replace(/(?<!\p{L})(?:cần|hàng|giao|lấy|có|và|gấp|ngày|trước|can|hang)(?!\p{L})|[\s,.;:]/giu, '');
  return (due || po.contract) && !left ? { due, contract: po.contract } : null;
}

/** "đỏ và vàng" sau "nút nhấn đỏ": món thứ hai chỉ khác màu. */
const COLOR = /(?:màu\s+)?(?<!\p{L})(?:đỏ|vàng|xanh(?: lá| dương| lam)?|đen|trắng|cam|xám|tím)(?!\p{L})/iu;
/** "động cơ và driver" là một bộ, không phải hai món. */
const isPair = (s) => { const t = fold(s); return /\b(?:dong co|motor|dco)\b/.test(t) && /\b(?:driver|drive|draiver)\b/.test(t); };
function readItem(part, ordering) {
  const want = part.replace(/^[-•*]\s*|^\d{1,2}[.)]\s+/g, '').trim();
  const s = want.replace(LEAD, '').replace(TAIL, '').trim();
  const [, n, unit, name] = FIRST.exec(s) || [];
  // "2 cực 10A" không phải hai cái "cực 10A".
  if (n && !/^(?:cực|cuc|pha|p|w|kw|v|a|mm|m)(?![\p{L}\p{N}])/iu.test(name)) return { want, name: name.replace(TAIL, '').trim(), qty: number(n), unit: unit || '' };
  const [, before, m, after] = LAST.exec(s) || [];
  if (before && !/(?:dài|phi|size|cỡ|m|-)$/iu.test(before)) return { want, name: before.trim(), qty: number(m), unit: after || '' };
  return s.length > 1 && ordering ? { want, name: s, qty: 0, unit: '' } : null;
}

/** { items: [{ want, name, qty, unit }], project, due, contract, request }. request = -1 là "phiếu này", phiếu vừa nói tới. */
export function readOrder(text, today) {
  let s = clean(text);
  s = s.replace(/[, ]+(?:có\s+)?(?:được|đc|dc|duoc)\s+(?:không|ko|k|khong|hông)(?:\s+(?:ạ|em|anh|bạn))?\s*\?*$/iu, '');
  if (/\?\s*$/.test(s) || s.length > 1500) return null;
  let ordering = VERBS.test(s);
  let request = 0;
  s = s.replace(/[,;]?\s*(?:thêm\s+|them\s+)?(?:vào|cho|vô|vao|vo)\s+(?:cái\s+)?(?:phiếu|phieu)\s+(?:số\s+|so\s+)?#?(\d{1,7}|này|đó|vừa rồi|kia|nay|do|vua roi)(?!\p{L})/iu, (all, n) => { request = Number(n) || -1; return ' '; });
  // "mỗi loại 2 cái": số lượng chung cho mọi món.
  let each = null;
  s = s.replace(new RegExp(`(?:mỗi|moi)\\s+(?:loại|thứ|món|cái|con|loai|thu|mon|cai)\\s+${COUNT}\\s*(${UNIT})?(?!\\p{L})`, 'iu'), (all, n, unit) => { each = { qty: number(n), unit: unit || '' }; ordering = true; return ' '; });
  const at = readProject(s);
  const { due, rest } = readDue(at.rest, today);
  const po = readContract(rest);
  s = po.rest.replace(/^[\s,;:.]+|[\s,;.]+$/g, '');
  const next = `(?=${COUNT.replace('(', '(?:')}\\s)`;
  // "động cơ + driver + cáp" là một bộ, đừng tách ở dấu cộng. Cáp của bộ thì app tự lo.
  s = s.split(/([\n;,](?!\d))/).map((x) => (isPair(x) ? x.replace(/\s*\+\s*/g, ' và ').replace(/\s+(?:và|kèm|với|có)\s+(?:cả\s+|đủ\s+)?(?:dây\s+)?cáp(?!\p{L}).*$/iu, '') : x)).join('');
  const parts = s.split(new RegExp(`\\n+|[;+]|,(?!\\d)|\\s(?:và|với|thêm|va|voi|them)\\s+${next}`, 'iu'));
  const items = [];
  for (const part of parts.map((x) => x.trim()).filter((x) => `${x.replace(TAIL, '')} `.replace(LEAD, '').trim().length > 1)) {
    // "2 rơ le kèm đế", "rơ le và đế rơ le": hai món, trừ khi đó là động cơ với driver.
    const [head, ...more] = isPair(part) ? [part] : part.split(/\s(?:kèm theo|kèm|và|với|kem theo|kem|va|voi)\s/iu);
    const with_ = /\s(?:kèm|kem)/iu.test(part);
    const first = readItem(head, ordering);
    if (!first) return null;
    // "3 cuộn dây đỏ và 2 cuộn đen": món sau chỉ nói màu.
    const last = items.at(-1);
    if (last && COLOR.exec(first.name)?.[0].length === first.name.length && COLOR.test(last.name)) Object.assign(first, { want: last.name.replace(COLOR, first.name), name: last.name.replace(COLOR, first.name) });
    items.push(first);
    for (const x of more) {
      const y = readItem(x, true);
      if (!y) return null;
      // "đế" sau "rơ le" là đế rơ le.
      const hue = COLOR.exec(y.name)?.[0].length === y.name.length && COLOR.test(first.name);
      const name = /^(?:cả\s+)?(?:đế|de)$/iu.test(y.name) ? `đế ${first.name}` : hue ? first.name.replace(COLOR, y.name) : y.name;
      items.push({ ...y, name, want: name === y.name ? y.want : name, qty: y.qty || (with_ ? first.qty : 0) });
    }
  }
  if (each) for (const x of items) if (!x.qty) Object.assign(x, each);
  return items.length ? { items, project: at.project, due, contract: po.contract, request } : null;
}
