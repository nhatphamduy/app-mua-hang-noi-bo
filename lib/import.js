import ExcelJS from 'exceljs';
import { HttpError } from './db.js';
import { fold, parseCsv } from './stock.js';
import { COLUMNS, OLD_COLUMNS, linkText } from './form.js';
import { BUYER_PREFIX, DATA_COLUMN, FORM_CELL, FORM_VERSION, TITLE_CELL, UID_CELL } from './excel.js';
import { guessColumns, isSubHeading, toLines } from '../public/match.js';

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
  const first = found ? best.at + 1 : 0;
  // at: dòng này nằm ở hàng nào của trang tính, để tìm lại ảnh và link dù giữa bảng có hàng trống.
  const lines = rows.slice(first, end < 0 ? undefined : end).map((r, i) => ({ at: first + i, own: r.map((c) => c.own) })).filter((x) => x.own.some((c) => c !== ''));
  return {
    name, score: found ? best.score : 0, header,
    map: found ? best.map : {},
    columns: Array.from({ length: width }, (_, i) => (found && [best.headings[i]?.head, best.headings[i]?.sub].filter(Boolean).join(' / ')) || `Cột ${i + 1}`),
    rows: lines.slice(0, MAX_ROWS).map((x) => x.own),
    at: lines.slice(0, MAX_ROWS).map((x) => x.at),
    cut: lines.length > MAX_ROWS,
  };
}

/** Thông tin đầu phiếu và chữ ký theo form của công ty. Mẫu nào thiếu mục nào thì mục đó trống. */
function readHeader(rows, sign) {
  const cells = rows.slice(0, 13).flat().map((c) => String(c.own).trim()).filter(Boolean);
  const after = (label) => cells.map((c) => label.exec(c)?.[1].trim()).find(Boolean) || '';
  const day = cells.map((c) => /^Ngày[\s.…]*(\d{1,2})[\s.…]*Tháng[\s.…]*(\d{1,2})[\s.…]*Năm[\s.…]*(\d{4})/i.exec(c)).find(Boolean);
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

const YELLOW = 'FFFFFF00';
const isMarked = ({ fill }) => fill?.type === 'pattern' && fill.fgColor?.argb === YELLOW;
const hasHead = (ws, columns) => columns.every((c, i) => fold(String(ws.getCell(14, i + 1).master.value ?? '')).trim() === fold(c.group || c.title).trim());
const pictureOf = (wb, picture) => {
  const media = picture && wb.getImage(Number(picture.imageId));
  return media?.buffer && ['png', 'jpeg'].includes(media.extension) ? `data:image/${media.extension};base64,${Buffer.from(media.buffer).toString('base64')}` : '';
};
const parse = (text) => { try { const x = JSON.parse(text); return x && typeof x === 'object' ? x : null; } catch { return null; } };

/**
 * Phiếu theo form của công ty, do app xuất hay do người dùng tự điền vào mẫu. "Note" gộp cho cả phiếu là ghi chú chung,
 * còn chữ ở cột "Quản lý xác nhận" là ghi chú của từng món. File app xuất có thêm cột ẩn giữ những gì form không có chỗ ghi:
 * ô nào vẫn như lúc xuất thì lấy lại bản đầy đủ, ô nào đã sửa trong Excel thì theo Excel.
 */
function readForm(wb, sheet) {
  const ws = wb.getWorksheet(sheet.name);
  if (!hasHead(ws, COLUMNS)) return null;
  const col = Object.fromEntries(COLUMNS.map((c, i) => [c.key, i]));
  const cell = (row, key) => ws.getCell(row + 1, col[key] + 1);
  const words = (x) => String(x ?? '').trim();
  const isShared = (c) => { const m = c.master; return ws.getCell(m.row + 1, m.col).master === m; };
  const top = sheet.at.length ? cell(sheet.at[0], 'note') : null;
  const header = { ...sheet.header, note: top && isShared(top) ? words(cellValue(top.master)) : '' };
  const lists = wb.getWorksheet('Sheet1');
  const hidden = (at) => String(lists?.getCell(at).value ?? '');
  const own = hidden(FORM_CELL) === String(FORM_VERSION);
  const pictures = new Map(own ? lists.getImages().map((x) => [x.range.tl.nativeRow + 1, x]) : []);
  const { name, code, total, brand, contract, note, issued, actualDate } = col;
  const prices = ['price', 'supplier'].map((k) => sheet.map[k]);
  const read = sheet.at.map((row, i) => {
    const r = sheet.rows[i];
    const maker = cell(row, 'brand');
    const remark = words(cellValue(cell(row, 'remark')));
    const own1 = isShared(cell(row, 'note')) ? '' : words(r[note]);
    const said = `${remark}\n${own1}`.split('\n').map((x) => x.trim()).filter(Boolean);
    const from = said.findIndex((x) => x.startsWith(BUYER_PREFIX.trim()));
    const line = {
      note: (from < 0 ? said : said.slice(0, from)).join('\n'),
      buyNote: from < 0 ? '' : said.slice(from).join('\n').slice(BUYER_PREFIX.trim().length).trim(),
      contract: words(r[contract]).replace(/^po\s+:\s*/i, ''),
    };
    r[note] = line.note;
    r[contract] = line.contract;
    const had = own && parse(String(ws.getCell(row + 1, DATA_COLUMN).value ?? ''));
    let image = '';
    if (had?.shown) {
      const { shown } = had;
      const same = words(r[code]) === words(had.code);
      const title = words(r[name]);
      // Đổi mã, hoặc đổi tên món không có mã, là đã thành món khác: không mang quy cách và ảnh cũ theo.
      if (same && title === words(shown.name)) Object.assign(line, { name: had.name, spec: had.spec });
      else if (same && had.code) Object.assign(line, { name: title, spec: had.spec });
      else { const [first, ...rest] = title.split('\n'); Object.assign(line, { name: first, spec: rest.join('\n') }); }
      if (same && (had.code || title === words(shown.name))) image = pictureOf(wb, pictures.get(had.image));
      // Mã ẩn của mã hàng: vẫn là món đó thì máy nào cũng nhận ra, dù thẻ bên đó ghi khác.
      if (same && (had.code || title === words(shown.name))) line.sid = typeof had.id === 'string' ? had.id : '';
      if (same && typeof had.set === 'string') Object.assign(line, { set: had.set, lead: Boolean(had.lead), ...('bundled' in had ? { bundled: Boolean(had.bundled) } : {}) });
      if (words(r[brand]) === words(shown.brand)) line.brand = had.brand;
      if (Number(r[total]) === shown.total) Object.assign(line, { qty: had.qty, sets: had.sets });
      if (remark === words(shown.remark) && !own1) Object.assign(line, { note: had.note, buyNote: had.buyNote });
    }
    // Dòng người dùng tự thêm vào file: xuống dòng trong ô tên là quy cách, như cách app ghi.
    if (own && !had?.shown) { const [first, ...rest] = words(r[name]).split('\n'); Object.assign(line, { name: first, spec: rest.join('\n') }); }
    const extra = { link: typeof maker.hyperlink === 'string' ? maker.hyperlink : '', marked: isMarked(ws.getCell(row + 1, 1)), image, line: own ? line : { buyNote: line.buyNote } };
    const members = had?.shown && Array.isArray(had.members) && words(r[code]) === words(had.code) && had.members.filter((m) => m && typeof m.name === 'string');
    if (!members?.length) return [{ row, r, extra }];
    // Một dòng cho cả bộ: tách ra từng món như lúc xuất, ô nào đã sửa trong Excel thì áp cho cả bộ.
    const [n, came, note1] = [Number(r[total]), Number(r[issued]) || 0, line.note !== had.note || line.buyNote !== had.buyNote];
    const [price, supplier] = prices.map((at) => (at === undefined ? undefined : r[at]));
    const newPrice = price !== undefined && (Number(price) || 0) !== (had.shown.price || 0);
    // Ngày về đã sửa trong Excel thì lấy ngày ở ô, còn không thì mỗi món giữ ngày của mình.
    const sameDay = came === (had.shown.issued || 0) && String(r[actualDate] ?? '').slice(0, 10) === (had.shown.actualDate || '');
    return members.map((m) => {
      const { actualDate: on = '', ...kept } = m;
      const { id, link, price: cost = 0, supplier: from = '', ...own1 } = kept;
      return { row, r, extra: { ...extra, link: typeof link === 'string' ? link : '', image: m.lead ? image : '', line: {
        contract: line.contract, ...own1, ...(sameDay ? { actualDate: on } : {}), sid: typeof id === 'string' ? id : '',
        ...(n === had.shown.total ? {} : { qty: n || 0, sets: 1 }), ...(came === (had.shown.issued || 0) ? {} : { issued: came }), ...(note1 && m.lead ? { note: line.note, buyNote: line.buyNote } : {}),
        ...(price === undefined ? {} : newPrice ? { bundled: true, price: m.lead ? Number(price) || 0 : 0 } : { price: cost }),
        ...(supplier === undefined ? {} : { supplier: words(supplier) === words(had.shown.supplier) ? from : words(supplier) }),
      } } };
    });
  }).flat();
  // Ảnh, ngày, dòng tô vàng theo từng dòng của phiếu, nên các mảng này dài bằng nhau.
  const [at, rows, extras] = [read.map((x) => x.row), read.map((x) => [...x.r]), read.map((x) => x.extra)];
  return { header, at, rows, extras, ...(own ? { own: true, uid: hidden(UID_CELL), title: hidden(TITLE_CELL) } : {}) };
}

/** File app xuất theo form cũ: lấy thêm link, tô vàng, ảnh và mã phiếu để đọc ngược không mất gì. */
function readOldForm(wb, sheet) {
  const ws = wb.getWorksheet(sheet.name);
  if (!hasHead(ws, OLD_COLUMNS)) return null;
  const at = (key) => OLD_COLUMNS.findIndex((c) => c.key === key);
  const images = new Map(ws.getImages().map((x) => [x.range.tl.nativeRow, x]));
  const extras = sheet.at.map((row) => {
    const note = ws.getCell(row + 1, at('note') + 1);
    const picture = images.get(row);
    return { link: typeof note.hyperlink === 'string' ? note.hyperlink : '', marked: isMarked(ws.getCell(row + 1, 1)), image: pictureOf(wb, picture?.range.tl.nativeCol === at('image') && picture) };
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
    // File đã qua phần mềm khác có thể ghi hình vẽ theo kiểu exceljs không hiểu: bỏ hình đó, vẫn đọc bảng.
    const { reconcile } = wb.xlsx;
    wb.xlsx.reconcile = function skipUnknown(model, options) {
      for (const [name, drawing] of Object.entries(model.drawings || {})) if (!drawing) model.drawings[name] = { anchors: [] };
      return reconcile.call(this, model, options);
    };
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
  const extra = wb && (readForm(wb, best) || readOldForm(wb, best));
  // Phiếu tự điền vào mẫu vẫn qua bước xem lại, nên chỉ lấy thông tin đầu phiếu.
  return { ...best, ...extra };
}

/** Dòng tổng ở cuối bảng. Phải khớp cả câu, vì "Công tắc", "Cổng mạng" là tên hàng. */
const SUM_ROW = /^(tong|cong|total|sum|(tong )?cong( tien hang)?|tong (so( luong)?|tien)( hang)?|grand total|sub ?total)\s*[:.]?$/;
/** Các dòng hàng trong file phiếu giao của nhà cung cấp: [{ name, code, brand, spec, unit, qty, sid }]. Không trả giá. Bỏ dòng tổng cộng và dòng không có cả mã lẫn số lượng. */
export function slipLines({ rows, map, extras, cut }) {
  if (!('name' in map) && !('code' in map)) throw new HttpError(400, 'File không có cột tên hàng hay mã hàng nên app không đọc được. Hãy nhập tay.');
  const lines = toLines(rows, map, extras).filter(({ line, skip }) => !skip && !SUM_ROW.test(fold(line.name))).map(({ line }) => {
    const { name, code, brand, spec, unit, sid = '' } = line;
    return { name, code, brand, spec, unit: fold(unit).trim() === 'chiec' ? 'Cái' : unit, sid, qty: Math.round((Number(line.qty) || 0) * (Number(line.sets) || 1) * 1e6) / 1e6 };
  });
  if (!lines.length) throw new HttpError(400, 'File không có dòng hàng nào. Hãy nhập tay.');
  return { lines, cut };
}
