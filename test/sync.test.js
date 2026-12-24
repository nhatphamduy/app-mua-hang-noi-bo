import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../lib/db.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed');
function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'sync-'));
  const shared = mkdtempSync(path.join(tmpdir(), 'drive-'));
  const stores = [];
  t.after(() => { for (const s of stores) s.close(); rmSync(root, { recursive: true, force: true }); rmSync(shared, { recursive: true, force: true }); });
  const machine = (name) => { const s = openStore({ dataDir: path.join(root, name), seedDir }); stores.push(s); return s; };
  return { shared, machine };
}
const codes = (s) => s.catalog().flatMap((d) => d.variants.map((v) => `${d.name}|${v.brand}|${v.code}|${v.spec}`)).sort();
const byCode = (s, code) => s.catalog().find((d) => d.variants.some((v) => v.code === code));
const add = (s, name, code, extra = {}) => s.saveDevice(null, { name, variants: [{ code, ...extra }] });
const edit = (s, code, change) => { const d = byCode(s, code); return s.saveDevice(d.id, { ...d, ...change }); };
const pause = () => new Promise((r) => { setTimeout(r, 5); });

test('hai máy: thêm, sửa, ảnh, máy mới nhận bản đã sửa, không trùng', async (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a');
  const seedCode = a.catalog().find((d) => d.variants[0].code).variants[0].code;
  edit(a, seedCode, { name: 'Tên đã sửa ở máy A' });
  writeFileSync(path.join(a.imageDir, 'anh-thu_10x10.jpg'), 'x');
  add(a, 'Món riêng của A', 'A-001', { image: 'anh-thu_10x10.jpg' });
  assert.equal(a.sync.configure(shared).error, '');

  const b = machine('b');
  b.sync.configure(shared);
  assert.equal(b.sync.status().error, '');
  assert.equal(byCode(b, seedCode).name, 'Tên đã sửa ở máy A');
  assert.ok(existsSync(path.join(b.imageDir, byCode(b, 'A-001').variants[0].image)));
  a.sync.run();
  assert.deepEqual(codes(b), codes(a));

  await pause();
  add(b, 'Món của B', 'B-001');
  edit(b, 'A-001', { name: 'B sửa lại' });
  b.sync.run(); a.sync.run();
  assert.equal(byCode(a, 'A-001').name, 'B sửa lại');
  assert.deepEqual(codes(b), codes(a));
  assert.equal(a.sync.run().sent, 0);
  assert.equal(b.sync.run().sent, 0);
});

test('hai máy tự thêm cùng một mã thì không thành hai món; xóa không đánh dấu thì chỉ ở máy xóa; dự án không ra thư mục chung', async (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a');
  const b = machine('b');
  a.createProject({ name: 'Dự án bí mật' });
  a.sync.configure(shared); b.sync.configure(shared);
  add(a, 'Van điện', 'V-9'); add(b, 'Van điện', 'V-9');
  for (let i = 0; i < 3; i += 1) { a.sync.run(); b.sync.run(); }
  const count = (s) => codes(s).filter((x) => x.includes('|V-9|')).length;
  assert.equal(count(a), 1); assert.equal(count(b), 1);
  await pause();
  edit(a, 'V-9', { name: 'Van điện từ' });
  a.sync.run(); b.sync.run();
  assert.equal(byCode(b, 'V-9').name, 'Van điện từ');
  assert.equal(count(b), 1);
  b.deleteDevice(byCode(b, 'V-9').id);
  b.sync.run(); a.sync.run(); b.sync.run();
  assert.equal(count(a), 1); assert.equal(count(b), 0);
  const { readdirSync, readFileSync } = await import('node:fs');
  for (const f of readdirSync(path.join(shared, 'thiet-bi'))) assert.doesNotMatch(readFileSync(path.join(shared, 'thiet-bi', f), 'utf8'), /bí mật/);
});

test('thư mục không còn thì báo lỗi, app vẫn chạy', (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a');
  assert.throws(() => a.sync.configure('khong/co'), /Không thấy thư mục/);
  a.sync.configure(shared);
  rmSync(shared, { recursive: true, force: true });
  assert.match(a.sync.run().error, /Google Drive/);
});

test('thêm mã vào thẻ, gộp thẻ lan sang máy khác; bản trùng từ kho không làm món bị nhân đôi', async (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a');
  add(a, 'Cảm biến X', 'X-1'); add(a, 'Cảm biến Y', 'Y-1');
  a.sync.configure(shared);
  const b = machine('b'); const c = machine('c');
  b.sync.configure(shared);
  await pause();
  const card = byCode(b, 'X-1');
  b.saveDevice(card.id, { ...card, variants: [...card.variants, { code: 'X-2' }] });
  b.sync.run(); a.sync.run();
  assert.deepEqual(byCode(a, 'X-2').variants.map((v) => v.code).sort(), ['X-1', 'X-2']);
  await pause();
  a.mergeDevices({ ids: [byCode(a, 'X-1').id, byCode(a, 'Y-1').id], name: 'Cảm biến chung' });
  const stock = [{ id: 'k1', code: 'ZZ-7', name: 'Món kho', brand: '', unit: '' }];
  a.addStockItems(stock); b.addStockItems(stock); c.addStockItems(stock);
  c.sync.configure(shared);
  for (let i = 0; i < 3; i += 1) { a.sync.run(); b.sync.run(); c.sync.run(); }
  for (const s of [a, b, c]) {
    assert.equal(byCode(s, 'X-1').name, 'Cảm biến chung');
    assert.equal(byCode(s, 'X-1').id, byCode(s, 'Y-1').id);
    assert.equal(codes(s).filter((x) => x.includes('|ZZ-7|')).length, 1);
  }
  assert.deepEqual(codes(b), codes(a));
  assert.deepEqual(codes(c), codes(a));
});

test('báo món người khác thêm hoặc sửa, không báo lần nối đầu', async (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a'); const b = machine('b');
  add(a, 'Món đầu', 'N-1');
  a.sync.configure(shared); b.sync.configure(shared);
  assert.equal(b.sync.news().length, 0);
  await pause();
  add(a, 'Món sau', 'N-2'); edit(a, 'N-1', { name: 'Món đầu sửa' });
  a.sync.run(); b.sync.run();
  assert.deepEqual(b.sync.news().map((x) => [x.kind, x.code]).sort(), [['changed', 'N-1'], ['new', 'N-2']]);
  assert.equal(a.sync.news().length, 0);
  b.sync.seen(b.sync.news()[0].at);
  assert.equal(b.sync.news().length, 0);
});

test('xóa có quyền lan sang mọi máy, kể cả máy nối sau; thêm lại thì được', async (t) => {
  const { shared, machine } = setup(t);
  const a = machine('a'); const b = machine('b');
  add(a, 'Món sẽ xóa', 'X-9');
  a.sync.configure(shared); b.sync.configure(shared);
  const seedCode = a.catalog().find((d) => d.variants.length === 1 && d.variants[0].code && d.variants[0].code !== 'X-9').variants[0].code;
  await pause();
  for (const code of ['X-9', seedCode]) {
    const d = byCode(a, code);
    const confirm = a.sync.markDeleted(d.variants.map((v) => v.id));
    a.deleteDevice(d.id);
    confirm();
  }
  a.sync.run(); b.sync.run();
  assert.equal(byCode(b, 'X-9'), undefined);
  assert.equal(byCode(b, seedCode), undefined);
  assert.deepEqual(b.sync.news().map((x) => x.kind), ['deleted', 'deleted']);
  const c = machine('c');
  c.sync.configure(shared);
  assert.equal(byCode(c, 'X-9'), undefined);
  assert.equal(byCode(c, seedCode), undefined);
  assert.deepEqual(codes(c), codes(a));
  await pause();
  add(b, 'Thêm lại', 'X-9');
  b.sync.run(); a.sync.run(); c.sync.run();
  assert.equal(byCode(a, 'X-9').name, 'Thêm lại');
  assert.equal(byCode(c, 'X-9').name, 'Thêm lại');
});

const removeCode = (s, code) => {
  const d = byCode(s, code);
  const v = d.variants.find((x) => x.code === code);
  const done = s.sync.markDeleted([v.id]);
  s.deleteVariant(v.id);
  done();
};
const settle = async (...stores) => { for (let i = 0; i < 3; i += 1) for (const s of stores) { s.sync.run(); await pause(); } };

test('món xóa ở máy này nhưng máy khác sửa sau đó thì mọi máy đều còn món, không máy có máy không', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  add(a, 'Van khí', 'VK-1');
  a.sync.configure(shared); b.sync.configure(shared);
  await pause();
  removeCode(a, 'VK-1');
  await pause();
  edit(b, 'VK-1', { purpose: 'máy B đang dùng' });
  await settle(a, b);
  assert.equal(byCode(a, 'VK-1')?.purpose, 'máy B đang dùng');
  assert.deepEqual(codes(a), codes(b));
  // Xóa sau lần sửa đó thì mất ở cả hai, kể cả khi đồng hồ máy xóa chạy chậm.
  removeCode(a, 'VK-1');
  await settle(a, b);
  assert.equal(byCode(b, 'VK-1'), undefined);
  assert.equal(byCode(a, 'VK-1'), undefined);
});

test('hai máy cùng ra một món từ hai mã khác nhau thì nhập làm một ở mọi máy, phiếu vẫn nối đúng món', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b, c] = [machine('a'), machine('b'), machine('c')];
  add(a, 'Đèn báo', 'DB-1');
  for (const s of [a, b, c]) s.sync.configure(shared);
  await settle(a, b, c);
  await pause();
  // A sửa mã DB-1 thành DB-2, cùng lúc B thêm mới DB-2 và dùng trong phiếu.
  const d = byCode(a, 'DB-1');
  a.saveDevice(d.id, { ...d, variants: [{ ...d.variants[0], code: 'DB-2' }] });
  const mine = add(b, 'Đèn báo', 'DB-2', { label: '' });
  const id = b.createRequest({ header: { project: 'P' }, lines: [{ name: 'Đèn báo', code: 'DB-2', qty: 1, deviceId: mine.id, variantId: mine.variants[0].id }] }).id;
  const opened = b.getRequest(id);
  await settle(a, b, c);
  for (const s of [a, b, c]) assert.equal(s.catalog().flatMap((x) => x.variants).filter((v) => v.code === 'DB-2').length, 1);
  assert.deepEqual(codes(a), codes(b));
  assert.deepEqual(codes(a), codes(c));
  assert.equal(b.getRequest(id).lines[0].variantId, byCode(b, 'DB-2').variants[0].id);
  // Phiếu đang mở lúc đồng bộ vẫn lưu được.
  b.updateRequest(id, { ...opened, header: { ...opened.header, title: 'Đang gõ' } });
});

test('khôi phục bản sao lưu hoặc mới nối: món chưa ai có vẫn được gửi cho máy khác', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  add(b, 'Có sẵn ở B', 'SAN-1');
  a.sync.configure(shared); b.sync.configure(shared);
  await settle(a, b);
  assert.ok(byCode(a, 'SAN-1'));
  b.backup.daily();
  b.backup.restore(b.backup.list().items.find((x) => !x.safety).name);
  add(b, 'Thêm sau khôi phục', 'SAU-1');
  await settle(a, b);
  assert.ok(byCode(a, 'SAU-1'));
  assert.deepEqual(codes(a), codes(b));
});
