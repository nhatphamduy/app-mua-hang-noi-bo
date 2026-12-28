// Đọc một ảnh phiếu giao thành các dòng nháp. Chữ đọc bằng Tesseract ngay trên máy, không gửi ảnh đi đâu.
// Bộ đọc truyền từ ngoài vào (slip-worker.js ở trình duyệt, bản Node khi đo độ đúng) nên file này chạy được ở cả hai nơi.
import { straighten, takeLines, toPgm } from './slip-image.js';
import { bothRead, countOf, findTable, headOfSlip, lineWith, toLine } from './slip-read.js';

/** Dưới mức này chữ nhòe tới mức hay đọc sai, nên nhắc chụp lại. */
export const BLURRY = 0.25;
const DIGITS = '0123456789.,';
const CODES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-/.,()+_ ';

function crop(src, x0, y0, x1, y1, pad = 14) {
  const [a, b, c, d] = [Math.max(0, Math.round(x0)), Math.max(0, Math.round(y0)), Math.min(src.w, Math.round(x1)), Math.min(src.h, Math.round(y1))];
  const [w, h] = [Math.max(1, c - a) + pad * 2, Math.max(1, d - b) + pad * 2];
  const px = new Uint8Array(w * h).fill(255);
  for (let y = b; y < d; y += 1) px.set(src.px.subarray(y * src.w + a, y * src.w + c), (y - b + pad) * w + pad);
  return { w, h, px };
}
/** Khung ôm sát mực trong một ô. null nếu ô trống. */
function inkBox(src, x0, y0, x1, y1) {
  const [a, b, c, d] = [Math.max(0, Math.round(x0)), Math.max(0, Math.round(y0)), Math.min(src.w, Math.round(x1)), Math.min(src.h, Math.round(y1))];
  const [cols, rows] = [new Uint16Array(c - a), new Uint16Array(d - b)];
  let n = 0;
  for (let y = b; y < d; y += 1) for (let x = a; x < c; x += 1) if (src.px[y * src.w + x] < 130) { cols[x - a] += 1; rows[y - b] += 1; n += 1; }
  if (n < 25) return null;
  const ends = (list) => { let [i, j] = [0, list.length - 1]; while (i < j && list[i] < 2) i += 1; while (j > i && list[j] < 2) j -= 1; return [i, j]; };
  const [[l, r], [t, u]] = [ends(cols), ends(rows)];
  // Số cụm mực rời nhau theo chiều ngang: chữ in thì mỗi chữ số một cụm.
  let glyphs = 0;
  for (let i = l; i <= r; i += 1) if (cols[i] && (i === l || !cols[i - 1])) glyphs += 1;
  // Hai chữ số dính nhau vẫn là một cụm, nên đo thêm bề rộng: một chữ số in rộng chưa tới 0,9 chiều cao.
  const digits = Math.max(glyphs, Math.ceil((r - l + 1) / (u - t + 1) / 0.9));
  return { x0: a + l - 4, x1: a + r + 5, y0: b + t - 4, y1: b + u + 5, digits };
}

const turned = ({ w, h, px }) => { const out = { w: h, h: w, px: new Uint8Array(w * h) }; for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) out.px[x * h + (h - 1 - y)] = px[y * w + x]; return out; };
/**
 * gray: ảnh xám { w, h, px }. page(pgm): đọc cả trang, trả về [{ text, conf, x0, y0, x1, y1 }]. cell(pgm, { chars, lines }): đọc một ô, trả về chữ.
 * viet(pgm): đọc một ô hay một dòng chỉ bằng bộ chữ tiếng Việt, trả về chữ.
 * words: chữ có sẵn trong file PDF, đúng chỗ trên ảnh gray; có thì không phải đọc ảnh nữa.
 * known: các món app đã biết. force: ảnh mờ vẫn đọc. step(phần đã xong 0..1).
 * Trả về { ok, sharp, blurry, lines: [toLine], missed, slip, supplier, doubt }, doubt: những ô đầu phiếu chưa chắc ('supplier', 'slip'). Mờ quá thì blurry là true và không đọc, vì đọc ra cũng sai nhiều.
 */
export async function readSlip(gray, { page, cell, viet, words: ready, known, us = '', force = false, step = () => {} }) {
  let source = gray;
  for (let turn = 0; ; turn += 1) {
    const view = ready ? { ...gray, sharp: 1 } : straighten(source);
    const base = { sharp: view.sharp, blurry: view.sharp < BLURRY };
    if (base.blurry && !force) return { ...base, ok: false, lines: [], slip: '', supplier: '' };
    const drawn = takeLines(view);
    step(0.15);
    const words = ready || await page(toPgm(drawn.clean));
    const table = findTable({ w: view.w, h: view.h, rows: drawn.rows, cols: drawn.cols }, words);
    if (!table?.rows.length) {
      // Không thấy bảng thì có thể ảnh bị xoay ngang hay ngược: thử đủ bốn chiều.
      if (ready || turn === 3) return { ...base, ok: false, lines: [], ...headOfSlip(words, table, us) };
      source = turned(source);
      continue;
    }
    step(0.6);
    const head = headOfSlip(words, table, us);
    const from = { slip: [drawn.clean, words], supplier: [drawn.clean, words] };
    if (!ready && (!head.slip || !head.supplier)) {
      // Phần đầu phiếu hay in nhạt hơn bảng: tô đậm rồi đọc thêm một lần, chỉ lấy ô còn trống.
      const dark = darkTop(drawn.clean, table.top);
      const found = await page(toPgm(dark));
      const again = headOfSlip(found, null, us);
      for (const k of Object.keys(head)) if (!head[k] && again[k]) { head[k] = again[k]; from[k] = [dark, found]; }
    }
    const doubt = ready ? [] : await checkHead(head, from, { cell, viet });
    const lines = [];
    for (const [i, row] of table.rows.entries()) {
      const seen = ready ? { exact: true } : { ...await readCells(drawn.clean, table, row, cell), viet: await readName(drawn.clean, table, row, viet) };
      lines.push(toLine(row, known, seen));
      step(0.6 + (0.4 * (i + 1)) / table.rows.length);
    }
    // Ảnh mờ mà vẫn đọc thì không dòng nào được coi là chắc.
    if (base.blurry) for (const l of lines) l.why = ['code', 'name', 'qty', 'unit'];
    return { ...base, ok: true, lines, missed: table.missed, ...head, doubt: base.blurry ? ['supplier', 'slip'].filter((k) => head[k]) : doubt, table };
  }
}
const darkTop = ({ w, px }, top) => { const h = Math.max(1, Math.round(top)); return { w, h, px: px.slice(0, w * h).map((v) => 255 * (v / 255) ** 3) }; };
const around = (src, b, pad) => toPgm(crop(src, b.x0 - 4, b.y0 - 4, b.x1 + 4, b.y1 + 4, pad));
/** Đọc lại riêng tên nhà cung cấp và số phiếu. Hai lần khác nhau thì sửa dấu trong head và trả về ô đó để người dùng xem lại. */
async function checkHead(head, from, { cell, viet }) {
  const doubt = [];
  const own = lineWith(from.supplier[1], head.supplier);
  if (head.supplier) {
    const { text, sure } = own ? bothRead(head.supplier, await viet(around(from.supplier[0], own, 14))) : { text: head.supplier, sure: false };
    head.supplier = text;
    if (!sure) doubt.push('supplier');
  }
  const number = lineWith(from.slip[1], head.slip);
  if (head.slip && (!number || (await cell(around(from.slip[0], number, 14), { chars: CODES, lines: false })).replace(/^\W+|\W+$/g, '') !== head.slip)) doubt.push('slip');
  return doubt;
}
/** Đọc lại riêng ô tên bằng bộ chữ tiếng Việt. */
async function readName(clean, table, row, viet) {
  const c = table.columns.find((x) => x.kind === 'name');
  const own = row.cells.name.box;
  const box = own ? inkBox(clean, own.x0 - 3, own.y0 - 3, own.x1 + 3, own.y1 + 3) : c && !table.pile && inkBox(clean, c.x0 + 3, row.y0, c.x1 - 3, row.y1);
  return box ? viet(toPgm(crop(clean, box.x0, box.y0, box.x1, box.y1))) : null;
}
/** Đọc lại riêng ô số lượng và ô mã của một hàng. */
async function readCells(clean, table, row, cell) {
  const seen = { code: null, qty: [], digits: 0 };
  for (const kind of ['qty', 'code']) {
    const c = table.columns.find((x) => x.kind === kind);
    // Cột ghi mã chồng với tên và xuất xứ thì chỉ đọc lại đúng dòng mã.
    const own = kind === 'code' && row.cells.code.box;
    const box = own ? inkBox(clean, own.x0 - 3, own.y0 - 3, own.x1 + 3, own.y1 + 3) : c && inkBox(clean, c.x0 + 3, row.y0, c.x1 - 3, row.y1);
    if (!box) continue;
    const tall = box.y1 - box.y0 > table.size * 1.9;
    const read = (chars, pad) => cell(toPgm(crop(clean, box.x0, box.y0, box.x1, box.y1, pad)), { chars, lines: tall });
    if (kind === 'code') { seen.code = await read(CODES); continue; }
    seen.digits = tall ? 0 : box.digits;
    // Một nét đứng lẻ loi: chỉ có số 1 là hẹp như vậy.
    seen.one = box.digits === 1 && (box.x1 - box.x0 - 9) / (box.y1 - box.y0 - 9) < 0.42;
    seen.qty.push(await read(DIGITS));
    // Hai lần đọc khác nhau thì đọc lần ba, chừa lề rộng hơn.
    if (countOf(seen.qty[0]) !== countOf(row.cells.qty.text)) seen.qty.push(await read('', 40));
  }
  return seen;
}
