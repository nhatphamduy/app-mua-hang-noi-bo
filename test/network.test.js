// Nhiều máy dùng chung một app: hai người cùng xuất món cuối, mất mạng lúc đang ghi, tài khoản thủ kho, địa chỉ cho máy khác.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { reachOf } from '../lib/reach.js';

const key = () => randomBytes(16).toString('hex');
const DAY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
let server;
let base;
const as = (cookie = '') => async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { cookie }) }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] };
};
const login = async (username) => as((await as()('POST', '/api/auth/login', { username, password: 'mat-khau-mau' })).cookie);
let [boss, keeper, second, asker] = [];
before(async () => {
  server = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-mang-')), fetchImpl: async () => new Response('', { status: 404 }), listening: () => ({ host: '0.0.0.0', port: 3210 }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  boss = as((await as()('POST', '/api/auth/setup', { name: 'Quản trị', username: 'quantri', password: 'mat-khau-mau' })).cookie);
  for (const [name, username, roles] of [['Kho một', 'kho1', ['stock']], ['Kho hai', 'kho2', ['stock']], ['Người cần', 'can', ['request']]]) assert.equal((await boss('POST', '/api/users', { name, username, password: 'mat-khau-mau', roles })).status, 200);
  [keeper, second, asker] = [await login('kho1'), await login('kho2'), await login('can')];
});
after(() => server.close());

const bring = (code, qty, more = {}) => ({ supplier: 'Nhà cung cấp mẫu', day: DAY, role: 'stock', lines: [{ name: 'Món mẫu', code, unit: 'Cái', project: 'Máy mẫu', qty }], ...more });
const rowOf = async (code) => (await keeper('GET', '/api/kho')).data.rows.find((r) => r.code === code);
const want = (id, qty, more = {}) => ({ project: 'Máy mẫu', taker: 'Tổ lắp', needAt: `${DAY}T14:00`, lines: [{ id, qty }], ...more });

test('gửi lại cùng một mã thì chỉ nhập kho một lần', async () => {
  const body = bring('LAP-1', 5, { key: key() });
  const [one, two] = [await keeper('POST', '/api/kho/in', body), await keeper('POST', '/api/kho/in', body)];
  assert.deepEqual([one.status, two.status], [200, 200]);
  assert.equal(one.data.id, two.data.id);
  assert.equal((await rowOf('LAP-1')).left, 5);
});
test('lần trước đã ghi mà người dùng sửa rồi mới bấm lại: báo rõ, không âm thầm bỏ phần sửa', async () => {
  const k = key();
  await keeper('POST', '/api/kho/in', bring('LAP-2', 5, { key: k }));
  const r = await keeper('POST', '/api/kho/in', bring('LAP-2', 8, { key: k }));
  assert.equal(r.status, 409);
  assert.match(r.data.error, /đã ghi xong/);
  assert.equal((await rowOf('LAP-2')).left, 5);
});
test('lần trước bị từ chối thì sửa lại bấm tiếp được, vẫn cùng mã', async () => {
  const k = key();
  assert.equal((await keeper('POST', '/api/kho/in', bring('LAP-3', 0, { key: k }))).status, 400);
  assert.equal((await keeper('POST', '/api/kho/in', bring('LAP-3', 2, { key: k }))).status, 200);
  assert.equal((await rowOf('LAP-3')).left, 2);
});
test('yêu cầu xuất và "Đã xuất" gửi lại cũng chỉ tính một lần', async () => {
  await keeper('POST', '/api/kho/in', bring('LAP-4', 10));
  const { id } = await rowOf('LAP-4');
  const body = want(id, 4, { key: key() });
  const [a, b] = [await asker('POST', '/api/kho/out', body), await asker('POST', '/api/kho/out', body)];
  assert.equal(a.data.id, b.data.id);
  const done = { key: key() };
  assert.deepEqual([(await keeper('POST', `/api/kho/out/${a.data.id}/done`, done)).status, (await keeper('POST', `/api/kho/out/${a.data.id}/done`, done)).status], [200, 200]);
  assert.equal((await rowOf('LAP-4')).left, 6);
});
test('hai thủ kho cùng bấm xuất món cuối thì chỉ một người được', async () => {
  await keeper('POST', '/api/kho/in', bring('CUOI', 1));
  const { id } = await rowOf('CUOI');
  const docs = [await asker('POST', '/api/kho/out', want(id, 1)), await asker('POST', '/api/kho/out', want(id, 1))].map((r) => r.data.id);
  const both = await Promise.all([keeper('POST', `/api/kho/out/${docs[0]}/done`, { key: key() }), second('POST', `/api/kho/out/${docs[1]}/done`, { key: key() })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.match(both.find((r) => r.status === 409).data.error, /không đủ/);
  assert.equal(await rowOf('CUOI'), undefined);
  const states = (await keeper('GET', '/api/kho/out')).data.filter((d) => docs.includes(d.id)).map((d) => d.state).sort();
  assert.deepEqual(states, ['done', 'wait']);
});
test('hai người cùng bấm "Đã xuất" một phiếu: người sau được báo là đã xuất', async () => {
  await keeper('POST', '/api/kho/in', bring('CHUNG', 9));
  const doc = (await asker('POST', '/api/kho/out', want((await rowOf('CHUNG')).id, 3))).data.id;
  const both = await Promise.all([keeper, second].map((who) => who('POST', `/api/kho/out/${doc}/done`, { key: key() })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await rowOf('CHUNG')).left, 6);
});
test('trang biết khi máy khác vừa đổi dữ liệu', async () => {
  const at = async () => (await asker('GET', '/api/kho/waiting')).data.mark;
  const before = await at();
  assert.equal(await at(), before);
  await second('POST', '/api/kho/in', bring('MOI', 1));
  assert.notEqual(await at(), before);
});
test('chưa đăng nhập thì không lấy được gì, kể cả ảnh; địa chỉ mạng chỉ quản trị xem', async () => {
  for (const url of ['/api/kho', '/api/requests', '/api/network', `/images/${'a'.repeat(32)}_10x10.jpg`]) assert.equal((await as()('GET', url)).status, 401, url);
  assert.equal((await keeper('GET', '/api/network')).status, 403);
  const { status, data } = await boss('GET', '/api/network');
  assert.equal(status, 200);
  assert.deepEqual([data.open, data.login, data.here], [true, true, true]);
  assert.ok(data.file.endsWith('cau-hinh.txt'));
});
test('địa chỉ cho máy khác: bỏ card mạng ảo, đưa địa chỉ trong nhà lên trước', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  const nets = { lo: v4('127.0.0.1', true), 'vEthernet (WSL)': v4('172.20.0.1'), 'Wi-Fi': v4('192.168.1.20'), Ethernet: v4('100.90.1.2'), 'Ethernet 2': v4('169.254.3.4') };
  assert.deepEqual(reachOf({ host: '0.0.0.0', port: 3210 }, nets, 'MAY-KHO'), { open: true, sites: ['http://192.168.1.20:3210', 'http://100.90.1.2:3210'], name: 'http://may-kho:3210' });
  assert.equal(reachOf({ host: '127.0.0.1', port: 3210 }, nets, 'MAY-KHO').open, false);
  assert.deepEqual(reachOf({ host: '192.168.1.20', port: 80 }, nets, 'x.congty.vn'), { open: true, sites: ['http://192.168.1.20'], name: '' });
});
