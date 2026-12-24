// Việc của người mua hàng: mở lại file phiếu đã sửa, ghi hàng về, xuất đúng danh sách đang lọc.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../server.js';
import { mergeFile } from '../public/merge-file.js';
import { filterBuying } from '../public/group-items.js';

let server;
let base;
before(async () => {
  server = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-mua-')), fetchImpl: async () => new Response('', { status: 404 }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const line = (name, code, qty, more = {}) => ({ name, code, brand: 'H', spec: '', unit: 'Cái', qty, sets: 1, issued: 0, note: '', ...more });
async function sent(header, lines) {
  const { data: r } = await api('POST', '/api/requests', { header, lines });
  return (await api('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version })).data;
}
const request = async (id) => (await api('GET', `/api/requests/${id}`)).data;
const DAY = '2026-12-24';

test('mở lại file phiếu: người mua giữ việc đã mua, chỉ nhận phần thay đổi', () => {
  const old = { header: { project: 'P', deliveryDate: '2026-12-30' }, lines: [
    line('Van', 'V1', 6, { uid: 'a', note: 'Đã đặt', price: 100, supplier: 'NCC' }), line('Dây', 'D1', 4, { uid: 'b', issued: 3, actualDate: DAY }),
    line('Ốc', 'O1', 9, { uid: 'c', note: 'Đã đặt' }), line('Đèn', 'E1', 1, { uid: 'd' })] };
  const same = () => ({ header: { ...old.header }, lines: old.lines.map((l) => ({ ...l, uid: undefined, price: 0, supplier: '', issued: 0, actualDate: '', note: '' })) });
  const file = same();
  assert.deepEqual(mergeFile(old, file, { buying: true }), [], 'file người đề nghị chưa có dấu mua thì không tính là khác');
  assert.deepEqual(file.lines.map((l) => [l.uid, l.note, l.issued, l.actualDate, l.price, l.supplier]), [['a', 'Đã đặt', 0, '', 100, 'NCC'], ['b', '', 3, DAY, 0, ''], ['c', 'Đã đặt', 0, '', 0, ''], ['d', '', 0, '', 0, '']]);

  const next = same();
  next.lines[0].qty = 8;
  next.lines.splice(2, 1);
  next.lines.reverse();
  next.lines.push(line('Van', 'V2', 5));
  next.header.deliveryDate = '2026-12-28';
  const changes = mergeFile(old, next, { buying: true });
  assert.deepEqual(changes.map((x) => x.text), ['Van V1: số lượng 6 thành 8 (đã đặt, nhớ đặt thêm 2)', 'Thêm: Van V2, 5 Cái', '3 món: ngày cần 30/12/2026 thành 28/12/2026', 'Bỏ: Ốc O1, 9 Cái (đã đặt, nhớ báo nhà cung cấp nếu không cần nữa)']);
  assert.deepEqual(changes.map((x) => x.bad), [true, false, false, true]);
  assert.deepEqual(next.lines.map((l) => l.uid), ['d', 'b', 'a', undefined]);

  const more = same();
  more.lines[0].qty = 8;
  assert.match(mergeFile({ ...old, orders: { a: {} } }, more, { buying: true })[0].text, /thành 8 \(đã đặt\)$/, 'nằm trong đơn thì phần tăng tự vào Chưa mua');

  // Cùng mã, khác quy cách là hai món: không nối nhầm, mỗi dòng cũ chỉ nối một lần.
  const colors = { header: {}, lines: [line('Nút', 'N1', 2, { uid: 'x', spec: 'Đỏ', note: 'Đã đặt' }), line('Nút', 'N1', 2, { uid: 'y', spec: 'Xanh' })] };
  const swapped = { header: {}, lines: [line('Nút', 'N1', 2, { spec: 'Xanh' }), line('Nút', 'N1', 2, { spec: 'Đỏ' })] };
  assert.deepEqual(mergeFile(colors, swapped, { buying: true }), []);
  assert.deepEqual(swapped.lines.map((l) => [l.uid, l.note]), [['y', ''], ['x', 'Đã đặt']]);

  // Người đề nghị mở file người mua gửi về: số về theo file, và báo khi file làm mất số đã ghi.
  const back = same();
  back.lines[0].issued = 6;
  const seen = mergeFile(old, back, { buying: false });
  assert.deepEqual(seen.map((x) => [x.text, x.bad]), [['Van V1: đã về 0 thành 6', false], ['Dây D1: đã về 3 thành 0', true], ['Ốc O1: bỏ dấu đã đặt', true]]);
  assert.deepEqual([back.lines[0].uid, back.lines[0].price], ['a', 100]);
});

test('ghi hàng về cho nhiều dòng một lần', async () => {
  const [a, b] = [await sent({ project: 'A' }, [line('Van', 'HV-1', 10), line('Dây', 'HV-2', 4)]), await sent({ project: 'B' }, [line('Van', 'HV-1', 5)])];
  const uid = a.lines[0].uid;
  const { data: order } = await api('POST', '/api/orders', { date: DAY, supplier: 'NCC', lines: [{ requestId: a.id, uid, qty: 10, price: 100 }, { requestId: b.id, uid: b.lines[0].uid, qty: 5, price: 100 }] });
  assert.deepEqual(order.lines.map((x) => [x.issued, x.arrivedOn, x.ahead]), [[0, '', []], [0, '', []]]);
  const arrive = (lines) => api('POST', '/api/to-buy/arrive', { lines });
  const both = [{ requestId: a.id, uid, from: 0, add: 6, day: DAY }, { requestId: b.id, uid: b.lines[0].uid, from: 0, add: 5, day: DAY }];
  assert.equal((await arrive(both)).status, 200);
  const now = async () => (await api('GET', `/api/orders/${order.id}`)).data;
  assert.deepEqual((await now()).lines.map((x) => [x.arrived, x.arrivedOn]), [[6, DAY], [5, DAY]]);
  assert.deepEqual((await api('GET', '/api/to-buy')).data.filter((l) => l.uid === uid).map((l) => [l.status, l.left, l.issued]), [['ordered', 4, 6]]);

  assert.equal((await arrive(both)).status, 409, 'bấm hai lần không cộng hai lần');
  assert.equal((await arrive([{ requestId: b.id, uid: b.lines[0].uid, from: 5, add: -5, day: '' }, { requestId: a.id, uid, from: 0, add: 1, day: DAY }])).status, 409);
  assert.equal((await request(b.id)).lines[0].issued, 5, 'một dòng sai thì không ghi dòng nào');
  for (const bad of [{ add: 0 }, { add: 'x' }, { add: -7 }, { day: '2026-02-30' }, { day: '' }]) assert.equal((await arrive([{ requestId: a.id, uid, from: 6, add: 1, day: DAY, ...bad }])).status, 400, JSON.stringify(bad));
  assert.equal((await arrive([])).status, 400);

  assert.equal((await arrive([{ requestId: a.id, uid, from: 6, add: -6, day: '' }])).status, 200, 'hoàn tác');
  const { lines } = await request(a.id);
  assert.deepEqual([lines[0].issued, lines[0].actualDate, lines[0].note], [0, '', 'Đã đặt']);

  const { data: draft } = await api('POST', '/api/requests', { header: { project: 'C' }, lines: [line('Van', 'HV-1', 1)] });
  assert.equal((await arrive([{ requestId: draft.id, uid: draft.lines[0].uid, from: 0, add: 1, day: DAY }])).status, 409, 'phiếu đang soạn');
});

test('dòng nằm trong hai đơn: báo đơn đặt trước còn thiếu', async () => {
  const r = await sent({ project: 'Hai đơn' }, [line('Van', 'HD-1', 10)]);
  const order = async (qty) => (await api('POST', '/api/orders', { date: DAY, supplier: 'NCC', lines: [{ requestId: r.id, uid: r.lines[0].uid, qty }] })).data;
  const [first, second] = [await order(4), await order(6)];
  assert.deepEqual([first.lines[0].ahead, second.lines[0].ahead], [[], [first.number]]);
});

test('Excel của Cần mua đúng bằng danh sách đang lọc', async () => {
  await sent({ project: 'Lọc', deliveryDate: '2020-01-01' }, [line('Băng tải', 'LOC-1', 1), line('Bơm', 'LOC-2', 1)]);
  await sent({ project: 'Lọc', deliveryDate: '2099-01-01' }, [line('Băng tải', 'LOC-3', 1)]);
  const codes = async (query) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await (await fetch(`${base}/api/to-buy/excel?by=brand&status=todo&${query}`)).arrayBuffer());
    return [...new Set(JSON.stringify(wb.worksheets[0].getSheetValues()).match(/LOC-\d/g) || [])].sort();
  };
  assert.deepEqual(await codes(''), ['LOC-1', 'LOC-2', 'LOC-3']);
  assert.deepEqual(await codes('q=bang%20tai'), ['LOC-1', 'LOC-3']);
  assert.deepEqual(await codes('q=bang%20tai&late'), ['LOC-1']);
  const l = { name: 'Van', code: 'A', brand: 'B', spec: '', project: 'Máy đóng gói', supplier: '', requestId: 7, status: 'todo', due: '2026-12-24', promised: '' };
  assert.equal(filterBuying([l], { query: '#7 dong goi' }, '2026-12-24').length, 1);
  assert.equal(filterBuying([l], { late: true }, '2026-12-24').length, 0, 'đúng ngày thì chưa trễ');
  assert.equal(filterBuying([{ ...l, promised: '2026-12-20' }], { late: true }, '2026-12-24').length, 1);
});

test('tên phiếu đi theo file Excel, không hiện trên form', async () => {
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Tên', title: 'Tủ điện chính' }, lines: [line('Van', 'TEN-1', 1)] });
  const file = Buffer.from(await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer());
  const read = await (await fetch(`${base}/api/import`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })).json();
  assert.deepEqual([read.own, read.title], [true, 'Tủ điện chính']);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file);
  assert.equal(JSON.stringify(wb.worksheets.find((ws) => ws.state === 'visible').getSheetValues()).includes('Tủ điện chính'), false);
  // File xuất từ bản app cũ chưa có tên phiếu thì vẫn mở được.
  wb.getWorksheet('Sheet1').getCell('D2').value = null;
  const old = await (await fetch(`${base}/api/import`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from(await wb.xlsx.writeBuffer()) })).json();
  assert.deepEqual([old.own, old.title], [true, '']);
});
