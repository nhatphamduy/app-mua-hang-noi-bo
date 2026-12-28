// File "Xuất dữ liệu" của một dự án: mọi phiếu và thiết bị trong một file Excel, nạp lại được bằng "Nạp dự án".
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { HttpError, IMAGE_NAME, cleanLink } from './db.js';
import { BORDER, FONT, MARK_FILL, NAVY, SIZE, SUB_FILL, letterOf, linkCell, page, placeImage, toDate, writeTable } from './excel.js';
import { cellValue } from './import.js';
import { projectItems } from '../public/group-items.js';
import { projectKey, costOf, promisedOf, receivedOf, requestStatus, shownStatus, statusOf, total, LINE_STATUS, REQUEST_STATUS } from '../public/status.js';

/** Tăng số này khi đổi cách ghi file mà bản app cũ không đọc đúng được. */
const VERSION = 1;
export const INFO_SHEET = 'Thông tin app';
const MARK = 'dnmh-du-an';
const SUMMARY = 'Tổng hợp';
const ITEMS = 'Thiết bị';
const MERGED = 'Gộp theo món';
const HEAD_ROW = 5;
const MAX_REQUESTS = 1000;
const MAX_ROWS = 20000;
const MAX_LINES = 2000;
const MAX_ERRORS = 100;
/** Ảnh chép vào file tối đa ngần này, để file còn nạp lại được. */
const MAX_PICTURES = 25 * 1024 * 1024;
const MAX_UNZIPPED = 300 * 1024 * 1024;

const DAY = 'dd/mm/yyyy';
const MONEY = '#,##0';
const center = 'center';
/**
 * Cột nào có calc là app tự tính, khi nạp thì bỏ qua. inherit: dòng để trống thì theo phiếu, trong file là công thức lấy từ trang Tổng hợp.
 * optional: file xuất từ bản app trước chưa có cột này vẫn nạp được. as: kiểu dữ liệu, mặc định là chữ. min, empty: số nhỏ nhất và số thay khi ô trống (không có empty thì ô trống là lỗi).
 */
const SUMMARY_COLUMNS = [
  { key: 'index', title: 'STT', width: 6, align: center, calc: true },
  { key: 'ref', title: 'Số phiếu', width: 9, align: center, bold: true },
  { key: 'title', title: 'Tên phiếu', width: 30, bold: true },
  { key: 'requester', title: 'Người đề xuất', width: 22 },
  { key: 'department', title: 'Bộ phận', width: 18 },
  { key: 'date', title: 'Ngày lập', width: 13, align: center, as: 'date' },
  { key: 'deliveryDate', title: 'Ngày giao', width: 13, align: center, as: 'date' },
  { key: 'status', title: 'Trạng thái', width: 14, align: center, calc: true },
  { key: 'count', title: 'Số món', width: 9, align: center, calc: true, sum: true },
  { key: 'need', title: 'Cần mua', width: 9, align: center, calc: true, sum: true },
  { key: 'done', title: 'Đã về đủ', width: 9, align: center, calc: true, sum: true },
  { key: 'received', title: 'Đã nhận đủ', width: 9, align: center, calc: true, sum: true },
  { key: 'cost', title: 'Tổng tiền (đ)', width: 18, align: 'right', bold: true, format: MONEY, calc: true, sum: true },
  { key: 'unpriced', title: 'Món chưa có giá', width: 11, align: center, calc: true, sum: true },
  { key: 'position', title: 'Chức vụ', width: 16 },
  { key: 'number', title: 'Số văn bản', width: 14, align: center },
  { key: 'type', title: 'Kiểu đề xuất', width: 16, align: center },
  { key: 'contract', title: 'Mã hợp đồng', width: 16, align: center },
  { key: 'checker', title: 'Người kiểm tra', width: 20 },
  { key: 'approver', title: 'Người duyệt', width: 20 },
  { key: 'note', title: 'Note chung', width: 28, optional: true },
  { key: 'uid', title: 'Mã phiếu trong app', width: 38, hidden: true },
];
const ITEM_COLUMNS = [
  { key: 'index', title: 'STT', width: 6, align: center, calc: true },
  { key: 'ref', title: 'Số phiếu', width: 9, align: center },
  { key: 'title', title: 'Tên phiếu', width: 22, calc: true },
  { key: 'name', title: 'Tên thiết bị, hàng hóa', width: 30, bold: true },
  { key: 'code', title: 'Mã hàng', width: 24 },
  { key: 'brand', title: 'Hãng', width: 14, align: center },
  { key: 'spec', title: 'Quy cách', width: 36 },
  { key: 'unit', title: 'Đơn vị', width: 9, align: center },
  { key: 'qty', title: 'Số lượng 1 bộ', width: 10, align: center, as: 'number' },
  { key: 'sets', title: 'Số bộ', width: 8, align: center, as: 'number', empty: 1, above: 0 },
  { key: 'total', title: 'Tổng số lượng', width: 10, align: center, bold: true, calc: true },
  { key: 'issued', title: 'Đã về', width: 9, align: center, as: 'number', empty: 0 },
  { key: 'status', title: 'Trạng thái', width: 12, align: center, calc: true },
  { key: 'deliveryDate', title: 'Ngày giao', width: 13, align: center, as: 'date', inherit: true },
  { key: 'actualDate', title: 'Ngày về', width: 13, align: center, as: 'date' },
  { key: 'received', title: 'Đã nhận', width: 9, align: center, as: 'number', empty: 0, optional: true },
  { key: 'receivedDate', title: 'Ngày nhận', width: 13, align: center, as: 'date', optional: true },
  { key: 'receivedBy', title: 'Người nhận', width: 18, optional: true },
  { key: 'price', title: 'Đơn giá (đ)', width: 15, align: 'right', as: 'number', empty: 0, format: MONEY, optional: true },
  { key: 'cost', title: 'Thành tiền (đ)', width: 17, align: 'right', bold: true, calc: true, format: MONEY },
  { key: 'supplier', title: 'Nhà cung cấp', width: 20 },
  { key: 'orders', title: 'Đơn đặt hàng', width: 18, align: center, calc: true },
  { key: 'promised', title: 'Hẹn giao', width: 13, align: center, as: 'date', calc: true },
  { key: 'note', title: 'Ghi chú', width: 26 },
  { key: 'buyNote', title: 'Ghi chú của người mua', width: 26, optional: true },
  { key: 'link', title: 'Link mua hàng', width: 26, as: 'link' },
  { key: 'picture', title: 'Hình ảnh', width: 14, align: center, calc: true },
  { key: 'emcCode', title: 'EMC code', width: 12, align: center },
  { key: 'type', title: 'Kiểu đề xuất', width: 16, align: center, inherit: true },
  { key: 'reason', title: 'Lý do xuất', width: 18 },
  { key: 'contract', title: 'Mã hợp đồng', width: 16, align: center, inherit: true },
  { key: 'image', title: 'Mã ảnh', width: 38, hidden: true },
  { key: 'sid', title: 'Mã món trong app', width: 38, hidden: true, optional: true },
  { key: 'inSet', title: 'Bộ trong app', width: 20, hidden: true, optional: true },
];
const MERGED_COLUMNS = [
  { key: 'index', title: 'STT', width: 6, align: center },
  { key: 'name', title: 'Tên thiết bị, hàng hóa', width: 32, bold: true },
  { key: 'code', title: 'Mã hàng', width: 24 },
  { key: 'brand', title: 'Hãng', width: 14, align: center },
  { key: 'spec', title: 'Quy cách', width: 36 },
  { key: 'unit', title: 'Đơn vị', width: 9, align: center },
  { key: 'total', title: 'Tổng số lượng', width: 10, align: center, bold: true },
  { key: 'stock', title: 'Lấy kho', width: 9, align: center },
  { key: 'issued', title: 'Đã về', width: 9, align: center },
  { key: 'short', title: 'Còn thiếu', width: 9, align: center },
  { key: 'price', title: 'Đơn giá (đ)', width: 22, align: 'right', format: MONEY },
  { key: 'cost', title: 'Thành tiền (đ)', width: 18, align: 'right', bold: true, format: MONEY, sum: true },
  { key: 'unpriced', title: 'Dòng chưa có giá', width: 11, align: center, sum: true },
  { key: 'supplier', title: 'Nhà cung cấp', width: 22 },
  { key: 'requests', title: 'Trong phiếu', width: 26 },
];
const PICTURE_HEIGHT = 58;
const asTable = (columns) => columns.map((c) => [c.title, c.width, c.align || '', { bold: c.bold, format: c.format || (c.as === 'date' ? DAY : '') }]);
/** Bỏ các cột tiền khi người xuất không được thấy giá. */
const priced = (columns, withPrice) => (withPrice ? columns : columns.filter((c) => !['price', 'cost', 'unpriced'].includes(c.key)));
const letter = (columns, key) => letterOf(columns.findIndex((c) => c.key === key) + 1);
const isLine = (l) => Boolean(l.name || l.code || l.spec);

const PRIVATE = 'File có đơn giá, chỉ dùng nội bộ.';

/** Trang mới có tên dự án, một dòng thông tin và một dòng nhắc ở trên cùng. */
function addSheet(wb, title, name, note, warning, xSplit) {
  const ws = wb.addWorksheet(title, { views: [{ state: 'frozen', xSplit, ySplit: HEAD_ROW, showGridLines: false, zoomScale: 85 }], ...page(`${HEAD_ROW}:${HEAD_ROW}`) });
  [[1, 28, `Dự án: ${name || 'Chưa ghi dự án'}`, { size: 16, bold: true, color: { argb: NAVY } }],
    [2, 19, note, {}],
    [3, 19, warning, { bold: true, color: { argb: 'FFC00000' } }],
    [4, 8, null, {}]].forEach(([r, height, value, font]) => {
    ws.getRow(r).height = height;
    Object.assign(ws.getCell(`A${r}`), { value, font: { name: FONT, size: SIZE, ...font }, alignment: { vertical: 'middle' } });
  });
  return ws;
}
/** Ghi bảng, ẩn cột kỹ thuật, in tới cột lastPrint. */
function fillSheet(ws, columns, rows, lastPrint, end) {
  writeTable(ws, asTable(columns), rows.map(({ row, ...x }) => ({ ...x, values: columns.map((c) => row[c.key] ?? null) })), HEAD_ROW);
  columns.forEach((c, i) => { if (c.hidden) ws.getColumn(i + 1).hidden = true; });
  ws.pageSetup.printArea = `A$1:${letter(columns, lastPrint)}$${end}`;
}
/** Dòng "Cộng" dưới bảng. totals: tổng của từng cột có sum. */
function sumRow(ws, columns, end, totals) {
  const foot = ws.getRow(end + 1);
  foot.height = 26;
  columns.forEach((c, i) => Object.assign(foot.getCell(i + 1), {
    value: i === 0 ? 'Cộng' : c.sum ? { formula: `SUM(${letterOf(i + 1)}${HEAD_ROW + 1}:${letterOf(i + 1)}${end})`, result: totals[c.key] } : null,
    font: { name: FONT, size: SIZE, bold: true, color: { argb: NAVY } }, alignment: { horizontal: c.align || 'left', vertical: 'middle', indent: c.align === 'right' ? 1 : 0 }, border: BORDER, fill: SUB_FILL, ...(c.format && { numFmt: c.format }),
  }));
}
const money = (n) => n.toLocaleString('vi-VN');
const about = ({ closed, today, cost, unpriced, withPrice }, text) => `Xuất ngày ${today.split('-').reverse().join('/')} · ${closed ? 'Đã xong' : 'Đang làm'} · ${text}${withPrice ? aboutCost(cost, unpriced) : ''}`;
const aboutCost = (cost, unpriced) => ` · Tổng tiền: ${money(cost)} đ${unpriced ? ` (${unpriced} món chưa có giá)` : ''}`;

/** Trang gộp mọi phiếu theo món. Cùng món mà các phiếu ghi giá khác nhau thì hiện khoảng giá, tiền vẫn cộng theo giá từng phiếu. */
function addMerged(wb, { name, closed, requests, only }, today, warning, withPrice) {
  const columns = priced(MERGED_COLUMNS, withPrice);
  const [{ items, cost, unpriced } = { items: [], cost: 0, unpriced: 0 }] = projectItems(requests);
  const ws = addSheet(wb, MERGED, name, about({ closed, today, cost, unpriced, withPrice }, `${only ? `Chỉ tính bộ phận ${only} · ` : ''}${items.length} món gộp từ ${requests.length} phiếu`), warning, 2);
  const end = HEAD_ROW + items.length;
  fillSheet(ws, columns, items.map((x, i) => ({ row: {
    ...x, name: x.inSet && withPrice ? `${x.name} (${x.inSet})` : x.name, index: i + 1, stock: x.stock || null, issued: x.issued || null, short: x.short || null, cost: x.cost || null, unpriced: x.unpriced || null,
    price: x.prices.length > 1 ? `${money(x.prices[0])} - ${money(x.prices.at(-1))}` : x.prices[0] ?? null, supplier: x.suppliers.join(', '),
    requests: x.lines.map((l) => `#${l.requestId}: ${money(l.left)}`).join(', '),
  } })), 'requests', end + 1);
  if (withPrice) sumRow(ws, columns, end, { cost, unpriced });
}

/** project: { name, closed, requests }. today: yyyy-mm-dd. File có giá nên chỉ dùng nội bộ. */
export async function buildProject({ name, closed, requests }, { today, imageDir, withPrice = true }) {
  const [summaryColumns, itemColumns] = [SUMMARY_COLUMNS, ITEM_COLUMNS].map((x) => priced(x, withPrice));
  const warn = withPrice ? PRIVATE : 'File này không có giá.';
  const wb = new ExcelJS.Workbook();
  const all = requests.map((r) => ({ ...r, lines: r.lines.filter(isLine), ...requestStatus(r.lines, r.header, r.receipts, r.orders) }));
  const sum = (key) => all.reduce((n, r) => n + r[key], 0);
  const lines = all.flatMap((r, i) => r.lines.map((l) => ({ l, r, at: HEAD_ROW + 1 + i })));
  const sheet = (title, note, xSplit) => addSheet(wb, title, name, about({ closed, today, cost: sum('cost'), unpriced: sum('unpriced'), withPrice }, note), `${warn} Sửa được rồi nạp lại bằng nút "Nạp dự án"; trạng thái, tổng${withPrice ? ' và thành tiền' : ''} do app tự tính.`, xSplit);

  const summary = sheet(SUMMARY, `${all.length} phiếu · về ${sum('done')} / ${sum('need')} món`, 3);
  const end = HEAD_ROW + all.length;
  fillSheet(summary, summaryColumns, all.map((r, i) => ({ row: {
    ...r.header, index: i + 1, ref: `#${r.id}`, date: toDate(r.header.date), deliveryDate: toDate(r.header.deliveryDate), uid: r.uid,
    status: REQUEST_STATUS[shownStatus(r)], count: r.lines.length, need: r.need, done: r.done, received: r.received, cost: r.cost || null, unpriced: r.unpriced || null,
  } })), withPrice ? 'unpriced' : 'received', end + 1);
  sumRow(summary, summaryColumns, end, { count: lines.length, ...Object.fromEntries(['need', 'done', 'received', 'cost', 'unpriced'].map((k) => [k, sum(k)])) });

  const items = sheet(ITEMS, `${lines.length} món trong ${all.length} phiếu`, 4);
  const cell = (key, at) => `${letter(itemColumns, key)}${at}`;
  fillSheet(items, itemColumns, lines.map(({ l, r, at }, i) => {
    const here = HEAD_ROW + 1 + i;
    const cost = costOf(l);
    // Dòng theo ngày giao, kiểu, hợp đồng của phiếu thì ghi công thức: sửa ở trang Tổng hợp là đổi theo, khi nạp vẫn biết dòng này không có riêng.
    const own = (key, as = (x) => x) => (l[key] ? as(l[key]) : r.header[key] && as(r.header[key]) ? { formula: `'${SUMMARY}'!$${letter(summaryColumns, key)}$${at}`, result: as(r.header[key]) } : null);
    return { mark: l.marked, height: l.image ? PICTURE_HEIGHT : 0, row: {
      ...l, index: i + 1, ref: `#${r.id}`, title: r.header.title, total: { formula: `${cell('qty', here)}*${cell('sets', here)}`, result: total(l) }, issued: l.issued || null, status: LINE_STATUS[statusOf(l)],
      deliveryDate: own('deliveryDate', toDate), type: own('type'), contract: own('contract'), actualDate: toDate(l.actualDate),
      received: receivedOf(l, r.receipts) || null, receivedDate: toDate(r.receipts?.[l.uid]?.day), receivedBy: r.receipts?.[l.uid]?.by,
      orders: r.orders?.[l.uid]?.list.map((o) => o.number).join(', '), promised: toDate(promisedOf(r.orders?.[l.uid])),
      price: l.price || null, cost: cost ? { formula: `${cell('price', here)}*${cell('total', here)}`, result: cost } : null, link: linkCell(l.link), picture: null, inSet: l.set ? [l.set, l.lead ? 'dong-co' : '', l.bundled ? 'gia-bo' : ''].join('|') : null,
    } };
  }), 'note', HEAD_ROW + Math.max(1, lines.length));
  items.autoFilter = { from: { row: HEAD_ROW, column: 1 }, to: { row: HEAD_ROW + lines.length, column: itemColumns.length } };
  const added = new Map();
  let bytes = 0;
  lines.forEach(({ l }, i) => {
    if (!l.image) return;
    const file = path.join(imageDir, path.basename(l.image));
    if (!added.has(l.image)) {
      if (!existsSync(file)) return;
      bytes += readFileSync(file).length;
      if (bytes > MAX_PICTURES) return;
    }
    const col = itemColumns.findIndex((c) => c.key === 'picture');
    const row = HEAD_ROW + 1 + i;
    placeImage(wb, items, imageDir, l.image, row, items.getRow(row).height, added, col, itemColumns[col].width);
  });

  addMerged(wb, { name, closed, requests }, today, `${warn} Trang này chỉ để xem, khi nạp lại app không đọc.`, withPrice);

  const info = wb.addWorksheet(INFO_SHEET, { state: 'hidden' });
  info.addRows([[MARK, VERSION], ['Tên dự án', name], ['Đã xong', closed ? 1 : 0], ['Xuất lúc', new Date().toISOString()]]);
  return wb;
}

/** Tổng dung lượng sau khi giải nén, đọc từ mục lục của file zip. Chặn file nhỏ nhưng bung ra rất lớn. */
function unzippedSize(buffer) {
  const end = buffer.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0 || end + 20 > buffer.length) return Infinity;
  let at = buffer.readUInt32LE(end + 16);
  let size = 0;
  for (let n = buffer.readUInt16LE(end + 10); n > 0; n -= 1) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== 0x02014b50) return Infinity;
    size += buffer.readUInt32LE(at + 24);
    at += 46 + buffer.readUInt16LE(at + 28) + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return size;
}

/** Mã cố định cho phiếu người dùng tự thêm trong Excel: nạp lại cùng file vẫn nhận ra là phiếu cũ. */
const derivedUid = (...parts) => createHash('sha256').update(parts.join('\n')).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');

function parseDate(v) {
  const s = String(v).trim();
  const [, a, b, c] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) || [];
  const [, d, m, y] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) || [];
  const iso = a ? `${a}-${b}-${c}` : y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
  const real = iso && new Date(`${iso}T00:00:00Z`);
  return real && !Number.isNaN(real.getTime()) && real.toISOString().startsWith(iso) ? iso : null;
}

/** Đọc một ô theo kiểu của cột. Trả về giá trị, hoặc báo lỗi qua fail. */
function readCell(cell, c, fail) {
  if (c.inherit && (cell.formula || cell.value?.sharedFormula)) return '';
  if (c.as === 'link') {
    const link = String(typeof cell.hyperlink === 'string' && cell.hyperlink ? cell.hyperlink : cellValue(cell)).trim();
    if (link && !cleanLink(link)) fail(`${c.title} phải bắt đầu bằng http:// hoặc https://`);
    return link;
  }
  const v = cellValue(cell);
  const s = String(v).trim();
  const quoted = `"${s.slice(0, 40)}"`;
  if (cell.value?.error || cell.result?.error) fail(`${c.title} đang báo lỗi ${cell.value?.error || cell.result.error}`);
  if (c.as === 'number') {
    if (!s) { if (c.empty === undefined) fail(`thiếu ${c.title.toLowerCase()}`); return c.empty ?? 0; }
    const n = typeof v === 'number' ? v : /^\d+$/.test(s) ? Number(s) : NaN;
    if (!(n >= 0) || n > 1e12 || n === c.above) fail(`${c.title} ${quoted} không phải số hợp lệ`);
    return n;
  }
  if (c.as === 'date') {
    const day = s && parseDate(s);
    if (day === null) fail(`${c.title} ${quoted} không phải ngày dạng ngày/tháng/năm`);
    return day || '';
  }
  // Excel hay tự đổi mã như 1-2 thành ngày.
  if (cell.value instanceof Date) fail(`${c.title} đã bị Excel đổi thành ngày ${s}, hãy định dạng ô là chữ rồi gõ lại`);
  if (s.length > 2000) fail(`${c.title} dài quá 2000 ký tự`);
  return s;
}

/** Các dòng có dữ liệu của một trang: { at, row }, cột tìm theo tiêu đề nên đổi thứ tự cột vẫn đọc được. */
function readRows(ws, title, columns, errors) {
  const heads = new Map();
  ws.getRow(HEAD_ROW).eachCell((cell, i) => { heads.set(String(cellValue(cell)).trim(), i); });
  const wanted = columns.filter((c) => !c.calc);
  const missing = wanted.filter((c) => !c.optional && !heads.has(c.title));
  if (missing.length) { errors.push(`Trang "${title}" thiếu cột ${missing.map((c) => `"${c.title}"`).join(', ')} ở dòng ${HEAD_ROW}.`); return []; }
  const out = [];
  ws.eachRow((r, at) => {
    if (at <= HEAD_ROW || out.length > MAX_ROWS) return;
    const cellOf = (c) => r.getCell(heads.get(c.title));
    const here = wanted.filter((c) => heads.has(c.title));
    if (here.every((c) => String(cellValue(cellOf(c))).trim() === '')) return;
    const row = {};
    const fail = (message) => { if (errors.length < MAX_ERRORS) errors.push(`Trang "${title}", dòng ${at}: ${message}.`); };
    for (const c of here) row[c.key] = readCell(cellOf(c), c, fail);
    const ref = /^#?(\d+)$/.exec(row.ref);
    if (!ref) fail(row.ref ? `Số phiếu "${row.ref.slice(0, 40)}" phải là một số` : 'thiếu số phiếu');
    out.push({ at, fail, row, ref: ref && Number(ref[1]), marked: r.getCell(1).fill?.fgColor?.argb === MARK_FILL.fgColor.argb && r.getCell(1).fill.pattern === 'solid' });
  });
  if (out.length > MAX_ROWS) errors.push(`Trang "${title}" có quá ${MAX_ROWS} dòng.`);
  return out;
}

/**
 * Đọc file "Xuất dữ liệu". Trả về { name, closed, requests: [{ ref, uid, header, lines }], images: tên ảnh → dữ liệu, errors }.
 * File người dùng sửa được nên không tin gì trong file: sai chỗ nào ghi vào errors, có lỗi thì không được nạp.
 */
export async function readProject(buffer) {
  if (buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new HttpError(400, 'Chỉ nhận file .xlsx do nút "Xuất dữ liệu" tạo ra.');
  if (unzippedSize(buffer) > MAX_UNZIPPED) throw new HttpError(400, 'File này quá lớn hoặc bị hỏng.');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new HttpError(400, 'Không đọc được file Excel này.'); }
  const info = wb.getWorksheet(INFO_SHEET);
  if (info?.getCell('A1').value !== MARK) throw new HttpError(400, 'File này không phải file "Xuất dữ liệu" của dự án. Muốn nhập phiếu hoặc bảng vật tư thì dùng nút "Mở file Excel".');
  if (!(Number(info.getCell('B1').value) <= VERSION)) throw new HttpError(400, 'File này do bản app mới hơn xuất ra. Hãy cập nhật app rồi nạp lại.');
  const [ws, wi] = [wb.getWorksheet(SUMMARY), wb.getWorksheet(ITEMS)];
  if (!ws || !wi) throw new HttpError(400, `File thiếu trang "${ws ? ITEMS : SUMMARY}".`);

  const errors = [];
  const name = String(cellValue(info.getCell('B2'))).trim().slice(0, 300);
  const exported = String(cellValue(info.getCell('B4')));
  const byRef = new Map();
  const uids = new Set();
  // Dòng "Cộng" không có số phiếu và mọi cột app đọc đều trống nên tự bị bỏ qua.
  for (const { row, ref, fail } of readRows(ws, SUMMARY, SUMMARY_COLUMNS, errors)) {
    if (!ref) continue;
    if (byRef.has(ref)) { fail(`số phiếu #${ref} bị lặp, mỗi phiếu cần một số riêng`); continue; }
    const { uid, ref: _, ...header } = row;
    const own = /^[0-9a-f-]{36}$/.test(uid) && !uids.has(uid) ? uid : derivedUid(uid || exported, name, ref);
    uids.add(own);
    byRef.set(ref, { ref, uid: own, header, lines: [] });
  }
  for (const { row, ref, fail, marked } of readRows(wi, ITEMS, ITEM_COLUMNS, errors)) {
    if (!ref) continue;
    const request = byRef.get(ref);
    if (!request) { fail(`phiếu #${ref} không có ở trang "${SUMMARY}"`); continue; }
    if (!isLine(row)) fail('thiếu tên thiết bị');
    const { ref: _, inSet, ...line } = row;
    const [set, lead, bundled] = String(inSet || '').split('|');
    request.lines.push({ ...line, set, lead: Boolean(lead), bundled: Boolean(bundled), image: IMAGE_NAME.test(line.image) ? line.image : '', marked });
    if (request.lines.length === MAX_LINES + 1) fail(`phiếu #${ref} có quá ${MAX_LINES} món`);
  }
  if (byRef.size > MAX_REQUESTS) errors.push(`File có quá ${MAX_REQUESTS} phiếu.`);
  if (!byRef.size && !errors.length) errors.push('File không có phiếu nào.');

  // Tên ảnh trong app là mã băm của chính ảnh đó, nên ảnh nào sửa hay thay thì không khớp tên và không được nhận.
  const images = new Map();
  const pictures = new Map(wb.model.media.filter((m) => m.type === 'image' && m.buffer).map((m) => { const data = Buffer.from(m.buffer); return [createHash('sha256').update(data).digest('hex').slice(0, 32), data]; }));
  for (const l of [...byRef.values()].flatMap((r) => r.lines)) {
    const data = pictures.get(l.image.split('_')[0]);
    if (data && data.toString('hex', 0, 3) === (l.image.endsWith('.png') ? '89504e' : 'ffd8ff')) images.set(l.image, data);
  }
  return { name, key: projectKey(name), closed: Number(info.getCell('B3').value) === 1, requests: [...byRef.values()], images, errors };
}
