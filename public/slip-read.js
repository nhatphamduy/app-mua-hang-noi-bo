// Từ các chữ đã đọc được trên ảnh phiếu giao, kèm chỗ đứng của từng chữ, dựng lại bảng hàng: tên, mã, đơn vị, số lượng.
// Chỗ nào không chắc thì đánh dấu, không đoán hộ. Không đụng tới trang nên kiểm thử được bằng Node.
import { fold } from './util.js';
import { unitKey } from './units.js';

const mid = (w) => (w.y0 + w.y1) / 2;
const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const joined = (list) => list.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
/** Chữ của một ô: đọc từng dòng từ trên xuống. Mã bị ngắt giữa chừng ở dấu gạch thì nối liền. */
function cellText(list, size) {
  const lines = [];
  for (const w of [...list].sort((a, b) => mid(a) - mid(b))) { const last = lines.at(-1); if (last && mid(w) - last.y < size * 0.6) last.words.push(w); else lines.push({ y: mid(w), words: [w] }); }
  return lines.map((l) => joined(l.words.sort((a, b) => a.x0 - b.x0))).reduce((all, t) => (!all ? t : /[-/(]$/.test(all) ? all + t : `${all} ${t}`), '');
}

// Tên cột trên phiếu, đã bỏ dấu. Thứ tự là thứ tự ưu tiên khi một ô khớp nhiều loại.
const HEADS = [
  ['date', /\bngay\b|\bky giao\b|period|deliver\b|\bdate\b/],
  ['money', /thanh tien|don gia|\bgia (ban|mua|tien)\b|^gia$|amount|price|\bvat\b(?! tu)|thue|tien\b/],
  ['got', /thuc (xuat|giao|nhan|te|nhap)|\bthuc\b/],
  ['asked', /\byeu\b|chung tu|theo ct|dat hang/],
  ['unit', /don vi(?! nhan)|\b[dpb] ?v ?t\b|\bunit\b(?! price)|\buom\b/],
  ['qty', /so luong|\bsl\b|qty|quantity|\bs luong|luong\b/],
  ['code', /\bma\b|\bmai (so|hang)\b|\bcode\b|part no|model|ky hieu/],
  ['name', /\bten\b|dien giai|mo ta|d[ei]scription|product name|hang hoa|san pham|quy cach|vat tu|noi dung/],
  ['note', /ghi chu|note|remark|xuat xu|bao hanh|\bhang\b|brand|maker/],
  ['index', /^(stt|tt|no|so tt|s t t|st t|st|s)\b/],
];
const headOf = (text) => { const t = fold(text).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return t ? HEADS.find(([, re]) => re.test(t))?.[0] || '' : ''; };
const UNITS = new Set(['ea', 'pce', 'roll', 'pack', 'box', 'cai', 'chiec', 'bo', 'met', 'm', 'cuon', 'hop', 'tui', 'cay', 'thanh', 'doi', 'kg', 'pcs', 'pc', 'set', 'goi', 'tam', 'con', 'binh', 'lo', 'bich', 'vi', 'soi', 'ong', 'can', 'lit']);
/** Đơn vị hay bị đọc thiếu dấu. Chỉ sửa khi chắc: "Cải", "Cá", "Cai" đều là Cái. */
const UNIT_FIX = { cai: 'Cái', ca: 'Cái', cal: 'Cái', ci: 'Cái', chiec: 'Cái', bo: 'Bộ', met: 'Mét', m: 'Mét', cuon: 'Cuộn', hop: 'Hộp', tui: 'Túi', cay: 'Cây', thanh: 'Thanh', doi: 'Đôi', goi: 'Gói', tam: 'Tấm', kg: 'Kg', pcs: 'pcs', pos: 'pcs', pc: 'pcs', set: 'Set' };
const unitWord = (s) => fold(s).replace(/[^a-z]/g, '');
const isUnit = (s) => UNITS.has(unitWord(s));
/** "1.000" và "1,000" là một nghìn, "12,5" là số lẻ. Không phải số thì null. */
export function countOf(text) {
  const t = String(text).trim().replace(/^[^\d]+|[^\d]+$/g, '');
  if (!/^\d+([.,]\d+)*$/.test(t)) return null;
  const n = /^\d{1,3}([.,]\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, '')) : Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Gộp các đoạn đường kẻ gần như cùng một chỗ. key: tọa độ của đường; from, to: hai đầu. */
function merged(lines, key, from, to, near) {
  const out = [];
  for (const l of [...lines].sort((a, b) => a[key] - b[key])) {
    const last = out.at(-1);
    const size = l[to] - l[from];
    if (last && l[key] - last.at < near) { last.at = (last.at * last.size + l[key] * size) / (last.size + size); last.size += size; last.from = Math.min(last.from, l[from]); last.to = Math.max(last.to, l[to]); } else out.push({ at: l[key], size, from: l[from], to: l[to] });
  }
  return out;
}

/** Ô ghi mã, tên, xuất xứ chồng nhau: dòng đầu tiên giống một mã là mã, dòng ngay dưới là tên. */
function unpile(words, size) {
  const lines = [];
  for (const x of [...words].sort((a, b) => mid(a) - mid(b))) { const last = lines.at(-1); if (last && mid(x) - last.y < size * 0.6) last.words.push(x); else lines.push({ y: mid(x), words: [x] }); }
  const text = lines.map((l) => { const list = l.words.sort((a, b) => a.x0 - b.x0); const own = list.length > 1 && /^\d{1,3}$/.test(list[0].text) ? list.slice(1) : list; return { text: joined(own), conf: Math.min(...own.map((x) => x.conf)), box: { x0: Math.min(...own.map((x) => x.x0)), x1: Math.max(...own.map((x) => x.x1)), y0: Math.min(...own.map((x) => x.y0)), y1: Math.max(...own.map((x) => x.y1)) } }; });
  const at = text.findIndex((t) => /^\S{4,}$/.test(t.text) && /\d/.test(t.text) && /[A-Z-]/i.test(t.text));
  const none = { text: '', conf: 0 };
  return at < 0 ? { code: none, name: { text: text.map((t) => t.text).join(' '), conf: 0 } } : { code: text[at], name: text[at + 1] || none };
}

/** Chữ hay có trong tên hàng mà không phải mã: chuẩn kết nối, độ dài, điện áp. */
const NOT_CODE = /^(cat ?-?\d\w*|rs-?\d{3}([/-]?(rs)?-?\d{3})*|usb.*|hdmi.*|vga|db\d+.*|type-?\w|ip\d\d|m\d+|[\d.,/x-]+ ?(m|mm|cm|v|vac|vdc|w|kw|a|ma|hz|ghz|mhz|kg|g|pin|p|l|nm|hp|ac|dc)?|\d+(w|v).*)$/i;
/** Mã nằm trong tên hàng: trong ngoặc ở cuối, hoặc từ có cả chữ và số. Không thấy thì trống. */
export function codeIn(name) {
  const t = String(name).replace(/\s+/g, ' ').trim();
  for (const [, inner] of [...t.matchAll(/\(([^()]*)(?:\)|$)/g)].reverse()) {
    const tight = /^[\d ]+$/.test(inner) ? inner.replace(/ /g, '') : inner.trim();
    if (/^[A-Z0-9][A-Z0-9 ./_-]{3,29}$/i.test(tight) && /\d{2}/.test(tight) && !/\d(w|v|a|m|mm|pin)\b/i.test(tight)) return tight;
  }
  // Cụm cuối sau dấu phẩy toàn chữ hoa đầu và có số, như "Alpha AB3X Mini", là tên mẫu máy.
  const model = /, *((?:[A-Z][A-Za-z0-9-]* ?){2,4})$/.exec(t)?.[1].trim() || '';
  if (/[A-Z]\w*\d/.test(model)) return model;
  const words = t.replace(/[()]/g, ' ').split(/[\s,;]+/).filter(Boolean);
  const found = words.map((w, i) => {
    if (/^\d{3,}$/.test(w) && /^[A-Z]{1,4}$/.test(words[i - 1] || '')) return `${words[i - 1]} ${w}`;
    return /\d/.test(w) && /[A-Z]/i.test(w) && w.length >= 4 && !NOT_CODE.test(w) ? w : '';
  }).filter(Boolean);
  return found.sort((a, b) => b.length - a.length)[0] || '';
}

/** Tìm hàng tiêu đề: cụm tối đa 3 dòng chữ liền nhau có nhiều loại cột nhất. */
function findHead(lines) {
  let best = { score: 0 };
  lines.forEach((_, i) => {
    for (let n = 1; n <= 4 && i + n <= lines.length; n += 1) {
      const part = lines.slice(i, i + n);
      if (n > 1 && part.at(-1).y - part[0].y > part[0].size * 5) break;
      const text = fold(part.map((l) => joined(l.words)).join(' '));
      const kinds = new Set(HEADS.filter(([k, re]) => k !== 'index' && k !== 'date' && re.test(text)).map(([k]) => k));
      const score = (kinds.has('qty') || kinds.has('got') ? 3 : 0) + (kinds.has('unit') ? 2 : 0) + (kinds.has('name') ? 2 : 0) + (kinds.has('code') ? 1 : 0) + (kinds.has('money') ? 1 : 0) - n * 0.3 - (/\d{2}/.test(text) ? 1.5 : 0) - (part.reduce((s, l) => s + l.words.length, 0) > 24 ? 3 : 0);
      if (score > best.score) best = { score, from: i, to: i + n - 1 };
    }
  });
  return best.score >= 3 ? best : null;
}

/**
 * Bảng hàng trên trang. page: { w, h, rows, cols } từ takeLines; words: [{ text, conf, x0, y0, x1, y1 }].
 * Trả về null nếu không thấy bảng, không thì { columns: [{ kind, x0, x1 }], rows: [{ y0, y1, cells: { name, code, unit, qty } }], size, top, bottom, missed }. missed: số hàng có vẻ bị sót.
 */
export function findTable({ w, rows: flat, cols: tall }, words) {
  const good = words.filter((x) => x.text.trim() && x.y1 - x.y0 > 6 && !/^[\s|_—–\-.,'`‘’:;~]+$/.test(x.text));
  if (good.length < 6) return null;
  const size = middle(good.map((x) => x.y1 - x.y0));
  const lines = [];
  for (const x of [...good].sort((a, b) => mid(a) - mid(b))) {
    const last = lines.at(-1);
    if (last && mid(x) - last.y < size * 0.55) { last.words.push(x); last.y = middle(last.words.map(mid)); } else lines.push({ y: mid(x), size, words: [x] });
  }
  for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
  const head = findHead(lines);
  if (!head) return null;
  // Tiêu đề nhiều dòng mà bảng có kẻ: kéo xuống tới đường kẻ dưới tiêu đề.
  const wide = Math.max(...lines[head.from].words.map((x) => x.x1)) - Math.min(...lines[head.from].words.map((x) => x.x0));
  const across = merged(flat, 'y', 'x0', 'x1', size * 0.5).filter((l) => l.size > wide * 0.6);
  // Có đường kẻ suốt bảng ngay dưới dòng đầu của tiêu đề thì các dòng dưới đó đã là hàng.
  while (head.to > head.from && across.some((l) => l.at > lines[head.from].y + size * 0.4 && l.at < lines[head.to].y - size * 0.3)) head.to -= 1;
  const under = across.find((l) => l.at > lines[head.to].y);
  if (under && under.at < lines[head.to].y + size * 3) while (lines[head.to + 1] && lines[head.to + 1].y < under.at - size * 0.3) head.to += 1;
  let [top, headEnd] = [lines[head.from].y - size, under && under.at < lines[head.to].y + size * 3 ? under.at : lines[head.to].y + size * 0.6];
  // Hết bảng: dòng cộng, dòng chữ ký, hoặc khoảng trắng lớn.
  const after = lines.slice(head.to + 1);
  let stop = after.findIndex((l, i) => {
    const t = fold(joined(l.words)).replace(/[^a-z0-9 ]/g, ' ').trim();
    return /^(tong|total)\b|^cong( tien| hang| \d|$)/.test(t) || /tong cong|cong tien|tien hang|nguoi (giao|nhan|lap|mua|ban)|thu kho|ky ten|bang chu|(giao|nhan) hang$/.test(t) || (i > 0 && l.y - after[i - 1].y > size * 7);
  });
  if (stop < 0) stop = after.length;
  const body = after.slice(0, stop);
  if (!body.length) return null;
  let bottom = body.at(-1).y + size;

  // ---- Cột: theo đường kẻ dọc nếu có, không thì theo các khe trắng chạy suốt bảng.
  const span = bottom - top;
  const inTable = body.flatMap((l) => l.words);
  const headWords = lines.slice(head.from, head.to + 1).flatMap((l) => l.words);
  let phrases = headWords.map((x) => [x]);
  let cuts = merged(tall.filter((l) => l.y1 > top && l.y0 < bottom), 'x', 'y0', 'y1', 22).filter((l) => l.size > span * 0.4).map((l) => l.at);
  const ruled = cuts.length >= 4;
  if (!ruled) {
    const cover = new Uint16Array(w + 1);
    // Một chữ rác lạc vào khe không được làm mất khe, nên khe là chỗ gần như không dòng nào chạm tới.
    for (const l of body) { const seen = new Uint8Array(w + 1); for (const x of l.words) if (x.conf > 25) for (let i = Math.max(0, x.x0 - 3); i <= Math.min(w, x.x1 + 3); i += 1) seen[i] = 1; for (let i = 0; i <= w; i += 1) cover[i] += seen[i]; }
    const most = Math.floor(body.length * 0.08);
    cuts = [];
    const [left, right] = [Math.floor(Math.min(...inTable.map((x) => x.x0))), Math.ceil(Math.max(...inTable.map((x) => x.x1)))];
    for (let i = left, start = -1; i <= right; i += 1) { if (cover[i] <= most) { if (start < 0) start = i; } else { if (start >= 0 && i - start >= size * 0.45) cuts.push((start + i) / 2); start = -1; } }
    // Tên cột ngoài cùng hay dài hơn số bên dưới.
    const ends = headWords.filter((x) => x.conf > 25);
    cuts = [Math.min(left, ...ends.map((x) => x.x0)) - size, ...cuts, Math.max(right, ...ends.map((x) => x.x1)) + size];
    // Không có đường kẻ thì tên cột có thể dài hơn chữ trong cột: các từ đứng sát nhau đi cùng một cột.
    phrases = lines.slice(head.from, head.to + 1).flatMap((l) => l.words.reduce((all, x) => { const last = all.at(-1); if (last && x.x0 - last.at(-1).x1 < size * 0.95) last.push(x); else all.push([x]); return all; }, []));
  } else {
    if (Math.min(...inTable.map((x) => x.x0)) < cuts[0] - size) cuts.unshift(0);
    if (Math.max(...inTable.map((x) => x.x1)) > cuts.at(-1) + size) cuts.push(w);
  }
  const parts = lines.slice(head.from, head.to + 1).flatMap((l) => l.words.reduce((all, x) => { const last = all.at(-1); if (last && x.x0 - last.at(-1).x1 < size * 0.95) last.push(x); else all.push([x]); return all; }, []));
  // Đường kẻ dọc mờ nên hai cột dính làm một: hai tên cột khác loại đứng cạnh nhau thì tách ở giữa.
  if (ruled) {
    const named = parts.flatMap((p) => { const marks = []; for (const x of p) { const last = marks.at(-1); if (last && !/^[|\[\]]/.test(x.text) && !/[|\[\]]$/.test(last.at(-1).text)) last.push(x); else marks.push([x]); } return marks; }).map((p) => ({ kind: headOf(joined(p)), x0: p[0].x0, x1: p.at(-1).x1 })).filter((p) => p.kind).sort((a, b) => a.x0 - b.x0);
    for (const [i, a] of named.entries()) for (const b of named.slice(i + 1)) {
      const [lo, hi] = [a.x1, b.x0];
      if (a.kind === b.kind || hi < lo || !['unit', 'qty', 'money', 'note'].includes(a.kind) || cuts.some((x) => x > a.x0 + size && x < b.x1 - size) || named.some((c) => c !== a && c !== b && c.x0 > a.x0 && c.x1 < b.x1)) continue;
      cuts.push((lo + hi) / 2);
      cuts.sort((x, y) => x - y);
    }
  }
  const within = (x, a, b) => (x.x0 + x.x1) / 2 >= a && (x.x0 + x.x1) / 2 < b;
  const headsIn = (a, b) => phrases.filter((p) => within({ x0: p[0].x0, x1: p.at(-1).x1 }, a, b)).flat();
  // Khe không có tên cột, chỉ lác đác vài dòng có chữ, là do chữ của cột bên trái thưa ra.
  if (!ruled) cuts = cuts.filter((at, i) => i === 0 || i === cuts.length - 1 || headsIn(at, cuts[i + 1]).length || inTable.filter((x) => within(x, at, cuts[i + 1])).length > body.length * 0.5);
  let columns = cuts.slice(1).map((b, i) => ({ x0: cuts[i], x1: b })).map((c) => {
    const heads = headsIn(c.x0, c.x1);
    const list = inTable.filter((x) => within(x, c.x0, c.x1));
    const text = list.map((x) => x.text);
    const share = (f) => (text.length ? text.filter(f).length / text.length : 0);
    return { ...c, head: cellText(heads, size), kind: headOf(cellText(heads, size)), n: list.length, units: share(isUnit), codes: share((t) => /\d/.test(t) && !/^[\d/.-]+$/.test(t) && /^[A-Z0-9][A-Z0-9().,/+_-]{3,}$/i.test(t) && !/^[\d.,]+$/.test(t)), counts: share((t) => countOf(t) !== null && countOf(t) < 100000 && !/\.\d{3}/.test(t)) };
  });
  // Cột trống trơn kẹp giữa đơn vị tính và đơn giá là cột số lượng mà lần đọc cả trang bỏ sót: để đọc lại từng ô.
  if (!columns.some((c) => ['qty', 'got', 'asked'].includes(c.kind))) { const c = columns.find((x, i) => !x.n && !x.kind && columns[i - 1]?.kind === 'unit' && columns[i + 1]?.kind === 'money'); if (c) c.kind = 'qty'; }
  columns = columns.filter((c) => c.n || c.kind);
  // Tiêu đề đọc không ra thì nhìn nội dung cột.
  const has = (k) => columns.some((c) => c.kind === k);
  if (!has('unit')) { const c = columns.filter((x) => !x.kind || x.kind === 'note').sort((a, b) => b.units - a.units)[0]; if (c?.units > 0.4) c.kind = 'unit'; }
  if (!has('qty') && !has('got')) { const at = columns.findIndex((c) => c.kind === 'unit'); const c = columns.slice(at + 1).find((x) => !x.kind && x.counts > 0.5); if (at >= 0 && c) c.kind = 'qty'; }
  if (!has('code')) { const c = columns.filter((x) => !x.kind).sort((a, b) => b.codes - a.codes)[0]; if (c?.codes > 0.5) c.kind = 'code'; }
  if (!has('name')) { const c = columns.filter((x) => !x.kind).sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))[0]; if (c) c.kind = 'name'; }
  // Có cả "Yêu cầu" và "Thực xuất" thì lấy số thực xuất.
  const count = columns.filter((c) => c.kind === 'got').at(-1) || columns.filter((c) => c.kind === 'qty').at(-1) || columns.find((c) => c.kind === 'asked');
  columns = columns.map((c) => ({ ...c, kind: c === count ? 'qty' : ['got', 'asked', 'qty'].includes(c.kind) ? 'other' : c.kind }));
  const col = (kind) => columns.find((c) => c.kind === kind);
  if (!col('name') && !col('code')) return null;
  // Phiếu kiểu Delivery Note: một cột ghi mã, tên, xuất xứ chồng nhau, cột số lượng nằm chung với số đơn hàng.
  const inside = (c) => parts.filter((p) => within({ x0: p[0].x0, x1: p.at(-1).x1 }, c.x0, c.x1));
  const pile = columns.find((c) => ['code', 'name'].includes(c.kind) && inside(c).some((p) => /\bcode\b|\bma\b/.test(fold(joined(p))) && !/name|ten/.test(fold(joined(p)))) && inside(c).some((p) => /product name|description|\bten\b/.test(fold(joined(p))) && !/code|\bma\b/.test(fold(joined(p)))));
  // Vài tên cột chồng trong một cột thì tên cột số lượng là quan trọng nhất.
  if (!col('qty')) { const c = columns.find((x) => inside(x).length > 2 && inside(x).some((p) => headOf(joined(p)) === 'qty')); if (c) c.kind = 'qty'; }
  if (col('qty')) {
    const [c, list] = [col('qty'), inside(col('qty'))];
    const mine = list.filter((p) => headOf(joined(p)) === 'qty');
    const beside = mine.length === 1 ? list.filter((p) => p !== mine[0] && (p[0].x0 > mine[0].at(-1).x1 || p.at(-1).x1 < mine[0][0].x0)) : [];
    if (mine.length === 1 && (beside.length || list.some((p) => p !== mine[0] && !headOf(joined(p)) && p.length > 1))) {
      c.x0 = Math.max(c.x0, mine[0][0].x0 - size * 0.8);
      c.x1 = Math.min(c.x1, mine[0].at(-1).x1 + size * 2, ...beside.map((p) => p[0].x0 - size * 0.3).filter((x) => x > mine[0].at(-1).x1));
    }
  }

  // ---- Hàng: theo đường kẻ ngang nếu kẻ đủ, không thì mỗi đơn vị, số lượng hay số thứ tự là một hàng.
  const [left, right] = [columns[0].x0, columns.at(-1).x1];
  const rules = merged(flat.filter((l) => l.y > headEnd - size && l.y < bottom + size * 2), 'y', 'x0', 'x1', size * 0.5).filter((l) => l.size > (right - left) * 0.45).map((l) => l.at);
  const anchors = (pile && col('unit')?.units > 0.5 ? ['unit'] : ['unit', 'qty', 'index']).map((k) => col(k)).filter(Boolean).map((c) => {
    const ys = [];
    for (const x of inTable.filter((v) => within(v, c.x0, c.x1) && v.conf > 10 && (c.kind !== 'qty' || countOf(v.text) !== null)).sort((a, b) => mid(a) - mid(b))) if (!ys.length || mid(x) - ys.at(-1) > size * 0.8) ys.push(mid(x));
    return ys;
  }).sort((a, b) => b.length - a.length)[0] || body.map((l) => l.y);
  let edges;
  if (rules.length - 1 >= anchors.length * 0.9) edges = rules;
  else {
    // Đường kẻ dưới tiêu đề là chỗ bắt đầu hàng đầu tiên.
    edges = [rules.filter((r) => r > headEnd - size && r < anchors[0] - size * 0.3).at(-1) ?? headEnd, ...anchors.slice(1).map((y, i) => {
      const [a, b] = [anchors[i], y];
      const rule = rules.find((r) => r > a + size * 0.3 && r < b - size * 0.3);
      return rule ?? (a + b) / 2;
    }), bottom + size];
  }
  const rows = edges.slice(1).map((y1, i) => ({ y0: edges[i], y1 })).filter((r) => r.y1 - r.y0 > size * 0.7).map((r) => {
    const inside = inTable.filter((x) => mid(x) >= r.y0 && mid(x) < r.y1);
    const cells = {};
    for (const kind of ['name', 'code', 'unit', 'qty']) { const c = col(kind); const list = c ? inside.filter((x) => within(x, c.x0, c.x1)) : []; cells[kind] = { text: cellText(list, size), conf: list.length ? Math.min(...list.map((x) => x.conf)) : 0 }; }
    if (pile) Object.assign(cells, unpile(inTable.filter((x) => mid(x) >= r.y0 && mid(x) < r.y1 && within(x, pile.x0, pile.x1)), size));
    return { ...r, cells };
  }).filter((r) => r.cells.name.text || r.cells.code.text);
  // Số thứ tự lớn nhất in trên phiếu, tính cả phần dưới bảng: lớn hơn số hàng dựng được nghĩa là app sót hàng.
  const c = col('index') || columns[0];
  const marks = new Set(after.flatMap((l) => l.words).filter((x) => c.x1 - c.x0 < w * 0.15 && within(x, c.x0, c.x1) && /^\d{1,3}[.)]?$/.test(x.text)).map((x) => parseInt(x.text, 10)));
  const last = Math.max(0, ...[...marks].filter((n) => marks.has(n - 1) || marks.has(n - 2)));
  return { columns, rows, size, top, bottom, pile: Boolean(pile), missed: Math.max(0, last - rows.length) };
}

// ---------------------------------------------------------------- Đối chiếu với các món app đã biết

/** Chữ và số máy hay đọc lẫn nhau quy về một. */
const SAME = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', '!': '1', S: '5', $: '5', B: '8', Z: '2', G: '6', '⁄': '/' };
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/Đ/g, 'D').replace(/[^A-Z0-9|!$]/g, '');
const blur = (s) => [...plain(s)].map((c) => SAME[c] || c).join('');
function distance(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    if (Math.min(...next) > most) return most + 1;
    row = next;
  }
  return row[b.length];
}
/**
 * Món đã biết mang mã giống chữ đọc được. known: [{ code, name, ... }].
 * how: 'same' là đúng từng chữ; 'near' là chỉ khác ở các chữ hay đọc lẫn hoặc lệch rất ít, phải để người dùng nhìn lại.
 * list có nhiều món khi chưa phân được là món nào.
 */
export function findKnown({ name, code }, known) {
  const coded = known.filter((k) => plain(k.code).length >= 3);
  const [exact, loose] = [plain(code), blur(code)];
  if (exact.length >= 3) {
    const same = coded.filter((k) => plain(k.code) === exact);
    if (same.length) return { how: 'same', list: same };
    const alike = coded.filter((k) => blur(k.code) === loose);
    if (alike.length) return { how: 'near', list: alike };
  }
  // Phiếu ghi mã chung ô với tên: tìm mã nằm trong cả câu.
  const [all, allLoose] = [plain(`${name} ${code}`), blur(`${name} ${code}`)];
  const inside = (list, f, text) => { const hit = list.filter((k) => f(k.code).length >= 5 && text.includes(f(k.code))); const long = Math.max(0, ...hit.map((k) => k.code.length)); return hit.filter((k) => k.code.length === long); };
  const written = inside(coded, plain, all);
  if (written.length) return { how: 'same', list: written };
  const alike = inside(coded, blur, allLoose);
  if (alike.length) return { how: 'near', list: alike };
  // Lệch một hai chữ, và phải gần hơn hẳn mọi mã khác.
  const tries = [loose, ...String(name).split(/\s+/).map(blur), ...String(name).split(/\s+/).map((x, i, a) => blur(x + (a[i + 1] || '')))].filter((t) => t.length >= 5 && /\d/.test(t));
  const scored = coded.map((k) => { const b = blur(k.code); const most = b.length >= 9 ? 2 : b.length >= 5 ? 1 : 0; return { k, d: most ? Math.min(...tries.map((t) => { const d = distance(t, b, most); return d > most ? 99 : d; }), 99) : 99 }; }).filter((x) => x.d < 99).sort((a, b) => a.d - b.d);
  if (scored.length) return { how: 'near', list: scored.filter((x) => x.d === scored[0].d).map((x) => x.k) };
  return { how: '', list: [] };
}

/** Mã lạ phải dài và rõ tới mức nào thì hai lần đọc giống nhau mới coi là chắc. */
const NEW_CODE = { long: 4, conf: 90 };
/** Hai lần đọc ra cùng một số thì tin; không thì lấy số đọc riêng ô và để người dùng xem lại. */
function agreed(list, alone = 0) {
  const nums = list.map(countOf).filter((n) => n !== null && n > 0);
  const twice = nums.find((n, i) => nums.indexOf(n) !== i);
  // Lần nào cũng ra số mà có lần khác đi thì vẫn phải xem lại.
  return { n: twice ?? nums[1] ?? nums[0] ?? alone, sure: twice !== undefined && nums.every((n) => n === twice) };
}
/**
 * Chữ tiếng Việt đọc hai lần: seen là lần đọc cả trang (đúng mã và chữ Latin hơn), again là lần đọc riêng ô đó bằng bộ chữ tiếng Việt (đủ dấu hơn).
 * Trả về { text, sure }. Từ nào hai lần chỉ khác dấu thì lấy dấu của lần sau; còn khác nhau chỗ nào thì sure là false.
 * Từ có chữ số là mã hay quy cách, đã được so ở ô mã nên không tính.
 */
export function bothRead(seen, again) {
  const parts = (t) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().split(' ').filter((x) => /[\p{L}\d]/u.test(x));
  // "Õ" đứng một mình không phải từ tiếng Việt: là "Ổ" bị đọc nhầm dấu, như "Ổ cắm".
  const [a, b] = [parts(seen), parts(again).map((x) => (x === 'Õ' ? 'Ổ' : x))];
  const [key, bare] = [(x) => x.toLowerCase().replace(/[^\p{L}\d]/gu, ''), (x) => fold(x).replace(/[^a-z0-9]/g, '')];
  // Khớp dài nhất giữa hai lần đọc, theo chữ bỏ dấu.
  const long = Array.from({ length: a.length + 1 }, () => new Uint8Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) long[i][j] = bare(a[i]) === bare(b[j]) ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
  const out = [];
  let sure = a.length > 0 && b.length > 0;
  let j = 0;
  for (let i = 0; i < a.length; i += 1) {
    while (j < b.length && bare(a[i]) !== bare(b[j]) && long[i][j] === long[i][j + 1]) j += 1;
    if (j < b.length && bare(a[i]) === bare(b[j])) {
      if (key(a[i]) === key(b[j])) out.push(a[i]);
      else { const marks = /^\P{L}*/u.exec(a[i])[0] + b[j].replace(/^\P{L}+|[^\p{L}\d]+$/gu, '') + /[^\p{L}\d]*$/u.exec(a[i])[0]; out.push(marks); sure = false; }
      j += 1;
    } else { out.push(a[i]); if (!/\d/.test(a[i])) sure = false; }
  }
  return { text: out.join(' '), sure };
}
/**
 * Một dòng nháp từ một hàng của bảng. again: chữ đọc lại riêng từng ô, { code, qty: [], digits }; hai lần đọc khớp nhau mới coi là chắc.
 * viet: ô tên đọc lại bằng bộ chữ tiếng Việt, vì lần đọc cả trang hay rơi dấu.
 * exact: chữ lấy thẳng từ file PDF chứ không phải đọc từ ảnh, nên không thể nhầm chữ này sang chữ kia.
 * why: những chỗ thủ kho phải nhìn lại: 'code', 'name', 'qty', 'unit'. shaky: tên ghi theo phiếu chưa chắc đúng dấu, cần xem lại nếu không lấy tên trong danh mục.
 */
export function toLine(row, known, { code: reread = null, qty: rereads = [], digits = 0, one = false, viet = null, exact = false } = {}) {
  const { name, code, unit, qty } = row.cells;
  const why = new Set();
  const [first, second] = [findKnown({ name: name.text, code: code.text }, known), reread ? findKnown({ name: '', code: reread }, known) : null];
  const rank = { same: 2, near: 1, '': 0 };
  const hit = second && rank[second.how] > rank[first.how] ? second : first;
  const item = hit.list.length === 1 && !(exact && hit.how === 'near') ? hit.list[0] : null;
  // Lần đọc kia lại khớp đúng một món khác thì không tin lần nào.
  const clash = second && first.how === 'same' && second.how === 'same' && !second.list.some((k) => first.list.includes(k));
  // Mã lạ, không giống mã nào đã biết: cột mã đọc hai lần ra đúng một chữ và máy chấm điểm cao thì tin. Đây là món mới chứ không phải đọc sai.
  const twice = !hit.list.length && plain(code.text).length >= NEW_CODE.long && code.conf >= NEW_CODE.conf && plain(code.text) === plain(reread);
  if (exact ? hit.list.length > 0 && !item : (hit.how !== 'same' || !item || clash) && !twice) why.add('code');
  const title = viet === null ? { text: name.text, sure: exact || name.conf >= 80 } : bothRead(name.text, viet);
  if (!item && !title.sure) why.add('name');
  const { n, sure } = agreed([qty.text, ...(exact ? [qty.text] : rereads)], one ? 1 : 0);
  // Trên giấy có nhiều chữ số hơn số đọc được, ví dụ 113 đọc thành 13.
  if (!sure || digits > String(n).length) why.add('qty');
  const word = UNIT_FIX[unitWord(unit.text)] || (exact || isUnit(unit.text) ? unit.text : '');
  if (!word || (item?.unit && unitKey(word) !== unitKey(item.unit))) why.add('unit');
  // Trang và ô đọc khác nhau mà tên hàng cũng ghi mã ấy thì theo bản khớp với tên.
  const told = plain(code.text).length >= 5 && (plain(name.text).includes(plain(code.text)) || (code.box && code.conf >= 80));
  const typed = told ? code.text : (reread && plain(reread).length >= plain(code.text).length ? reread.replace(/([-/])\s+/g, '$1').trim() : code.text) || codeIn(name.text);
  return { name: title.text, shaky: !title.sure, code: typed, unit: word || item?.unit || '', qty: n, item, near: item ? [] : hit.list.slice(0, 3), how: hit.how, why: [...why] };
}

/** Khung của dòng chữ trên trang chứa text: dòng có nhiều từ của text nhất. null nếu không thấy. */
export function lineWith(words, text) {
  const bare = (t) => fold(t).replace(/[^a-z0-9]/g, '');
  const want = new Set(String(text).split(/\s+/).map(bare).filter(Boolean));
  const mine = words.filter((x) => bare(x.text) && [...want].some((t) => t === bare(x.text) || (t.length > 4 && bare(x.text).endsWith(t))));
  let best = [];
  for (const x of mine) { const line = mine.filter((y) => Math.abs(mid(x) - mid(y)) < (x.y1 - x.y0) * 0.6); if (line.length > best.length) best = line; }
  if (!best.length || best.length < want.size * 0.6) return null;
  return { x0: Math.min(...best.map((x) => x.x0)), x1: Math.max(...best.map((x) => x.x1)), y0: Math.min(...best.map((x) => x.y0)), y1: Math.max(...best.map((x) => x.y1)) };
}

/** Nhãn của bên nhận hàng. Tên công ty đứng sau các nhãn này không phải nhà cung cấp. */
const TO_US = /^((ten )?cong ty(?= ?$)|ten cong ty|don vi (nhan|mua)|khach hang|company name|bill ?to|ship ?to|ben (mua|nhan)|name|dept|attention|(ten |ho va ten )?nguoi (mua|nhan)|dia (chi|diem) (nguoi |giao )?(nhan|hang)?|giao (den|cho|toi)|customer)\b/;
const FROM = /^(supplier( name)?|nha cung cap|ncc|ben (ban|giao)|don vi (ban|giao|cung cap)|seller|vendor)\b/;
const COMPANY = /\b(cong ty|ty (tnhh|cp|co phan)|cty|doanh nghiep|cua hang|company|corp|jsc|ltd|co\.? ?,? ?ltd)\b/;
const NUMBER = /^[A-Z0-9][A-Z0-9/._-]{2,}$/i;
/** Tên công ty bỏ dấu và chữ chỉ loại, để so hai chỗ viết cùng một công ty. Chữ hay đọc lẫn quy về một. */
const firm = (s) => blur(fold(s).replace(/\b(cong ty|cty|t.?nhh|co phan|cp|company|limited|ltd|co|jsc|viet nam|vietnam)\b/g, ' '));

/** Tên đã dùng khớp với tên máy đọc được, cho phép lệch vài chữ. Không có tên nào gần hẳn thì trả về ''. */
export function sameFirm(name, list) {
  const key = firm(name);
  if (key.length < 4) return '';
  const most = Math.max(1, Math.floor(key.length * 0.25));
  const near = list.map((x) => ({ x, d: distance(key, firm(x), most) })).filter((x) => x.d <= most).sort((a, b) => a.d - b.d);
  return near.length && near[0].d < (near[1]?.d ?? 99) ? near[0].x : '';
}

/**
 * Phần đầu phiếu: số phiếu, nhà cung cấp, số PO của mình ghi trên phiếu. Đọc được thì điền sẵn cho thủ kho sửa, không chắc thì để trống.
 * Phiếu xuất kho, Purchase Order hay Delivery Note của nhà cung cấp đều là giấy đi kèm hàng về.
 */
export function headOfSlip(words, table, us = '') {
  // Số phiếu dài thì máy hay chấm điểm thấp dù đọc đúng, nên vẫn giữ.
  const above = words.filter((w) => (w.conf > 25 || (w.text.length > 7 && /\d{3}/.test(w.text) && NUMBER.test(w.text))) && /[\p{L}\d]/u.test(w.text) && (!table || w.y1 < table.top + table.size));
  if (!above.length) return { slip: '', supplier: '', po: '' };
  const size = middle(above.map((w) => w.y1 - w.y0));
  const lines = [];
  // Phần đầu không có đường kẻ để nắn nên dòng có thể còn hơi chếch: nối từng chữ với chữ gần nhất bên trái.
  for (const x of [...above].sort((a, b) => a.x0 - b.x0)) {
    const near = lines.map((l) => { const z = l.words.at(-1); return { l, off: Math.abs(mid(x) - mid(z)) + Math.max(0, x.x0 - z.x1) * 0.02 }; }).sort((a, b) => a.off - b.off)[0];
    if (near && near.off < size * 0.6) near.l.words.push(x); else lines.push({ words: [x] });
  }
  for (const l of lines) l.y = middle(l.words.map(mid));
  lines.sort((a, b) => a.y - b.y);
  // Một dòng có thể gồm phần bên trái và phần bên phải của phiếu: khoảng trống lớn thì tách.
  const rows = lines.map((l) => {
    const out = [];
    for (const x of l.words.sort((a, b) => a.x0 - b.x0)) { const last = out.at(-1); if (last && x.x0 - last.x1 < Math.max(size, x.y1 - x.y0) * 1.4) { last.text += ` ${x.text}`; last.x1 = x.x1; last.conf.push(x.conf); } else out.push({ text: x.text, x0: x.x0, x1: x.x1, conf: [x.conf] }); }
    return out;
  });
  const label = (t) => slim(t.split(/[:：]/)[0]);
  const slim = (t) => fold(t).replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9.,]+/g, ' ').trim();
  /** Chữ đứng sau nhãn: cùng cụm, không có thì cụm kế bên phải. */
  const after = (row, i, label) => {
    const list = row[i].text.split(' ');
    for (let n = 1; n <= list.length; n += 1) if (label.test(slim(list.slice(0, n).join(' '))) && !label.test(slim(list.slice(0, n + 1).join(' ')).slice(0, -1).replace(/ \S*$/, '\u0000'))) break;
    const colon = row[i].text.search(/[:：]/);
    const own = colon >= 0 ? row[i].text.slice(colon + 1).trim() : slim(row[i].text).replace(label, '').trim() && list.slice(slim(row[i].text).match(label)[0].split(' ').length).join(' ').trim();
    return own || row[i + 1]?.text || '';
  };
  const all = rows.flatMap((row) => row.map((x, i) => ({ row, i, text: x.text, plain: slim(x.text), head: /[:：]/.test(x.text) ? label(x.text) : slim(x.text) })));
  const pick = (label) => { for (const x of all) if (label.test(x.plain)) { const v = after(x.row, x.i, label); if (v) return v; } return ''; };
  const code = (label) => { for (const x of all) if (label.test(x.plain)) { const v = after(x.row, x.i, label).split(' ')[0].replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/gi, ''); if (NUMBER.test(v) && /\d/.test(v)) return v; } return ''; };

  // Tên công ty mình nằm trong số PO: I với 1 hay lẫn, viết lại cho đúng.
  const mine = us.split(/\s+/).at(-1) || '';
  const right = (t) => (mine.length > 2 ? t.split(/([/._ -])/).map((x) => (blur(x) === blur(mine) ? mine : x)).join('') : t);
  const own = code(/^(customer )?(purchase order|po|p\.o\.?) (no|number)\b|^so (po|don dat hang)\b|^po\b/);
  const po = pick(/^(customer )?po (reference|ref|no|number)\b/) || own;
  const slip = code(/^(so|s6|sb)( (phieu|chung tu|ct|px|pxk|hoa don))?\b(?! ?(don hang|dien thoai|nha|tai khoan|duong|tien|luong|kien))/) || code(/^(invoice|delivery( note)?|shipping|phieu( xuat| giao)?|document) (number|no|so)\b/) || own;

  // Đơn đặt hàng (PO) là giấy của bên mua, nên tên công ty in trên tiêu đề là của mình.
  const title = lines.findIndex((l) => /^\W*(purchase order|don dat hang)\W*$/.test(fold(joined(l.words))));
  const letterhead = title < 0 ? [] : rows.slice(0, title).flat().filter((x) => COMPANY.test(slim(x.text))).map((x) => firm(x.text));
  const ours = new Set([...letterhead, ...all.filter((x) => TO_US.test(x.head)).map((x) => firm(after(x.row, x.i, TO_US)))].filter((x) => x.length > 2));
  const me = firm(us);
  const isOurs = (t) => { const k = firm(t); if (!k || (me && [k, ...(me.length < 9 ? t.split(/\s+/).map(blur).filter((x) => x.length === me.length) : [])].some((x) => distance(x, me, 1) <= 1))) return true; return [...ours].some((o) => o === k || (k.length > 3 && (o.startsWith(k) || k.startsWith(o)))); };
  // Con dấu hay đè lên chữ "CÔNG" đầu tên.
  const tidy = (t) => t.replace(/\s+/g, ' ').replace(/^.{0,14}?C[OÔ0]NG TY (?=T.?NHH|CP|CỔ PHẦN)/u, 'CÔNG TY ').replace(/^\P{Lu}{0,8}(?:\p{L}{1,5} )?TY (?=TNHH|CP|CỔ PHẦN)/u, 'CÔNG TY ').replace(/^[^\p{L}\d]+|[^\p{L}\d).]+$/gu, '').trim();
  const named = all.filter((x) => COMPANY.test(x.plain) && !TO_US.test(x.head) && !FROM.test(x.plain) && !/^dia chi/.test(x.plain)).map((x) => tidy(x.text)).find((t) => !isOurs(t)) || '';
  const from = tidy(pick(FROM));
  return { slip: right(slip), supplier: from && !isOurs(from) && /\p{L}{3}.*\p{L}{3}/u.test(from) ? from : named, po: right(po).trim() };
}
