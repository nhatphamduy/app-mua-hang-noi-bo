// "Nạp file bổ sung": xem trước không ghi gì, chỉ điền ô trống, đi được sang máy khác. Dữ liệu trong bài đều là giả.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/db.js';
import { createApp } from '../server.js';

const seedDir = path.join(path.dirname(import.meta.dirname), 'seed');
const FILE = (items) => ({ kind: 'bo-sung-thiet-bi', items });
const EXACT = 'anh-60138_600x600.jpg';

function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'bosung-'));
  const open = [];
  t.after(() => { for (const s of open) s.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, machine: (name) => { const s = openStore({ dataDir: path.join(root, name), seedDir }); open.push(s); return s; } };
}
const add = (s, name, code, own = {}) => s.saveDevice(null, { name, category: 'Khác', unit: 'Cái', variants: [{ brand: '', code, spec: '', ...own }] }).variants[0];
const one = (s, code) => s.catalog().flatMap((d) => d.variants).find((v) => v.code === code);

test('xem trước không ghi gì; ghi thì chỉ điền ô trống và chỉ món được chọn', (t) => {
  const s = setup(t).machine('a');
  const a = add(s, 'Món A', 'BS-1', { brand: 'Hãng của tôi' });
  const b = add(s, 'Món B', 'BS-2');
  const file = FILE([
    { sid: a.sid, name: 'Tên khác', code: 'BS-1', brand: 'Hãng tra', spec: 'Quy cách A', link: 'https://vi-du.vn/a' },
    { name: 'Món B', code: 'bs-2', spec: 'Quy cách B', link: 'javascript:alert(1)' },
    { name: 'Không có', code: 'BS-9', spec: 'x' }, null,
  ]);
  const seen = s.supplement.list(file);
  assert.equal(seen.missing, 2);
  assert.deepEqual(seen.items.map((x) => [x.id, x.add]), [[a.id, { spec: 'Quy cách A', link: 'https://vi-du.vn/a' }], [b.id, { spec: 'Quy cách B' }]]);
  assert.equal(one(s, 'BS-1').spec, '');
  assert.deepEqual(s.supplement.apply(file, [a.id]), { count: 1 });
  assert.deepEqual([one(s, 'BS-1').brand, one(s, 'BS-1').spec, one(s, 'BS-1').link, one(s, 'BS-2').spec], ['Hãng của tôi', 'Quy cách A', 'https://vi-du.vn/a', '']);
  // Nạp lại thì món đã đủ không hiện nữa.
  assert.deepEqual(s.supplement.list(file).items.map((x) => x.id), [b.id]);
});

test('ảnh minh họa của app thay được bằng ảnh đúng mã, ảnh người dùng thêm và ảnh đã bỏ thì không', (t) => {
  const { root, machine } = setup(t);
  const s = machine('a');
  const image = readdirSync(path.join(root, 'a', 'images')).find((f) => /^anh-/.test(f)) || EXACT;
  const demo = add(s, 'Món mẫu', 'BS-1', { image: 'mau-gi-do_10x10.jpg' });
  const mine = add(s, 'Món của tôi', 'BS-2', { image: `${'a'.repeat(32)}_10x10.jpg` });
  const lost = add(s, 'Món khác', 'BS-3', { image: 'mau-gi-do_10x10.jpg' });
  const file = FILE([demo, mine].map((v) => ({ sid: v.sid, name: 'x', image })).concat({ sid: lost.sid, name: 'x', image: 'anh-khong-co_1x1.jpg' }));
  assert.deepEqual(s.supplement.list(file).items.map((x) => [x.id, x.add]), [[demo.id, { image }]]);
  s.supplement.apply(file, [demo.id, mine.id, lost.id]);
  assert.deepEqual([one(s, 'BS-1').image, one(s, 'BS-2').image, one(s, 'BS-3').image], [image, mine.image, 'mau-gi-do_10x10.jpg']);
});

test('phiếu đã lập nhận hãng, quy cách mới mà không bị đánh dấu "đã đổi"; danh sách chung đưa sang máy khác', (t) => {
  const { root, machine } = setup(t);
  const shared = path.join(root, 'chung');
  const [a, b] = [machine('a'), machine('b')];
  mkdirSync(shared);
  for (const s of [a, b]) s.sync.configure(shared);
  const v = add(a, 'Món A', 'BS-1');
  const d = a.catalog().find((x) => x.variants.some((y) => y.id === v.id));
  const r = a.createRequest({ header: { title: 'Thử', project: 'Dự án mẫu' }, lines: [{ deviceId: d.id, variantId: v.id, sid: v.sid, name: 'Món A', code: 'BS-1', brand: '', spec: '', qty: 1, unit: 'Cái' }] });
  a.sync.run(); b.sync.run();
  assert.equal(one(b, 'BS-1').spec, '');
  a.supplement.apply(FILE([{ sid: v.sid, name: 'x', brand: 'Hãng', spec: 'Quy cách' }]), [v.id]);
  const line = a.getRequest(r.id).lines[0];
  assert.deepEqual([line.brand, line.spec, Boolean(line.was)], ['Hãng', 'Quy cách', false]);
  a.sync.run(); b.sync.run();
  assert.deepEqual([one(b, 'BS-1').brand, one(b, 'BS-1').spec], ['Hãng', 'Quy cách']);
});

test('gửi qua app: không có take thì chỉ xem, có take thì ghi; file lạ thì từ chối', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bosung-'));
  const server = createApp({ dataDir: path.join(dir, 'data'), fetchImpl: async () => { throw new Error('không mạng'); } });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, body) => { const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, data: await res.json() }; };
  const v = (await call('POST', '/api/devices', { name: 'Món A', category: 'Khác', unit: 'Cái', variants: [{ brand: '', code: 'BS-1', spec: '' }] })).data.variants[0];
  const file = FILE([{ name: 'Món A', code: 'BS-1', spec: 'Quy cách' }]);
  const spec = async () => (await call('GET', '/api/catalog')).data.flatMap((d) => d.variants).find((x) => x.code === 'BS-1').spec;
  assert.deepEqual((await call('POST', '/api/variants/supplement', { file })).data.items.map((x) => x.id), [v.id]);
  assert.equal(await spec(), '');
  assert.equal((await call('POST', '/api/variants/supplement', { file, take: ['1'] })).status, 400);
  assert.equal((await call('POST', '/api/variants/supplement', { file: { a: 1 } })).status, 400);
  assert.equal((await call('POST', '/api/variants/supplement', { file, take: [v.id] })).data.count, 1);
  assert.equal(await spec(), 'Quy cách');
});

test('file sai thì báo rõ, không ghi gì', (t) => {
  const s = setup(t).machine('a');
  assert.throws(() => s.supplement.list({ items: [] }), /không phải file bổ sung/);
  assert.throws(() => s.supplement.list(null), /không phải file bổ sung/);
});
