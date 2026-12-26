// Thông tin tra sẵn (seed/product-info.json): chỉ điền ô trống, và đi được từ máy này qua danh sách chung tới máy khác.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/db.js';

const seedDir = path.join(path.dirname(import.meta.dirname), 'seed');
const INFO = JSON.parse(readFileSync(path.join(seedDir, 'product-info.json'), 'utf8'));
const infoOf = (code) => INFO.find((p) => p.code === code);
const CODE = '60138';
const MORE = '20162';
const stock = [CODE, MORE].map((code) => ({ id: `${code}|Dây`, name: 'Dây', code, brand: '', unit: 'Sợi', category: '' }));

function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'info-'));
  const shared = mkdtempSync(path.join(tmpdir(), 'chung-'));
  const open = new Map();
  t.after(() => { for (const s of open.values()) s.close(); for (const d of [root, shared]) rmSync(d, { recursive: true, force: true }); });
  const machine = (name) => { const s = openStore({ dataDir: path.join(root, name), seedDir }); open.set(name, s); return s; };
  const close = (name) => { open.get(name).close(); open.delete(name); };
  const sql = (name, fn) => { const db = new DatabaseSync(path.join(root, name, 'app.db')); try { return fn(db); } finally { db.close(); } };
  /** Đưa máy về như đang dùng bản app trước: các món này còn trống mọi thông tin. */
  const asBefore = (name) => { close(name); sql(name, (db) => { for (const { code } of stock) db.prepare("UPDATE variants SET info_done=3, brand='', spec='', link='', image='' WHERE code=?").run(code); }); };
  return { shared, machine, close, sql, asBefore };
}
const card = (s, code) => s.catalog().find((d) => d.variants.some((v) => v.code === code));
const one = (s, code) => card(s, code).variants.find((v) => v.code === code);
const all = (s, code) => s.catalog().flatMap((d) => d.variants).filter((v) => v.code === code);
const change = (s, code, own) => { const d = card(s, code); return s.saveDevice(d.id, { ...d, variants: d.variants.map((v) => (v.code === code ? { ...v, ...own } : v)) }); };
const pause = () => new Promise((r) => { setTimeout(r, 4); });
const settle = async (...stores) => { for (let i = 0; i < 4; i += 1) for (const s of stores) { s.sync.run(); assert.equal(s.sync.status().error, ''); await pause(); } };
/** Danh sách chung do bản app cũ ghi: các món này không có thông tin gì và không có dấu đã điền. */
function blankShared(shared) {
  for (const f of readdirSync(path.join(shared, 'thiet-bi'))) {
    const file = path.join(shared, 'thiet-bi', f);
    const body = JSON.parse(readFileSync(file, 'utf8'));
    for (const r of body.items) { delete r.info; delete r.imageT; if (stock.some((x) => x.code === r.code)) Object.assign(r, { brand: '', spec: '', link: '', image: '' }); }
    writeFileSync(file, JSON.stringify(body));
  }
}
const isFull = (v, code) => { const p = infoOf(code); assert.deepEqual([v.brand, v.spec, v.link, v.image], [p.brand, p.detail, p.link, p.file]); };

/** Rộng và cao thật của ảnh jpg, png. */
function sizeOf(file) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i < b.length;) {
    if (b[i] !== 0xff) { i += 1; continue; }
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += b[i + 1] === 0xff ? 1 : 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

test('thông tin tra sẵn đúng dạng: mỗi món một dòng, ảnh có thật và đúng cỡ ghi trong tên, link là https', () => {
  const seen = new Set();
  for (const p of INFO) {
    const key = [p.code.replace(/\s/g, '').toUpperCase(), p.spec || p.name || ''].join('|');
    assert.ok(!seen.has(key), `trùng ${key}`);
    seen.add(key);
    if (p.link) assert.match(p.link, /^https?:\/\/[^\s"]+$/);
    if (!p.file) continue;
    const [, w, h] = /^(?:anh|dong|mau)-[\w-]+_(\d+)x(\d+)\.(?:jpg|png)$/.exec(p.file) || [];
    assert.deepEqual(sizeOf(path.join(seedDir, 'images', p.file)), [Number(w), Number(h)], p.file);
    assert.ok(Number(w) <= 600 && Number(h) <= 600, p.file);
  }
  const used = new Set(INFO.map((p) => p.file));
  assert.deepEqual(readdirSync(path.join(seedDir, 'images')).filter((f) => !used.has(f) && !f.startsWith('seed-')), []);
});

test('món từ kho và món của máy đang dùng được điền ảnh, hãng, quy cách, link', (t) => {
  const { machine, asBefore } = setup(t);
  let a = machine('a');
  a.addStockItems(stock);
  isFull(one(a, CODE), CODE);
  asBefore('a');
  a = machine('a');
  isFull(one(a, CODE), CODE);
});

test('chỉ điền chỗ trống khi bản mới có thêm thông tin', (t) => {
  const { machine, close, sql } = setup(t);
  let a = machine('a');
  a.addStockItems(stock);
  change(a, CODE, { brand: 'Hãng tôi ghi', spec: 'Tôi tự ghi', image: '' });
  change(a, MORE, { link: '' });
  close('a');
  a = machine('a');
  assert.equal(one(a, MORE).link, '', 'đã điền một lần rồi thì xóa đi không điền lại');
  close('a');
  sql('a', (db) => db.exec('UPDATE variants SET info_done=3'));
  a = machine('a');
  const v = one(a, CODE);
  assert.deepEqual([v.brand, v.spec, v.image], ['Hãng tôi ghi', 'Tôi tự ghi', '']);
});

test('máy cập nhật xong thì ảnh và thông tin lên danh sách chung, máy khác nhận đủ cả file ảnh', async (t) => {
  const { shared, machine, asBefore } = setup(t);
  let a = machine('a');
  a.addStockItems(stock);
  asBefore('a');
  // Mở lại rồi mới nối như máy đang nối sẵn từ bản trước: danh sách chung còn trống thông tin.
  a = machine('a');
  a.sync.configure(shared);
  blankShared(shared);
  a.sync.forget();
  a.sync.run();
  assert.equal(one(a, CODE).brand, '', 'bản chung được ưu tiên lúc mới nối');
  await settle(a);
  isFull(one(a, CODE), CODE);
  const b = machine('b');
  b.sync.configure(shared);
  await settle(b, a);
  for (const code of [CODE, MORE]) {
    isFull(one(b, code), code);
    assert.equal(all(b, code).length, 1);
    assert.ok(existsSync(path.join(shared, 'anh', infoOf(code).file)) && existsSync(path.join(b.imageDir, infoOf(code).file)));
  }
});

test('app tự điền không đè chỗ máy khác vừa sửa, và thua ảnh người dùng đã đặt', async (t) => {
  const { shared, machine, asBefore, sql, close } = setup(t);
  let [a, b] = [machine('a'), machine('b')];
  a.addStockItems(stock);
  a.sync.configure(shared);
  b.sync.configure(shared);
  await settle(a, b);
  // Hai máy và danh sách chung cùng trống như ở bản trước, rồi cả hai cập nhật. Máy A cập nhật sau, chưa kịp nhận bản sửa của máy B.
  asBefore('a'); asBefore('b');
  blankShared(shared);
  for (const x of ['a', 'b']) {
    sql(x, (db) => db.exec('UPDATE variants SET info_done=4'));
    const s = machine(x);
    s.sync.forget(); s.sync.run();
    assert.deepEqual([one(s, CODE).image, one(s, CODE).brand], ['', '']);
    close(x);
  }
  b = machine('b');
  writeFileSync(path.join(b.imageDir, 'chup_9x9.jpg'), 'anh that');
  change(b, CODE, { brand: 'Hãng B', spec: 'B ghi', image: 'chup_9x9.jpg' });
  change(b, MORE, { label: 'Dây tủ chính' });
  await pause();
  b.sync.run();
  a = machine('a');
  await settle(a, b);
  for (const s of [a, b]) {
    const v = one(s, CODE);
    assert.deepEqual([v.brand, v.spec, v.image], ['Hãng B', 'B ghi', 'chup_9x9.jpg']);
    assert.equal(one(s, MORE).label, 'Dây tủ chính');
    isFull({ ...one(s, MORE) }, MORE);
    assert.equal(all(s, CODE).length, 1);
  }
});

test('đã có người xóa ô app điền thì máy nào cũng để trống, không điền đi điền lại', async (t) => {
  const { shared, machine, close } = setup(t);
  let [a, b] = [machine('a'), machine('b')];
  a.addStockItems(stock);
  a.sync.configure(shared);
  b.sync.configure(shared);
  await settle(a, b);
  change(a, CODE, { spec: '', link: '', image: '' });
  await settle(a, b);
  close('b');
  b = machine('b');
  const c = machine('c');
  c.sync.configure(shared);
  await settle(b, a, c);
  for (const s of [a, b, c]) assert.deepEqual([one(s, CODE).spec, one(s, CODE).link, one(s, CODE).image], ['', '', '']);
});

test('quy cách do app điền không làm món cùng mã ở máy khác thành món thứ hai', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  a.saveDevice(null, { name: 'Cáp sạc', variants: [{ code: CODE, spec: '2 mét, đen' }] });
  a.sync.configure(shared);
  b.addStockItems(stock);
  assert.ok(one(b, CODE).spec);
  b.sync.configure(shared);
  await settle(b, a);
  for (const s of [a, b]) { assert.equal(all(s, CODE).length, 1); assert.equal(one(s, CODE).spec, '2 mét, đen'); }
  assert.throws(() => b.saveDevice(null, { name: 'Cáp', variants: [{ code: MORE, spec: 'loại khác' }] }), /Đã có/);
});

test('phiếu đã gửi nhận hãng, quy cách app vừa điền mà không bị ghi dấu đã đổi', (t) => {
  const { machine, asBefore, sql, close } = setup(t);
  let a = machine('a');
  a.addStockItems(stock);
  asBefore('a');
  // Coi như đã điền rồi, để phiếu được lập lúc món còn trống.
  sql('a', (db) => db.exec('UPDATE variants SET info_done=4'));
  a = machine('a');
  assert.equal(one(a, CODE).spec, '');
  const d = card(a, CODE);
  const { id } = a.createRequest({ header: { project: 'Dự án thử' }, lines: [{ name: d.name, code: CODE, unit: 'Sợi', qty: 1, sets: 1, deviceId: d.id, variantId: d.variants[0].id }] });
  close('a');
  sql('a', (db) => { db.exec('UPDATE variants SET info_done=3'); db.exec("UPDATE requests SET sent_at='2026-12-25T00:00:00.000Z'"); });
  a = machine('a');
  const [l] = a.getRequest(id).lines;
  assert.deepEqual([l.brand, l.spec, l.was], [infoOf(CODE).brand, infoOf(CODE).detail, undefined]);
});
