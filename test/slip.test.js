// Đọc ảnh và PDF phiếu giao: nắn ảnh, dựng bảng, đối chiếu mã, đánh dấu chỗ không chắc. Bộ đọc chữ thật chỉ chạy ở trình duyệt, ở đây thay bằng chữ cho sẵn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { findPage, sharpness, straighten, takeLines, toGray } from '../public/slip-image.js';
import { bothRead, codeIn, countOf, findKnown, findTable, headOfSlip, lineWith, sameFirm, toLine } from '../public/slip-read.js';
import { projectsOfPo } from '../public/receive-plan.js';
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
  const fresh = toLine(row('ZZ-99817', 'Món lạ', 'Cái', '2', 85), KNOWN, { code: 'ZZ-99817', qty: ['2'], digits: 1 });
  assert.deepEqual([fresh.item, fresh.code, fresh.why], [null, 'ZZ-99817', ['code']]);
  const many = toLine(row('LA38-11', 'Nút ấn', 'Cái', '2'), KNOWN, { code: 'LA38-11', qty: ['2'], digits: 1 });
  assert.deepEqual([many.item, many.near.length, many.why], [null, 2, ['code']]);
  assert.equal(findKnown({ name: 'Driver servo 400W L5N-400 Leadshine', code: '' }, KNOWN).list[0], KNOWN[0]);
});
test('mã mới ở cột mã, đọc hai lần rõ và giống hệt nhau thì không bắt xem lại; thiếu một điều là vẫn báo', () => {
  const at = (code, again, conf = 95, more = {}) => toLine(row(code, 'Món lạ', 'Cái', '2', conf), KNOWN, { code: again, qty: ['2'], digits: 1, viet: 'Món lạ', ...more }).why;
  assert.deepEqual(at('ZZ-99817', 'ZZ-99817'), []);
  assert.deepEqual(at('ZZ-99817', 'ZZ-9981T'), ['code'], 'hai lần khác nhau');
  assert.deepEqual(at('ZZ-99817', 'ZZ-99817', 85), ['code'], 'đọc chưa rõ');
  assert.deepEqual(at('ZZ-99817', null), ['code'], 'chỉ đọc được một lần');
  assert.deepEqual(at('Z9', 'Z9'), ['code'], 'mã quá ngắn');
  assert.deepEqual(at('L5N-4OO', 'L5N-4OO'), ['code'], 'giống một mã đã biết');
  assert.deepEqual(at('ZZ-99817', 'ZZ-99817', 95, { qty: ['7'] }), ['qty'], 'số lượng chưa chắc vẫn báo');
  assert.deepEqual(toLine(row('', 'Cáp lạ (30417)', 'Cái', '2'), KNOWN, { qty: ['2'], digits: 1, viet: 'Cáp lạ (30417)' }).why, ['code'], 'mã nằm trong tên');
});
test('tên hàng rơi dấu ở lần đọc trang thì lấy dấu của lần đọc tiếng Việt và nhắc xem lại', () => {
  assert.deepEqual(bothRead('Ong ruột ga lõi thép D20', 'Ống ruột gà lõi thép D20'), { text: 'Ống ruột gà lõi thép D20', sure: false });
  assert.deepEqual(bothRead('Vòng bi 6204-2RS', 'Vòng bi 6204-2R5'), { text: 'Vòng bi 6204-2RS', sure: true });
  assert.deepEqual(bothRead('Õ cắm (3 chan det)', 'Õ cắm (3 chân dẹt)'), { text: 'Ổ cắm (3 chân dẹt)', sure: false });
  assert.deepEqual(bothRead('Dây mạng HONG JIAN', 'Dây mạng HONG MIAN'), { text: 'Dây mạng HONG JIAN', sure: false });
  assert.deepEqual([bothRead('Vòng bi', '').sure, bothRead('', 'Vòng bi').sure], [false, false]);
  const seen = { code: 'ZZ-99817', qty: ['2'], digits: 1 };
  assert.deepEqual(toLine(row('ZZ-99817', 'Vong bi', 'Cái', '2'), KNOWN, { ...seen, viet: 'Vòng bi' }).why, ['name']);
  assert.deepEqual(toLine(row('ZZ-99817', 'Vòng bi', 'Cái', '2'), KNOWN, { ...seen, viet: 'Vòng bi' }).why, []);
  // Món đã khớp danh mục thì dùng tên trong danh mục nên không phải xem; chỉ báo khi người dùng muốn ghi theo phiếu.
  const matched = toLine(row('L5N-400', 'Đriver', 'Cái', '2'), KNOWN, { code: 'L5N-400', qty: ['2'], digits: 1, viet: 'Driver' });
  assert.deepEqual([matched.why, matched.shaky], [[], true]);
});
test('chữ lấy từ PDF không thể đọc nhầm: mã chỉ hơi giống là món khác', () => {
  const l = toLine(row('L5N-4OO', 'Driver', 'Cuộn dây', '2', 100), KNOWN, { exact: true });
  assert.deepEqual([l.item, l.near, l.unit, l.qty], [null, [KNOWN[0]], 'Cuộn dây', 2]);
  assert.deepEqual(toLine(row('ZZ-99817', 'Món lạ', 'Cái', '2', 100), KNOWN, { exact: true }).why, []);
});
test('số phiếu và nhà cung cấp ở đầu phiếu', () => {
  const words = wordsFor([['CÔNG TY TNHH MẪU'], ['Số: PG-0128 Ngày 28'], ['Khách hàng: Công ty Khác']], { top: 100 });
  assert.deepEqual(headOfSlip(words, null), { slip: 'PG-0128', supplier: 'CÔNG TY TNHH MẪU', po: '' });
});

// ---- Các kiểu phiếu nhà cung cấp hay gửi. Bố cục mô phỏng, mọi tên, mã và số đều bịa.
/** Đặt chữ theo tọa độ: [x, y, 'câu chữ']. */
const place = (list, conf = 92) => list.flatMap(([x0, y, text]) => { let x = x0; return text.split(' ').map((t) => { const w = { text: t, conf, x0: x, x1: x + t.length * 14, y0: y - 15, y1: y + 15 }; x = w.x1 + 12; return w; }); });
const across = (...ys) => ys.map((y) => ({ y, x0: 80, x1: 1950 }));
test('mã nằm trong tên hàng: trong ngoặc, giữa câu, hoặc tên mẫu ở cuối', () => {
  const want = { 'Cáp mạng CAT6 dài 0.5M Mauhang (30417 )': '30417', 'Cáp USB dài 1M Mauhang ( 304 18)': '30418', 'Cáp mạng dài 2M (30419) truyền': '30419', 'Đầu giắc DB9-RS485 DT 7000 MAUTECH': 'DT 7000', 'Dây RS422/RS485 K-205501-1.5M MAUTEK': 'K-205501-1.5M', 'Nguồn Mau ABC60A24-P2K (60W/24.0V/2.50A)': 'ABC60A24-P2K', 'Bộ thu sóng 2,4/5 GHz, hiệu MAU-LINK, Falcon QX2U Mini': 'Falcon QX2U Mini', 'Cáp HDMI 1.4 dài 5M': '', 'Gia công phay tấm đế': '' };
  for (const [name, code] of Object.entries(want)) assert.equal(codeIn(name), code, name);
  const l = toLine(row('', 'Cáp mạng Mauhang (30417)', 'Cái', '2'), KNOWN, { qty: ['2'], digits: 1 });
  assert.deepEqual([l.code, l.why], ['30417', ['code']], 'mã lấy từ tên thì vẫn phải xem lại');
});
test('đơn đặt hàng song ngữ: cột ngày giao không phải mã, đơn giá không phải số lượng', () => {
  const t = findTable({ ...PAGE, rows: across(560, 680, 780) }, place([[90, 590, 'Period of Deliver'], [400, 590, 'Discription for good'], [1100, 590, 'Unit'], [1300, 590, "Q'ty"], [1500, 590, 'Unit price'], [1760, 590, 'Amount'], [90, 640, '(Ngày giao hàng)'], [400, 640, '(Tên mô tả)'], [1100, 640, '(Đơn vị)'], [1290, 640, '(Số lượng)'], [1510, 640, '(VNĐ)'], [1770, 640, '(VNĐ)'],
    [400, 730, 'Cáp mạng Mauhang (30417)'], [1110, 730, 'cái'], [1330, 730, '27'], [1510, 730, '11,000'], [1770, 730, '297,000'], [100, 830, '20/11/2026'], [400, 830, 'Đầu nối Mauhang (30418)'], [1110, 830, 'cái'], [1330, 830, '9'], [1510, 830, '12,000'], [1770, 830, '108,000']]));
  assert.deepEqual(cells(t), [['', 'Cáp mạng Mauhang (30417)', 'cái', '27'], ['', 'Đầu nối Mauhang (30418)', 'cái', '9']]);
});
test('tiêu đề ba dòng trong khung không sinh ra dòng hàng', () => {
  const t = findTable({ ...PAGE, rows: across(500, 660, 760) }, place([[90, 530, 'STT'], [300, 530, 'Tên, nhãn hiệu, quy cách'], [300, 580, 'phẩm chất vật tư, dụng cụ'], [300, 630, 'sản phẩm, hàng hóa'], [860, 580, 'Mã số'], [1150, 560, 'Đơn vị'], [1170, 600, 'tính'], [1320, 560, 'Số'], [1310, 600, 'lượng'], [1500, 580, 'Đơn giá'],
    [100, 710, '1'], [300, 710, 'Nguồn Mau ABC60A24-P2K'], [830, 710, 'ABC60A24-P2K'], [1160, 710, 'Cái'], [1330, 710, '2']]));
  assert.deepEqual(cells(t), [['ABC60A24-P2K', 'Nguồn Mau ABC60A24-P2K', 'Cái', '2']]);
  const l = toLine(t.rows[0], KNOWN, { code: 'ABGC60A24-P2)', qty: ['2'], digits: 1 });
  assert.equal(l.code, 'ABC60A24-P2K', 'hai lần đọc khác nhau thì theo bản khớp với tên');
});
test('Delivery Note: mã, tên, xuất xứ chồng trong một cột thì tách ra được', () => {
  const block = (y, n, code, name, qty, unit) => [[110, y, String(n)], [170, y, 'P990001 KHO MOI'], [170, y + 45, code], [170, y + 90, name], [170, y + 135, 'CHINA'], [900, y + 45, '08 Dec 2026'], [1400, y + 90, qty], [1600, y + 90, unit]];
  const t = findTable({ ...PAGE, rows: across(480, 720, 940, 1160) }, place([[110, 510, 'No'], [170, 510, 'Customer PO'], [170, 560, 'Product Code'], [170, 610, 'Product Name'], [170, 660, 'Origin'], [900, 510, 'Sales Order Date'], [900, 560, 'Sales Order Number'], [1370, 610, 'Quantity'], [1600, 610, 'UOM'], ...block(760, 1, 'M-ABCD8-6', 'ECONOMY BUSH', '4', 'EA'), ...block(980, 2, 'QCNAL8-4040-1999', 'FRAME', '3', 'PCS')]));
  assert.deepEqual(cells(t), [['M-ABCD8-6', 'ECONOMY BUSH', 'EA', '4'], ['QCNAL8-4040-1999', 'FRAME', 'PCS', '3']]);
});
test('đầu phiếu: bên nhận không phải nhà cung cấp, số đơn hàng không phải số phiếu', () => {
  const us = 'CÔNG TY TNHH ABCX';
  const at = (list) => headOfSlip(place(list), null, us);
  assert.deepEqual(at([[100, 100, 'CÔNG TY TNHH MẪU TECH'], [600, 300, 'Số đơn hàng : 990001'], [600, 350, 'Số : LXK90001'], [100, 500, 'Tên Công ty: CÔNG TY TNHH ABCX']]), { slip: 'LXK90001', supplier: 'CÔNG TY TNHH MẪU TECH', po: '' });
  assert.deepEqual(at([[1400, 60, 'ABCX COMPANY LIMITED'], [600, 150, 'PURCHASE ORDER'], [600, 220, 'Purchase Order No ABCX-MAU-990001'], [100, 400, 'Supplier'], [300, 400, 'CÔNG TY TNHH MẪU SỐ'], [1200, 400, 'Company Name'], [1500, 400, 'ABCX COMPANY']]), { slip: 'ABCX-MAU-990001', supplier: 'CÔNG TY TNHH MẪU SỐ', po: 'ABCX-MAU-990001' });
  assert.equal(at([[100, 500, 'Đơn vị nhận: CÔNG TY TNHH ABCX']]).supplier, '');
});
test('tên nhà cung cấp đọc sai vài chữ thì nhận ra tên đã dùng, còn tên khác hẳn thì không', () => {
  const list = ['Công ty TNHH Mẫu Tech Hải Dương', 'Công ty CP Ví Dụ'];
  assert.equal(sameFirm('CONG TY T1NHH MAU TFCH HAI DUONG', list), list[0]);
  assert.equal(sameFirm('CONG TY TNHH MAU TFCH HAI DUONC', list), list[0]);
  assert.equal(sameFirm('CÔNG TY TNHH KHÁC', list), '');
});
test('số PO trên phiếu gợi ý đúng dự án, không khớp thì không đoán', () => {
  const coming = [{ contract: 'PO P990001', project: 'Kho mới' }, { contract: 'P990002', project: 'Băng tải' }];
  assert.deepEqual(projectsOfPo('P990001 KHO MOI', coming, []), { list: ['Kho mới'], sure: true });
  assert.deepEqual(projectsOfPo('H77 LINE BANGTAI', [], ['Băng tải', 'Kho mới']), { list: ['Băng tải'], sure: false });
  assert.deepEqual(projectsOfPo('ZZ-1', coming, ['Kho mới']), { list: [], sure: false });
});
test('mực đỏ của con dấu nhạt đi, chữ đen chụp chỗ tối vẫn đậm', () => {
  const px = (list) => toGray({ width: list.length, height: 1, data: Uint8ClampedArray.from(list.flatMap((c) => [...c, 255])) }).px;
  const [red, black, dim, white] = px([[215, 70, 80], [40, 40, 45], [84, 80, 104], [235, 235, 235]]);
  assert.ok(red > 200 && black < 50 && dim < 90 && white > 230, [red, black, dim, white].join());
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
  assert.equal(new Set(lines.rows.map((l) => Math.round(l.y / 40))).size, 7);
  assert.deepEqual([...new Set(lines.cols.map((l) => Math.round(l.x / 40)))].length, 5);
});
test('ảnh mờ bị trả lại, không đọc; người dùng vẫn đòi đọc thì mọi dòng phải xem lại', async () => {
  const src = photo({ soft: 6 });
  assert.ok(sharpness(straighten(src)) < sharpness(straighten(photo())));
  let asked = 0;
  const page = async () => { asked += 1; return wordsFor([HEAD, ['1', 'L5N-400', 'Driver', 'Cái', '2'], ['2', 'A9F74210', 'Aptomat', 'Cái', '5']]); };
  const shy = await readSlip(src, { page, cell: async () => '', viet: async () => '', known: KNOWN });
  assert.deepEqual([shy.blurry, shy.ok, shy.lines.length, asked], [true, false, 0, 0]);
  const forced = await readSlip(src, { page, cell: async () => '2', viet: async () => '', known: KNOWN, force: true });
  assert.ok(forced.lines.length > 0 && forced.lines.every((l) => l.why.includes('qty') && l.why.includes('code')));
});
test('nhà cung cấp và số phiếu đọc lại lần nữa, hai lần khác nhau thì báo để xem lại', async () => {
  const words = [...wordsFor([['CÔNG TY CP TỰ ĐỘNG MAU B'], ['Số: PXK-2157']], { top: 20 }), ...wordsFor([HEAD, ['1', 'L5N-400', 'Driver', 'Cái', '2'], ['2', 'A9F74210', 'Aptomat', 'Cái', '5']], { top: 200 })];
  const read = async (firm, number) => readSlip(photo(), { page: async () => words, cell: async () => number, viet: async () => firm, known: KNOWN });
  const [good, bad] = [await read('CÔNG TY CP TỰ ĐỘNG MAU B', 'PXK-2157'), await read('CÔNG TY CP TỰ ĐỘNG MẪU B', 'PXK-2167')];
  assert.deepEqual([good.ok, good.supplier, good.slip, good.doubt], [true, 'CÔNG TY CP TỰ ĐỘNG MAU B', 'PXK-2157', []]);
  assert.deepEqual([bad.supplier, bad.slip, bad.doubt], ['CÔNG TY CP TỰ ĐỘNG MẪU B', 'PXK-2157', ['supplier', 'slip']]);
  assert.equal(lineWith(words, 'CÔNG TY KHÁC HẲN TÊN NÀY'), null);
});
test('bộ đọc và dữ liệu chữ nằm sẵn trong app, không tải từ Internet', () => {
  const vendor = (f) => new URL(`../public/vendor/${f}`, import.meta.url);
  const text = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  for (const f of ['tesseract.js', 'tesseract-worker.js', 'tesseract-core.js', 'vie.traineddata.gz', 'eng.traineddata.gz', 'pdf.js', 'pdf-worker.js', 'tesseract-pdfjs-LICENSE.txt']) assert.ok(existsSync(vendor(f)), f);
  for (const k of ['workerPath', 'corePath', 'langPath']) assert.match(text('slip-worker.js'), new RegExp(`${k}: at\\(`));
  for (const f of ['slip-worker.js', 'slip-load.js']) assert.doesNotMatch(text(f), /https?:\/\//);
});
