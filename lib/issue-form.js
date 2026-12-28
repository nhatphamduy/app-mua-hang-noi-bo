// Phiếu xuất kho theo mẫu của công ty, và danh sách hàng còn trong kho.
import ExcelJS from 'exceljs';
import { FONT, SIZE, page, toDate, writeTable } from './excel.js';
import { ISSUE_COLUMNS, ISSUE_ROWS, issueDay, issueRows } from '../public/issue-rows.js';
import { unitOf } from '../public/units.js';

const FORM_SIZE = 13;
const LINE = 17;
const black = { style: 'thin', color: { argb: 'FF000000' } };
const BOX = { top: black, left: black, bottom: black, right: black };
/** Số dòng chữ gần đúng khi ngắt trong ô rộng width. */
const linesIn = (value, width) => String(value ?? '').split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / (width * 0.86))), 0);

/** doc: phiếu xuất như store.warehouse.outDoc trả về. Mẫu có sẵn 17 dòng; nhiều món hơn thì thêm dòng, tiêu đề bảng lặp lại ở trang sau. */
export function buildIssue(doc) {
  const wb = new ExcelJS.Workbook();
  const HEAD = 4;
  const ws = wb.addWorksheet('Phiếu xuất kho', {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow: `${HEAD}:${HEAD}`, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  });
  ISSUE_COLUMNS.forEach(({ width }, i) => { ws.getColumn(i + 1).width = width; });
  const put = (range, value, font, horizontal) => {
    ws.mergeCells(range);
    Object.assign(ws.getCell(range.split(':')[0]), { value, font: { name: FONT, size: FORM_SIZE, ...font }, alignment: { horizontal, vertical: 'middle' } });
  };
  put('A1:H1', 'PHIẾU XUẤT KHO', { size: 18, bold: true }, 'center');
  put('A2:H2', issueDay(doc), { italic: true }, 'center');
  put('A3:H3', `Dự Án: ${doc.project || '..............................................................'}`, {}, 'left');
  [26, 20, 22, 36].forEach((height, i) => { ws.getRow(i + 1).height = height; });

  const rows = issueRows(doc);
  for (let n = -1; n < Math.max(ISSUE_ROWS, rows.length); n += 1) {
    const row = ws.getRow(HEAD + 1 + n);
    const x = rows[n];
    let high = 1;
    ISSUE_COLUMNS.forEach(({ key, title, align = 'center', date, width }, i) => {
      const cell = row.getCell(i + 1);
      const value = n < 0 ? title : key === 'index' ? n + 1 : x?.[key];
      Object.assign(cell, { value: (date && n >= 0 ? toDate(value) : value) || null, font: { name: FONT, size: FORM_SIZE, bold: n < 0 }, alignment: { horizontal: n < 0 ? 'center' : align, vertical: 'middle', wrapText: true }, border: BOX });
      if (date) cell.numFmt = 'dd/mm/yyyy';
      if (n >= 0 && typeof value === 'string' && !date) high = Math.max(high, linesIn(value, width));
    });
    if (n >= 0) row.height = Math.max(26, high * LINE + 6);
  }
  ws.pageSetup.printArea = `A1:H${HEAD + Math.max(ISSUE_ROWS, rows.length)}`;
  return wb;
}

const DAY = { format: 'dd/mm/yyyy' };
const STOCK_COLUMNS = [
  ['STT', 6, 'center'], ['Tên vật tư', 36, '', { bold: true }], ['Mã hàng', 26], ['Hãng', 15, 'center'], ['Quy cách', 40], ['Đơn vị', 9, 'center'], ['Số còn', 11, 'center', { bold: true }], ['Đang chờ xuất', 11, 'center'], ['Dự án', 30], ['Về từ ngày', 13, 'center', DAY], ['Chỗ để', 16],
];
/** Danh sách hàng còn trong kho để in ra đối chiếu. */
export function buildStockList(rows, { today }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hàng còn', { views: [{ state: 'frozen', ySplit: 2, showGridLines: false }], ...page('2:2') });
  ws.getRow(1).height = 24;
  Object.assign(ws.getCell('A1'), { value: `Hàng còn trong kho ngày ${today.split('-').reverse().join('/')}`, font: { name: FONT, size: SIZE + 3, bold: true } });
  writeTable(ws, STOCK_COLUMNS, rows.map((r, i) => ({ values: [i + 1, r.name, r.code, r.brand, r.spec, unitOf(r.unit), r.left, r.waiting || null, r.project || 'Không thuộc dự án', toDate(r.days[0]), r.places.join(', ')] })), 2);
  return wb;
}
