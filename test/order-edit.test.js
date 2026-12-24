// Sửa đơn đặt hàng đã tạo: giá, số lượng, thêm và bỏ món.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { createApp } from '../server.js';
import { openStore } from '../lib/db.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed');
let server;
let base;
before(async () => {
  server = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-don-')), fetchImpl: async () => new Response('', { status: 404 }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const DAY = '2026-12-24';
const line = (name, code, qty, more = {}) => ({ name, code, brand: 'H', spec: '', unit: 'Cái', qty, sets: 1, issued: 0, note: '', ...more });
async function sent(project, lines) {
  const { data: r } = await api('POST', '/api/requests', { header: { project }, lines });
  return (await api('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version })).data;
}
const request = async (id) => (await api('GET', `/api/requests/${id}`)).data;
const read = async (o) => (await api('GET', `/api/orders/${o.id}`)).data;
const pick = (r, i, qty, price = 0) => ({ requestId: r.id, uid: r.lines[i].uid, qty, price });
const place = async (lines, more = {}) => (await api('POST', '/api/orders', { date: DAY, supplier: 'NCC', lines, ...more })).data;
/** Sửa đơn, lấy bản mới nhất làm gốc. */
const edit = async (o, items, more = {}) => { const { id, number, date, supplier, due, note, version } = await read(o); return api('PUT', `/api/orders/${id}`, { number, date, supplier, due, note, version, items, ...more }); };
const arrive = async (r, i, from, add) => assert.equal((await api('POST', '/api/to-buy/arrive', { lines: [{ requestId: r.id, uid: r.lines[i].uid, from, add, day: DAY }] })).status, 200);
/** Phần còn phải mua của một phiếu: [tên, số]. */
const todo = async (r) => (await api('GET', '/api/to-buy')).data.filter((l) => l.requestId === r.id && l.status !== 'ordered').map((l) => [l.name, l.left]);
const cost = async (r) => (await api('GET', '/api/requests')).data.find((x) => x.id === r.id).cost;

test('sửa giá, số lượng, thêm và bỏ món: phiếu, Cần mua và tổng tiền đi theo', async () => {
  const r = await sent('Sửa', [line('Van', 'S1', 10), line('Dây', 'S2', 4), line('Ốc', 'S3', 6)]);
  const o = await place([pick(r, 0, 10, 100), pick(r, 1, 4, 50)]);
  assert.equal(await cost(r), 1200);
  const { status, data } = await edit(o, [pick(r, 0, 7, 120), pick(r, 2, 6, 30)]);
  assert.equal(status, 200);
  assert.deepEqual(data.lines.map((x) => [x.name, x.qty, x.price, x.rest]), [['Van', 7, 120, 3], ['Ốc', 6, 30, 0]]);
  assert.equal(data.cost, 1020);
  assert.deepEqual(data.edits.map((x) => x.changes), [[`Van S1 (phiếu #${r.id}): số lượng 10 thành 7`, `Van S1 (phiếu #${r.id}): đơn giá 100 đ thành 120 đ`, `Thêm Ốc S3 (phiếu #${r.id}): 6 Cái`, `Bỏ Dây S2 (phiếu #${r.id}): 4 Cái`]]);
  const now = await request(r.id);
  assert.deepEqual(now.lines.map((l) => [l.name, l.price, l.supplier, l.note]), [['Van', 120, 'NCC', ''], ['Dây', 50, 'NCC', ''], ['Ốc', 30, 'NCC', 'Đã đặt']]);
  assert.deepEqual(await todo(r), [['Van', 3], ['Dây', 4]]);
  assert.equal(await cost(r), 1200 + 200 + 180);
  // Tăng lại cho đủ thì hết phần thiếu.
  await edit(o, [pick(r, 0, 10, 120), pick(r, 2, 6, 30)]);
  assert.deepEqual(await todo(r), [['Dây', 4]]);
  assert.equal((await request(r.id)).lines[0].note, 'Đã đặt');
});

test('chỉ sửa phần đầu thì không tính là sửa món; đổi nhà cung cấp thì phiếu đổi theo', async () => {
  const r = await sent('Đầu', [line('Van', 'D1', 2), line('Dây', 'D2', 2)]);
  const o = await place([pick(r, 0, 2, 10), pick(r, 1, 2, 10)]);
  const mine = await request(r.id);
  mine.lines[1].supplier = 'Người mua ghi tay';
  assert.equal((await api('PUT', `/api/requests/${r.id}`, mine)).status, 200);
  const due = await edit(o, undefined, { due: '2026-12-30' });
  assert.deepEqual([due.status, due.data.edits, due.data.lines.length], [200, undefined, 2]);
  assert.equal((await request(r.id)).lines[1].supplier, 'Người mua ghi tay', 'không đổi nhà cung cấp thì không đụng phiếu');
  const same = await edit(o, [pick(r, 0, 2, 10), pick(r, 1, 2, 10)]);
  assert.equal(same.data.edits, undefined, 'lưu mà không đổi gì');
  assert.equal((await edit(o, undefined, { supplier: 'NCC mới' })).status, 200);
  assert.deepEqual((await request(r.id)).lines.map((l) => l.supplier), ['NCC mới', 'NCC mới']);
});

test('món đã về: không bỏ được, không giảm dưới số đã về; sổ Đã nhận giữ nguyên', async () => {
  const r = await sent('Về', [line('Van', 'V1', 10), line('Dây', 'V2', 5)]);
  const o = await place([pick(r, 0, 10, 100), pick(r, 1, 5)]);
  await arrive(r, 0, 0, 6);
  await api('POST', `/api/requests/${r.id}/receive`, { lines: [{ uid: r.lines[0].uid, qty: 6 }] });
  const less = await edit(o, [pick(r, 0, 5, 100), pick(r, 1, 5)]);
  assert.deepEqual([less.status, /đã về 6/.test(less.data.error)], [409, true]);
  const drop = await edit(o, [pick(r, 1, 5)]);
  assert.deepEqual([drop.status, /không bỏ được/.test(drop.data.error)], [409, true]);
  assert.equal((await read(o)).edits, undefined, 'sai thì không ghi gì');
  // Nhà cung cấp chỉ giao được 6: giảm xuống đúng số đã về thì đơn xong phần đó, 4 cái còn lại phải mua chỗ khác.
  const { data } = await edit(o, [pick(r, 0, 6, 110)]);
  assert.equal(data.status, 'done');
  const now = await request(r.id);
  assert.deepEqual([now.lines[0].issued, now.lines[0].price, now.receipts[r.lines[0].uid].qty], [6, 110, 6]);
  assert.deepEqual(await todo(r), [['Van', 4], ['Dây', 5]]);
  // Đơn đã về đủ vẫn sửa được giá theo hóa đơn.
  assert.deepEqual([(await edit(o, [pick(r, 0, 6, 105)])).data.cost, (await request(r.id)).lines[0].price], [630, 105]);
});

test('một dòng nằm ở hai đơn: không làm lệch số về của đơn kia, không đè giá của nhau', async () => {
  const r = await sent('Hai đơn', [line('Van', 'H1', 10)]);
  const one = await place([pick(r, 0, 4, 100)], { supplier: 'A' });
  const two = await place([pick(r, 0, 4, 90)], { supplier: 'B' });
  assert.deepEqual([(await request(r.id)).lines[0].price, (await request(r.id)).lines[0].supplier], [100, 'A']);
  await edit(two, [pick(r, 0, 4, 95)]);
  assert.equal((await request(r.id)).lines[0].price, 100, 'phiếu đang ghi giá của đơn kia');
  await edit(one, [pick(r, 0, 4, 101)], { supplier: 'A2' });
  assert.deepEqual([(await request(r.id)).lines[0].price, (await request(r.id)).lines[0].supplier], [101, 'A2']);
  await arrive(r, 0, 0, 6);
  assert.deepEqual([(await read(one)).lines[0].arrived, (await read(two)).lines[0].arrived], [4, 2]);
  const more = await edit(one, [pick(r, 0, 6, 101)]);
  assert.deepEqual([more.status, more.data.error.includes(two.number)], [409, true]);
  assert.deepEqual([(await read(one)).lines[0].qty, (await read(two)).lines[0].arrived], [4, 2]);
  assert.equal((await edit(two, [pick(r, 0, 6, 95)])).status, 200, 'tăng ở đơn sau thì được');
  assert.deepEqual(await todo(r), []);
});

test('sửa đơn: dữ liệu sai, đơn đã hủy, phiếu đã đổi', async () => {
  const [r, other] = [await sent('Sai', [line('Van', 'X1', 3), line('Dây', 'X2', 3, { note: 'Đã đặt' })]), await sent('Khác', [line('Van', 'X3', 3)])];
  const o = await place([pick(r, 0, 3, 10)]);
  const keep = pick(r, 0, 3, 10);
  for (const [items, status] of [[[], 400], [[keep, keep], 400], [[{ ...keep, qty: 0 }], 400], [[{ ...keep, price: -1 }], 400], [[{ ...keep, qty: '3' }], 400], [[keep, pick(r, 1, 1)], 409], [[keep, { ...keep, requestId: 9999 }], 409]]) assert.equal((await edit(o, items)).status, status, JSON.stringify(items));
  assert.equal((await edit(o, [keep], { version: 99 })).status, 409, 'đơn vừa sửa ở nơi khác');
  await place([pick(other, 0, 3)]);
  assert.equal((await edit(o, [keep, pick(other, 0, 1)])).status, 409, 'món đã nằm đủ trong đơn khác');

  // Phiếu đổi số lượng: sửa số ở đơn xong thì hết cảnh báo.
  const changed = await request(r.id);
  changed.lines[0].qty = 5;
  await api('PUT', `/api/requests/${r.id}`, changed);
  assert.equal((await read(o)).lines[0].changes.length, 1);
  assert.equal((await edit(o, [{ ...keep, price: 11 }])).data.lines[0].changes.length, 1, 'mới sửa giá thì vẫn nhắc số lượng');
  assert.deepEqual((await edit(o, [{ ...keep, qty: 5 }])).data.lines[0].changes, []);
  // Món đã bị bỏ khỏi phiếu thì vẫn bỏ khỏi đơn được.
  const less = await request(r.id);
  await place([pick(await sent('Thêm', [line('Đèn', 'X4', 1)]), 0, 1)]);
  await edit(o, [{ ...keep, qty: 5 }, pick(await sent('Thêm nữa', [line('Đèn', 'X5', 1)]), 0, 1)]);
  less.version = (await request(r.id)).version;
  less.lines.splice(0, 1);
  assert.equal((await api('PUT', `/api/requests/${r.id}`, less)).status, 200);
  const left = (await read(o)).lines.find((x) => !x.gone);
  assert.deepEqual((await edit(o, [{ requestId: left.requestId, uid: left.line, qty: 1, price: 0 }])).data.lines.map((x) => x.name), ['Đèn']);

  const { version } = await read(o);
  await api('POST', `/api/orders/${o.id}/cancel`, { version });
  assert.equal((await edit(o, [{ requestId: left.requestId, uid: left.line, qty: 1, price: 5 }])).status, 409, 'đơn đã hủy');
});

test('Excel của đơn đã sửa ghi ngày sửa và đúng món mới', async () => {
  const r = await sent('File', [line('Van', 'F1', 3), line('Dây', 'F2', 3)]);
  const o = await place([pick(r, 0, 3, 10)]);
  const text = async () => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await (await fetch(`${base}/api/orders/${o.id}/excel`)).arrayBuffer()); return JSON.stringify(wb.worksheets[0].getSheetValues()); };
  assert.equal(/sửa ngày/.test(await text()), false);
  await edit(o, [pick(r, 0, 2, 12), pick(r, 1, 3, 20)]);
  const after = await text();
  assert.match(after, /sửa ngày \d{2}\/\d{2}\/\d{4}/);
  assert.deepEqual([after.includes('F2'), after.includes('"result":24'), after.includes('"result":84')], [true, true, true]);
});

test('sửa hay hủy đơn lúc phiếu đang ở thùng rác: lấy phiếu lại thì dấu đã đặt vẫn đúng với đơn', (t) => {
  const store = openStore({ dataDir: mkdtempSync(path.join(tmpdir(), 'rac-')), seedDir });
  t.after(() => store.close());
  const make = (name) => { const r = store.createRequest({ header: { project: 'P' }, lines: [{ name, code: name, qty: 4 }] }); return store.sendRequest(r.id, { on: true, version: r.version }); };
  const [a, b] = [make('Van'), make('Dây')];
  const at = (r, qty) => ({ requestId: r.id, uid: r.lines[0].uid, qty, price: 0 });
  const place = (...lines) => store.orders.create({ date: '2026-12-24', supplier: 'N', lines });
  const [one, two] = [place(at(a, 4)), place(at(b, 4))];
  store.deleteRequest(a.id); store.deleteRequest(b.id);
  store.orders.cancel(one.id, one);
  store.orders.update(two.id, { ...two, items: [at(b, 1)] });
  assert.equal(store.restoreRequest(a.id).lines[0].note, '');
  assert.equal(store.restoreRequest(b.id).lines[0].note, '');
  assert.deepEqual(store.toBuy().filter((l) => l.status === 'todo').map((l) => [l.name, l.left]).sort(), [['Dây', 3], ['Van', 4]]);
});
