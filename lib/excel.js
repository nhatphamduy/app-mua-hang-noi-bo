import ExcelJS from 'exceljs';
import { groupItems } from '../public/group-items.js';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { COLUMNS, COMPANY, PRICE_COLUMNS, REQUEST_TYPES, linkText } from './form.js';
import { costOf } from '../public/status.js';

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
const MIN_ROW_HEIGHT = 30;
const IMAGE_ROW_HEIGHT = 86;
const HEADER_ROW = 14;
const FIRST_ROW = 16;

export const letterOf = (n) => (n > 26 ? letterOf(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const columnLetter = (key) => letterOf(COLUMNS.findIndex((c) => c.key === key) + 1);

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
    note: [line.note, linkText(line.link)].filter(Boolean).join('\n'),
  };
}

export const safeName = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 120);
export function fileName(header) {
  const day = (header.date || '').replaceAll('-', '');
  const project = safeName(header.project || 'Chưa đặt tên');
  return `${day ? `[${day}] ` : ''}${project}-DNMH.xlsx`;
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
function rowHeight(row, table) {
  const most = Math.max(...table.filter((c) => c.wrap).map((c) => wrapped(row[c.key], c.width - (c.align ? 1 : 2.5))));
  return Math.min(400, Math.max(row.image ? IMAGE_ROW_HEIGHT : MIN_ROW_HEIGHT, most * LINE_HEIGHT + 8));
}

/** Đặt ảnh vừa khung ô, giữ tỉ lệ, canh giữa. col, colWidth: cột đặt ảnh, mặc định là cột ảnh của form. */
const IMAGE_COLUMN = COLUMNS.findIndex((c) => c.key === 'image');
export function placeImage(wb, ws, imageDir, name, row, height, added, col = IMAGE_COLUMN, colWidth = COLUMNS[col].width) {
  const size = /_(\d+)x(\d+)\.(png|jpe?g)$/.exec(name);
  const file = path.join(imageDir, path.basename(name));
  if (!size || !existsSync(file)) return;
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
}

/** Khổ A4 ngang, vừa bề rộng trang, tiêu đề bảng lặp lại và có số trang. */
export const page = (printTitlesRow) => ({
  pageSetup: {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow,
    margins: { left: 0.4, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 },
  },
  headerFooter: { oddFooter: `&R&"${FONT},Italic"&9Trang &P/&N` },
});

export async function buildWorkbook({ uid, header, lines }, { imageDir, logoPath, withPrice = false }) {
  const table = withPrice ? [...COLUMNS, ...PRICE_COLUMNS] : COLUMNS;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đề nghị mua hàng', { views: [{ showGridLines: false, zoomScale: 85 }], ...page(`${HEADER_ROW}:${HEADER_ROW + 1}`) });
  const last = letterOf(table.length);
  ws.columns = table.map((c) => ({ width: c.width }));

  // Danh sách chọn "Kiểu đề xuất" nằm ở sheet ẩn như form gốc.
  const lists = wb.addWorksheet('Sheet1', { state: 'hidden' });
  REQUEST_TYPES.forEach((t, i) => { lists.getCell(`A${i + 2}`).value = t; });

  // Mã phiếu: khi đọc ngược file, app nhận ra đây là phiếu nào.
  if (uid) lists.getCell(UID_CELL).value = uid;
  if (header.title) lists.getCell(TITLE_CELL).value = header.title;

  const put = (range, value, font = {}, alignment = {}) => {
    const [first, end] = range.split(':');
    if (end) ws.mergeCells(range);
    const cell = ws.getCell(first);
    cell.value = value;
    cell.font = { name: FONT, size: SIZE, ...font };
    cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true, ...alignment };
  };

  // Phần đầu phiếu
  const heights = { 1: 18, 2: 18, 3: 18, 4: 14, 5: 16, 6: 14, 7: 17, 8: 17, 9: 8, 10: 22, 11: 22, 12: withPrice ? 24 : 6, 13: withPrice ? 4 : 6, 14: 34, 15: 20 };
  for (const [r, h] of Object.entries(heights)) ws.getRow(Number(r)).height = h;
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), {
    tl: { nativeCol: 0, nativeColOff: 47625, nativeRow: 0, nativeRowOff: 76200 },
    ext: { width: 277, height: 56 }, editAs: 'oneCell',
  });
  put(`F1:${last}2`, COMPANY.name, { size: 15, bold: true, color: { argb: NAVY } }, { horizontal: 'right', vertical: 'bottom' });
  put(`F3:${last}3`, COMPANY.address, { color: { argb: GREY } }, { horizontal: 'right', vertical: 'middle' });
  // Kẻ một đường dưới tên công ty, ngăn phần đầu trang với nội dung phiếu.
  for (let i = 1; i <= table.length; i += 1) ws.getCell(3, i).border = { bottom: edge(NAVY, 'medium') };
  const center = { horizontal: 'center', vertical: 'middle' };
  put(`A4:${last}6`, 'PHIẾU ĐỀ NGHỊ MUA HÀNG', { size: 20, bold: true, color: { argb: NAVY } }, center);
  const [y, m, d] = (header.date || '').split('-');
  put(`A7:${last}7`, y ? `Ngày ${d} Tháng ${m} Năm ${y}` : 'Ngày      Tháng      Năm', { italic: true }, center);
  put(`A8:${last}8`, `Số: ${header.number || ''}`.trim(), { italic: true }, center);
  // Nhãn chữ thường, nội dung chữ đậm, nằm chung một ô để đọc ngược như form cũ.
  const info = (range, label, value) => {
    put(range, { richText: [{ text: `${label}: `, font: { name: FONT, size: 12, color: { argb: GREY } } }, { text: value || '', font: { name: FONT, size: 12, bold: true } }] }, { size: 12 }, { vertical: 'middle', indent: 1 });
    const [a, b] = range.split(':').map((x) => ws.getCell(x));
    for (let c = a.col; c <= b.col; c += 1) ws.getCell(a.row, c).border = BORDER;
  };
  info('A10:F10', 'Họ và tên người đề xuất', header.requester);
  info('A11:F11', 'Chức Vụ', header.position);
  info(`G10:${last}10`, 'Dự án', header.project);
  info(`G11:${last}11`, 'Bộ phận quản lý', header.department);

  if (withPrice) put(`L12:${last}12`, `Tổng tiền: ${lines.reduce((n, l) => n + costOf(l), 0).toLocaleString('vi-VN')} đ`, { size: 13, bold: true, color: { argb: NAVY } }, { horizontal: 'right', vertical: 'middle' });

  // Tiêu đề bảng. Cột không có tên phụ hay ký hiệu thì gộp hai hàng làm một.
  const subRow = HEADER_ROW + 1;
  table.forEach((c, i) => {
    const top = ws.getCell(HEADER_ROW, i + 1);
    const sub = ws.getCell(subRow, i + 1);
    const below = c.group ? c.sub : c.letter;
    top.value = c.group || c.title;
    if (below) sub.value = below;
    for (const cell of [top, sub]) {
      cell.alignment = { ...center, wrapText: true };
      cell.border = HEAD_BORDER;
    }
    top.font = { name: FONT, size: SIZE, bold: true, color: { argb: 'FFFFFFFF' } };
    top.fill = HEADER_FILL;
    if (below) {
      sub.font = { name: FONT, size: 10, bold: Boolean(c.group), italic: !c.group, color: { argb: NAVY } };
      sub.fill = SUB_FILL;
    } else ws.mergeCells(HEADER_ROW, i + 1, subRow, i + 1);
  });
  for (let i = 0; i < table.length; ) {
    let end = i;
    while (table[i].group && table[end + 1]?.group === table[i].group) end += 1;
    if (end > i) ws.mergeCells(HEADER_ROW, i + 1, HEADER_ROW, end + 1);
    i = end + 1;
  }

  // Các dòng thiết bị
  const added = new Map();
  lines.forEach((raw, i) => {
    const line = resolveLine(raw, header);
    const r = FIRST_ROW + i;
    const row = ws.getRow(r);
    row.height = rowHeight(line, table);
    table.forEach((c, ci) => {
      const cell = row.getCell(ci + 1);
      if (c.key === 'index') cell.value = i + 1;
      else if (c.key === 'total') {
        cell.value = { formula: `${columnLetter('qty')}${r}*${columnLetter('sets')}${r}`, result: line.total };
      } else if (c.money) {
        // Hàng lấy kho không tính tiền. Thành tiền là công thức để sửa số lượng trong Excel thì tự tính lại.
        const letter = (key) => letterOf(table.findIndex((x) => x.key === key) + 1);
        cell.value = c.key === 'price' ? line.price || null : line.cost > 0 ? { formula: `${letter('price')}${r}*${letter('total')}${r}`, result: line.cost } : null;
        cell.numFmt = '#,##0';
      } else if (c.date) {
        cell.value = toDate(line[c.key]);
        cell.numFmt = 'dd/mm/yyyy';
      } else if (c.key !== 'image') cell.value = line[c.key] || (c.number && c.key !== 'issued' ? 0 : null);
      if (c.key === 'note' && line.link) cell.value = { text: line.note, hyperlink: line.link };
      cell.font = { name: FONT, size: SIZE, bold: c.key === 'total' || c.key === 'name' };
      cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', wrapText: Boolean(c.wrap), indent: c.align === 'center' ? 0 : 1 };
      if (c.key === 'note' && line.link && !raw.note) cell.font = LINK_FONT;
      cell.border = BORDER;
      if (line.marked) cell.fill = MARK_FILL;
    });
    row.getCell(COLUMNS.findIndex((c) => c.key === 'type') + 1).dataValidation = {
      type: 'list', allowBlank: true, showErrorMessage: true,
      formulae: [`Sheet1!$A$2:$A$${REQUEST_TYPES.length + 1}`],
    };
    if (line.image) placeImage(wb, ws, imageDir, line.image, r, row.height, added);
  });

  // Chữ ký
  const sign = FIRST_ROW + lines.length;
  const blocks = [
    ['A', 'C', 'Người lập phiếu', header.requester],
    ['H', 'K', 'Người kiểm tra', header.checker],
    ['P', 'R', 'Người duyệt', header.approver],
  ];
  [36, 18, 62, 20].forEach((h, i) => { ws.getRow(sign + i).height = h; });
  for (const [a, b, title, person] of blocks) {
    put(`${a}${sign}:${b}${sign}`, title, { size: 12, bold: true }, { horizontal: 'center', vertical: 'bottom' });
    put(`${a}${sign + 1}:${b}${sign + 1}`, '(Ký, họ tên)', { italic: true, color: { argb: GREY } }, center);
    put(`${a}${sign + 3}:${b}${sign + 3}`, person || null, { size: 12, bold: true }, center);
  }
  ws.pageSetup.printArea = `A1:${last}${sign + 3}`;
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

const ORDER_COLUMNS = [
  ['STT', 6, 'center'], ['Tên thiết bị, hàng hóa', 34, '', { bold: true }], ['Mã hàng', 26], ['Hãng', 15, 'center'], ['Quy cách', 40], ['Đơn vị', 9, 'center'],
  ['Số lượng', 11, 'center', { bold: true }], ['Đơn giá (đ)', 16, 'right', { format: '#,##0' }], ['Thành tiền (đ)', 18, 'right', { format: '#,##0', bold: true }],
];
/**
 * File đơn đặt hàng để gửi nhà cung cấp. Không ghi tên dự án, người đề nghị, số phiếu và ghi chú nội bộ của phiếu.
 * order.note là ghi chú viết cho nhà cung cấp. Cùng món ở nhiều phiếu thì gộp một dòng, khác giá thì để riêng.
 */
export function buildOrder(order, { logoPath }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đơn đặt hàng', { views: [{ showGridLines: false, zoomScale: 90 }], ...page('11:11') });
  const last = letterOf(ORDER_COLUMNS.length);
  const put = (range, value, font = {}, alignment = {}) => {
    const [first, end] = range.split(':');
    if (end) ws.mergeCells(range);
    Object.assign(ws.getCell(first), { value, font: { name: FONT, size: SIZE, ...font }, alignment: { horizontal: 'left', vertical: 'middle', wrapText: true, ...alignment } });
  };
  const center = { horizontal: 'center' };
  const HEAD = 11;
  const items = [...Map.groupBy(order.lines, (l) => l.price)].flatMap(([price, lines]) => groupItems(lines.map((l) => ({ ...l, left: l.qty, due: '' })), 'all').flatMap((g) => g.items).map((x) => ({ ...x, price })))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.code.localeCompare(b.code));
  const money = (x) => Math.round(x.price * x.left);
  writeTable(ws, ORDER_COLUMNS, items.map((x, i) => ({
    values: [i + 1, x.name, x.code, x.brand, x.spec, x.unit, x.left, x.price || null, x.price ? { formula: `ROUND(G${HEAD + 1 + i}*H${HEAD + 1 + i},0)`, result: money(x) } : null],
  })), HEAD);
  for (const [r, height] of [[1, 18], [2, 18], [3, 18], [4, 10], [5, 30], [6, 18], [7, 8], [8, 22], [9, order.note ? Math.min(200, Math.max(22, wrapped(order.note, 140) * LINE_HEIGHT + 8)) : 22], [10, 8]]) ws.getRow(r).height = height;
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), { tl: { nativeCol: 0, nativeColOff: 47625, nativeRow: 0, nativeRowOff: 76200 }, ext: { width: 277, height: 56 }, editAs: 'oneCell' });
  put(`D1:${last}2`, COMPANY.name, { size: 15, bold: true, color: { argb: NAVY } }, { horizontal: 'right', vertical: 'bottom' });
  put(`D3:${last}3`, COMPANY.address, { color: { argb: GREY } }, { horizontal: 'right' });
  for (let i = 1; i <= ORDER_COLUMNS.length; i += 1) ws.getCell(3, i).border = { bottom: edge(NAVY, 'medium') };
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
  const foot = end + 1;
  ws.getRow(foot).height = 26;
  put(`A${foot}:H${foot}`, items.some((x) => !(x.price > 0)) && priced ? 'Cộng (chưa gồm món chưa có đơn giá)' : 'Cộng', { bold: true, color: { argb: NAVY } }, { horizontal: 'right', indent: 1 });
  put(`${last}${foot}`, priced ? { formula: `SUM(I${HEAD + 1}:I${end})`, result: items.reduce((n, x) => n + money(x), 0) } : null, { bold: true, color: { argb: NAVY } }, { horizontal: 'right', indent: 1 });
  for (let i = 1; i <= ORDER_COLUMNS.length; i += 1) Object.assign(ws.getCell(foot, i), { border: BORDER, fill: SUB_FILL });
  ws.getCell(foot, ORDER_COLUMNS.length).numFmt = '#,##0';
  put(`A${foot + 1}:${last}${foot + 1}`, 'Đơn giá và thành tiền chưa gồm thuế.', { italic: true, color: { argb: GREY } }, { horizontal: 'right' });
  const sign = foot + 2;
  [36, 18, 70].forEach((height, i) => { ws.getRow(sign + i).height = height; });
  for (const [a, b, title] of [['A', 'C', 'Bên đặt hàng'], ['F', last, 'Nhà cung cấp']]) {
    put(`${a}${sign}:${b}${sign}`, title, { size: 12, bold: true }, { ...center, vertical: 'bottom' });
    put(`${a}${sign + 1}:${b}${sign + 1}`, '(Ký, họ tên)', { italic: true, color: { argb: GREY } }, center);
  }
  ws.pageSetup.printArea = `A1:${last}${sign + 2}`;
  return wb;
}
