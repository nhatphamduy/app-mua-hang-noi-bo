// Mua theo bộ: động cơ, driver, cáp là các mã riêng, app nhớ món nào đi cùng món nào.
// Không đụng tới giao diện nên máy chủ, trình duyệt và kiểm thử dùng chung.
import { attrsOf } from './decode.js';
import { kindOf } from './kinds.js';
import { nameOf } from './match.js';
import { brandKey, canonBrand } from './brands.js';
import { fold } from './util.js';
import { fromStock, total } from './status.js';

/** Món chính của bộ. Các vai còn lại là món đi cùng, mỗi bộ lấy một món cho mỗi vai. */
export const LEAD = 'Động cơ';
export const ROLES = ['Driver', 'Cáp encoder', 'Cáp nguồn'];
const ROLE_OF_KIND = { 'Động cơ servo': LEAD, 'Driver servo': 'Driver', 'Cáp encoder servo': 'Cáp encoder', 'Cáp nguồn servo': 'Cáp nguồn' };
export const SET_CATEGORY = 'Servo motor';
export const SET_NAME = 'Bộ servo';

export const roleOf = (d, v) => ROLE_OF_KIND[kindOf({ name: nameOf(d, v), code: v.code, brand: v.brand }).kind] || '';
const specOf = (v) => ({ ...attrsOf(v.code, v.brand), ...Object.fromEntries(Object.entries(v.attrs || {}).filter(([, x]) => x)) });
/** "0,75 kW", "750W" và "750 W" là một công suất. Trống là không đọc được. */
export function wattOf(d, v) {
  const m = /(\d+(?:[.,]\d+)?) ?(k?)w\b/i.exec(specOf(v)['Công suất'] || '') || /(\d+(?:[.,]\d+)?) ?(k?)w\b/i.exec(`${nameOf(d, v)} ${v.spec}`);
  return m ? Math.round(Number(m[1].replace(',', '.')) * (m[2] ? 1000 : 1)) : 0;
}
/** true, false hoặc null khi mã và tên đều không nói. */
export function brakeOf(d, v) {
  const spec = specOf(v);
  const told = fold(spec.Phanh || spec['Loại cáp'] || '');
  const text = fold(`${nameOf(d, v)} ${v.spec}`);
  if (/khong/.test(told) || /khong (co )?phanh|without brake/.test(text)) return false;
  if (told || /phanh|brake/.test(text)) return told ? !/encoder/.test(told) : true;
  return null;
}

/**
 * Món app đề nghị đi cùng một động cơ: { vai: mã ẩn }, trống khi không có hoặc có hơn một món hợp.
 * Chỉ là gợi ý theo công suất và phanh đọc từ mã, tên; người dùng xem rồi mới ghi.
 */
function suggestMates(lead, pool) {
  const [watt, brake] = [wattOf(lead.d, lead.v), brakeOf(lead.d, lead.v)];
  const out = {};
  for (const role of ROLES) {
    const list = pool.filter((x) => x.role === role);
    // Không đọc được công suất hay phanh thì không đoán.
    const fits = list.filter((x) => (role === 'Driver' ? watt > 0 && wattOf(x.d, x.v) === watt : role !== 'Cáp nguồn' || (brake !== null && brakeOf(x.d, x.v) === brake)));
    out[role] = fits.length === 1 ? fits[0].v.sid : '';
  }
  return out;
}

/** Mọi mã theo mã ẩn, để tra món đi cùng: sid → { d, v }. */
export const bySid = (devices) => new Map(devices.flatMap((d) => d.variants.map((v) => [v.sid, { d, v }])));
/** Món đi cùng của một động cơ: [{ role, d, v }]. Món đã bị xóa thì bỏ qua. */
export const matesOf = (v, index) => ROLES.flatMap((role) => { const hit = v.mates?.[role] && index.get(v.mates[role]); return hit ? [{ role, ...hit }] : []; });
export const isSetCard = (d) => d.variants.some((v) => Object.values(v.mates || {}).some(Boolean));

/**
 * Các bộ nên lập, mỗi hãng một thẻ. Mỗi bộ: { brand, name, devices: các thẻ sẽ gộp làm một, leads: [{ d, v, mates: { vai: sid } }], pool: [{ d, v, role }] }.
 * Chỉ tính chứ không ghi gì. Thẻ có lẫn món không thuộc bộ thì để nguyên.
 */
export function setPlan(devices, brandName = (b) => canonBrand(b)) {
  const brands = new Map();
  for (const d of devices) {
    const items = d.variants.map((v) => ({ d, v, role: roleOf(d, v) }));
    const keys = new Set(d.variants.map((v) => brandKey(brandName(v.brand))));
    if (items.some((x) => !x.role) || keys.size !== 1 || keys.has('')) continue;
    const [key] = keys;
    if (!brands.has(key)) brands.set(key, { brand: brandName(d.variants[0].brand), devices: [], pool: [] });
    brands.get(key).devices.push(d);
    brands.get(key).pool.push(...items);
  }
  return [...brands.values()].filter((g) => g.pool.some((x) => x.role === LEAD) && g.pool.some((x) => x.role === 'Driver')).map((g) => {
    const leads = g.pool.filter((x) => x.role === LEAD).map((x) => ({ ...x, mates: { ...suggestMates(x, g.pool), ...Object.fromEntries(Object.entries(x.v.mates || {}).filter(([, sid]) => g.pool.some((y) => y.v.sid === sid))) } }));
    const card = g.devices.find(isSetCard);
    return { ...g, leads, name: card?.name || SET_NAME, done: g.devices.length === 1 && leads.every((x) => isSetCard({ variants: [x.v] })) };
  }).filter((g) => !g.done && g.leads.some((x) => x.mates.Driver)).sort((a, b) => a.brand.localeCompare(b.brand, 'vi'));
}

// ---------- Bộ trong phiếu ----------
// Các món của một bộ là các dòng liền nhau, cùng mã bộ l.set; dòng động cơ có l.lead. Mỗi món vẫn là một dòng riêng nên đặt, về, tồn kho tính theo từng món.
// l.bundled: bộ này ghi một giá chung. Khi đó giá nằm ở dòng động cơ, tính cho cả bộ, các món còn lại không có giá.

/** Các dòng cùng bộ với dòng này, dòng động cơ đứng đầu. Dòng mua lẻ thì chỉ có chính nó. */
export const membersOf = (lines, l) => (l.set ? lines.filter((x) => x.set === l.set).sort((a, b) => Boolean(b.lead) - Boolean(a.lead)) : [l]);
/** Món nằm trong giá của cả bộ, không có giá riêng. */
export const inSetPrice = (l) => Boolean(l.bundled) && !l.lead;
/** Hai dòng ở hai bộ khác nhau, hoặc một trong bộ một mua lẻ, thì không phải dòng bị nhập trùng. */
export const sameSlot = (a, b) => (a.set || '') === (b.set || '');
export const setName = (lead) => { const name = String(lead?.name || '').trim(); return /^động cơ/i.test(name) ? name.replace(/^động cơ/i, 'Bộ') : `Bộ ${name}`; };
/** Nhận ra hai bộ giống nhau: cùng động cơ, cùng các món đi kèm. */
export const setKey = (members) => JSON.stringify(members.map((l) => l.sid || `${l.code}|${l.name}`).map(String).sort());
/** Khóa của bộ ghi giá chung, trống nếu dòng này có giá riêng. */
export const bundleOf = (lines, l) => (l.bundled && l.set ? setKey(membersOf(lines, l)) : '');

const buying = (members) => members.filter((l) => !fromStock(l));
/** Số bộ đã về đủ mọi món phải mua. Mỗi bộ có một món mỗi loại; món lấy kho coi như có sẵn. */
export function fullSets(members) {
  const need = buying(members);
  const sets = total(members[0]);
  return need.length ? Math.min(sets, ...need.map((l) => Math.min(total(l), Number(l.issued) || 0))) : sets;
}

/** Số lượng để tính tiền hàng đã về: dòng thường là số đã về, bộ giá chung là số bộ đã về đủ. */
export const paidQty = (l, lines) => (inSetPrice(l) ? 0 : l.bundled ? fullSets(membersOf(lines, l)) : Math.min(total(l), Number(l.issued) || 0));

/**
 * Sắp lại cho đúng: món của một bộ đứng liền nhau và động cơ đứng đầu; bộ không còn động cơ hoặc chỉ còn một món thì thành mua lẻ;
 * bộ giá chung thì món đi kèm không giữ giá riêng. Trả về danh sách mới, các dòng được sửa tại chỗ.
 */
export function tidySets(lines) {
  const groups = Map.groupBy(lines.filter((l) => l.set), (l) => l.set);
  for (const [id, list] of groups) {
    const lead = list.find((l) => l.lead);
    if (!lead || list.length < 2) { for (const l of list) loosen(l); groups.delete(id); continue; }
    for (const l of list) {
      l.lead = l === lead;
      l.bundled = Boolean(lead.bundled);
      if (inSetPrice(l)) l.price = 0;
    }
    groups.set(id, [lead, ...list.filter((l) => l !== lead)]);
  }
  for (const l of lines) if (!l.set) loosen(l);
  const seen = new Set();
  return lines.flatMap((l) => { if (!l.set) return [l]; if (seen.has(l.set)) return []; seen.add(l.set); return groups.get(l.set); });
}
export function loosen(l) {
  // Giá chung không phải giá của riêng động cơ nên không giữ lại.
  if (l.bundled) l.price = 0;
  Object.assign(l, { set: '', lead: false, bundled: false });
}
/** Đổi giữa giá cả bộ và giá từng món. Hai kiểu giá không quy đổi được cho nhau nên phải ghi lại. */
export function setBundled(members, on) {
  if (Boolean(members[0].bundled) === on) return;
  const sum = members.reduce((n, l) => n + (Number(l.price) || 0), 0);
  const all = members.every((l) => l.price > 0);
  for (const l of members) Object.assign(l, { bundled: on, price: 0 });
  // Đã có đủ giá từng món thì tổng của chúng là điểm bắt đầu hợp lý cho giá cả bộ.
  if (on && all) members[0].price = sum;
}

let last = 0;
/** Mã bộ mới, chỉ cần khác nhau trong một phiếu. */
export const newSetId = () => { last += 1; return `${Date.now().toString(36)}${last.toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-14); };
