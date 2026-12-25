// Sắp xếp danh mục: xếp loại, gộp cùng loại cùng hãng, hoàn tác, và hai máy dùng chung danh sách.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/db.js';
import { createApp } from '../server.js';
import { arrangePlan, kindOf } from '../public/kinds.js';
import { nameOf, purposeOf } from '../public/match.js';

const seedDir = path.join(import.meta.dirname, '..', 'seed');
let n = 0;
const card = (name, brand, codes, o = {}) => ({ id: ++n, name, category: '', purpose: '', unit: 'Cái', departments: [], params: [], ...o, variants: [codes].flat().map((code) => ({ id: ++n, brand, code, spec: '', label: '', attrs: {} })) });
const groupsOf = (list) => arrangePlan(list).groups.map((g) => [g.name, g.brand, g.devices.length]);

test('nhận loại và kiểu theo tên, rồi theo mã', () => {
  const of = (name, code, brand) => { const k = kindOf({ name, code, brand }); return [k.category, k.kind]; };
  assert.deepEqual(of('Đế rơ le đơn'), ['Rơ le', 'Đế rơ le']);
  assert.deepEqual(of('Rơ le đơn (rơ le trung gian)'), ['Rơ le', 'Rơ le trung gian']);
  assert.deepEqual(of('Cáp nguồn servo có phanh'), ['Dây & cáp', 'Cáp nguồn servo']);
  assert.deepEqual(of('Dây cảm biến SICK'), ['Dây & cáp', 'Cáp cảm biến']);
  assert.deepEqual(of('Driver servo 400W'), ['Driver', 'Driver servo']);
  assert.deepEqual(of('Động cơ servo 400W có phanh'), ['Servo motor', 'Động cơ servo']);
  assert.deepEqual(of('Nguồn 24V', 'NDR-120-24', 'Mean Well'), ['Nguồn', 'Nguồn gắn thanh ray DIN']);
  assert.deepEqual(of('QCE08-20-140', 'QCE08-20-140', 'DADISICK'), ['Cảm biến', 'Cảm biến vùng an toàn'], 'tên chỉ là mã');
  assert.deepEqual(of('Cảm biến'), ['Cảm biến', ''], 'chưa rõ kiểu');
  assert.deepEqual(of('Món lạ'), ['', '']);
});

test('chỉ gộp cùng kiểu và cùng hãng', () => {
  assert.deepEqual(groupsOf([card('Động cơ servo 400W', 'Leadshine', 'A', { purpose: 'Trục X' }), card('Động cơ servo 750W', 'LEADSHINE', 'B', { purpose: 'Trục Z' })]), [['Động cơ servo', 'Leadshine', 2]], 'khác công dụng vẫn gộp');
  assert.deepEqual(groupsOf([card('Động cơ servo', 'Leadshine', 'A'), card('Động cơ servo', 'Panasonic', 'B')]), [], 'khác hãng');
  assert.deepEqual(groupsOf([card('Rơ le đơn', 'OMRON', 'A'), card('Đế rơ le đơn', 'OMRON', 'B')]), [], 'cùng loại, khác kiểu');
  assert.deepEqual(groupsOf([card('Nút ấn', 'CML', 'A'), card('Nút dừng khẩn cấp', 'CML', 'B'), card('Công tắc', 'CML', 'C')]), []);
  assert.deepEqual(groupsOf([card('Cảm biến', 'X', 'A'), card('Cảm biến', 'X', 'B')]), [], 'tên chỉ là tên loại');
  assert.deepEqual(groupsOf([card('Hộp số vuông góc', 'LIMING', 'A'), card('Hộp số vuông góc', 'LIMING', 'B')]), [['Hộp số vuông góc', 'LIMING', 2]], 'trùng tên');
  assert.deepEqual(groupsOf([card('Dây tín hiệu', 'X', 'A', { unit: 'Mét' }), card('Dây tín hiệu', 'X', 'B')]), [], 'tính theo mét và theo cái');
  const mixed = card('Aptomat', 'Schneider', ['A', 'B']); mixed.variants[1].brand = 'LS';
  assert.deepEqual(groupsOf([mixed, card('Aptomat', 'Schneider', 'C')]), [], 'thẻ đã có hai hãng');
  const { groups, noBrand } = arrangePlan([card('Ống kính 50mm', '', ''), card('Ống kính 16mm', 'Hikrobot', 'A')]);
  assert.deepEqual([groups.length, noBrand.map((x) => [x.kind, x.devices.length])], [0, [['Ống kính', 1]]], 'chưa ghi hãng thì báo ra');
});

test('ghi loại cho món còn trống, không đổi loại người dùng tự đặt', () => {
  const moves = (list) => arrangePlan(list).moves.map((m) => [m.device.name, m.to]);
  assert.deepEqual(moves([card('Biến tần 2.2kW', '', 'A'), card('Món lạ', '', 'B'), card('Đèn báo', '', 'C', { category: 'Đồ tủ điện' })]), [['Biến tần 2.2kW', 'Biến tần']]);
  assert.deepEqual(moves([card('Xi lanh', '', 'A', { category: 'Xi lanh' })]), [], 'chỉ có một cách viết');
  assert.deepEqual(moves([card('Xi lanh', '', 'A', { category: 'Xi lanh' }), card('Xy lanh', '', 'B', { category: 'Xylanh' })]), [['Xi lanh', 'Xylanh']], 'một loại viết hai kiểu');
});

test('danh mục có sẵn của máy mới: đã gộp, đủ mã, ảnh, tên; không còn gì để sắp xếp', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xep-moi-'));
  let store = openStore({ dataDir: dir, seedDir });
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const list = store.catalog();
  assert.equal(list.reduce((k, d) => k + d.variants.length, 0), 54);
  // Động cơ, driver, cáp servo nằm chung một thẻ mua theo bộ, tên riêng của từng mã vẫn giữ.
  const servo = list.find((d) => d.name === 'Bộ servo');
  assert.deepEqual(servo.variants.map((v) => nameOf(servo, v)).filter((x) => x.startsWith('Động cơ')).sort(), ['Động cơ servo 400W', 'Động cơ servo 400W có phanh', 'Động cơ servo 750W', 'Động cơ servo 750W có phanh']);
  const axis = list.find((d) => d.name === 'Trục trượt vít me bi');
  assert.equal(purposeOf(axis, axis.variants.find((v) => v.code.startsWith('ETH22'))), 'Nâng tray in');
  assert.ok(axis.purpose.includes('Nâng tray out') && axis.variants.every((v) => v.image));
  const { groups, moves } = arrangePlan(list);
  assert.deepEqual([groups, moves], [[], []]);
  assert.equal(store.arrange.last(), null);
  // Mở lại app thì không xếp lại lần nữa.
  store.close(); store = openStore({ dataDir: dir, seedDir });
  assert.deepEqual(store.catalog(), list);
});

async function machine(t, name = 'xep-') {
  const dir = mkdtempSync(path.join(tmpdir(), name));
  const server = createApp({ dataDir: path.join(dir, 'data'), fetchImpl: async () => { throw new Error('không mạng'); } });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const api = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  const list = async () => { const { data } = await api('GET', '/api/catalog'); return data.devices || data; };
  return { server, api, list };
}
const three = async ({ api }) => {
  const make = async (name, code, o = {}) => (await api('POST', '/api/devices', { name, unit: 'Cái', category: 'Biến tần', ...o, variants: [{ brand: 'Yaskawa', code, attrs: { 'Dòng': code } }] })).data;
  return [await make('Biến tần 1kW', 'V-1', { purpose: 'Băng tải', params: ['Dòng'], departments: ['Điện'] }), await make('Biến tần 2kW', 'V-2', { purpose: 'Quạt', category: '' }), await make('Biến tần', 'V-3')];
};

test('gộp, giữ nguyên mã và phiếu; hoàn tác trả đúng như cũ', async (t) => {
  const m = await machine(t);
  const cards = await three(m);
  const before = await m.list();
  const [a, b, c] = cards;
  const { data: req } = await m.api('POST', '/api/requests', { header: { project: 'P' }, lines: [{ name: b.name, code: 'V-2', brand: 'Yaskawa', qty: 1, deviceId: b.id, variantId: b.variants[0].id }] });
  assert.equal((await m.api('POST', '/api/devices/arrange', {})).status, 400);
  assert.equal((await m.api('POST', '/api/devices/arrange', { groups: [{ ids: [a.id, b.id], name: 'X' }, { ids: [b.id, c.id], name: 'Y' }] })).status, 400);
  assert.equal((await m.api('POST', '/api/devices/arrange', { groups: [{ ids: [a.id, b.id], name: '' }] })).status, 400);
  assert.equal((await m.api('POST', '/api/devices/arrange', { moves: [{ id: a.id, category: 'Sai' }], groups: [{ ids: [b.id, 999999], name: 'X' }] })).status, 404);
  assert.deepEqual(await m.list(), before, 'lỗi giữa chừng thì không ghi gì');

  const labels = { [a.variants[0].id]: a.name, [b.variants[0].id]: b.name };
  assert.equal((await m.api('POST', '/api/devices/arrange', { moves: [{ id: b.id, category: 'Biến tần' }], groups: [{ ids: cards.map((d) => d.id), name: 'Biến tần', labels }] })).status, 200);
  const list = await m.list();
  const one = list.find((d) => d.name === 'Biến tần');
  assert.equal(list.length, before.length - 2);
  assert.deepEqual([one.category, one.departments, one.params, one.purpose], ['Biến tần', ['Điện'], ['Công dụng', 'Dòng'], 'Băng tải, Quạt']);
  assert.deepEqual(one.variants.map((v) => [v.id, v.code, nameOf(one, v), purposeOf(one, v), v.attrs['Dòng']]), [
    [a.variants[0].id, 'V-1', 'Biến tần 1kW', 'Băng tải', 'V-1'], [b.variants[0].id, 'V-2', 'Biến tần 2kW', 'Quạt', 'V-2'], [c.variants[0].id, 'V-3', 'Biến tần', '', 'V-3']]);
  assert.equal((await m.api('GET', `/api/requests/${req.id}`)).data.lines[0].variantId, b.variants[0].id);
  assert.ok((await m.api('GET', '/api/backups')).data.items.some((x) => x.arrange && x.safety));
  assert.equal((await m.api('GET', '/api/devices/arrange')).data.last.groups, 1);

  // Tách một mã ra thì công dụng riêng đi theo.
  const strip = (l) => l.map(({ version, ...d }) => d);
  assert.equal((await m.api('POST', '/api/devices/arrange/undo', {})).status, 200);
  assert.deepEqual(strip(await m.list()), strip(before));
  assert.equal((await m.api('POST', '/api/devices/arrange/undo', {})).status, 404);
  const { data: again } = await m.api('POST', '/api/devices/merge', { ids: [a.id, b.id], name: 'Biến tần', labels });
  const { data: out } = await m.api('POST', `/api/variants/${b.variants[0].id}/split`, {});
  assert.deepEqual([out.name, out.purpose, out.params, out.variants[0].attrs], ['Biến tần 2kW', 'Quạt', ['Dòng'], { 'Dòng': 'V-2' }]);
  assert.ok(again.id);
});

test('hoàn tác không đụng tới mã đã xóa, đã tách hay vừa thêm sau đó', async (t) => {
  const m = await machine(t);
  const [a, b, c] = await three(m);
  await m.api('POST', '/api/devices/arrange', { groups: [{ ids: [a.id, b.id, c.id], name: 'Biến tần' }] });
  const one = (await m.list()).find((d) => d.variants.some((v) => v.code === 'V-1'));
  await m.api('PUT', `/api/devices/${one.id}`, { ...one, variants: [...one.variants, { brand: 'Yaskawa', code: 'V-4' }] });
  const { data: apart } = await m.api('POST', `/api/variants/${b.variants[0].id}/split`, {});
  await m.api('DELETE', `/api/variants/${c.variants[0].id}`);
  assert.equal((await m.api('POST', '/api/devices/arrange/undo', {})).status, 200);
  const now = (await m.list()).filter((d) => d.variants.some((v) => v.code.startsWith('V-'))).map((d) => [d.id, d.variants.map((v) => v.code)]);
  assert.deepEqual(now, [[a.id, ['V-1', 'V-4']], [apart.id, ['V-2']]]);
});

test('hai máy chung danh sách: một máy sắp xếp, hoàn tác, máy kia theo; cả hai cùng bấm vẫn ra một thẻ', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xep-chung-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const shared = path.join(dir, 'chung'); mkdirSync(shared);
  const [A, B] = [await machine(t), await machine(t)];
  await three(A);
  A.server.sync.configure(shared); B.server.sync.configure(shared);
  const settle = () => { for (let i = 0; i < 3; i += 1) { A.server.sync.run(); B.server.sync.run(); } };
  settle();
  const look = async (m) => (await m.list()).filter((d) => d.variants.some((v) => /^V-/.test(v.code)))
    .map((d) => [d.name, d.category, d.purpose, d.variants.map((v) => [v.code, nameOf(d, v), purposeOf(d, v)]).sort()]).sort();
  const start = await look(A);
  assert.equal(start.length, 3);
  assert.deepEqual(await look(B), start);
  const arrange = async (m) => {
    const cards = (await m.list()).filter((d) => d.variants.some((v) => /^V-/.test(v.code)));
    return m.api('POST', '/api/devices/arrange', { groups: [{ ids: cards.map((d) => d.id), name: 'Biến tần', labels: Object.fromEntries(cards.filter((d) => d.name !== 'Biến tần').map((d) => [d.variants[0].id, d.name])) }] });
  };
  await arrange(A); settle();
  const merged = await look(A);
  assert.equal(merged.length, 1);
  assert.deepEqual(await look(B), merged);
  assert.equal((await A.api('POST', '/api/devices/arrange/undo', {})).status, 200); settle();
  assert.deepEqual(await look(A), start);
  assert.deepEqual(await look(B), start);
  // Cả hai cùng sắp xếp trước khi kịp đồng bộ.
  await arrange(A); await arrange(B); settle();
  assert.deepEqual([(await look(A)).length, (await look(B)).length], [1, 1]);
  assert.deepEqual(await look(A), await look(B));
});
