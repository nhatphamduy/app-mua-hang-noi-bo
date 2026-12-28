import ExcelJS from 'exceljs';
import { groupItems } from '../public/group-items.js';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { COLUMNS, COMPANY, PRICE_COLUMNS, REQUEST_TYPES, linkText } from './form.js';
import { costOf, fromStock, total } from '../public/status.js';
import { fullSets, membersOf, setKey, setName } from '../public/sets.js';

/** Ô ở sheet ẩn giữ mã phiếu và tên phiếu; form chung không có chỗ ghi tên phiếu. */
export const UID_CELL = 'D1';
export const TITLE_CELL = 'D2';
export const FONT = 'Times New Roman';
export const SIZE = 11;
// Màu lấy theo logo. In đen trắng thì tiêu đề vẫn đọc rõ.
export const NAVY = 'FF2B3990';
const GREY = 'FF595959';
const edge = (argb, style = 'thin') => ({ style, color: { argb } });
const all = (side) => ({ top: side, left: side, bottom: side, right: side });
export const BORDER = all(edge('FFB4B9CC'));
const HEAD_BORDER = all(edge('FF8E97C4'));
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEADER_FILL = fill(NAVY);
export const SUB_FILL = fill('FFE6E9F5');
export const MARK_FILL = fill('FFFFFF00');
const LINK_FONT = { name: FONT, size: SIZE, underline: true, color: { argb: 'FF0563C1' } };
const LINE_HEIGHT = 15;
const HEADER_ROW = 14;
const FIRST_ROW = 16;

export const letterOf = (n) => (n > 26 ? letterOf(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

export const toDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? new Date(`${iso}T00:00:00Z`) : null);
const positive = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

/** Dòng để trống ngày giao, kiểu đề xuất, mã hợp đồng thì lấy theo thông tin chung của phiếu. */
export function resolveLine(line, header) {
  const qty = positive(line.qty, 0);
  const sets = positive(line.sets, 1);
  return {
    ...line,
    qty,
    sets,
    total: qty * sets,
    deliveryDate: line.deliveryDate || header.deliveryDate || '',
    type: line.type || header.type || '',
    contract: line.contract || header.contract || '',
    price: positive(line.price, 0),
    cost: costOf(line),
  };
}

export const safeName = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 120);
const MAX_PO = 3;
/** Mã PO để ghi vào tên file: "123" thành "PO123", đã có chữ sẵn ("PO 123", "HD-9") thì giữ. Nhiều hơn ba mã thì ghi mã đầu và số mã còn lại. */
function poName(header, lines) {
  const all = lines.filter((l) => l.name).map((l) => resolveLine(l, header).contract);
  const codes = [...new Set((all.length ? all : [header.contract || '']).map((c) => c.replace(/^po\s*:?\s*(?=\d)/i, 'PO').replace(/^(?=\d)/, 'PO').replace(/\s+/g, ' ').trim()).filter(Boolean))];
  return safeName(codes.length > MAX_PO ? `${codes[0]} và ${codes.length - 1} mã khác` : codes.join(' '));
}
/** Tên file phiếu đề nghị: "DNMH 251226 Tên dự án PO123.xlsx". Ngày trên phiếu, viết liền ngày tháng năm. Phiếu chưa có mã PO thì dừng ở tên dự án. */
export function fileName({ header, lines }) {
  const [, y, m, d] = /^\d\d(\d\d)-(\d\d)-(\d\d)$/.exec(header.date || '') || [];
  const project = safeName((header.project || 'Chưa đặt tên').replace(/\s+/g, ' '));
  return `${['DNMH', d && `${d}${m}${y}`, project, poName(header, lines)].filter(Boolean).join(' ')}.xlsx`;
}

/** Bề rộng gần đúng của chữ, tính theo đơn vị độ rộng cột: chữ hoa rộng hơn, khoảng trắng hẹp hơn. */
const textWidth = (s) => [...s].reduce((n, c) => n + (c === ' ' ? 0.55 : /[\p{Lu}@%]/u.test(c) ? 1.4 : /\d/.test(c) ? 1.05 : 0.95), 0);
/** Số dòng chữ khi ngắt theo từ trong ô rộng width. Từ dài hơn ô thì bị cắt sang dòng sau. */
function wrapped(value, width) {
  return String(value ?? '').split('\n').reduce((sum, part) => {
    let used = 0;
    let count = 1;
    for (const word of part.split(/(?<=[\s-])/)) {
      const w = textWidth(word);
      if (used && used + w > width) { count += 1; used = 0; }
      used += w;
      if (used > width) { count += Math.ceil(used / width) - 1; used %= width; }
    }
    return sum + count;
  }, 0);
}
/** Đặt ảnh vừa khung ô, giữ tỉ lệ, canh giữa. col, colWidth: cột đặt ảnh. Trả về true nếu có ảnh. */
export function placeImage(wb, ws, imageDir, name, row, height, added, col, colWidth) {
  const size = /_(\d+)x(\d+)\.(png|jpe?g)$/.exec(name);
  const file = path.join(imageDir, path.basename(name));
  if (!size || !existsSync(file)) return false;
  const boxW = colWidth * 7 + 5;
  const boxH = (height * 4) / 3;
  const scale = Math.min((boxW - 12) / size[1], (boxH - 12) / size[2]);
  const width = size[1] * scale;
  const h = size[2] * scale;
  // Nhiều dòng chung một ảnh thì file chỉ chứa ảnh đó một lần.
  if (!added.has(name)) added.set(name, wb.addImage({ buffer: readFileSync(file), extension: size[3] === 'png' ? 'png' : 'jpeg' }));
  ws.addImage(added.get(name), {
    tl: {
      nativeCol: col,
      nativeColOff: Math.round(((boxW - width) / 2) * 9525),
      nativeRow: row - 1,
      nativeRowOff: Math.round(((boxH - h) / 2) * 9525),
    },
    ext: { width, height: h },
    editAs: 'oneCell',
  });
  return true;
}

/** Khổ A4 ngang, vừa bề rộng trang, tiêu đề bảng lặp lại và có số trang. */
export const page = (printTitlesRow) => ({
  pageSetup: {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow,
    margins: { left: 0.4, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 },
  },
  headerFooter: { oddFooter: `&R&"${FONT},Italic"&9Trang &P/&N` },
});

/** Ô "Quản lý xác nhận" ghi chú riêng của món: ghi chú của người đề nghị, rồi ghi chú của người mua. */
export const BUYER_PREFIX = 'Người mua: ';
export const remarkOf = (l) => [l.note, l.buyNote && `${BUYER_PREFIX}${l.buyNote}`].filter(Boolean).join('\n');
/** Món không có mã thì phải ghi quy cách mới biết là món gì; món có mã thì chỉ ghi tên, như mẫu. */
const nameCell = (l) => (l.code || !l.spec ? l.name : `${l.name}\n${l.spec}`);
const makerCell = (l) => l.brand || (l.link ? URL.parse(l.link)?.hostname.replace(/^www\./, '') || 'Link' : '');
const PO = 'PO : ';
export const contractCell = (contract) => (/^po(?![a-z])/i.test(contract) ? contract : `${PO}${contract}`);

/** Dữ liệu form không có chỗ ghi, nằm ở cột ẩn này trên chính dòng đó, nên chèn, xóa hay sắp xếp dòng trong Excel vẫn đi theo món. */
export const DATA_COLUMN = 20;
/** Ô ở sheet ẩn đánh dấu file theo form này. */
export const FORM_CELL = 'D3';
export const FORM_VERSION = 2;

const FORM_SIZE = 13;
const FORM_LINE = 17;
const FORM_ROW = 30;
const FORM_FILL = fill('FFC6E0B4');
const WHITE = fill('FFFFFFFF');
const BLACK = all(edge('FF000000'));
const POINTS = 0.75;
/** Số dòng chữ cỡ 13 trong ô rộng width. */
const formLines = (value, width) => wrapped(value, (width - 1) * (SIZE / FORM_SIZE));

/**
 * Vừa bề ngang trang như mẫu. Phần dư sang trang mới chưa tới một phần năm trang (thường chỉ còn chữ ký) thì ép về số trang chẵn, kẻo chữ ký nằm lẻ một mình.
 * Excel bỏ qua dấu ngắt trang tay khi đang bật "vừa bề ngang", nên phải tính trước như thế này.
 */
function pagesFor(ws, table, lastRow) {
  const { left, right, top, bottom } = ws.pageSetup.margins;
  const wide = table.reduce((n, c) => n + (c.hidden ? 0 : c.width * 7 * POINTS), 0);
  const room = (595 - (top + bottom) * 72) / Math.min(1, (842 - (left + right) * 72) / wide);
  const head = ws.getRow(HEADER_ROW).height + ws.getRow(HEADER_ROW + 1).height;
  let tall = 0;
  for (let r = 1; r <= lastRow; r += 1) tall += ws.getRow(r).height || 16.5;
  if (tall <= room) return 0;
  const whole = Math.floor((tall - head) / (room - head));
  const over = tall - head - whole * (room - head);
  return over < room * 0.2 ? whole : 0;
}

const partsText = (members) => members.map((l) => (l.lead ? 'động cơ' : l.name.replace(/ servo.*$/i, '').toLowerCase())).join(', ');
/**
 * Các dòng sẽ in: { raw, members }. Bình thường mỗi món một dòng. Phiếu chọn "một dòng cả bộ" thì members là các món của bộ và raw là dòng chung.
 * Các món trong bộ khác số lượng, khác ngày giao, hay có món lấy kho thì vẫn in từng món, vì một dòng không nói đúng được.
 */
function formRows(lines, header) {
  if (header.setRows !== 'one') return lines.map((raw) => ({ raw }));
  return lines.flatMap((raw) => {
    if (!raw.set) return [{ raw }];
    const members = membersOf(lines, raw);
    const alike = (of) => new Set(members.map(of)).size === 1;
    if (![total, fromStock, (l) => l.deliveryDate || '', (l) => l.type || '', (l) => l.contract || ''].every(alike)) return [{ raw }];
    if (raw !== members[0]) return [];
    const same = (key) => (members.every((l) => (l[key] || '') === (raw[key] || '')) ? raw[key] : '');
    return [{ members, raw: {
      ...raw, name: setName(raw), code: members.map((l) => l.code || l.name).join('\n'), spec: '', emcCode: '', unit: 'Bộ', qty: total(raw), sets: 1, issued: fullSets(members), actualDate: fullSets(members) > 0 ? members.map((l) => l.actualDate || '').sort().at(-1) : '', marked: members.every((l) => l.marked),
      price: raw.bundled ? raw.price : members.every((l) => l.price > 0) ? members.reduce((n, l) => n + l.price, 0) : 0, bundled: true, lead: true, supplier: same('supplier'), brand: same('brand') || raw.brand,
      note: [...new Set(members.map((l) => l.note).filter(Boolean))].join('\n'), buyNote: [...new Set(members.map((l) => l.buyNote).filter(Boolean))].join('\n'),
    } }];
  });
}
/** Dữ liệu của một món không có chỗ trên form. withPrice: file kèm giá thì mới được ghi giá, kể cả ở cột ẩn. */
const hiddenOf = (l, withPrice) => ({
  name: l.name, code: l.code || '', brand: l.brand || '', spec: l.spec || '', qty: positive(l.qty, 0), sets: positive(l.sets, 1), ...(l.sid ? { id: l.sid } : {}), note: l.note || '', buyNote: l.buyNote || '',
  set: l.set || '', ...(l.set ? { lead: Boolean(l.lead), ...(withPrice ? { bundled: Boolean(l.bundled) } : {}) } : {}),
});

/** Phiếu đề nghị mua hàng theo đúng form mẫu của công ty. */
export async function buildWorkbook({ uid, header, lines: all }, { imageDir, logoPath, withPrice = false }) {
  const table = withPrice ? [...COLUMNS, ...PRICE_COLUMNS] : COLUMNS;
  const rows = formRows(all, header);
  const lines = rows.map((x) => x.raw);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đề nghị mua hàng', {
    views: [{ style: 'pageBreakPreview', zoomScale: 85, zoomScaleNormal: 85 }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEADER_ROW}:${HEADER_ROW + 1}`,
      margins: { left: 0.59, right: 0.39, top: 0.2, bottom: 0.2, header: 0, footer: 0 },
    },
  });
  const formEnd = letterOf(COLUMNS.length);
  const last = letterOf(table.length);
  const at = (key) => table.findIndex((c) => c.key === key) + 1;
  table.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; if (c.hidden) ws.getColumn(i + 1).hidden = true; });
  ws.getColumn(DATA_COLUMN).hidden = true;

  // Danh sách chọn "Kiểu đề xuất" nằm ở sheet ẩn như form gốc.
  const lists = wb.addWorksheet('Sheet1', { state: 'hidden' });
  REQUEST_TYPES.forEach((t, i) => { lists.getCell(`A${i + 2}`).value = t; });

  // Mã phiếu: khi đọc ngược file, app nhận ra đây là phiếu nào.
  lists.getCell(FORM_CELL).value = FORM_VERSION;
  if (uid) lists.getCell(UID_CELL).value = uid;
  if (header.title) lists.getCell(TITLE_CELL).value = header.title;

  const put = (range, value, font = {}, alignment = {}) => {
    const [first, end] = range.split(':');
    if (end) ws.mergeCells(range);
    const cell = ws.getCell(first);
    cell.value = value;
    cell.font = { name: FONT, size: FORM_SIZE, ...font };
    cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true, ...alignment };
    return cell;
  };
  const center = { horizontal: 'center', vertical: 'middle' };

  // Phần đầu phiếu
  const heights = { 1: 14.85, 2: 20.1, 3: 17.25, 4: 20.1, 5: 9.95, 6: 16.5, 7: 16.5, 8: 16.5, 9: 22.5, 10: 22.5, 11: 22.5, 12: 22.5, 13: 20.25, 14: 55.5, 15: 17.25 };
  for (const [r, h] of Object.entries(heights)) ws.getRow(Number(r)).height = h;
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), {
    tl: { nativeCol: 0, nativeColOff: 76200, nativeRow: 0, nativeRowOff: 57149 },
    ext: { width: 262.7, height: 53 }, editAs: 'oneCell',
  });
  put(`E1:${formEnd}2`, COMPANY.name, { size: 14, bold: true }, { vertical: 'middle' });
  put(`E3:${formEnd}3`, COMPANY.address);
  put(`A4:${formEnd}6`, 'PHIẾU ĐỀ NGHỊ MUA HÀNG', { size: 18, bold: true }, center);
  const [y, m, d] = (header.date || '').split('-');
  put('E7:M7', y ? `Ngày ${d} Tháng ${m} Năm ${y}` : 'Ngày      Tháng      Năm', { italic: true });
  put('E8:M8', `Số: ${header.number || ''}`.trim(), { italic: true });
  put('A9:M9', `Họ và tên người đề xuất: ${header.requester || ''}`.trim());
  put('A10:M10', `Chức Vụ: ${header.position || ''}`.trim());
  put('A11:M11', `Bộ phận quản lý: ${header.department || ''}`.trim());
  put('A12:M12', `Dự án: ${header.project || ''}`.trim(), { bold: true });
  if (withPrice) put(`N12:${last}12`, `Tổng tiền: ${all.reduce((n, l) => n + costOf(l), 0).toLocaleString('vi-VN')} đ`, { bold: true }, { horizontal: 'right' });

  // Tiêu đề bảng: hàng trên nền xanh, hàng dưới ghi ký hiệu cột hoặc tên phụ.
  table.forEach((c, i) => {
    const top = ws.getCell(HEADER_ROW, i + 1);
    const sub = ws.getCell(HEADER_ROW + 1, i + 1);
    top.value = c.group || c.title;
    sub.value = (c.group ? c.sub : c.letter) || null;
    for (const cell of [top, sub]) Object.assign(cell, { font: { name: FONT, size: FORM_SIZE, bold: true }, alignment: { ...center, wrapText: cell === top }, border: BLACK, fill: cell === top ? FORM_FILL : WHITE });
  });
  for (let i = 0; i < table.length; ) {
    let end = i;
    while (table[i].group && table[end + 1]?.group === table[i].group) end += 1;
    if (end > i) ws.mergeCells(HEADER_ROW, i + 1, HEADER_ROW, end + 1);
    i = end + 1;
  }

  // Các dòng thiết bị, rồi hai dòng trống và một dòng cao hơn như mẫu.
  const added = new Map();
  const PADS = 2;
  const tail = FIRST_ROW + lines.length + PADS;
  const contracts = new Set(lines.map((l) => resolveLine(l, header).contract));
  const oneContract = contracts.size <= 1;
  for (let i = 0; i < lines.length + PADS + 1; i += 1) {
    const r = FIRST_ROW + i;
    const row = ws.getRow(r);
    const raw = lines[i];
    const line = raw && resolveLine(raw, header);
    const { members } = rows[i] || {};
    const mates = raw?.set && !members ? membersOf(all, raw) : [];
    // Dòng của bộ nói rõ nó đi với món nào, để người mua không đặt thiếu hay đặt nhầm.
    const belongs = members ? `Gồm: ${partsText(members)}` : !mates.length ? '' : raw.lead ? (withPrice && raw.bundled ? `Giá cả bộ: ${partsText(mates)}` : '') : `Đi cùng ${mates[0].code || mates[0].name}`;
    const shown = line && { ...line, index: i + 1, name: [members ? line.name : nameCell(line), belongs].filter(Boolean).join('\n'), brand: makerCell(line), remark: remarkOf(raw), note: null, contract: oneContract ? null : contractCell(line.contract) };
    table.forEach((c, ci) => {
      const cell = row.getCell(ci + 1);
      cell.font = { name: FONT, size: FORM_SIZE };
      cell.alignment = { ...center, horizontal: c.align || 'center', wrapText: true };
      cell.border = BLACK;
      cell.fill = line?.marked ? MARK_FILL : WHITE;
      if (c.date) cell.numFmt = 'dd/mm/yyyy';
      if (c.money) cell.numFmt = '#,##0';
      if (c.align === 'left') cell.numFmt = '_(@_)';
      if (!line) return;
      if (c.date) cell.value = toDate(line[c.key]);
      // Hàng lấy kho không tính tiền. Thành tiền là công thức để sửa số lượng trong Excel thì tự tính lại.
      else if (c.key === 'cost') cell.value = line.cost > 0 ? { formula: `${letterOf(at('price'))}${r}*${letterOf(at('total'))}${r}`, result: line.cost } : null;
      else cell.value = shown[c.key] || (c.key === 'total' ? 0 : null);
      if (c.key === 'brand' && line.link) {
        cell.value = { text: shown.brand, hyperlink: line.link };
        cell.font = { name: 'Arial', size: 10, underline: true, color: { argb: 'FF0563C1' } };
      }
    });
    row.getCell(at('type')).dataValidation = {
      type: 'list', allowBlank: true, showErrorMessage: true,
      formulae: [`Sheet1!$A$2:$A$${REQUEST_TYPES.length + 1}`],
    };
    if (!line) { row.height = r === tail ? 42 : FORM_ROW; continue; }
    const most = Math.max(...table.filter((c) => !c.hidden && typeof shown[c.key] === 'string' && !c.date).map((c) => formLines(shown[c.key], c.width)));
    row.height = Math.min(400, Math.max(FORM_ROW, most * FORM_LINE));
    const picture = Boolean(line.image) && placeImage(wb, lists, imageDir, line.image, i + 1, 60, added, 5, 12);
    row.getCell(DATA_COLUMN).value = JSON.stringify({
      ...hiddenOf(raw, withPrice), image: picture ? i + 1 : 0,
      // Một dòng cho cả bộ: giữ đủ từng món để mở lại file thì tách ra như cũ. Ảnh của món đi kèm không vào file, máy có danh mục tự lấy lại.
      ...(members ? { members: members.map((l) => ({ ...hiddenOf(l, withPrice), unit: l.unit || '', emcCode: l.emcCode || '', issued: l.issued || 0, actualDate: l.actualDate || '', link: l.link || '', ...(withPrice ? { price: l.price || 0, supplier: l.supplier || '' } : {}) })) } : {}),
      shown: { name: shown.name, brand: shown.brand, total: line.total, remark: shown.remark, issued: line.issued || 0, ...(members ? { actualDate: line.actualDate || '' } : {}), ...(withPrice ? { price: line.price || 0, supplier: line.supplier || '' } : {}) },
    });
  }

  // "Note" là một ô cho cả phiếu, "Mã hợp đồng" cũng vậy khi mọi món chung hợp đồng.
  const end = tail + 4;
  const noteCol = letterOf(at('note'));
  const poCol = letterOf(at('contract'));
  put(`${noteCol}${FIRST_ROW}:${noteCol}${tail - 1}`, header.note || null, {}, { horizontal: 'center' });
  const space = () => { let n = 0; for (let r = FIRST_ROW; r < tail; r += 1) n += ws.getRow(r).height; return n; };
  const missing = formLines(header.note, 28.43) * FORM_LINE + 6 - space();
  if (missing > 0) ws.getRow(tail - 1).height = Math.min(400, FORM_ROW + missing);
  put(`${poCol}${oneContract ? FIRST_ROW : tail - PADS}:${poCol}${end}`, oneContract ? contractCell([...contracts][0] || header.contract || '') : null, {}, center);

  // Chữ ký
  const blocks = [['A', 'B', 'Người lập phiếu', header.requester], ['G', 'H', 'Người kiểm tra', header.checker], ['L', 'N', 'Người duyệt', header.approver]];
  for (let r = tail + 1; r <= end; r += 1) ws.getRow(r).height = 42;
  for (const [a, b, title, person] of blocks) {
    put(`${a}${tail + 1}:${b}${tail + 1}`, title, { bold: true }, { ...center, wrapText: false });
    put(`${a}${tail + 2}:${b}${tail + 2}`, '(Ký, họ tên)', { italic: true }, { ...center, wrapText: false });
    put(`${a}${tail + 4}:${b}${tail + 4}`, person || null, {}, { ...center, wrapText: false });
  }
  ws.pageSetup.printArea = `A1:${last}${end}`;
  ws.pageSetup.fitToHeight = pagesFor(ws, table, end);
  return wb;
}

/**
 * Ghi một bảng: tiêu đề ở dòng headRow rồi tới các dòng. columns: [tiêu đề, độ rộng, canh, { bold, format }].
 * rows: { values, mark, height }, giá trị là ô của exceljs. Dòng cao theo chữ dài nhất, ít nhất là height.
 */
export function writeTable(ws, columns, rows, headRow = 1) {
  columns.forEach(([, width], i) => { ws.getColumn(i + 1).width = width; });
  const head = ws.getRow(headRow);
  head.height = 34;
  columns.forEach(([title], i) => Object.assign(head.getCell(i + 1), {
    value: title, font: { name: FONT, size: SIZE, bold: true, color: { argb: 'FFFFFFFF' } }, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, border: HEAD_BORDER, fill: HEADER_FILL,
  }));
  rows.forEach(({ values, mark, height = 0 }, n) => {
    const row = ws.getRow(headRow + 1 + n);
    columns.forEach(([, , align, { bold, format } = {}], i) => {
      const cell = row.getCell(i + 1);
      cell.value = values[i] ?? null;
      cell.font = values[i]?.hyperlink ? LINK_FONT : { name: FONT, size: SIZE, bold: Boolean(bold) };
      cell.alignment = { horizontal: align || 'left', vertical: 'middle', wrapText: true, indent: align === 'center' ? 0 : 1 };
      cell.border = BORDER;
      if (format) cell.numFmt = format;
      if (mark) cell.fill = MARK_FILL;
    });
    const most = Math.max(...columns.map(([, width], i) => (typeof values[i] === 'string' ? wrapped(values[i], width - 2.5) : 1)));
    row.height = Math.min(400, Math.max(24, height, most * LINE_HEIGHT + 8));
  });
}
const DAY = { format: 'dd/mm/yyyy' };
export const linkCell = (link) => (link ? { text: linkText(link), hyperlink: link } : null);

const BUY_COLUMNS = [
  ['STT', 6, 'center'], ['Tên thiết bị, hàng hóa', 34, '', { bold: true }], ['Mã hàng', 26], ['Hãng', 15, 'center'], ['Quy cách', 44], ['Đơn vị', 9, 'center'], ['Số lượng cần', 11, 'center', { bold: true }], ['Cần trước ngày', 14, 'center', DAY], ['Phiếu', 14, 'center'], ['Link', 28],
];
/** Danh sách cần mua gom từ nhiều phiếu. Không ghi tên dự án và giá. */
export async function buildBuyList(groups) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cần mua', { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }], ...page('1:1') });
  writeTable(ws, BUY_COLUMNS, groups.flatMap((g) => g.items).map((x, i) => ({
    values: [i + 1, x.name, x.code, x.brand, x.spec, x.unit, x.left, toDate(x.due), [...new Set(x.lines.map((l) => `#${l.requestId}`))].join(', '), linkCell(x.link)],
  })));
  return wb;
}

const byCode = (a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'vi');
const ORDER_COLUMNS = [
  ['STT', 6, 'center'], ['Tên thiết bị, hàng hóa', 34, '', { bold: true }], ['Mã hàng', 26], ['Hãng', 15, 'center'], ['Quy cách', 40], ['Đơn vị', 9, 'center'],
  ['Số lượng', 11, 'center', { bold: true }], ['Đơn giá (đ)', 16, 'right', { format: '#,##0' }], ['Thành tiền (đ)', 18, 'right', { format: '#,##0', bold: true }],
];
/**
 * File đơn đặt hàng để gửi nhà cung cấp. Không ghi tên dự án, người đề nghị, số phiếu và ghi chú nội bộ của phiếu.
 * order.note là ghi chú viết cho nhà cung cấp. Cùng món ở nhiều phiếu thì gộp một dòng, khác giá thì để riêng.
 */
export function buildOrder(order, { logoPath, withPrice = true }) {
  // Thủ kho xuất đơn để đối chiếu hàng về thì file không có hai cột tiền và dòng cộng.
  const columns = withPrice ? ORDER_COLUMNS : ORDER_COLUMNS.slice(0, -2);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đơn đặt hàng', { views: [{ showGridLines: false, zoomScale: 90 }], ...page('11:11') });
  const last = letterOf(columns.length);
  const put = (range, value, font = {}, alignment = {}) => {
    const [first, end] = range.split(':');
    if (end) ws.mergeCells(range);
    Object.assign(ws.getCell(first), { value, font: { name: FONT, size: SIZE, ...font }, alignment: { horizontal: 'left', vertical: 'middle', wrapText: true, ...alignment } });
  };
  const center = { horizontal: 'center' };
  const HEAD = 11;
  // Bộ một giá: một dòng cho cả bộ có giá, ngay dưới là từng món không ghi giá. Bộ giống nhau, cùng giá ở nhiều phiếu thì cộng lại.
  const inBundle = (l) => l.set && l.bundled;
  const sets = new Map();
  for (const members of Map.groupBy(order.lines.filter(inBundle), (l) => `${l.requestId}|${l.set}`).values()) {
    const key = `${setKey(members)}|${members.find((l) => l.lead).price}`;
    const sorted = members.toSorted(byCode);
    if (sets.has(key)) sets.get(key).forEach((l, i) => { l.qty += sorted[i].qty; });
    else sets.set(key, sorted.map((l) => ({ ...l })));
  }
  const bundles = [...sets.values()].map((members) => ({ members, lead: members.find((l) => l.lead) })).sort((a, b) => a.lead.name.localeCompare(b.lead.name, 'vi')).flatMap(({ members, lead }) => [
    { name: setName(lead), code: '', brand: lead.brand, spec: `${withPrice ? 'Giá cho cả bộ' : 'Cả bộ'} ${members.length} món`, unit: 'Bộ', left: lead.qty, price: lead.price },
    ...[lead, ...members.filter((l) => l !== lead)].map((l) => ({ name: `   ${l.name}`, code: l.code, brand: l.brand, spec: l.spec, unit: l.unit, left: l.qty, part: true }))]);
  const loose = [...Map.groupBy(order.lines.filter((l) => !inBundle(l)), (l) => l.price)].flatMap(([price, lines]) => groupItems(lines.map((l) => ({ ...l, left: l.qty, due: '' })), 'all').flatMap((g) => g.items).map((x) => ({ ...x, price })))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code));
  const items = [...bundles, ...loose];
  let number = 0;
  const money = (x) => (x.part ? 0 : Math.round(x.price * x.left));
  writeTable(ws, columns, items.map((x, i) => ({
    values: [x.part ? null : (number += 1), x.name, x.code, x.brand, x.spec, x.unit, x.left, x.part ? 'trong giá bộ' : x.price || null, x.price ? { formula: `ROUND(G${HEAD + 1 + i}*H${HEAD + 1 + i},0)`, result: money(x) } : null],
  })), HEAD);
  for (const [r, height] of [[1, 18], [2, 18], [3, 18], [4, 10], [5, 30], [6, 18], [7, 8], [8, 22], [9, order.note ? Math.min(200, Math.max(22, wrapped(order.note, 140) * LINE_HEIGHT + 8)) : 22], [10, 8]]) ws.getRow(r).height = height;
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), { tl: { nativeCol: 0, nativeColOff: 47625, nativeRow: 0, nativeRowOff: 76200 }, ext: { width: 277, height: 56 }, editAs: 'oneCell' });
  put(`D1:${last}2`, COMPANY.name, { size: 15, bold: true, color: { argb: NAVY } }, { horizontal: 'right', vertical: 'bottom' });
  put(`D3:${last}3`, COMPANY.address, { color: { argb: GREY } }, { horizontal: 'right' });
  for (let i = 1; i <= columns.length; i += 1) ws.getCell(3, i).border = { bottom: edge(NAVY, 'medium') };
  put(`A5:${last}5`, 'ĐƠN ĐẶT HÀNG', { size: 20, bold: true, color: { argb: NAVY } }, center);
  const [y, m, d] = order.date.split('-');
  // Đơn đã sửa món hay giá thì ghi rõ, để nhà cung cấp phân biệt với file đã nhận trước đó.
  const edited = order.edits?.at(-1)?.at;
  put(`A6:${last}6`, `Số: ${order.number}     Ngày ${d} tháng ${m} năm ${y}${edited ? `     (sửa ngày ${new Date(edited).toLocaleDateString('en-GB')})` : ''}`, { italic: true }, center);
  const info = (range, label, value) => {
    put(range, { richText: [{ text: `${label}: `, font: { name: FONT, size: 12, color: { argb: GREY } } }, { text: value || '', font: { name: FONT, size: 12, bold: true } }] }, {}, { indent: 1 });
    const [a, b] = range.split(':').map((x) => ws.getCell(x));
    for (let c = a.col; c <= b.col; c += 1) ws.getCell(a.row, c).border = BORDER;
  };
  info('A8:E8', 'Nhà cung cấp', order.supplier);
  info(`F8:${last}8`, 'Ngày giao hẹn', order.due.split('-').reverse().join('/'));
  info(`A9:${last}9`, 'Ghi chú', order.note);

  const end = HEAD + items.length;
  const priced = items.some((x) => x.price > 0);
  const foot = withPrice ? end + 1 : end - 1;
  if (withPrice) {
    ws.getRow(foot).height = 26;
    put(`A${foot}:H${foot}`, items.some((x) => !x.part && !(x.price > 0)) && priced ? 'Cộng (chưa gồm món chưa có đơn giá)' : 'Cộng', { bold: true, color: { argb: NAVY } }, { horizontal: 'right', indent: 1 });
    put(`${last}${foot}`, priced ? { formula: `SUM(I${HEAD + 1}:I${end})`, result: items.reduce((n, x) => n + money(x), 0) } : null, { bold: true, color: { argb: NAVY } }, { horizontal: 'right', indent: 1 });
    for (let i = 1; i <= ORDER_COLUMNS.length; i += 1) Object.assign(ws.getCell(foot, i), { border: BORDER, fill: SUB_FILL });
    ws.getCell(foot, ORDER_COLUMNS.length).numFmt = '#,##0';
    put(`A${foot + 1}:${last}${foot + 1}`, 'Đơn giá và thành tiền chưa gồm thuế.', { italic: true, color: { argb: GREY } }, { horizontal: 'right' });
  }
  const sign = foot + 2;
  [36, 18, 70].forEach((height, i) => { ws.getRow(sign + i).height = height; });
  for (const [a, b, title] of [['A', 'C', 'Bên đặt hàng'], ['F', last, 'Nhà cung cấp']]) {
    put(`${a}${sign}:${b}${sign}`, title, { size: 12, bold: true }, { ...center, vertical: 'bottom' });
    put(`${a}${sign + 1}:${b}${sign + 1}`, '(Ký, họ tên)', { italic: true, color: { argb: GREY } }, center);
  }
  ws.pageSetup.printArea = `A1:${last}${sign + 2}`;
  return wb;
}
