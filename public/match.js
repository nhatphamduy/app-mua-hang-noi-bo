// Dò cột và ghép mã khi nhập từ Excel, quét mã. Không đụng tới giao diện nên kiểm thử được bằng Node.
import { fold } from './util.js';
import { brandKey, brandName } from './brands.js';

const sameBrand = (a, b) => brandKey(brandName(a)) === brandKey(brandName(b));

/** Mã chỉ khác nhau ở khoảng trắng, hoa thường hoặc dấu chấm thừa thì coi là một mã. */
export const codeKey = (s) => String(s ?? '').normalize('NFKC').toUpperCase().replace(/[\s·]+/g, '');
export const loose = (s) => codeKey(s).replace(/[^A-Z0-9]/g, '').replaceAll('O', '0');
const plain = (s) => fold(s).replace(/\s+/g, ' ').trim();

/** Hai mã giống nhau phần lớn từ đầu. Chỉ dùng để gợi ý, người dùng phải xác nhận. */
export const nearCode = (x, y) => nearLoose(loose(x), loose(y));
/** Như nearCode, nhận mã đã qua loose() để khỏi tính lại khi so nhiều mã. */
export function nearLoose(a, b) {
  if (a.length < 6) return false;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n += 1;
  return a === b || (n >= 8 && n >= Math.min(a.length, b.length) * 0.6);
}

export const FIELDS = [
  ['name', 'Tên'], ['code', 'Mã hàng'], ['brand', 'Hãng'], ['spec', 'Quy cách'], ['unit', 'Đơn vị'],
  ['qty', 'Số lượng'], ['sets', 'Số bộ'], ['total', 'Tổng'], ['emcCode', 'EMC code'], ['deliveryDate', 'Ngày giao'],
  ['issued', 'Thực tế xuất'], ['actualDate', 'Ngày giao thực tế'],
  ['type', 'Kiểu đề xuất'], ['reason', 'Lý do'], ['note', 'Ghi chú'], ['contract', 'Mã hợp đồng'],
  ['price', 'Đơn giá'], ['supplier', 'Nhà cung cấp'],
];
const HEADS = [
  ['price', /^(don gia\b|gia( mua| ban)?$|unit price|price)/],
  ['supplier', /^(nha cung cap|ncc|supplier|vendor)\b/],
  ['total', /^tong( so luong|$| yeu cau)|^total/],
  ['sets', /^so bo\b|^sets?$/],
  ['qty', /^(so luong|sl|s\.l|qty|q'ty|quantity)\b/],
  ['emcCode', /^emc/],
  ['contract', /^(ma )?(hop dong|hd)\b|^contract/],
  ['deliveryDate', /^ngay giao|^delivery/],
  ['type', /^kieu de xuat/],
  ['reason', /^ly do/],
  ['note', /^(ghi chu|notes?|remarks?)\b/],
  ['code', /^(ma (hang|san pham|sp|linh kien|vat tu|thiet bi|dat hang)|ma$|code|part|model|p\/n|mpn|item code|order (no|code))/],
  ['brand', /^(hang|maker|manufacturer|brand|vat lieu\/ ?hang|nha san xuat|nsx|mfr)\b/],
  ['unit', /^(don vi|dvt|unit|uom)\b/],
  ['spec', /^(quy cach|thong so|mo ta|description|specs?|specification)\b/],
  ['name', /^(ten|thiet bi|vat tu|linh kien|name|item name|hang hoa|noi dung)\b/],
];
const SUBS = ['yeu cau', 'thuc te', 'thuc te xuat', '1 bo', 'so bo'];
export const isSubHeading = (s) => SUBS.includes(plain(s));

/** headings: [{ head, sub }]. Trả về { tên trường: số thứ tự cột }. */
export function guessColumns(headings) {
  const map = {};
  let label = -1;
  const take = (field, i) => { if (field && !(field in map)) map[field] = i; };
  headings.forEach(({ head, sub }, i) => {
    const [h, s] = [plain(head), plain(sub)];
    if (/^nhan hieu/.test(h)) { if (label < 0) label = i; return; }
    let field = HEADS.find(([, re]) => re.test(h))?.[0];
    if (s.startsWith('thuc te')) field = field === 'qty' ? 'issued' : field === 'deliveryDate' ? 'actualDate' : null;
    if (field === 'qty' && s === 'so bo') field = 'sets';
    if (field === 'qty' && 'qty' in map && s === 'yeu cau') field = 'total';
    take(field, i);
  });
  // Mẫu cũ ghi mã hàng ở cột "Nhãn hiệu" và ghi hãng ở cột "Maker".
  if (label >= 0) take('brand' in map && !('code' in map) ? 'code' : 'brand', label);
  // File chỉ có cột mô tả thì lấy mô tả làm tên.
  if (!('name' in map) && 'spec' in map) { map.name = map.spec; delete map.spec; }
  return map;
}

/**
 * Đọc số viết kiểu Việt lẫn kiểu Mỹ: "1.234,5" và "1,234.5" đều là 1234,5. Trả về null nếu không phải số.
 * Chỉ có một dấu và đúng ba chữ số phía sau ("1.500") thì là dấu ngăn nghìn; "0,125" vẫn là số lẻ.
 */
export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const [, sign, s] = /^(-?)(\d[\d.,]*?)[.,]?$/.exec(String(v ?? '').trim()) || [];
  if (!s) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const mixed = s.includes('.') && s.includes(',');
  const thousands = mixed ? /^\d{1,3}([.,]\d{3})*$/.test(s.slice(0, last)) : /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s);
  const plainText = mixed && thousands ? `${s.slice(0, last).replace(/[.,]/g, '')}.${s.slice(last + 1)}` : thousands ? s.replace(/[.,]/g, '') : s.replace(',', '.');
  const n = Number(plainText);
  return Number.isFinite(n) ? (sign ? -n : n) : null;
}
/** Ô số lượng có thể kèm chữ, như "5 cái": lấy số đứng đầu. */
const toNumber = (v) => (typeof v === 'number' ? v : parseNumber(/^\d[\d.,]*/.exec(String(v ?? '').trim())?.[0]) || 0);
const toDate = (v) => {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  return m && m[2] <= 12 && m[1] <= 31 ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};

/** extras: thông tin kèm từng dòng của file app xuất, ưu tiên hơn chữ trong ô. Đổi các dòng của bảng thành dòng phiếu. Dòng chỉ có tên, không mã không số lượng thì thường là tiêu đề nhóm: skip. */
export function toLines(rows, map, extras = []) {
  return rows.flatMap((r, row) => {
    const get = (k) => (k in map ? r[map[k]] ?? '' : '');
    const str = (k) => String(get(k)).replace(/\s*\n\s*/g, '\n').trim();
    const line = Object.fromEntries(['code', 'brand', 'spec', 'unit', 'emcCode', 'type', 'reason', 'note', 'contract', 'supplier'].map((k) => [k, str(k)]));
    line.name = str('name') || line.code;
    if (!line.name) return [];
    const sets = toNumber(get('sets')) || 1;
    line.sets = sets;
    line.qty = toNumber(get('qty')) || toNumber(get('total')) / sets;
    line.deliveryDate = toDate(get('deliveryDate'));
    line.actualDate = toDate(get('actualDate'));
    line.issued = toNumber(get('issued'));
    line.price = toNumber(get('price'));
    for (const [k, v] of Object.entries(extras[row]?.line || {})) if (k !== 'name' || v) line[k] = v;
    return [{ line, row, skip: !line.qty && !line.code }];
  });
}

/** Tên của một mã: tên riêng nếu có, không thì tên chung của thiết bị. */
export const nameOf = (d, v) => v?.label || d.name;
/** Thẻ gộp từ các món khác công dụng có thông số này, mỗi mã một công dụng riêng. */
export const PURPOSE = 'Công dụng';
export const purposeOf = (d, v) => (d.params?.includes(PURPOSE) ? v.attrs?.[PURPOSE] || '' : d.purpose);

const pairs = (devices) => devices.flatMap((d) => d.variants.map((v) => ({ d, v })));

/**
 * ok: chắc chắn là món này (trùng mã, chỉ một món có mã đó, không lệch hãng).
 * ask: có món giống, người dùng phải chọn. new: chưa có trong danh mục.
 */
export function matchLine(line, devices) {
  const all = pairs(devices);
  // File do app xuất có mã ẩn của món: đúng món đó dù tên, mã hàng hay hãng đã đổi.
  const own = line.sid && all.find(({ v }) => v.sid === line.sid);
  if (own) return { state: 'ok', options: [own] };
  const key = codeKey(line.code || line.name);
  const same = all.filter(({ v }) => v.code && codeKey(v.code) === key);
  const otherBrand = ({ v }) => line.brand && v.brand && !sameBrand(line.brand, v.brand);
  if (same.length === 1 && !otherBrand(same[0])) return { state: 'ok', options: same };
  // Nhiều món chung mã (khác màu) hoặc món không có mã: trùng cả tên, hãng lẫn quy cách thì mới là một món.
  const spec = plain(line.spec);
  const exact = spec ? (same.length ? same : all.filter(({ v }) => !v.code && !line.code))
    .filter((x) => plain(x.v.spec) === spec && plain(nameOf(x.d, x.v)) === plain(line.name) && !otherBrand(x)) : [];
  if (exact.length === 1) return { state: 'ok', options: exact };
  let options = same;
  if (!options.length && line.code) options = all.filter(({ v }) => nearCode(line.code, v.code));
  if (!options.length && !line.code) {
    const name = loose(line.name);
    options = all.filter(({ d, v }) => plain(nameOf(d, v)) === plain(line.name) || (loose(v.code).length >= 6 && name.includes(loose(v.code))));
  }
  return options.length ? { state: 'ask', options: options.slice(0, 8) } : { state: 'new', options: [] };
}

/** Tìm món theo nội dung vừa quét: mã vạch đã gán, trùng mã hàng, hoặc nội dung có chứa mã hàng. */
export function matchScan(text, devices) {
  const all = pairs(devices);
  const learned = all.filter(({ v }) => v.barcode && v.barcode === text.trim());
  if (learned.length) return { sure: learned.length === 1, options: learned };
  const same = all.filter(({ v }) => v.code && codeKey(v.code) === codeKey(text));
  if (same.length) return { sure: same.length === 1, options: same };
  const inside = loose(text);
  return { sure: false, options: all.filter(({ v }) => loose(v.code).length >= 6 && inside.includes(loose(v.code))).slice(0, 8) };
}

/** Phần giống nhau của mọi dòng (ngày giao, kiểu, hợp đồng) đưa lên đầu phiếu nếu đầu phiếu còn trống. */
export function liftCommon(lines, header, keys = ['deliveryDate', 'type', 'contract']) {
  for (const k of keys) {
    const value = lines[0]?.[k];
    if (value && !header[k] && lines.every((l) => l[k] === value)) header[k] = value;
    for (const l of lines) if (l[k] === header[k]) l[k] = '';
  }
}

/**
 * Trùng khi cùng mã và quy cách không khác nhau; cùng mã nhưng khác màu là hai món.
 * Món không có mã thì phải giống cả tên, hãng lẫn quy cách. exact: ô quy cách trống không coi là giống.
 */
export function isDuplicate(a, b, exact = false) {
  const code = codeKey(a.code);
  if (code !== codeKey(b.code)) return false;
  const [x, y] = [plain(a.spec), plain(b.spec)];
  if (code) return x === y || (!exact && (!x || !y));
  return Boolean(plain(a.name)) && x === y && plain(a.name) === plain(b.name) && sameBrand(a.brand, b.brand);
}

/** Chỗ đầu tiên phải sửa trước khi xuất Excel hay gửi mua hàng: { at, message }, null nếu phiếu đã đủ. */
export function firstProblem(lines) {
  for (let at = 0; at < lines.length; at += 1) {
    const l = lines[at];
    if (!l.name.trim() || !(Number(l.qty) > 0)) return { at, message: `Dòng ${at + 1} chưa có ${l.name.trim() ? 'số lượng' : 'tên thiết bị'}.` };
  }
  for (let at = 1; at < lines.length; at += 1) {
    const twin = lines.slice(0, at).findIndex((x) => (x.set || '') === (lines[at].set || '') && isDuplicate(x, lines[at]));
    if (twin >= 0) return { at, message: `Dòng ${at + 1} trùng với dòng ${twin + 1}. Hãy gộp lại.` };
  }
  return null;
}

/** Cộng dòng b vào dòng a cùng món. Thông tin riêng của b khác với a thì ghi vào ghi chú để không mất. */
export function mergeLine(a, b) {
  const n = (v, fallback) => Number(v) || fallback;
  const total = (l) => Math.round(n(l.qty, 0) * n(l.sets, 1) * 1e6) / 1e6;
  const added = total(b);
  if (n(a.sets, 1) === n(b.sets, 1)) a.qty = Math.round((n(a.qty, 0) + n(b.qty, 0)) * 1e6) / 1e6;
  else { a.qty = Math.round((total(a) + added) * 1e6) / 1e6; a.sets = 1; }
  let priceNote = '';
  a.issued = n(a.issued, 0) + n(b.issued, 0);
  a.marked = Boolean(a.marked || b.marked);
  // Ô nào dòng giữ lại còn trống thì lấy của dòng bị gộp.
  for (const k of ['spec', 'brand', 'unit', 'emcCode', 'image', 'link', 'actualDate', 'price', 'supplier']) if (!a[k] && b[k]) a[k] = b[k];
  if (!a.variantId && b.variantId) Object.assign(a, { variantId: b.variantId, deviceId: b.deviceId, sid: b.sid || '', base: undefined });
  const day = (v) => v.split('-').reverse().join('/');
  if (a.price > 0 && b.price > 0 && a.price !== b.price) priceNote = `đơn giá ${Number(b.price).toLocaleString('vi-VN')} đ`;
  let own = [['deliveryDate', 'giao', day], ['contract', 'hợp đồng', String], ['type', 'kiểu', String], ['reason', 'lý do', String]]
    .filter(([k]) => b[k] && b[k] !== a[k]).map(([k, label, show]) => `${label} ${show(b[k])}`);
  if (priceNote) own = [...own, priceNote];
  const notes = String(a.note || '').split('\n');
  for (const x of [b.note, own.length && `${added} ${b.unit || 'món'}: ${own.join(', ')}`]) if (x && !notes.includes(x)) notes.push(x);
  a.note = notes.filter(Boolean).join('\n');
  a.buyNote = [...new Set([a.buyNote, b.buyNote].filter(Boolean))].join('\n');
}

/** Sửa mã (hoặc tên, quy cách của món không có mã) xong, dòng này còn là món đang nối trong danh mục không. */
export const stillLinked = (line, name, v) => (line.code || v.code ? codeKey(line.code) === codeKey(v.code) : isDuplicate(line, { ...v, name }));

/** Dòng cũ và món này có phải cùng một món: cùng mục trong danh mục, hoặc cùng mã và không lệch hãng. */
export function sameItem(a, b) {
  if (a.variantId && a.variantId === b.variantId) return true;
  return Boolean(a.code) && codeKey(a.code) === codeKey(b.code) && (!a.brand || !b.brand || sameBrand(a.brand, b.brand));
}

// Chữ không giúp nhận ra món: động từ, đơn vị, từ nối.
const NOISE = new Set('them vao cho cua voi va phieu mua can lay dat giup minh toi ban nua nhe loai hang ma so luong cai chiec con bo met cuon hop mon thanh soi cay tam goi tui pcs'.split(' '));
const wordsOf = (s) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/**
 * Món AI chọn cho một cụm chữ của người dùng (want) có chắc không.
 * ok: cụm chữ có đúng mã đó, hoặc trong danh mục chỉ món đó khớp đủ các chữ. ask: còn món khác cũng khớp, hoặc món AI chọn không khớp, người dùng phải chọn.
 */
export function checkPick({ want, variantId, qty }, devices) {
  const all = pairs(devices);
  const chosen = all.find((x) => x.v.id === variantId);
  const codeOf = (x) => loose(x.v.code);
  const text = loose(want);
  if (chosen && codeOf(chosen).length >= 4 && text.includes(codeOf(chosen))) return { state: 'ok', options: [chosen], pick: chosen };
  const words = wordsOf(want).filter((w) => !NOISE.has(w));
  // Bỏ một số trùng với số lượng, "2 aptomat 2P" thì vẫn giữ 2P.
  const at = words.indexOf(String(qty));
  if (at >= 0) words.splice(at, 1);
  const hits = !words.length ? [] : all.filter(({ d, v }) => { const own = fold([nameOf(d, v), d.name, v.brand, v.code, v.spec].join(' ')); const list = new Set(wordsOf(own)); return words.every((w) => (w.length < 3 ? list.has(w) : own.includes(w))); });
  if (hits.length === 1 && (!chosen || hits[0] === chosen)) return { state: chosen ? 'ok' : 'ask', options: hits, pick: chosen };
  const fits = !chosen || !hits.length || hits.includes(chosen);
  const options = [...new Set(fits ? [chosen, ...hits] : [...hits.slice(0, 7), chosen])].filter(Boolean).slice(0, 8);
  return { state: options.length ? 'ask' : 'new', options, pick: options.length ? undefined : null };
}
