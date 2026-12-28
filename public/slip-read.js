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
  ['money', /thanh tien|don gia|\bgia\b|amount|price|\bvat\b(?! tu)|thue|tien\b/],
  ['got', /thuc (xuat|giao|nhan|te|nhap)|\bthuc\b/],
  ['asked', /\byeu\b|chung tu|theo ct|dat hang/],
  ['unit', /don vi|\bdvt\b|\bd ?v ?t\b|\bunit\b|\buom\b/],
  ['qty', /so luong|\bsl\b|qty|quantity|\bs luong|luong\b/],
  ['code', /\bma\b|\bcode\b|part no|model|ky hieu|item code|\bma (so|hang|sp)/],
  ['name', /ten|dien giai|mo ta|description|hang hoa|san pham|quy cach|vat tu|noi dung/],
  ['note', /ghi chu|note|remark|xuat xu|bao hanh|\bhang\b|brand|maker/],
  ['index', /^(stt|tt|no|so tt|s t t|st t|st|s)\b/],
];
const headOf = (text) => { const t = fold(text).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return t ? HEADS.find(([, re]) => re.test(t))?.[0] || '' : ''; };
const UNITS = new Set(['cai', 'chiec', 'bo', 'met', 'm', 'cuon', 'hop', 'tui', 'cay', 'thanh', 'doi', 'kg', 'pcs', 'pc', 'set', 'goi', 'tam', 'con', 'binh', 'lo', 'bich', 'vi', 'soi', 'ong', 'can', 'lit']);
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

/** Tìm hàng tiêu đề: cụm tối đa 3 dòng chữ liền nhau có nhiều loại cột nhất. */
function findHead(lines) {
  let best = { score: 0 };
  lines.forEach((_, i) => {
    for (let n = 1; n <= 4 && i + n <= lines.length; n += 1) {
      const part = lines.slice(i, i + n);
      if (n > 1 && part.at(-1).y - part[0].y > part[0].size * 5) break;
      const text = fold(part.map((l) => joined(l.words)).join(' '));
      const kinds = new Set(HEADS.filter(([k, re]) => k !== 'index' && re.test(text)).map(([k]) => k));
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
  let [top, headEnd] = [lines[head.from].y - size, lines[head.to].y + size * 0.6];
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
  const within = (x, a, b) => (x.x0 + x.x1) / 2 >= a && (x.x0 + x.x1) / 2 < b;
  const headsIn = (a, b) => phrases.filter((p) => within({ x0: p[0].x0, x1: p.at(-1).x1 }, a, b)).flat();
  // Khe không có tên cột, chỉ lác đác vài dòng có chữ, là do chữ của cột bên trái thưa ra.
  if (!ruled) cuts = cuts.filter((at, i) => i === 0 || i === cuts.length - 1 || headsIn(at, cuts[i + 1]).length || inTable.filter((x) => within(x, at, cuts[i + 1])).length > body.length * 0.5);
  let columns = cuts.slice(1).map((b, i) => ({ x0: cuts[i], x1: b })).map((c) => {
    const heads = headsIn(c.x0, c.x1);
    const list = inTable.filter((x) => within(x, c.x0, c.x1));
    const text = list.map((x) => x.text);
    const share = (f) => (text.length ? text.filter(f).length / text.length : 0);
    return { ...c, head: cellText(heads, size), kind: headOf(cellText(heads, size)), n: list.length, units: share(isUnit), codes: share((t) => /\d/.test(t) && /^[A-Z0-9][A-Z0-9().,/+_-]{3,}$/i.test(t) && !/^[\d.,]+$/.test(t)), counts: share((t) => countOf(t) !== null && countOf(t) < 100000 && !/\.\d{3}/.test(t)) };
  }).filter((c) => c.n || c.kind);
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

  // ---- Hàng: theo đường kẻ ngang nếu kẻ đủ, không thì mỗi đơn vị, số lượng hay số thứ tự là một hàng.
  const [left, right] = [columns[0].x0, columns.at(-1).x1];
  const rules = merged(flat.filter((l) => l.y > headEnd - size && l.y < bottom + size * 2), 'y', 'x0', 'x1', size * 0.5).filter((l) => l.size > (right - left) * 0.45).map((l) => l.at);
  const anchors = ['unit', 'qty', 'index'].map((k) => col(k)).filter(Boolean).map((c) => {
    const ys = [];
    for (const x of inTable.filter((v) => within(v, c.x0, c.x1) && v.conf > 10).sort((a, b) => mid(a) - mid(b))) if (!ys.length || mid(x) - ys.at(-1) > size * 0.8) ys.push(mid(x));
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
    return { ...r, cells };
  }).filter((r) => r.cells.name.text || r.cells.code.text);
  // Số thứ tự lớn nhất in trên phiếu, tính cả phần dưới bảng: lớn hơn số hàng dựng được nghĩa là app sót hàng.
  const c = col('index') || columns[0];
  const marks = new Set(after.flatMap((l) => l.words).filter((x) => c.x1 - c.x0 < w * 0.15 && within(x, c.x0, c.x1) && /^\d{1,3}[.)]?$/.test(x.text)).map((x) => parseInt(x.text, 10)));
  const last = Math.max(0, ...[...marks].filter((n) => marks.has(n - 1) || marks.has(n - 2)));
  return { columns, rows, size, top, bottom, missed: Math.max(0, last - rows.length) };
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

/** Hai lần đọc ra cùng một số thì tin; không thì lấy số đọc riêng ô và để người dùng xem lại. */
function agreed(list) {
  const nums = list.map(countOf).filter((n) => n !== null && n > 0);
  const twice = nums.find((n, i) => nums.indexOf(n) !== i);
  // Lần nào cũng ra số mà có lần khác đi thì vẫn phải xem lại.
  return { n: twice ?? nums[1] ?? nums[0] ?? 0, sure: twice !== undefined && nums.every((n) => n === twice) };
}
/**
 * Một dòng nháp từ một hàng của bảng. again: chữ đọc lại riêng từng ô, { code, qty: [], digits }; hai lần đọc khớp nhau mới coi là chắc.
 * exact: chữ lấy thẳng từ file PDF chứ không phải đọc từ ảnh, nên không thể nhầm chữ này sang chữ kia.
 * why: những chỗ thủ kho phải nhìn lại: 'code', 'name', 'qty', 'unit'.
 */
export function toLine(row, known, { code: reread = null, qty: rereads = [], digits = 0, exact = false } = {}) {
  const { name, code, unit, qty } = row.cells;
  const why = new Set();
  const [first, second] = [findKnown({ name: name.text, code: code.text }, known), reread ? findKnown({ name: '', code: reread }, known) : null];
  const rank = { same: 2, near: 1, '': 0 };
  const hit = second && rank[second.how] > rank[first.how] ? second : first;
  const item = hit.list.length === 1 && !(exact && hit.how === 'near') ? hit.list[0] : null;
  // Lần đọc kia lại khớp đúng một món khác thì không tin lần nào.
  const clash = second && first.how === 'same' && second.how === 'same' && !second.list.some((k) => first.list.includes(k));
  if (exact ? hit.list.length > 0 && !item : hit.how !== 'same' || !item || clash) why.add('code');
  if (!item && !exact && name.conf < 80) why.add('name');
  const { n, sure } = agreed([qty.text, ...(exact ? [qty.text] : rereads)]);
  // Trên giấy có nhiều chữ số hơn số đọc được, ví dụ 113 đọc thành 13.
  if (!sure || digits > String(n).length) why.add('qty');
  const word = UNIT_FIX[unitWord(unit.text)] || (exact || isUnit(unit.text) ? unit.text : '');
  if (!word || (item?.unit && unitKey(word) !== unitKey(item.unit))) why.add('unit');
  const typed = reread && plain(reread).length >= plain(code.text).length ? reread.replace(/([-/])\s+/g, '$1').trim() : code.text;
  return { name: name.text, code: typed, unit: word || item?.unit || '', qty: n, item, near: item ? [] : hit.list.slice(0, 3), how: hit.how, why: [...why] };
}

/** Số phiếu và tên nhà cung cấp ở phần đầu phiếu, đọc được thì điền sẵn cho thủ kho sửa. */
export function headOfSlip(words, table) {
  const above = words.filter((w) => w.conf > 40 && (!table || w.y1 < table.top + table.size));
  if (!above.length) return { slip: '', supplier: '' };
  const size = middle(above.map((w) => w.y1 - w.y0));
  const lines = [];
  for (const x of [...above].sort((a, b) => mid(a) - mid(b))) { const last = lines.at(-1); if (last && mid(x) - last.y < size * 0.6) last.words.push(x); else lines.push({ y: mid(x), words: [x] }); }
  const text = lines.map((l) => joined(l.words.sort((a, b) => a.x0 - b.x0)));
  const slip = text.map((t) => /(?:^|\s)(?:Số|So|S6|No\.?)\s*(?:phiếu|chứng từ|CT)?\s*[:.]\s*([A-Z0-9][A-Z0-9/.-]{2,})/i.exec(t)?.[1]).find((x) => x && /\d/.test(x)) || '';
  const supplier = text.find((t) => /^(công ty|cty|cong ty|doanh nghiệp|cửa hàng)\b/i.test(t) && !/khách hàng/i.test(t)) || '';
  return { slip, supplier };
}
