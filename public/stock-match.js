// Ghép món trong danh mục với hàng của từng kho và cộng số tồn. Không đụng tới giao diện nên kiểm thử được bằng Node.
import { fold } from './util.js';
import { codeKey } from './match.js';
import { unitKey } from './units.js';

/**
 * Mối ghép người dùng đã xác nhận, ghi trong stockId của mã: mỗi kho một dòng "kho2=<id hàng>".
 * Dòng không có tên kho là của kho1, đúng như khi app mới có một kho.
 */
export function readLinks(stockId) {
  return Object.fromEntries(String(stockId || '').split('\n').filter(Boolean).map((line) => {
    const m = /^(kho\d+)=(.*)$/.exec(line);
    return m ? [m[1], m[2]] : ['kho1', line];
  }));
}
/** Ghi mối ghép của một kho, id trống là bỏ mối ghép. */
export function withLink(stockId, stock, id) {
  const { kho1, ...rest } = { ...readLinks(stockId), [stock]: id };
  return [kho1, ...Object.entries(rest).filter(([, x]) => x).map(([k, x]) => `${k}=${x}`)].filter(Boolean).join('\n');
}

/** Hàng của một kho, tra nhanh theo id và theo mã. */
export const indexStock = (s, items) => ({ id: s.id, name: s.name, items, byId: new Map(items.map((i) => [i.id, i])), byCode: Map.groupBy(items, (i) => codeKey(i.code)) });

/** Hàng trong một kho chắc chắn là mã này: người dùng đã xác nhận, hoặc trùng mã. */
export function matchIn(s, deviceName, v) {
  const links = readLinks(v.stockId);
  if (links[s.id]) return s.byId.get(links[s.id]) || null;
  if (links.kho1 && s.byId.has(links.kho1)) return s.byId.get(links.kho1);
  const same = s.byCode.get(codeKey(v.code)) || [];
  if (v.code && same.length === 1) return same[0];
  return same.find((i) => fold(i.name).trim() === fold(deviceName).trim()) || null;
}

/** Sheet chỉ ghi số nhập và có ghi chú xuất kho, hoặc chưa ghi số: số này chưa chắc là số còn lại. */
const unsureItem = (i) => i.qty === null || Boolean(i.fromReceived && i.note && i.qty > 0);
export const unsure = (i) => (i.parts ? i.mixed || i.parts.some(unsureItem) : unsureItem(i));

/**
 * Cộng hàng của các kho thành một: { qty, parts, missing, mixed, key }. missing: tên các kho đang bật mà không đọc được, khi đó qty chưa đủ.
 * Các kho ghi khác đơn vị thì không cộng được, qty là null và mixed là true.
 */
export function combine(parts, missing = []) {
  if (!parts.length) return null;
  const mixed = new Set(parts.map((i) => unitKey(i.unit)).filter(Boolean)).size > 1;
  const known = parts.filter((i) => i.qty !== null);
  return {
    qty: mixed || !known.length ? null : Math.round(known.reduce((n, i) => n + i.qty, 0) * 1e6) / 1e6,
    parts, missing, mixed, key: parts.map((i) => `${i.stock}=${i.id}`).join('\n'),
  };
}
