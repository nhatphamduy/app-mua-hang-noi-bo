import { fold } from './stock.js';
import { guessColumns, parseNumber } from '../public/match.js';

/**
 * Bảng chép từ Excel hay Google Sheet dán thẳng vào Zalo: mỗi hàng một dòng, các ô cách nhau bằng tab hoặc dấu |.
 * Có hàng tiêu đề thì đọc theo tiêu đề, không có thì đoán từng ô. Trả về các món như readOrder, null nếu không phải bảng.
 */
const UNITS = /^(cai|chiec|con|bo|set|cuon|hop|met|m|soi|thanh|cap|goi|tui|cay|pcs?|ea|kg|lit)\.?$/;
const MAX_ROWS = 60;
const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function readTable(text) {
  const lines = String(text).normalize('NFC').split(/\r?\n/).filter((l) => l.trim());
  const mark = ['\t', '|'].find((m) => lines.filter((l) => l.replace(/^\s*\|/, '').replace(/\|\s*$/, '').includes(m)).length >= Math.max(1, lines.length / 2));
  if (!mark || (lines.length < 2 && mark === '|')) return null;
  const rows = lines.filter((l) => l.includes(mark) && !/^[\s|:-]+$/.test(l)).slice(0, MAX_ROWS).map((l) => (mark === '|' ? l.replace(/^\s*\|/, '').replace(/\|\s*$/, '') : l).split(mark).map(tidy));
  const map = rows.length ? guessColumns(rows[0].map((head) => ({ head, sub: '' }))) : {};
  const headed = Object.keys(map).length >= 2 && ('name' in map || 'code' in map);
  const body = headed ? rows.slice(1) : rows;
  // Cột đầu đếm 1, 2, 3 là số thứ tự.
  const counted = !headed && body.length > 1 && body.every((r, i) => Number(r[0]) === Number(body[0][0]) + i);
  const items = body.map((r) => {
    const cell = (k) => (k in map ? tidy(r[map[k]]) : '');
    if (headed) return { name: cell('name'), code: cell('code'), brand: cell('brand'), spec: cell('spec'), unit: cell('unit'), qty: parseNumber(cell('total')) || parseNumber(cell('qty')) || 0 };
    const cells = r.slice(counted ? 1 : 0).filter(Boolean);
    const unit = cells.find((c) => UNITS.test(fold(c))) || '';
    // Số lượng là ô toàn số nằm cuối, hoặc dạng "2 cái".
    const at = cells.findLastIndex((c) => /^\d+(?:[.,]\d+)?$/.test(c) || (/^\d+(?:[.,]\d+)?\s+\p{L}+$/u.test(c) && UNITS.test(fold(c.split(/\s+/)[1]))));
    const [n = '', own = ''] = at < 0 ? [] : cells[at].split(/\s+/);
    const rest = cells.filter((c, i) => i !== at && c !== unit);
    const code = rest.find((c, i) => i > 0 && !c.includes(' ') && c.length >= 4 && /\d/.test(c) && /^[\x21-\x7e]+$/.test(c)) || '';
    return { name: rest.filter((c) => c !== code).join(' ') || code, code, brand: '', spec: '', unit: own || unit, qty: parseNumber(n) || 0 };
  }).filter((x) => x.name || x.code);
  if (!items.length || (!headed && !items.some((x) => x.qty > 0))) return null;
  return items.map((x) => {
    const name = [x.name || x.code, x.brand && !fold(x.name).includes(fold(x.brand)) ? x.brand : ''].filter(Boolean).join(' ');
    const want = [name, x.spec, x.code].filter(Boolean).join(' ');
    return { want, name, need: [name, x.spec].filter(Boolean).join(' '), code: x.code, brand: x.brand, unit: x.unit.toLowerCase(), qty: x.qty };
  });
}
