import ExcelJS from 'exceljs';
import { HttpError } from './db.js';
import { fold, parseCsv } from './stock.js';
import { COLUMNS, linkText } from './form.js';
import { TITLE_CELL, UID_CELL } from './excel.js';
import { guessColumns, isSubHeading } from '../public/match.js';

const MAX_ROWS = 2000;
const MAX_COLUMNS = 60;

/** Giá trị ô: số giữ là số, ngày thành yyyy-mm-dd, còn lại là chữ. */
export function cellValue(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && 'result' in v) v = v.result;
  if (v === null || v === undefined || v?.error) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return v;
  if (v.richText) return v.richText.map((t) => t.text).join('');
  if (typeof v === 'object') {
    const text = String(v.text?.richText ? v.text.richText.map((t) => t.text).join('') : v.text ?? '');
    const short = typeof v.hyperlink === 'string' && linkText(v.hyperlink);
    return short ? text.split('\n').map((x) => (x.trim() === short ? v.hyperlink : x)).join('\n') : text;
  }
  return String(v);
}

function sheetRows(ws) {
  const width = Math.min(ws.columnCount, MAX_COLUMNS);
  const rows = [];
  for (let r = 1; r <= Math.min(ws.rowCount, MAX_ROWS + 60); r += 1) {
    rows.push(Array.from({ length: width }, (_, i) => {
      const cell = ws.getCell(r, i + 1);
      if (cell.master === cell) return { own: cellValue(cell), head: cellValue(cell) };
      const value = cellValue(cell.master);
      // Ô gộp dọc (chung ngày giao, chung hợp đồng) áp cho mọi dòng; riêng số thì không, kẻo cộng lặp.
      const down = cell.master.col === cell.col && typeof value === 'string';
      return { own: down ? value : '', head: value, down: cell.master.col === cell.col };
    }));
  }
  return rows;
}

function readSheet(name, rows) {
  let best = { score: 0, map: {}, at: -1, headings: [] };
  rows.slice(0, 40).forEach((row, at) => {
    const next = rows[at + 1] || [];
    const hasSub = next.some((c) => !c.down && isSubHeading(c.own));
    const headings = row.map((c, i) => ({ head: String(c.head), sub: hasSub && isSubHeading(next[i]?.own) ? String(next[i].own) : '' }));
    const map = guessColumns(headings);
    const score = 'name' in map || 'code' in map ? Object.keys(map).length : 0;
    if (score > best.score) best = { score, map, at: at + (hasSub ? 1 : 0), headings };
  });
  const found = best.score >= 2;
  const width = Math.max(0, ...rows.map((r) => r.length));
  const end = rows.findIndex((r, i) => i > best.at && r.some((c) => /^nguoi lap phieu/.test(fold(c.own))));
  const header = readHeader(rows, end);
  const lines = rows.slice(found ? best.at + 1 : 0, end < 0 ? undefined : end).map((r) => r.map((c) => c.own)).filter((r) => r.some((c) => c !== ''));
  return {
    name, score: found ? best.score : 0, header,
    map: found ? best.map : {},
    columns: Array.from({ length: width }, (_, i) => (found && [best.headings[i]?.head, best.headings[i]?.sub].filter(Boolean).join(' / ')) || `Cột ${i + 1}`),
    rows: lines.slice(0, MAX_ROWS),
    cut: lines.length > MAX_ROWS,
    first: found ? best.at + 1 : 0,
  };
}

/** Thông tin đầu phiếu và chữ ký theo form của công ty. Mẫu nào thiếu mục nào thì mục đó trống. */
function readHeader(rows, sign) {
  const cells = rows.slice(0, 13).flat().map((c) => String(c.own).trim()).filter(Boolean);
  const after = (label) => cells.map((c) => label.exec(c)?.[1].trim()).find(Boolean) || '';
  const day = cells.map((c) => /^Ngày\s*(\d{1,2})\s*Tháng\s*(\d{1,2})\s*Năm\s*(\d{4})/i.exec(c)).find(Boolean);
  const header = {
    project: after(/^Dự án\s*:([^]*)$/i), requester: after(/^Họ và tên người đề xuất\s*:([^]*)$/i),
    position: after(/^Chức vụ\s*:([^]*)$/i), department: after(/^Bộ phận quản lý\s*:([^]*)$/i), number: after(/^Số\s*:([^]*)$/i),
    date: day ? `${day[3]}-${day[2].padStart(2, '0')}-${day[1].padStart(2, '0')}` : '',
  };
  // Tên người ký nằm ở dòng thứ ba dưới chức danh.
  if (sign >= 0) {
    rows[sign].forEach((c, i) => {
      const key = { 'nguoi kiem tra': 'checker', 'nguoi duyet': 'approver' }[fold(c.own)];
      const name = String(rows[sign + 3]?.[i]?.own ?? '').trim();
      if (key && name) header[key] = name;
    });
  }
  return header;
}

/** File do app xuất ra: lấy thêm link, tô vàng, ảnh và mã phiếu để đọc ngược không mất gì. */
function readOwnFile(wb, sheet) {
  const ws = wb.getWorksheet(sheet.name);
  const head = COLUMNS.every((c, i) => String(ws.getCell(14, i + 1).master.value ?? '') === (c.group || c.title));
  if (!head) return {};
  const at = (key) => COLUMNS.findIndex((c) => c.key === key);
  const images = new Map(ws.getImages().map((x) => [x.range.tl.nativeRow, x]));
  const extras = sheet.rows.map((_, i) => {
    const row = sheet.first + i;
    const note = ws.getCell(row + 1, at('note') + 1);
    const fill = ws.getCell(row + 1, 1).fill;
    const picture = images.get(row);
    const media = picture && picture.range.tl.nativeCol === at('image') && wb.getImage(Number(picture.imageId));
    return {
      link: typeof note.hyperlink === 'string' ? note.hyperlink : '',
      marked: fill?.type === 'pattern' && fill.fgColor?.argb === 'FFFFFF00',
      image: media?.buffer && ['png', 'jpeg'].includes(media.extension) ? `data:image/${media.extension};base64,${Buffer.from(media.buffer).toString('base64')}` : '',
    };
  });
  const hidden = (cell) => String(wb.getWorksheet('Sheet1')?.getCell(cell).value ?? '');
  return { own: true, uid: hidden(UID_CELL), title: hidden(TITLE_CELL), extras };
}

function csvRows(text) {
  const head = text.split('\n', 20).join('\n');
  const comma = [';', '\t'].find((c) => head.split(c).length > head.split(',').length);
  const swap = (s) => (comma ? s.replace(/[,;\t]/g, (c) => (c === comma ? ',' : c === ',' ? comma : c)) : s);
  return parseCsv(swap(text)).map((r) => r.map((c) => ({ own: swap(c), head: swap(c) })));
}

/** Đọc file Excel hoặc CSV, chọn trang tính giống bảng vật tư nhất và đoán cột. */
export async function readTable(buffer) {
  let sheets;
  let wb;
  if (buffer.subarray(0, 2).toString('latin1') === 'PK') {
    wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buffer); } catch { throw new HttpError(400, 'Không đọc được file Excel này.'); }
    if (wb.getWorksheet('Thông tin app')) throw new HttpError(400, 'Đây là file "Xuất dữ liệu" của cả dự án. Hãy dùng nút "Nạp dự án" ở trang Dự án.');
    sheets = wb.worksheets.filter((ws) => ws.state === 'visible' && ws.rowCount).map((ws) => readSheet(ws.name, sheetRows(ws)));
  } else if (buffer[0] === 0xd0 && buffer[1] === 0xcf) {
    throw new HttpError(400, 'File .xls cũ hoặc có mật khẩu. Hãy mở bằng Excel rồi lưu lại dạng .xlsx.');
  } else {
    // Excel lưu dạng "Unicode Text" là UTF-16.
    const utf16 = { fffe: 'utf-16le', feff: 'utf-16be' }[buffer.toString('hex', 0, 2)];
    if (!utf16 && buffer.includes(0)) throw new HttpError(400, 'Chỉ nhận file .xlsx hoặc .csv.');
    sheets = [readSheet('CSV', csvRows(new TextDecoder(utf16 || 'utf-8').decode(buffer)))];
  }
  sheets = sheets.filter((s) => s.rows.length);
  if (!sheets.length) throw new HttpError(400, 'File không có dữ liệu.');
  const best = sheets.sort((a, b) => b.score - a.score)[0];
  return { ...best, ...(wb ? readOwnFile(wb, best) : {}) };
}
