// Bộ phận (Điện, Cơ khí, Vision…): danh sách quản lý trong Cài đặt, dùng cho thiết bị và phiếu.
import { h, api, fold } from './util.js';

/** Hai cách viết chỉ khác hoa thường, dấu hay khoảng trắng là một bộ phận. */
export const depKey = (name) => fold(name).replace(/\s+/g, ' ').trim();
/** Giá trị lọc cho phiếu chưa ghi bộ phận. */
export const NO_DEPARTMENT = '!trong';
/** raw: chữ ghi trong phiếu; wanted: giá trị lọc, trống là không lọc. */
export const inDepartment = (raw, wanted) => !wanted || (wanted === NO_DEPARTMENT ? !depKey(raw) : depKey(raw) === wanted);

let list = [];
export const departments = () => list;
export async function loadDepartments() { list = await api('GET', '/api/departments'); }
/** Tên đang dùng trong danh sách, chữ lạ thì giữ nguyên. */
export const departmentName = (raw) => list.find((d) => depKey(d.name) === depKey(raw))?.name || String(raw ?? '').trim();

// Gợi ý theo ô "Loại" của thiết bị, chữ đã bỏ dấu. Quy tắc trên được xét trước. Chỉ là gợi ý, người dùng bấm nhận mới ghi.
const RULES = [
  ['vision', /camera|\blens?\b|ong kinh|vision|doc ma|barcode/],
  ['co-khi', /\btruc\b|con lan|xy ?lanh|xi ?lanh|hop so|vong bi|bac dan|thanh truot|ray truot|vit me|khi nen|\bvan\b|ong khi|bu ?long|\boc\b|khop noi|bang tai|banh rang|\bpuly\b|\bco khi\b/],
  ['dien', /aptomat|contactor|khoi dong tu|nguon|truyen thong|card|ro ?le|o cam|nut an|cong tac|\bday\b|\bcap\b|\bden\b|cau dau|servo|driver|dong co|motor|bien tan|loc nhieu|cam bien|\bplc\b|\bhmi\b|encoder|man hinh|\bdien\b/],
];
/** Tên bộ phận gợi ý cho một loại, trống là app không đoán được hoặc bộ phận đó đang ẩn. */
export function suggestDepartment(category, all = list) {
  const id = RULES.find(([, re]) => re.test(fold(category)))?.[0];
  return all.find((d) => d.id === id && !d.hidden)?.name || '';
}

/** Ô chọn bộ phận của phiếu. Phiếu cũ ghi chữ ngoài danh sách thì chữ đó vẫn có trong ô và giữ nguyên tới khi người dùng đổi. */
export function departmentSelect(header, changed) {
  const now = header.department || '';
  const known = list.find((d) => depKey(d.name) === depKey(now));
  const names = list.filter((d) => !d.hidden || d === known).map((d) => d.name);
  if (now && !known) names.push(now);
  return h('select', { class: 'in', onchange: (e) => { header.department = e.target.value; changed(); } }, h('option', { value: '' }, 'Chưa chọn'), names.map((name) => h('option', { value: name, selected: name === (known?.name || now) }, name)));
}

/** Ô lọc phiếu theo bộ phận. values: chữ bộ phận của từng phiếu (hoặc từng dòng). Chưa phiếu nào ghi bộ phận thì không có gì để lọc. */
export function departmentFilter(values, value, set) {
  const counts = new Map();
  for (const v of values) counts.set(depKey(v) || NO_DEPARTMENT, (counts.get(depKey(v) || NO_DEPARTMENT) || 0) + 1);
  const shown = new Map(values.map((v) => [depKey(v), departmentName(v)]));
  if (value && !counts.has(value)) counts.set(value, 0);
  if (![...counts.keys()].some((k) => k !== NO_DEPARTMENT)) return null;
  const order = [...counts].sort(([a], [b]) => (a === NO_DEPARTMENT) - (b === NO_DEPARTMENT) || a.localeCompare(b, 'vi'));
  return h('select', { class: 'in dep-filter', 'aria-label': 'Lọc theo bộ phận', onchange: (e) => set(e.target.value) },
    h('option', { value: '' }, 'Mọi bộ phận'), order.map(([key, n]) => h('option', { value: key, selected: key === value }, `${labelOf(key, shown)} (${n})`)));
}
const labelOf = (key, shown) => (key === NO_DEPARTMENT ? 'Chưa ghi bộ phận' : shown?.get(key) || list.find((d) => depKey(d.name) === key)?.name || key);
/** Tên hiện ra của giá trị đang lọc. values để lấy đúng cách viết của chữ ngoài danh sách. */
export const filterLabel = (key, values = []) => labelOf(key, new Map(values.map((v) => [depKey(v), departmentName(v)])));
