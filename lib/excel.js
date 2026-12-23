import ExcelJS from 'exceljs';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { COLUMNS, COMPANY, PRICE_COLUMNS, REQUEST_TYPES } from './form.js';
import { costOf } from '../public/status.js';

/** Ô ở sheet ẩn giữ mã phiếu. */
export const UID_CELL = 'D1';
const FONT = 'Times New Roman';
const thin = { style: 'thin' };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEADER_FILL = fill('FFC6E0B4');
const MARK_FILL = fill('FFFFFF00');
const MIN_ROW_HEIGHT = 35;
const IMAGE_ROW_HEIGHT = 84;
const HEADER_ROW = 14;
const FIRST_ROW = 16;

const letterOf = (n) => (n > 26 ? letterOf(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const columnLetter = (key) => letterOf(COLUMNS.findIndex((c) => c.key === key) + 1);

const toDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? new Date(`${iso}T00:00:00Z`) : null);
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
    note: [line.note, line.link].filter(Boolean).join('\n'),
  };
}

export function fileName(header) {
  const day = (header.date || '').replaceAll('-', '');
  const project = (header.project || 'Chưa đặt tên').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 120);
  return `${day ? `[${day}] ` : ''}${project}-DNMH.xlsx`;
}

function rowHeight(line) {
  const lines = COLUMNS.filter((c) => c.wrap).map((c) =>
    String(line[c.key] ?? '')
      .split('\n')
      .reduce((sum, part) => sum + Math.max(1, Math.ceil((part.length * 1.2) / c.width)), 0),
  );
  return Math.min(400, Math.max(line.image ? IMAGE_ROW_HEIGHT : MIN_ROW_HEIGHT, Math.max(...lines) * 17 + 4));
}

/** Đặt ảnh vừa khung ô, giữ tỉ lệ, canh giữa. */
function placeImage(wb, ws, imageDir, name, row, height, added) {
  const size = /_(\d+)x(\d+)\.(png|jpe?g)$/.exec(name);
  const file = path.join(imageDir, path.basename(name));
  if (!size || !existsSync(file)) return;
  const col = COLUMNS.findIndex((c) => c.key === 'image');
  const boxW = COLUMNS[col].width * 7 + 5;
  const boxH = (height * 4) / 3;
  const scale = Math.min((boxW - 10) / size[1], (boxH - 10) / size[2]);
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

export async function buildWorkbook({ uid, header, lines }, { imageDir, logoPath, withPrice = false }) {
  const table = withPrice ? [...COLUMNS, ...PRICE_COLUMNS] : COLUMNS;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Đề nghị mua hàng', {
    views: [{ showGridLines: false, zoomScale: 70 }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.59, right: 0.2, top: 0.2, bottom: 0.2, header: 0.2, footer: 0.2 },
      printTitlesRow: `${HEADER_ROW}:${HEADER_ROW + 1}`,
    },
  });
  const last = letterOf(table.length);
  ws.columns = table.map((c) => ({ width: c.width }));

  // Danh sách chọn "Kiểu đề xuất" nằm ở sheet ẩn như form gốc.
  const lists = wb.addWorksheet('Sheet1', { state: 'hidden' });
  REQUEST_TYPES.forEach((t, i) => { lists.getCell(`A${i + 2}`).value = t; });

  // Mã phiếu: khi đọc ngược file, app nhận ra đây là phiếu nào.
  if (uid) lists.getCell(UID_CELL).value = uid;

  const put = (range, value, font = {}, alignment = {}) => {
    const [first, end] = range.split(':');
    if (end) ws.mergeCells(range);
    const cell = ws.getCell(first);
    cell.value = value;
    cell.font = { name: FONT, size: 13, ...font };
    cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true, ...alignment };
  };

  // Phần đầu phiếu
  const heights = { 1: 14.85, 2: 20.1, 3: 17.25, 4: 20.1, 5: 9.95, 7: 18, 8: 18, 9: 22.5, 10: 22.5, 11: 22.5, 12: 22.5, 13: 20.25, 14: 55.5, 15: 18 };
  for (const [r, h] of Object.entries(heights)) ws.getRow(Number(r)).height = h;
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), {
    tl: { nativeCol: 0, nativeColOff: 76200, nativeRow: 0, nativeRowOff: 57149 },
    ext: { width: 277, height: 56 }, editAs: 'oneCell',
  });
  put(`F1:${last}2`, COMPANY.name, { size: 14, bold: true }, { vertical: 'middle' });
  put(`F3:${last}3`, COMPANY.address);
  put(`A4:${last}6`, 'PHIẾU ĐỀ NGHỊ MUA HÀNG', { size: 18, bold: true }, { horizontal: 'center', vertical: 'middle' });
  const [y, m, d] = (header.date || '').split('-');
  put('F7:K7', y ? `Ngày ${d} Tháng ${m} Năm ${y}` : 'Ngày      Tháng      Năm', { italic: true });
  put('F8:K8', `Số: ${header.number || ''}`.trim(), { italic: true });
  put('A9:K9', ` Họ và tên người đề xuất : ${header.requester || ''}`);
  put('A10:K10', ` Chức Vụ : ${header.position || ''}`);
  put('A11:K11', ` Bộ phận quản lý:  ${header.department || ''}`);
  put('A12:K12', ` Dự án: ${header.project || ''}`, { bold: true });

  if (withPrice) put(`L12:${last}12`, `Tổng tiền: ${lines.reduce((n, l) => n + costOf(l), 0).toLocaleString('vi-VN')} đ`, { bold: true }, { horizontal: 'right' });

  // Tiêu đề bảng
  const subRow = HEADER_ROW + 1;
  table.forEach((c, i) => {
    const top = ws.getCell(HEADER_ROW, i + 1);
    const sub = ws.getCell(subRow, i + 1);
    top.value = c.group || c.title;
    sub.value = c.group ? c.sub : c.letter || null;
    for (const cell of [top, sub]) {
      cell.font = { name: FONT, size: 13, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = BORDER;
    }
    top.fill = HEADER_FILL;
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
    row.height = rowHeight(line);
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
      cell.font = { name: FONT, size: 13, bold: c.key === 'total' };
      cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', wrapText: Boolean(c.wrap) };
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
  for (let i = 0; i < 4; i += 1) ws.getRow(sign + i).height = 42;
  const mid = { horizontal: 'center', vertical: 'middle' };
  for (const [a, b, title, person] of blocks) {
    put(`${a}${sign}:${b}${sign}`, title, { bold: true }, mid);
    put(`${a}${sign + 1}:${b}${sign + 1}`, '(Ký, họ tên)', { italic: true }, mid);
    put(`${a}${sign + 3}:${b}${sign + 3}`, person || null, {}, mid);
  }
  ws.pageSetup.printArea = `A1:${last}${sign + 3}`;
  return wb;
}

const BUY_COLUMNS = [
  ['STT', 6], ['Tên thiết bị, hàng hóa', 40], ['Mã hàng', 32], ['Hãng', 18], ['Quy cách', 50], ['Đơn vị', 10], ['Số lượng cần', 14], ['Cần trước ngày', 16], ['Phiếu', 18], ['Link', 40],
];
/** Danh sách cần mua gom từ nhiều phiếu. Không ghi tên dự án và giá. */
export async function buildBuyList(groups) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cần mua', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = BUY_COLUMNS.map(([header, width]) => ({ header, width }));
  const style = (row, font, paint) => row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: FONT, size: 12, ...font };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = BORDER;
    if (paint) cell.fill = paint;
  });
  style(ws.getRow(1), { bold: true }, HEADER_FILL);
  let n = 0;
  for (const g of groups) {
    for (const x of g.items) {
      n += 1;
      const row = ws.addRow([n, x.name, x.code, x.brand, x.spec, x.unit, x.left, toDate(x.due), [...new Set(x.lines.map((l) => `#${l.requestId}`))].join(', '), x.link ? { text: x.link, hyperlink: x.link } : null]);
      row.getCell(8).numFmt = 'dd/mm/yyyy';
      style(row, {});
    }
  }
  return wb;
}
