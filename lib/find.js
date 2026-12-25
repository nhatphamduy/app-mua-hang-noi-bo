import { fold } from './stock.js';
import { codeKey, loose, nameOf } from '../public/match.js';
import { KNOWN_BRANDS, brandKey, canonBrand } from '../public/brands.js';
import { kindOf } from '../public/kinds.js';
import { sameNames } from '../public/names.js';
import { LEAD, ROLES, bySid, brakeOf, matesOf, roleOf, setPlan, wattOf } from '../public/sets.js';

/**
 * Tìm mã trong danh mục theo lời nói thường: gọi tên khác, viết tắt, không dấu, sai một chữ, thiếu chữ trong tên hãng.
 * Chỉ trả về mã có thật trong danh mục; không có mã nào đúng thì nói rõ là gần giống, không tự nghĩ ra.
 */
// Hãng hay gặp trong ngành, để khi người dùng nêu mà danh mục chưa có thì app biết đó là tên hãng và nói rõ là chưa có.
const OTHER_BRANDS = ['Delta', 'Siemens', 'Keyence', 'SMC', 'Festo', 'Autonics', 'LS', 'ABB', 'Yaskawa', 'Fuji', 'IDEC', 'Airtac', 'Sick', 'Inovance', 'INVT', 'HIWIN', 'THK', 'NSK', 'Phoenix Contact', 'Wago', 'Weidmuller', 'Pilz', 'Balluff', 'IFM', 'Cognex', 'Basler', 'OMRON', 'Beckhoff', 'Orientalmotor', 'Samsung', 'Hitachi', 'Danfoss', 'Honeywell', 'Leadshine', 'Schneider', 'Kawasaki', 'Bosch', 'Parker'];
const NOISE = new Set('toi minh em anh can mua dat lay cho them giup voi va kem cua loai hang ma so luong cai chiec con bo set combo cuon hop thanh soi tam goi tui pcs nhe nha a oi di luon nay do kia nao gi co khong la mot vai it nhat duoc moi dung ban nua ra thi hay hoac hieu model dang kieu san pham thiet bi nhu tren duoi kieu'.split(' '));
const WORD = /[\p{L}\p{N}]+(?:\.\d+\p{L}*)?/gu;
const NUMERIC = /^\d+(?:\.\d+)?([a-z]+)$/;

// Tên ghép viết liền thành một chữ, vì bỏ dấu rồi thì từng chữ rời dễ lẫn: "cơ" với "có", "đế" với "để", "cận" với "cần".
const JOINED = /\b(de ro le|ro le|dong co|cam bien|tiem can|cong tac|bien tan|cau dau|cau chi|nut an|xy lanh|dung khan|o cam|chong giat|hanh trinh|loc nhieu|vit me|truyen thong|phong sach|dan huong|hop so|quang dien)\b/g;
/** Màu phải nhận ra lúc còn dấu, vì "đỏ" và "đen" bỏ dấu thành "do" và "den". */
// "đầy đủ", "ở đây", "này" bỏ dấu thì lẫn với "dây", nên bỏ hẳn từ lúc còn dấu.
const colors = (s) => String(s ?? '').normalize('NFC').replace(/(?<!\p{L})(?:đ[ầàấâa]y đ[ủu]|đây|đấy|đầy|đày|dày|đáy)(?!\p{L})/giu, ' ').replace(/đỏ/gi, ' maudo ').replace(/(?<!\p{L})đen(?!\p{L})/giu, ' mauden ');
const norm = (s) => sameNames(fold(colors(s)).replace(/\b(?:de )?du phong\b/g, ' ').replace(/\b(\dp)(\d+a)\b/g, '$1 $2').replace(/\b(?:ko|hok|khg)\b/g, 'khong').replace(/\b(?:day|d) du\b/g, ' ').replace(/\b(?:mau|nut|den|nhan|an) do\b/g, (x) => `${x.slice(0, -2)}maudo`).replace(/\bmau den\b/g, 'mauden').replace(/\bnut (?=mau)/g, 'nut an '))
  .replace(JOINED, (x) => x.replaceAll(' ', '')).replace(/\bmau (?=mau)/g, '');

/** Số lần phải sửa một chữ cái để hai từ giống nhau, dừng khi vượt max. */
export function distance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > max) return max + 1;
    row = next;
  }
  return row[b.length];
}
const nearWord = (a, b) => a.length >= 4 && b.length >= 4 && !/\d/.test(a) && distance(a, b, 2) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1);

/** Chữ gọi loại hàng, sau khi đã đưa về một cách viết. Món tìm được phải đúng loại này, không lấy món chỉ có nhắc tới chữ đó. */
const TYPES = new Set('driver dongco cap aptomat contactor role derole cambien nutan congtac nguon bientan xylanh hopso plc camera caudau cauchi van den quat len card ocam truc module modun mang ray bom loa coi encoder hmi manhinh khop vongbi bac'.split(' '));
const typeOf = (words) => words.find((w) => TYPES.has(w)) || '';
/** Loại của một món: chữ đứng đầu tên, không thì theo cách phân loại của danh mục. "?" là món khác có nhắc tới loại đó, như "Nắp che cầu đấu"; trống là không biết. */
function typeOfItem(name, kind) {
  if (TYPES.has(name[0])) return name[0];
  return typeOf(norm(kind.kind).match(WORD) || []) || (/phụ kiện/i.test(kind.category) ? '' : typeOf(norm(kind.category).match(WORD) || [])) || (typeOf(name) ? '?' : '');
}

/** Chuẩn bị danh mục để tìm. Danh mục không đổi thì dùng lại. */
const cache = new WeakMap();
function indexOf(devices) {
  if (cache.has(devices)) return cache.get(devices);
  const items = devices.flatMap((d) => d.variants.map((v) => {
    const kind = kindOf({ name: nameOf(d, v), code: v.code, brand: v.brand });
    const head = norm([nameOf(d, v), v.label ? d.name : '', d.category, kind.category, kind.kind].join(' '));
    const text = `${head} ${norm(v.code)} ${norm([v.spec, d.purpose, ...Object.values(v.attrs || {}).filter((x) => typeof x === 'string')].join(' '))}`;
    return { d, v, nameWords: new Set(norm(nameOf(d, v)).match(WORD)), type: typeOfItem(norm(nameOf(d, v)).match(WORD) || [], kind), text, headWords: new Set(head.match(WORD)), words: new Set(text.match(WORD)), code: loose(v.code), brand: brandKey(canonBrand(v.brand)), role: roleOf(d, v) };
  }));
  const vocabulary = new Set(items.flatMap((x) => [...x.words]));
  const have = new Map(items.filter((x) => x.brand).map((x) => [x.brand, canonBrand(x.v.brand)]));
  const brands = new Map([...OTHER_BRANDS, ...KNOWN_BRANDS].map((b) => [brandKey(b), b]));
  for (const [k, b] of have) brands.set(k, b);
  const out = { items, vocabulary, have, brands };
  cache.set(devices, out);
  return out;
}

/** Tên hãng trong câu, kể cả viết thiếu hay sai một chữ: "moon" là MOONS, "schnieder" là Schneider. */
function brandIn(words, { vocabulary, brands }) {
  for (let size = Math.min(3, words.length); size > 0; size -= 1) {
    for (let at = 0; at + size <= words.length; at += 1) {
      const key = brandKey(words.slice(at, at + size).join(''));
      if (brands.has(key)) return { key, name: brands.get(key), at, size };
    }
  }
  for (let at = 0; at < words.length; at += 1) {
    const w = brandKey(words[at]);
    if (w.length < 4 || /\d/.test(w) || vocabulary.has(words[at]) || NOISE.has(words[at])) continue;
    const near = [...brands.keys()].filter((k) => k.length >= 4 && (nearWord(w, k) || (k.startsWith(w) && k.length - w.length <= 2))).sort((a, b) => distance(w, a, 3) - distance(w, b, 3));
    if (near.length) return { key: near[0], name: brands.get(near[0]), at, size: 1 };
  }
  return null;
}

/** Hiểu một yêu cầu: { brand, watt, brake, words, set }. */
export function readNeed(text, devices) {
  const index = indexOf(devices);
  // Số lượng không phải thông số.
  let s = norm(text).replace(/^\d+(?:\.\d+)? (?=\p{L})/u, '').replace(/\b\d+ (?=(?:cai|chiec|con|bo|set|cuon|hop|thanh|soi|goi)\b)/g, '');
  const brake = /\bkhong (?:co )?phanh\b/.test(s) ? false : /\bphanh\b/.test(s) ? true : null;
  s = s.replace(/\b(?:(?:khong|co) )*phanh\b/g, ' ');
  let watt = Number(/\b(\d+(?:\.\d+)?)w\b/.exec(s)?.[1]) || 0;
  s = s.replace(/\b\d+(?:\.\d+)?w\b/g, ' ');
  // "bộ servo", "driver và động cơ": mua cả bộ. Riêng cáp hay phụ kiện của servo thì không phải.
  const set = (/\b(?:bo|set|combo)\b/.test(s) && /\bservo\b/.test(s) && !/\bcap\b/.test(s)) || (/\bdongco\b/.test(s) && /\bdriver\b/.test(s));
  const words = s.match(WORD) || [];
  const brand = brandIn(words, index);
  if (brand) words.splice(brand.at, brand.size);
  // "servo moons 750": con số trần đúng bằng một công suất đang có thì là công suất.
  const bare = set && !watt ? words.findIndex((w) => /^\d{2,5}$/.test(w) && index.items.some((x) => x.role && wattOf(x.d, x.v) === Number(w))) : -1;
  if (bare >= 0) watt = Number(words.splice(bare, 1)[0]);
  const own = [...new Set(words.filter((w) => !NOISE.has(w)))];
  // Chữ app không biết là gì: danh mục không có, cũng không phải loại hàng hay con số kèm đơn vị. Có chữ này thì mới cần nhờ AI đọc.
  const unknown = own.filter((w) => !TYPES.has(w) && !NUMERIC.test(w) && !/^\d+(?:\.\d+)?$/.test(w) && !index.vocabulary.has(w) && !index.items.some((x) => inCode(x, w) || [...x.headWords].some((y) => nearWord(w, y))));
  return { brand: brand && { key: brand.key, name: brand.name, have: index.have.has(brand.key) }, watt, brake, set, words: own, type: typeOf(own), unknown };
}
/** Thêm hoặc đổi điều kiện: điều kiện mới cùng loại thay điều kiện cũ, "750W" thay "400W", "10a" thay "16a". */
export function refineNeed(old, more) {
  const unit = (w) => NUMERIC.exec(w)?.[1];
  const units = new Set(more.words.map(unit).filter(Boolean));
  return { brand: more.brand || old.brand, watt: more.watt || old.watt, brake: more.brake ?? old.brake, set: old.set || more.set, type: old.type || more.type, unknown: [], words: [...new Set([...old.words.filter((w) => !units.has(unit(w))), ...more.words])] };
}
/** Có gì để lọc không: câu chỉ toàn chữ đệm thì không phải là điều kiện. */
export const saysMore = (n) => Boolean(n.brand || n.watt || n.brake !== null || n.words.length);

/** Chữ có số ("10a", "l20", "400") phải trùng nguyên chữ, để 400 không khớp nhầm 400W. Từ 4 ký tự có cả chữ lẫn số thì coi như một phần của mã hàng. */
const inCode = (item, w) => w.length >= 4 && /\d/.test(w) && /[a-z]/.test(w) && item.code.includes(loose(w));
const hits = (item, w) => item.words.has(w) || inCode(item, w) || (!/\d/.test(w) && ((w.length >= 4 && item.text.includes(w)) || [...item.words].some((x) => nearWord(w, x))));
const headHits = (item, w) => item.headWords.has(w) || inCode(item, w) || [...item.headWords].some((x) => nearWord(w, x));
const wattFits = (item, watt) => !watt || (item.role ? wattOf(item.d, item.v) === watt : item.words.has(`${watt}w`));
const brakeFits = (item, brake) => { if (brake === null) return true; const own = brakeOf(item.d, item.v); return own === null ? false : own === brake; };
const brandFits = (item, brand) => !brand || item.brand === brand.key;

/** Một mã có trái với yêu cầu không, để biết mã đã chọn trước đó còn dùng được không. */
export const againstNeed = (need, { d, v }) => (need.brand && brandKey(canonBrand(v.brand)) !== need.brand.key)
  || (need.watt > 0 && wattOf(d, v) > 0 && wattOf(d, v) !== need.watt) || (need.brake !== null && brakeOf(d, v) !== null && brakeOf(d, v) !== need.brake);

/** Mã hàng viết ngay trong câu: trả về mọi món mang mã đó. */
export function byCodeIn(text, devices) {
  const parts = String(text).split(/[\s,;"']+/).map(loose).filter((x) => x.length >= 4 && /\d/.test(x));
  const all = loose(text);
  return indexOf(devices).items.filter((x) => x.code.length >= 4 && (parts.includes(x.code) || (x.code.length >= 6 && all.includes(x.code)))).map(({ d, v }) => ({ d, v }));
}

/**
 * Tìm món lẻ. { full: khớp mọi điều kiện; near: gần giống; brand }, đã xếp theo rank (món hay mua đứng trước).
 * near chỉ gồm món cùng loại hàng, tức là chữ đầu tiên người dùng nêu phải có trong tên hoặc loại.
 */
export function findItems(need, devices, rank = () => 0) {
  const { items } = indexOf(devices);
  if (!need.words.length && !need.brand && !need.watt) return { full: [], near: [] };
  // Đúng loại hàng là điều kiện cứng: hỏi driver thì không bao giờ đưa động cơ.
  const pool = need.type ? items.filter((x) => x.type === need.type || (!x.type && hits(x, need.type)) || need.words.some((w) => inCode(x, w))) : items;
  const scored = pool.map((x) => {
    const n = need.words.filter((w) => hits(x, w)).length;
    const head = !need.words.length || need.words.slice(0, 1).some((w) => headHits(x, w)) || need.words.some((w) => inCode(x, w));
    const rules = [brandFits(x, need.brand), wattFits(x, need.watt), brakeFits(x, need.brake)];
    return { x, n, head, rules, ok: head && n === need.words.length && rules.every(Boolean) };
  });
  const order = (a, b) => b.n - a.n || rank(b.x.v) - rank(a.x.v) || a.x.v.code.localeCompare(b.x.v.code, 'vi', { numeric: true });
  // Có món mang đúng tên đó thì bỏ các món chỉ cùng loại: hỏi "rơ le" thì không đưa đế rơ le.
  const named = (x) => !need.words.length || x.nameWords.has(need.words[0]) || need.words.some((w) => inCode(x, w));
  // "cáp mạng": món có đủ chữ đó trong tên đứng trước món chỉ nằm chung nhóm, như cáp USB.
  const spoken = need.words.filter((w) => !/\d|^mau/.test(w));
  const inName = (x) => spoken.filter((w) => x.nameWords.has(w)).length;
  const tidy = (list) => { const near = list.filter(({ x }) => named(x)); const base = near.length ? near : list; const most = Math.max(0, ...base.map(({ x }) => inName(x))); return base.filter(({ x }) => inName(x) === most).sort(order).map(({ x }) => ({ d: x.d, v: x.v })); };
  const full = tidy(scored.filter((x) => x.ok));
  // Chỉ nêu mỗi tên hãng mà danh mục không có thì không có gì gần giống.
  if (full.length || !need.words.length) return { full, near: [] };
  // Gần giống là chỉ lệch con số hay thêm chữ lạ; "cảm biến tiệm cận" mà chỉ có cảm biến vùng thì là loại khác.
  const close = (x) => { const rest = need.words.filter((w) => w !== need.type); const off = rest.filter((w) => !hits(x, w)); const odd = off.filter((w) => !/^\d/.test(w)); return !odd.length || (odd.length === off.length && (need.type ? off.length < rest.length : rest.length - off.length > 1)); };
  const like = scored.filter((x) => x.head && (!need.words.length || x.n >= Math.max(1, need.words.length / 2)) && close(x.x));
  // Bớt dần điều kiện: đúng hãng trước, rồi mới tới hãng khác.
  const sameBrand = like.filter((x) => x.rules[0]);
  const near = need.brand?.have && sameBrand.length ? sameBrand : like;
  const best = Math.max(0, ...near.map((x) => x.rules.slice(1).filter(Boolean).length));
  return { full: [], near: tidy(near.filter((x) => x.rules.slice(1).filter(Boolean).length === best)) };
}

/** Lọc trong các lựa chọn đang có theo điều kiện mới người dùng vừa nói. */
export function filterOptions(options, more, devices) {
  const byId = new Map(indexOf(devices).items.map((x) => [x.v.id, x]));
  return options.filter(({ v }) => { const x = byId.get(v.id); return x && brandFits(x, more.brand) && wattFits(x, more.watt) && brakeFits(x, more.brake) && more.words.every((w) => hits(x, w)); });
}

/** Tìm cả bộ servo: mỗi lựa chọn là một động cơ kèm driver và cáp đi cùng. guess: món đi cùng do app đoán theo công suất, người dùng chưa ghi trong danh mục. */
export function findSets(need, devices, rank = () => 0) {
  const index = bySid(devices);
  const guessed = new Map(setPlan(devices).flatMap((g) => g.leads.map((x) => [x.v.id, x.mates])));
  const all = indexOf(devices).items.filter((x) => x.role === LEAD).flatMap((x) => {
    let mates = matesOf(x.v, index);
    const guess = !mates.some((m) => m.role === 'Driver');
    if (guess) mates = matesOf({ mates: guessed.get(x.v.id) || {} }, index);
    return mates.some((m) => m.role === 'Driver') ? [{ x, d: x.d, v: x.v, mates, guess }] : [];
  });
  const fits = (s, skipBrand) => (skipBrand || brandFits(s.x, need.brand)) && wattFits(s.x, need.watt) && brakeFits(s.x, need.brake);
  const tidy = (list) => list.sort((a, b) => rank(b.v) - rank(a.v) || wattOf(a.d, a.v) - wattOf(b.d, b.v) || Number(brakeOf(b.d, b.v)) - Number(brakeOf(a.d, a.v))).map(({ x, ...s }) => s);
  const full = tidy(all.filter((s) => fits(s, false)));
  if (full.length) return { full, near: [] };
  const own = all.filter((s) => brandFits(s.x, need.brand));
  return { full: [], near: tidy(own.length ? own : all.filter((s) => fits(s, true)).length ? all.filter((s) => fits(s, true)) : all) };
}

/** Cáp của một hãng để đi cùng động cơ: { mates: cáp chắc là hợp, all: mọi cáp servo của hãng đó }. Vai nào có hơn một cáp thì không tự chọn. */
export function cablesFor({ d, v }, devices) {
  const all = indexOf(devices).items.filter((x) => ROLES.includes(x.role) && x.role !== 'Driver' && x.brand === brandKey(canonBrand(v.brand)));
  const brake = brakeOf(d, v);
  const mates = ROLES.flatMap((role) => {
    const list = all.filter((x) => x.role === role && (role !== 'Cáp nguồn' || (brake !== null && brakeOf(x.d, x.v) === brake)));
    return list.length === 1 ? [{ role, d: list[0].d, v: list[0].v }] : [];
  });
  return { mates, all: all.map(({ d: card, v: item }) => ({ d: card, v: item })) };
}

/** Các thông số còn khác nhau giữa những lựa chọn, để gợi ý người dùng lọc: "400W, 750W, có phanh, không phanh". */
export function facetsOf(options) {
  const watts = [...new Set(options.map(({ d, v }) => wattOf(d, v)).filter(Boolean))].sort((a, b) => a - b);
  const brakes = new Set(options.filter(({ d, v }) => roleOf(d, v) === LEAD).map(({ d, v }) => brakeOf(d, v)));
  const brands = [...new Set(options.map(({ v }) => v.brand).filter(Boolean))];
  return [...(watts.length > 1 ? watts.map((w) => `${w}W`) : []), ...(brakes.has(true) && brakes.has(false) ? ['có phanh', 'không phanh'] : []), ...(brands.length > 1 && brands.length < 6 ? brands : [])];
}
export const sameCode = (a, b) => Boolean(codeKey(a)) && codeKey(a) === codeKey(b);
