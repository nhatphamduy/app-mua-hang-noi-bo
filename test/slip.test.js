// Đọc ảnh và PDF phiếu giao: nắn ảnh, dựng bảng, đối chiếu mã, đánh dấu chỗ không chắc. Bộ đọc chữ thật chỉ chạy ở trình duyệt, ở đây thay bằng chữ cho sẵn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { findPage, sharpness, straighten, takeLines } from '../public/slip-image.js';
import { countOf, findKnown, findTable, headOfSlip, toLine } from '../public/slip-read.js';
import { readSlip } from '../public/slip-ocr.js';
import { wordsOf } from '../public/slip-load.js';

const KNOWN = [{ name: 'Driver servo 400W', code: 'L5N-400', unit: 'Cái' }, { name: 'Driver servo 750W', code: 'L5N-750', unit: 'Cái' }, { name: 'Aptomat', code: 'A9F74210', unit: 'Cái' }, { name: 'Nút ấn', code: 'LA38-11', unit: 'Cái', spec: 'Đỏ' }, { name: 'Nút ấn', code: 'LA38-11', unit: 'Cái', spec: 'Vàng' }];
const AT = [100, 250, 700, 1300, 1550];
/** Chữ của một bảng: mỗi từ rộng 20 điểm một chữ cái, mỗi hàng cách 70. */
const wordsFor = (rows, { top = 400, conf = 95 } = {}) => rows.flatMap((cells, i) => cells.flatMap((text, j) => { let x = AT[j]; return String(text).split(' ').filter(Boolean).map((t) => { const w = { text: t, conf, x0: x, x1: x + t.length * 14, y0: top + i * 70, y1: top + i * 70 + 30 }; x = w.x1 + 12; return w; }); }));
const HEAD = ['STT', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Số lượng'];
const PAGE = { w: 2000, h: 2800, rows: [], cols: [] };
const cells = (t) => t.rows.map((r) => ['code', 'name', 'unit', 'qty'].map((k) => r.cells[k].text));

test('dựng lại bảng không có đường kẻ, dừng ở dòng cộng và chữ ký', () => {
  const t = findTable(PAGE, wordsFor([HEAD, ['1', 'L5N-400', 'Driver servo 400W', 'Cái', '2'], ['2', 'A9F74210', 'Aptomat', 'Cái', '15'], ['', '', 'Tổng cộng', '', '17'], ['', '', 'Người giao hàng', '', '']]));
  assert.deepEqual(cells(t), [['L5N-400', 'Driver servo 400W', 'Cái', '2'], ['A9F74210', 'Aptomat', 'Cái', '15']]);
  assert.equal(t.missed, 0);
});
test('món tên "Công tắc" không bị coi là dòng cộng, kể cả khi đọc sai dấu', () => {
  for (const name of ['Công tắc', 'Cong tic']) {
    const t = findTable(PAGE, wordsFor([HEAD, ['1', 'L5N-400', 'Driver', 'Cái', '2'], ['', 'LAY7', name, 'Cái', '4'], ['3', 'A9F74210', 'Aptomat', 'Cái', '5']]));
    assert.equal(t.rows.length, 3, name);
  }
});
test('bảng bị cắt giữa chừng thì biết là sót hàng', () => {
  const t = findTable(PAGE, wordsFor([HEAD, ['1', 'L5N-400', 'Driver', 'Cái', '2'], ['2', 'A9F74210', 'Aptomat', 'Cái', '5'], ['', '', 'Tổng cộng', '', '7'], ['3', 'LA38-11', 'Nút ấn', 'Cái', '1'], ['4', 'L5N-750', 'Driver', 'Cái', '1']]));
  assert.equal(t.rows.length, 2);
  assert.equal(t.missed, 2);
});
test('có cả yêu cầu và thực xuất thì lấy thực xuất; cột mã đọc sai tên thì nhìn chữ trong cột', () => {
  const t = findTable(PAGE, wordsFor([['STT', 'Mai so', 'Tên vật tư', 'Yêu cầu', 'Thực xuất'], ['1', 'L5N-400', 'Driver', '9', '2'], ['2', 'A9F74210', 'Aptomat', '8', '5']]));
  assert.deepEqual(t.rows.map((r) => [r.cells.code.text, r.cells.qty.text]), [['L5N-400', '2'], ['A9F74210', '5']]);
});
test('số lượng: dấu nghìn, số lẻ, và không phải số', () => {
  assert.deepEqual(['1.000', '1,000', '12,5', '15', 'abc', '1.2.3'].map(countOf), [1000, 1000, 12.5, 15, null, NaN].map((x) => (Number.isNaN(x) ? null : x)));
});

const row = (code, name, unit, qty, conf = 95) => ({ cells: Object.fromEntries(Object.entries({ code, name, unit, qty }).map(([k, text]) => [k, { text, conf }])) });
test('hai lần đọc khớp nhau và mã có trong danh mục thì không phải xem lại', () => {
  const l = toLine(row('L5N-400', 'Driver servo 400W', 'Cái', '2'), KNOWN, { code: 'L5N-400', qty: ['2'], digits: 1 });
  assert.equal(l.item, KNOWN[0]);
  assert.deepEqual([l.qty, l.why], [2, []]);
});
test('số lượng đọc hai lần khác nhau, hoặc trên giấy có nhiều chữ số hơn, thì phải xem lại', () => {
  const at = (again) => toLine(row('L5N-400', 'Driver', 'Cái', '13'), KNOWN, { code: 'L5N-400', ...again }).why;
  assert.deepEqual(at({ qty: ['18', '13'], digits: 2 }), ['qty']);
  assert.deepEqual(at({ qty: ['13'], digits: 3 }), ['qty']);
  assert.deepEqual(at({ qty: [], digits: 0 }), ['qty']);
});
test('mã gần giống, mã lạ, một mã nhiều món: đều phải xem lại, không tự nhận', () => {
  const near = toLine(row('L5N-4OO', 'Driver', 'Cái', '2'), KNOWN, { code: 'L5N-4OO', qty: ['2'], digits: 1 });
  assert.deepEqual([near.how, near.item, near.why], ['near', KNOWN[0], ['code']]);
  const fresh = toLine(row('ZZ-99817', 'Món lạ', 'Cái', '2'), KNOWN, { code: 'ZZ-99817', qty: ['2'], digits: 1 });
  assert.deepEqual([fresh.item, fresh.code, fresh.why], [null, 'ZZ-99817', ['code']]);
  const many = toLine(row('LA38-11', 'Nút ấn', 'Cái', '2'), KNOWN, { code: 'LA38-11', qty: ['2'], digits: 1 });
  assert.deepEqual([many.item, many.near.length, many.why], [null, 2, ['code']]);
  assert.equal(findKnown({ name: 'Driver servo 400W L5N-400 Leadshine', code: '' }, KNOWN).list[0], KNOWN[0]);
});
test('chữ lấy từ PDF không thể đọc nhầm: mã chỉ hơi giống là món khác', () => {
  const l = toLine(row('L5N-4OO', 'Driver', 'Cuộn dây', '2', 100), KNOWN, { exact: true });
  assert.deepEqual([l.item, l.near, l.unit, l.qty], [null, [KNOWN[0]], 'Cuộn dây', 2]);
  assert.deepEqual(toLine(row('ZZ-99817', 'Món lạ', 'Cái', '2', 100), KNOWN, { exact: true }).why, []);
});
test('số phiếu và nhà cung cấp ở đầu phiếu', () => {
  const words = wordsFor([['CÔNG TY TNHH MẪU'], ['Số: PG-0128 Ngày 28'], ['Khách hàng: Công ty Khác']], { top: 100 });
  assert.deepEqual(headOfSlip(words, null), { slip: 'PG-0128', supplier: 'CÔNG TY TNHH MẪU' });
});
test('một đoạn chữ PDF được chia thành từng từ đúng chỗ', () => {
  const words = wordsOf([{ str: 'Mã hàng', width: 70, height: 10, transform: [10, 0, 0, 10, 100, 500] }, { str: ' ', width: 5, height: 10, transform: [10, 0, 0, 10, 170, 500] }], (x, y) => [x * 2, 1000 - y]);
  assert.deepEqual(words.map((w) => [w.text, w.x0, w.x1]), [['Mã', 200, 240], ['hàng', 260, 340]]);
  assert.ok(words.every((w) => w.y0 < w.y1));
});

// ---- Ảnh: một tờ giấy trắng trên bàn tối, có bảng kẻ và các vệt mực giả chữ.
function photo({ tilt = 0, soft = 0 } = {}) {
  const [w, h] = [900, 1200];
  const px = new Uint8Array(w * h);
  const [c, s] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const ink = (x, y) => {
    if (x < 0 || y < 0 || x > 600 || y > 840) return 90;
    const inTable = x > 40 && x < 560 && y > 200 && y < 620;
    if (inTable && ((y - 200) % 60 < 2 || [40, 100, 300, 460, 558].some((v) => Math.abs(x - v) < 1.5))) return 30;
    if (inTable && (y - 200) % 60 > 22 && (y - 200) % 60 < 40 && x % 12 < 5 && [70, 200, 380, 510].some((v) => Math.abs(x - v) < 24)) return 30;
    return 235;
  };
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const [u, v] = [x - w / 2, y - h / 2]; px[y * w + x] = ink(u * c + v * s + 300, -u * s + v * c + 420); }
  for (let n = 0; n < soft; n += 1) { const old = px.slice(); for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) { const i = y * w + x; px[i] = (old[i - 1] + old[i] + old[i + 1] + old[i - w] + old[i + w] + old[i - w - 1] + old[i - w + 1] + old[i + w - 1] + old[i + w + 1]) / 9; } }
  return { w, h, px };
}
test('tìm được bốn góc tờ giấy chụp nghiêng, nắn thẳng rồi thấy đủ đường kẻ', () => {
  const src = photo({ tilt: 6 });
  const page = findPage(src);
  const want = [[-300, -420], [300, -420], [300, 420], [-300, 420]].map(([x, y]) => { const t = (6 * Math.PI) / 180; return [450 + x * Math.cos(t) - y * Math.sin(t), 600 + x * Math.sin(t) + y * Math.cos(t)]; });
  page.forEach(([x, y], i) => assert.ok(Math.hypot(x - want[i][0], y - want[i][1]) < 12, `góc ${i}: ${x},${y}`));
  const lines = takeLines(straighten(src));
  assert.equal(lines.rows.length, 7);
  assert.deepEqual([...new Set(lines.cols.map((l) => Math.round(l.x / 40)))].length, 5);
});
test('ảnh mờ bị trả lại, không đọc; người dùng vẫn đòi đọc thì mọi dòng phải xem lại', async () => {
  const src = photo({ soft: 6 });
  assert.ok(sharpness(straighten(src)) < sharpness(straighten(photo())));
  let asked = 0;
  const page = async () => { asked += 1; return wordsFor([HEAD, ['1', 'L5N-400', 'Driver', 'Cái', '2'], ['2', 'A9F74210', 'Aptomat', 'Cái', '5']]); };
  const shy = await readSlip(src, { page, cell: async () => '', known: KNOWN });
  assert.deepEqual([shy.blurry, shy.ok, shy.lines.length, asked], [true, false, 0, 0]);
  const forced = await readSlip(src, { page, cell: async () => '2', known: KNOWN, force: true });
  assert.ok(forced.lines.length > 0 && forced.lines.every((l) => l.why.includes('qty') && l.why.includes('code')));
});
test('bộ đọc và dữ liệu chữ nằm sẵn trong app, không tải từ Internet', () => {
  const vendor = (f) => new URL(`../public/vendor/${f}`, import.meta.url);
  const text = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  for (const f of ['tesseract.js', 'tesseract-worker.js', 'tesseract-core.js', 'vie.traineddata.gz', 'eng.traineddata.gz', 'pdf.js', 'pdf-worker.js', 'tesseract-pdfjs-LICENSE.txt']) assert.ok(existsSync(vendor(f)), f);
  for (const k of ['workerPath', 'corePath', 'langPath']) assert.match(text('slip-worker.js'), new RegExp(`${k}: at\\(`));
  for (const f of ['slip-worker.js', 'slip-load.js']) assert.doesNotMatch(text(f), /https?:\/\//);
});
