// File "Báo cáo chi phí" ở thẻ Tổng hợp của dự án: trang Báo cáo để trình sếp, trang Theo món, trang Chi tiết.
// Mọi số tiền là công thức lấy từ trang Chi tiết, nên điền thêm giá trong Excel thì cả file tự tính lại.
import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { COMPANY } from './form.js';
import { BORDER, FONT, NAVY, SIZE, SUB_FILL, letterOf, page, placeImage, toDate, writeTable } from './excel.js';
import { projectItems } from '../public/group-items.js';
import { fullSets, inSetPrice, membersOf, paidQty } from '../public/sets.js';
import { unitOf } from '../public/units.js';
import { brandKey } from '../public/brands.js';
import { costOf, dueOf, fromStock, isPending, lacksPrice, lateness, promisedOf, requestName, statusOf, total, LINE_STATUS } from '../public/status.js';

const REPORT = 'Báo cáo';
const ITEMS = 'Theo món';
const DETAIL = 'Chi tiết';
const HEAD = 4;
const MONEY = '#,##0;[Red]-#,##0;-';
const PERCENT = '0.0%;-0.0%;-';
const DAY = 'dd/mm/yyyy';
const TOP = 10;
const PICTURE_HEIGHT = 48;
const SCALE = 74;
/** Chiều cao dùng được của một trang A4 dọc ở tỷ lệ trên, tính bằng point như chiều cao dòng. */
const PAGE_HEIGHT = ((11.69 - 1.1) * 72) / (SCALE / 100) - 20;

const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const line = (argb, style = 'thin') => ({ style, color: { argb } });
const GREY = { argb: 'FF595959' };
const BLUE = { argb: NAVY };
/** Ô người dùng điền tay: nền vàng nhạt, viền cam. */
const INPUT = { fill: fill('FFFFF8DC'), border: Object.fromEntries(['top', 'left', 'bottom', 'right'].map((k) => [k, line('FFE0A800')])) };
const NO_NAME = 'Chưa ghi';

const DETAIL_COLUMNS = [
  { key: 'index', title: 'STT', width: 6, align: 'center' }, { key: 'ref', title: 'Số phiếu', width: 9, align: 'center' }, { key: 'title', title: 'Tên phiếu', width: 22 },
  { key: 'department', title: 'Bộ phận', width: 14, align: 'center' }, { key: 'name', title: 'Tên thiết bị, hàng hóa', width: 30, bold: true }, { key: 'code', title: 'Mã hàng', width: 22 },
  { key: 'brand', title: 'Hãng', width: 14, align: 'center' }, { key: 'spec', title: 'Quy cách', width: 32 }, { key: 'unit', title: 'Đơn vị', width: 9, align: 'center' },
  { key: 'qty', title: 'Số lượng', width: 10, align: 'center', bold: true }, { key: 'issued', title: 'Đã về', width: 9, align: 'center' }, { key: 'source', title: 'Nguồn', width: 9, align: 'center' },
  { key: 'status', title: 'Trạng thái', width: 12, align: 'center' }, { key: 'price', title: 'Đơn giá (đ)', width: 15, align: 'right', format: MONEY }, { key: 'cost', title: 'Thành tiền (đ)', width: 17, align: 'right', format: MONEY, bold: true, sum: true },
  { key: 'arrived', title: 'Trong đó đã về (đ)', width: 17, align: 'right', format: MONEY, sum: true }, { key: 'supplier', title: 'Nhà cung cấp', width: 22 }, { key: 'orders', title: 'Đơn đặt hàng', width: 16, align: 'center' },
  { key: 'due', title: 'Cần ngày', width: 12, align: 'center', format: DAY }, { key: 'promised', title: 'Hẹn giao', width: 12, align: 'center', format: DAY }, { key: 'item', title: 'Dòng ở trang Theo món', width: 10, hidden: true },
  { key: 'full', title: 'Số bộ đã về đủ', width: 10, hidden: true }, { key: 'stage', title: 'Trạng thái của tiền', width: 12, hidden: true },
];
const ITEM_COLUMNS = [
  { key: 'index', title: 'STT', width: 6, align: 'center' }, { key: 'picture', title: 'Hình ảnh', width: 11, align: 'center' }, { key: 'name', title: 'Tên thiết bị, hàng hóa', width: 32, bold: true },
  { key: 'code', title: 'Mã hàng', width: 24 }, { key: 'brand', title: 'Hãng', width: 14, align: 'center' }, { key: 'spec', title: 'Quy cách', width: 34 }, { key: 'unit', title: 'Đơn vị', width: 9, align: 'center' },
  { key: 'total', title: 'Tổng số lượng', width: 10, align: 'center', bold: true }, { key: 'stock', title: 'Lấy kho', width: 9, align: 'center' }, { key: 'issued', title: 'Đã về', width: 9, align: 'center' }, { key: 'short', title: 'Còn thiếu', width: 9, align: 'center' },
  { key: 'price', title: 'Đơn giá bình quân (đ)', width: 16, align: 'right', format: MONEY }, { key: 'cost', title: 'Thành tiền (đ)', width: 18, align: 'right', format: MONEY, bold: true, sum: true }, { key: 'share', title: 'Tỷ trọng', width: 10, align: 'center', format: PERCENT },
  { key: 'supplier', title: 'Nhà cung cấp', width: 24 }, { key: 'requests', title: 'Trong phiếu', width: 24 },
];
const letter = (columns, key) => letterOf(columns.findIndex((c) => c.key === key) + 1);
const dmy = (iso) => iso.split('-').reverse().join('/');

/** Trang bảng: tên dự án, một dòng ghi chú, tiêu đề bảng ở dòng HEAD. */
function tableSheet(wb, title, heading, note, columns, xSplit) {
  const ws = wb.addWorksheet(title, { views: [{ state: 'frozen', xSplit, ySplit: HEAD, showGridLines: false, zoomScale: 85 }], ...page(`${HEAD}:${HEAD}`) });
  [[1, 28, heading, { size: 16, bold: true, color: BLUE }], [2, 19, note, { italic: true, color: GREY }], [3, 8, null, {}]].forEach(([r, height, value, font]) => {
    ws.getRow(r).height = height;
    Object.assign(ws.getCell(`A${r}`), { value, font: { name: FONT, size: SIZE, ...font }, alignment: { vertical: 'middle' } });
  });
  return { ws, write(rows) {
    writeTable(ws, columns.map((c) => [c.title, c.width, c.align || '', { bold: c.bold, format: c.format }]), rows.map(({ row, ...x }) => ({ ...x, values: columns.map((c) => row[c.key] ?? null) })), HEAD);
    rows.forEach((_, i) => { if (i % 2) for (let c = 1; c <= columns.length; c += 1) ws.getCell(HEAD + 1 + i, c).fill = fill('FFF7F8FC'); });
    columns.forEach((c, i) => { if (c.hidden) ws.getColumn(i + 1).hidden = true; });
    const end = HEAD + rows.length;
    const foot = ws.getRow(end + 1);
    foot.height = 26;
    columns.forEach((c, i) => Object.assign(foot.getCell(i + 1), {
      value: i === 0 ? 'Cộng' : c.sum ? { formula: `SUM(${letterOf(i + 1)}${HEAD + 1}:${letterOf(i + 1)}${end})`, result: rows.reduce((n, x) => n + (x.row[c.key]?.result ?? x.row[c.key] ?? 0), 0) } : null,
      font: { name: FONT, size: SIZE, bold: true, color: BLUE }, alignment: { horizontal: c.align || 'left', vertical: 'middle', indent: c.align === 'right' ? 1 : 0 }, border: BORDER, fill: SUB_FILL, ...(c.format && { numFmt: c.format }),
    }));
    ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: end, column: columns.filter((c) => !c.hidden).length } };
    ws.pageSetup.printArea = `A1:${letterOf(columns.filter((c) => !c.hidden).length)}${end + 1}`;
  } };
}

/** Trạng thái để xếp tiền của dòng: bộ giá chung thì về đủ mọi bộ mới là đã về, có món nào đã đặt hay đã về là đang chờ. */
function stageOf(l, lines) {
  if (!l.bundled) return statusOf(l);
  const members = membersOf(lines, l);
  if (fullSets(members) >= total(members[0])) return 'done';
  return members.some((x) => ['ordered', 'part', 'done'].includes(statusOf(x))) ? 'ordered' : 'todo';
}

/** Các dòng của mọi phiếu, tên hãng, nhà cung cấp, bộ phận viết thống nhất để cộng theo nhóm không bị tách. */
function readLines(requests) {
  const same = (keyOf) => { const seen = new Map(); return (s) => { const v = String(s || '').replace(/\s+/g, ' ').trim(); if (!v) return ''; const key = keyOf(v); if (!seen.has(key)) seen.set(key, v); return seen.get(key); }; };
  const [brand, supplier, department] = [same(brandKey), same((v) => v.toLowerCase()), same((v) => v.toLowerCase())];
  return requests.flatMap((r) => r.lines.filter((l) => l.name).map((l) => {
    // Bộ giá chung: tiền nằm ở dòng động cơ và đi theo cả bộ, nên tiền đã về, đang chờ hay chưa đặt đều xét cả bộ.
    const inSet = inSetPrice(l);
    const stock = fromStock(l) && !l.bundled;
    const [qty, cost, price] = [total(l), costOf(l), stock ? 0 : Number(l.price) || 0];
    const paid = paidQty(l, r.lines);
    return {
      l, r, stock, inSet, qty, cost, price, paid, issued: Number(l.issued) || 0, arrived: Math.min(cost, Math.round(price * paid)), status: LINE_STATUS[statusOf(l)], stage: LINE_STATUS[stageOf(l, r.lines)],
      brand: brand(l.brand), supplier: supplier(l.supplier), department: department(r.header.department), ref: `#${r.id}`, due: dueOf(l, r.header), promised: promisedOf(r.orders?.[l.uid]), orders: r.orders?.[l.uid]?.list.map((o) => o.number).join(', '),
    };
  }));
}

/** project: { name, closed, requests, only }. only: tên bộ phận nếu chỉ báo cáo riêng bộ phận đó. */
export function buildReport({ name, closed, requests, only }, { today, imageDir, logoPath }) {
  const wb = new ExcelJS.Workbook();
  const lines = readLines(requests);
  // Món tốn nhiều tiền nhất đứng trên.
  const [{ items } = { items: [] }] = projectItems(requests).map((g) => ({ items: g.items.sort((a, b) => b.cost - a.cost) }));
  const goods = lines.reduce((n, x) => n + x.cost, 0);
  const itemOf = new Map(items.flatMap((x, i) => x.lines.map((l) => [`${l.requestId}|${l.uid}`, i + 1])));
  const suppliers = Map.groupBy(lines, (x) => itemOf.get(`${x.r.id}|${x.l.uid}`));
  for (const [i, list] of suppliers) if (i) items[i - 1].suppliers = [...new Set(list.map((x) => x.supplier).filter(Boolean))];
  const last = HEAD + Math.max(1, lines.length);
  const col = (key) => `'${DETAIL}'!$${letter(DETAIL_COLUMNS, key)}$${HEAD + 1}:$${letter(DETAIL_COLUMNS, key)}$${last}`;
  const project = name || 'Chưa ghi dự án';
  const scope = only ? `Chỉ tính bộ phận ${only}. ` : '';

  const report = wb.addWorksheet(REPORT, { views: [{ showGridLines: false, zoomScale: 100 }], ...page(undefined) });
  // Đặt sẵn tỷ lệ thay cho "vừa một trang ngang", vì Excel bỏ qua chỗ ngắt trang khi dùng kiểu đó.
  Object.assign(report.pageSetup, { orientation: 'portrait', fitToPage: false, scale: SCALE, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } });

  // Trang Theo món.
  const byItem = tableSheet(wb, ITEMS, `Tổng hợp theo món · ${project}`, `${scope}${items.length} món gộp từ ${requests.length} phiếu. Số tiền tự tính từ trang ${DETAIL}.`, ITEM_COLUMNS, 3);
  const money = (key, i) => ({ formula: `SUMIFS(${col(key)},${col('item')},${i})` });
  byItem.write(items.map((x, n) => {
    const i = n + 1;
    const at = HEAD + i;
    const priced = x.lines.filter((l) => l.cost > 0).reduce((q, l) => q + l.left, 0);
    const cost = letter(ITEM_COLUMNS, 'cost');
    return { height: x.image ? PICTURE_HEIGHT : 0, row: {
      ...x, name: x.inSet ? `${x.name} (${x.inSet})` : x.name, index: i, picture: null, stock: x.stock || null, issued: x.issued || null, short: x.short || null, supplier: x.suppliers.join(', '), requests: [...new Set(x.lines.map((l) => `#${l.requestId}`))].join(', '),
      price: { formula: `IFERROR(ROUND(${cost}${at}/SUMIFS(${col('qty')},${col('item')},${i},${col('price')},">0"),0),0)`, result: priced ? Math.round(x.cost / priced) : 0 },
      cost: { ...money('cost', i), result: x.cost }, share: { formula: `IFERROR(${cost}${at}/${cost}$${HEAD + items.length + 1},0)`, result: goods ? x.cost / goods : 0 },
    } };
  }));
  const added = new Map();
  const picture = ITEM_COLUMNS.findIndex((c) => c.key === 'picture');
  items.forEach((x, i) => { if (x.image) placeImage(wb, byItem.ws, imageDir, x.image, HEAD + 1 + i, byItem.ws.getRow(HEAD + 1 + i).height, added, picture, ITEM_COLUMNS[picture].width); });

  // Trang Chi tiết.
  const detail = tableSheet(wb, DETAIL, `Chi tiết từng phiếu · ${project}`, `${scope}Ô vàng là món chưa có giá: điền đơn giá vào đây thì trang ${REPORT} và ${ITEMS} tự tính lại.`, DETAIL_COLUMNS, 5);
  detail.write(lines.map((x, i) => {
    const at = HEAD + 1 + i;
    const c = (key) => `${letter(DETAIL_COLUMNS, key)}${at}`;
    return { row: {
      index: i + 1, ref: x.ref, title: x.r.header.title, department: x.department, name: x.l.bundled ? `${x.l.name} (${x.inSet ? 'trong giá bộ' : 'giá cả bộ'})` : x.l.name, code: x.l.code, brand: x.brand, spec: x.l.spec, unit: unitOf(x.l.unit), qty: x.qty, issued: x.issued || null, source: x.inSet ? 'Theo bộ' : x.stock ? 'Kho' : 'Mua', status: x.status, stage: x.stage, full: x.l.bundled && !x.inSet ? x.paid : null,
      price: x.price || null, cost: x.stock ? 0 : { formula: `ROUND(${c('qty')}*${c('price')},0)`, result: x.cost }, arrived: x.stock ? 0 : { formula: `ROUND(MIN(${c('qty')},${c(x.l.bundled && !x.inSet ? 'full' : 'issued')}+0)*${c('price')},0)`, result: x.arrived },
      supplier: x.supplier, orders: x.orders, due: toDate(x.due), promised: toDate(x.promised), item: itemOf.get(`${x.r.id}|${x.l.uid}`) ?? null,
    } };
  }));
  lines.forEach((x, i) => { if (!x.stock && !x.inSet && !x.price) Object.assign(detail.ws.getCell(`${letter(DETAIL_COLUMNS, 'price')}${HEAD + 1 + i}`), INPUT); });

  drawReport(report, wb, { project, closed, requests, only, today, logoPath, lines, items, goods, col });
  return wb;
}

function drawReport(ws, wb, { project, closed, requests, only, today, logoPath, lines, items, goods, col }) {
  // Bốn cặp cột rộng bằng nhau, để bốn ô số liệu trên cùng đều nhau.
  [6, 26, 16, 16, 19, 13, 16, 16].forEach((width, i) => { ws.getColumn(i + 1).width = width; });
  let r = 1;
  const put = (range, value, font = {}, alignment = {}, more = {}) => {
    const [first, end] = range.split(':');
    if (end) {
      ws.mergeCells(range);
      const [a, b] = [ws.getCell(first), ws.getCell(end)];
      for (let y = a.row; y <= b.row; y += 1) for (let x = a.col; x <= b.col; x += 1) Object.assign(ws.getCell(y, x), { ...(more.border && { border: more.border }), ...(more.fill && { fill: more.fill }) });
    }
    Object.assign(ws.getCell(first), { value, font: { name: FONT, size: SIZE, ...font }, alignment: { horizontal: 'left', vertical: 'middle', wrapText: true, ...alignment }, ...more });
  };
  const center = { horizontal: 'center' };
  const right = { horizontal: 'right', indent: 1 };
  const box = { border: BORDER };

  // Đầu trang.
  [20, 18, 16].forEach((h, i) => { ws.getRow(i + 1).height = h; });
  ws.addImage(wb.addImage({ buffer: readFileSync(logoPath), extension: 'png' }), { tl: { nativeCol: 0, nativeColOff: 47625, nativeRow: 0, nativeRowOff: 60000 }, ext: { width: 230, height: 46 }, editAs: 'oneCell' });
  put('D1:H2', COMPANY.name, { size: 14, bold: true, color: BLUE }, { horizontal: 'right', vertical: 'bottom' });
  put('D3:H3', COMPANY.address.replace(/^Địa chỉ:\s*/, ''), { size: 8, color: GREY }, { horizontal: 'right', wrapText: false, shrinkToFit: true });
  for (let i = 1; i <= 8; i += 1) ws.getCell(3, i).border = { bottom: line(NAVY, 'medium') };
  ws.getRow(4).height = 10;
  ws.getRow(5).height = 34;
  put('A5:H5', 'BÁO CÁO CHI PHÍ DỰ ÁN', { size: 20, bold: true, color: BLUE }, center);
  ws.getRow(6).height = 24;
  put('A6:H6', project, { size: 14, bold: true }, center);
  ws.getRow(7).height = 20;
  put('A7:H7', [`Ngày báo cáo ${dmy(today)}`, closed ? 'Dự án đã xong' : 'Dự án đang làm', only && `Chỉ tính bộ phận ${only}`, `${requests.length} phiếu`].filter(Boolean).join('   ·   '), { italic: true, color: GREY }, center);
  ws.getRow(8).height = 10;

  // Bốn ô số liệu chính.
  const sumOf = (test, value) => lines.reduce((n, x) => n + (test(x) ? value(x) : 0), 0);
  const waiting = (x) => [LINE_STATUS.ordered, LINE_STATUS.part].includes(x.stage);
  const boxes = [
    ['A', 'B', 'Tiền hàng', { formula: `SUM(${col('cost')})`, result: goods }, NAVY],
    ['C', 'D', 'Hàng đã về', { formula: `SUM(${col('arrived')})`, result: sumOf(() => true, (x) => x.arrived) }, 'FF1C5D3A'],
    ['E', 'F', 'Đã đặt, chờ về', { formula: `SUMPRODUCT(((${col('stage')}="${LINE_STATUS.ordered}")+(${col('stage')}="${LINE_STATUS.part}"))*(${col('cost')}-${col('arrived')}))`, result: sumOf(waiting, (x) => x.cost - x.arrived) }, 'FF8A4B00'],
    ['G', 'H', 'Chưa đặt mua', { formula: `SUMPRODUCT((${col('stage')}="${LINE_STATUS.todo}")*${col('cost')})`, result: sumOf((x) => x.stage === LINE_STATUS.todo, (x) => x.cost) }, 'FFB3312C'],
  ];
  ws.getRow(9).height = 20;
  ws.getRow(10).height = 32;
  for (const [a, b, label, value, argb] of boxes) {
    const side = line('FFD5D9E8');
    put(`${a}9:${b}9`, label, { size: 10.5, color: GREY }, { ...center, vertical: 'bottom' }, { fill: fill('FFF4F5FB'), border: { top: line(argb, 'thick') } });
    put(`${a}10:${b}10`, value, { size: 16, bold: true, color: { argb } }, center, { fill: fill('FFF4F5FB'), border: { bottom: side }, numFmt: '#,##0" đ"' });
    ws.getCell(`${b}9`).border = { top: line(argb, 'thick'), right: line('FFFFFFFF', 'thick') };
    ws.getCell(`${b}10`).border = { bottom: side, right: line('FFFFFFFF', 'thick') };
  }
  const unpriced = lines.filter((x) => lacksPrice(x.l)).length;
  const late = lateness(lines.filter((x) => isPending(x.l)).map((x) => x.due), today).late;
  const done = lines.filter((x) => x.status === LINE_STATUS.done).length;
  ws.getRow(11).height = 24;
  put('A11:H11', `${lines.length} dòng hàng, gộp thành ${items.length} món   ·   về đủ ${done} dòng${late ? `   ·   ${late} dòng trễ hạn` : ''}`, { color: GREY }, center);
  r = 12;
  if (unpriced) {
    ws.getRow(r).height = 24;
    put(`A${r}:H${r}`, { formula: `IF(SUMPRODUCT((${col('source')}="Mua")*(${col('price')}=0))>0,"Còn "&SUMPRODUCT((${col('source')}="Mua")*(${col('price')}=0))&" dòng chưa có giá, chưa tính vào tổng. Điền ở các ô vàng của trang ${DETAIL}.","Mọi dòng đã có giá.")`, result: `Còn ${unpriced} dòng chưa có giá, chưa tính vào tổng. Điền ở các ô vàng của trang ${DETAIL}.` }, { bold: true, color: { argb: 'FF8A4B00' } }, center, { fill: fill('FFFFF1D6') });
    r += 1;
  }

  /** Bảng cao height không vừa phần còn lại của trang in thì sang trang mới, để tiêu đề không đứng một mình ở cuối trang. */
  let pageTop = 1;
  const keep = (height) => {
    let used = 0;
    for (let i = pageTop; i < r; i += 1) used = (used + (ws.getRow(i).height || 15)) % PAGE_HEIGHT;
    if (used + Math.min(height, PAGE_HEIGHT / 3) <= PAGE_HEIGHT && (used + height <= PAGE_HEIGHT || height > PAGE_HEIGHT)) return;
    ws.getRow(r - 1).addPageBreak();
    pageTop = r;
  };
  const section = (title, rows = 0) => { if (rows) keep(58 + rows * 24 + 25); ws.getRow(r).height = 10; r += 1; ws.getRow(r).height = 24; put(`A${r}:H${r}`, title, { size: 13, bold: true, color: BLUE }, {}, { border: { bottom: line(NAVY) } }); r += 1; };
  const head = (cells) => { ws.getRow(r).height = 24; for (const [range, title] of cells) put(range.replaceAll('#', r), title, { bold: true, color: { argb: 'FFFFFFFF' } }, center, { fill: fill(NAVY), border: BORDER }); r += 1; };
  const sumRow = (label, cells) => { ws.getRow(r).height = 25; put(`A${r}:C${r}`, label, { bold: true, color: BLUE }, { indent: 1 }, { ...box, fill: SUB_FILL }); for (const [range, value, numFmt, align = right] of cells) put(range.replaceAll('#', r), value, { bold: true, color: BLUE }, align, { ...box, fill: SUB_FILL, ...(numFmt && { numFmt }) }); r += 1; };

  // Tổng chi phí: tiền hàng tự tính, các khoản khác điền tay vì app không có số liệu.
  section('1. Tổng chi phí dự án');
  head([['A#', 'STT'], ['B#:C#', 'Khoản mục'], ['D#', 'Tỷ lệ (%)'], ['E#', 'Số tiền (đ)'], ['F#', 'Tỷ trọng'], ['G#:H#', 'Ghi chú']]);
  const first = r;
  const costs = [['Tiền hàng', 'Theo đơn giá đã ghi trong phiếu'], ['Thuế GTGT', 'Điền tỷ lệ ở cột D, tính trên tiền hàng', 'rate'], ['Vận chuyển, bốc dỡ', ''], ['Gia công, chế tạo ngoài', ''], ['Nhân công, lắp đặt', ''], ['Chi phí khác', ''], ['Dự phòng phát sinh', 'Điền tỷ lệ ở cột D, tính trên tiền hàng', 'rate']];
  const grand = first + costs.length;
  costs.forEach(([label, note, kind], i) => {
    ws.getRow(r).height = 22;
    put(`A${r}`, i + 1, {}, center, box);
    put(`B${r}:C${r}`, label, { bold: i === 0 }, { indent: 1 }, box);
    put(`D${r}`, null, {}, center, kind === 'rate' ? { ...INPUT, numFmt: '0.0"%"' } : box);
    put(`E${r}`, i === 0 ? { formula: `SUM(${col('cost')})`, result: goods } : kind === 'rate' ? { formula: `ROUND(E${first}*D${r}/100,0)`, result: 0 } : null, { bold: i === 0 }, right, { ...(i && kind !== 'rate' ? INPUT : box), numFmt: MONEY });
    put(`F${r}`, { formula: `IFERROR(E${r}/E$${grand},0)`, result: i === 0 && goods ? 1 : 0 }, {}, center, { ...box, numFmt: PERCENT });
    put(`G${r}:H${r}`, note || null, { size: 10, italic: true, color: GREY }, { indent: 1 }, box);
    r += 1;
  });
  ws.getRow(r).height = 30;
  const total = { fill: fill(NAVY), border: BORDER };
  const white = { bold: true, color: { argb: 'FFFFFFFF' } };
  put(`A${r}:D${r}`, 'TỔNG CHI PHÍ DỰ ÁN', { size: 13, ...white }, { indent: 1 }, total);
  put(`E${r}:F${r}`, { formula: `SUM(E${first}:E${r - 1})`, result: goods }, { size: 14, ...white }, right, { ...total, numFmt: '#,##0" đ"' });
  put(`G${r}:H${r}`, null, {}, {}, total);
  r += 1;
  ws.getRow(r).height = 22;
  put(`A${r}:D${r}`, 'Ngân sách được duyệt (điền nếu có)', {}, { indent: 1 }, box);
  put(`E${r}:F${r}`, null, { bold: true }, right, { ...INPUT, numFmt: MONEY });
  put(`G${r}`, { formula: `IF(E${r}="","",IF(E${r}>=E${grand},"Còn lại (đ)","Vượt (đ)"))`, result: '' }, { bold: true, color: { argb: 'FFB3312C' } }, { indent: 1 }, box);
  put(`H${r}`, { formula: `IF(E${r}="","",ABS(E${r}-E${grand}))`, result: '' }, { bold: true, color: { argb: 'FFB3312C' } }, right, { ...box, numFmt: MONEY });
  r += 1;
  put(`A${r}:H${r}`, 'Các ô nền vàng để bạn điền thêm, tổng tự tính lại. Để trống thì tính là 0.', { size: 10, italic: true, color: GREY });
  r += 1;

  /** Bảng chia chi phí theo một cột của trang Chi tiết, kèm thanh tỷ trọng vẽ bằng chữ nên máy nào mở cũng thấy. */
  const share = (title, label, key, rows) => {
    section(title, rows.length);
    head([['A#', 'STT'], ['B#:C#', label], ['D#', 'Số dòng'], ['E#', 'Tiền hàng (đ)'], ['F#', 'Tỷ trọng'], ['G#:H#', 'So sánh']]);
    const from = r;
    const end = from + rows.length - 1;
    rows.forEach(({ value, text, list, cost }, i) => {
      // Cột B giữ đúng chữ của trang Chi tiết thì so với ô đó; tên phiếu và nhóm chưa ghi thì so với giá trị cố định.
      const test = `(${col(key)}=${value && value === text ? `$B${r}` : `"${value.replaceAll('"', '""')}"`})`;
      ws.getRow(r).height = Math.max(21, 15 * Math.ceil(text.length / 42) + 6);
      put(`A${r}`, i + 1, {}, center, box);
      put(`B${r}:C${r}`, text, value ? {} : { italic: true, color: GREY }, { indent: 1 }, box);
      put(`D${r}`, { formula: `SUMPRODUCT(--${test})`, result: list.length }, {}, center, box);
      put(`E${r}`, { formula: `SUMPRODUCT(${test}*${col('cost')})`, result: cost }, { bold: true }, right, { ...box, numFmt: MONEY });
      put(`F${r}`, { formula: `IFERROR(E${r}/E$${end + 1},0)`, result: goods ? cost / goods : 0 }, {}, center, { ...box, numFmt: PERCENT });
      put(`G${r}:H${r}`, { formula: `REPT("█",ROUND(F${r}*20,0))`, result: '█'.repeat(goods ? Math.round((cost / goods) * 20) : 0) }, { size: 10, color: { argb: 'FF6F7DC8' } }, { wrapText: false }, box);
      r += 1;
    });
    sumRow('Cộng', [['D#', { formula: `SUM(D${from}:D${end})`, result: lines.length }, '', center], ['E#', { formula: `SUM(E${from}:E${end})`, result: goods }, MONEY], ['F#', { formula: `SUM(F${from}:F${end})`, result: goods ? 1 : 0 }, PERCENT, center], ['G#:H#', null]]);
  };
  const groups = (of, textOf = (v) => v || NO_NAME) => [...Map.groupBy(lines, of)].map(([value, list]) => ({ value, text: textOf(value, list), list, cost: list.reduce((n, x) => n + x.cost, 0) })).sort((a, b) => (a.value === '') - (b.value === '') || b.cost - a.cost || a.text.localeCompare(b.text, 'vi'));
  if (lines.length) {
    share('2. Chi phí theo phiếu', 'Phiếu mua hàng', 'ref', groups((x) => x.ref, (v, [x]) => [requestName(x.r.id, x.r.header.title), x.r.header.title && v].filter(Boolean).join(' · ')));
    let n = 3;
    if (!only) { share(`${n}. Chi phí theo bộ phận`, 'Bộ phận', 'department', groups((x) => x.department)); n += 1; }
    share(`${n}. Chi phí theo nhà cung cấp`, 'Nhà cung cấp', 'supplier', groups((x) => x.supplier));
    share(`${n + 1}. Chi phí theo hãng${lines.some((x) => x.inSet) ? ' (giá cả bộ tính vào hãng của động cơ)' : ''}`, 'Hãng', 'brand', groups((x) => x.brand));

    const top = items.map((x, i) => ({ x, at: HEAD + 1 + i })).filter(({ x }) => x.cost > 0).sort((a, b) => b.x.cost - a.x.cost).slice(0, TOP);
    if (top.length) {
      section(`${n + 2}. ${top.length === TOP ? `${TOP} món` : 'Các món'} có chi phí lớn nhất`, top.length);
      head([['A#', 'STT'], ['B#:C#', 'Thiết bị, hàng hóa'], ['D#', 'Số lượng'], ['E#', 'Thành tiền (đ)'], ['F#', 'Tỷ trọng'], ['G#:H#', 'Nhà cung cấp']]);
      top.forEach(({ x, at }, i) => {
        const text = [x.name, x.code, x.inSet].filter(Boolean).join(' · ');
        const suppliers = x.suppliers.join(', ');
        ws.getRow(r).height = Math.max(21, 15 * Math.max(Math.ceil(text.length / 40), Math.ceil(suppliers.length / 28)) + 6);
        put(`A${r}`, i + 1, {}, center, box);
        put(`B${r}:C${r}`, text, {}, { indent: 1 }, box);
        put(`D${r}`, `${x.total.toLocaleString('vi-VN')} ${x.unit}`.trim(), {}, center, box);
        put(`E${r}`, { formula: `'${ITEMS}'!${letter(ITEM_COLUMNS, 'cost')}${at}`, result: x.cost }, { bold: true }, right, { ...box, numFmt: MONEY });
        put(`F${r}`, { formula: `IFERROR(E${r}/E$${first},0)`, result: x.cost / goods }, {}, center, { ...box, numFmt: PERCENT });
        put(`G${r}:H${r}`, suppliers || null, {}, { indent: 1 }, box);
        r += 1;
      });
    }
  }

  // Chữ ký.
  keep(100);
  [26, 18, 56].forEach((h, i) => { ws.getRow(r + i).height = h; });
  for (const [range, title] of [['A#:B#', 'Người lập báo cáo'], ['C#:E#', 'Người mua hàng'], ['F#:H#', 'Người duyệt']]) {
    put(range.replaceAll('#', r), title, { size: 12, bold: true }, { ...center, vertical: 'bottom' });
    put(range.replaceAll('#', r + 1), '(Ký, họ tên)', { italic: true, color: GREY }, center);
  }
  ws.pageSetup.printArea = `A1:H${r + 2}`;
  ws.headerFooter.oddFooter = `&L&"${FONT},Italic"&9File có đơn giá, chỉ dùng nội bộ&R&"${FONT},Italic"&9Trang &P/&N`;
}
