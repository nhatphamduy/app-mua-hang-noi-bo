// Ảnh thiết bị: không mất khi đồng bộ, bỏ ảnh có chủ ý thì vẫn bỏ được, và tìm lại ảnh đã mất.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/db.js';
import { bestImage, nextTime } from '../lib/sync-image.js';
import { installerFor } from '../lib/setup.js';
import { createApp } from '../server.js';

const ROOT = path.dirname(import.meta.dirname);
const seedDir = path.join(ROOT, 'seed');
const [A, B] = ['anh-a_10x10.jpg', 'anh-b_10x10.jpg'];
function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'anh-'));
  const shared = mkdtempSync(path.join(tmpdir(), 'chung-'));
  const stores = new Set();
  t.after(() => { for (const s of stores) s.close(); for (const d of [root, shared]) rmSync(d, { recursive: true, force: true }); });
  const machine = (name, options = {}) => { const s = openStore({ dataDir: path.join(root, name), seedDir, ...options }); stores.add(s); return s; };
  return { root, shared, machine };
}
const card = (s, code) => s.catalog().find((d) => d.variants.some((v) => v.code === code));
const one = (s, code) => card(s, code).variants.find((v) => v.code === code);
const put = (s, name) => writeFileSync(path.join(s.imageDir, name), name);
const add = (s, code, image = '') => { if (image) put(s, image); return s.saveDevice(null, { name: `Món ${code}`, variants: [{ code, image }] }); };
const change = (s, code, more, own = {}) => { const d = card(s, code); if (own.image) put(s, own.image); return s.saveDevice(d.id, { ...d, ...more, variants: d.variants.map((v) => (v.code === code ? { ...v, ...own } : v)) }); };
const pause = () => new Promise((r) => { setTimeout(r, 4); });
const settle = async (...stores) => { for (let i = 0; i < 4; i += 1) for (const s of stores) { s.sync.run(); assert.equal(s.sync.status().error, ''); await pause(); } };
const pictures = (s) => s.catalog().flatMap((d) => d.variants).filter((v) => v.image).length;

test('máy mới có danh mục mẫu nối vào danh sách chung không ảnh thì giữ ảnh, và gửi ảnh cho máy kia', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  // Danh sách chung do bản app cũ ghi: món không ảnh, không có ô imageT.
  a.sync.configure(shared);
  const file = path.join(shared, 'thiet-bi', readdirSync(path.join(shared, 'thiet-bi'))[0]);
  const body = JSON.parse(readFileSync(file, 'utf8'));
  for (const r of body.items) { r.image = ''; delete r.imageT; }
  a.sync.configure('');
  writeFileSync(file, JSON.stringify(body));
  const n = pictures(b);
  assert.ok(n > 30);
  b.sync.configure(shared);
  assert.equal(b.sync.status().error, '');
  assert.equal(pictures(b), n);
  const c = machine('c');
  c.saveDevice(card(c, 'A9F74210').id, { ...card(c, 'A9F74210'), variants: card(c, 'A9F74210').variants.map((v) => ({ ...v, image: '' })) });
  c.sync.configure(shared);
  assert.ok(one(c, 'A9F74210').image);
});

test('máy chưa thấy ảnh mới mà sửa món, gộp thẻ, đổi loại thì ảnh vẫn còn ở mọi máy', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b, c] = [machine('a'), machine('b'), machine('c')];
  for (const x of ['M-1', 'M-2', 'M-3']) add(a, x);
  for (const s of [a, b, c]) s.sync.configure(shared);
  await pause();
  for (const x of ['M-1', 'M-2', 'M-3']) change(b, x, {}, { image: B });
  b.sync.run();
  await pause();
  change(a, 'M-1', { name: 'A đổi tên' });
  a.mergeDevices({ ids: [card(a, 'M-2').id, card(a, 'M-3').id], name: 'Nhóm chung' });
  await settle(a, b, c);
  for (const s of [a, b, c]) {
    assert.equal(card(s, 'M-1').name, 'A đổi tên');
    assert.equal(card(s, 'M-2').id, card(s, 'M-3').id);
    for (const x of ['M-1', 'M-2', 'M-3']) { assert.equal(one(s, x).image, B); assert.ok(existsSync(path.join(s.imageDir, B))); }
    assert.equal(s.sync.run().sent, 0);
    assert.equal(s.sync.run().received, 0);
  }
});

test('thêm ảnh không đè lên tên người khác vừa sửa', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  add(a, 'M-1');
  a.sync.configure(shared); b.sync.configure(shared);
  await pause();
  change(a, 'M-1', { name: 'Tên mới' });
  a.sync.run();
  await pause();
  change(b, 'M-1', {}, { image: B });
  await settle(b, a);
  for (const s of [a, b]) assert.deepEqual([card(s, 'M-1').name, one(s, 'M-1').image], ['Tên mới', B]);
});

test('hai máy tự thêm cùng món: bản mới hơn không ảnh vẫn nhận ảnh của bản kia', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  a.sync.configure(shared); b.sync.configure(shared);
  await pause();
  add(b, 'M-1', B); b.sync.run();
  await pause();
  add(a, 'M-1');
  await settle(a, b);
  for (const s of [a, b]) { assert.equal(one(s, 'M-1').image, B); assert.equal(s.catalog().flatMap((d) => d.variants).filter((v) => v.code === 'M-1').length, 1); }
});

test('bỏ ảnh có chủ ý thì mọi máy đều bỏ, sửa chỗ khác không làm ảnh quay lại; đặt ảnh mới thì được', async (t) => {
  const { shared, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  add(a, 'M-1', A);
  a.sync.configure(shared); b.sync.configure(shared);
  assert.equal(one(b, 'M-1').image, A);
  await pause();
  change(a, 'M-1', {}, { image: '' });
  await settle(a, b);
  assert.equal(one(b, 'M-1').image, '');
  await pause();
  change(b, 'M-1', { purpose: 'thử' });
  await settle(b, a);
  for (const s of [a, b]) { assert.equal(one(s, 'M-1').image, ''); assert.deepEqual(s.lostImages.list().filter((x) => x.code === 'M-1'), []); }
  await pause();
  change(b, 'M-1', {}, { image: B });
  await settle(b, a);
  for (const s of [a, b]) assert.equal(one(s, 'M-1').image, B);
});

test('món đã đổi hẳn sang mã khác thì không nhận lại ảnh cũ; ảnh không còn file thì không ghép', () => {
  const r = { name: 'X', brand: '', code: 'M-1', spec: '', label: '', image: '', t: '2026-01-02T00:00:00.000Z' };
  const old = { ...r, image: A, t: '2026-01-01T00:00:00.000Z' };
  assert.deepEqual(bestImage(r, [old], () => true), { image: A, imageT: old.t });
  assert.equal(bestImage({ ...r, code: 'K-9' }, [old], () => true), null);
  assert.equal(bestImage(r, [old], () => false), null);
  assert.equal(bestImage({ ...r, imageT: r.t }, [old], () => true), null);
  for (const t of ['', '0', '01', '2026-01-01T00:00:00.000Z']) assert.ok(nextTime(t) > t && nextTime(t) < '2026-01-01T00:00:00.002Z');
});

test('nhiều máy sửa lộn xộn: luôn về cùng một danh sách, không món nào mất ảnh', async (t) => {
  const { shared, machine } = setup(t);
  const all = ['a', 'b', 'c'].map((n) => machine(n));
  const codes = ['M-1', 'M-2', 'M-3', 'M-4'];
  for (const x of codes) add(all[0], x, x === 'M-1' ? A : '');
  for (const s of all) s.sync.configure(shared);
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const had = new Set(['M-1']);
  for (let i = 0; i < 120; i += 1) {
    const s = all[rnd(3)];
    const x = codes[rnd(4)];
    const what = rnd(4);
    if (what === 0) change(s, x, { name: `Tên ${i}` });
    else if (what === 1) { change(s, x, {}, { image: [A, B][rnd(2)] }); had.add(x); } else s.sync.run();
    await pause();
  }
  await settle(...all);
  const view = (s) => codes.map((x) => [x, card(s, x).name, one(s, x).image]);
  for (const s of all) { assert.deepEqual(view(s), view(all[0])); for (const x of had) assert.ok(one(s, x).image, x); }
});

test('gửi thiết bị không kèm ô ảnh thì ảnh giữ nguyên', (t) => {
  const { machine } = setup(t);
  const a = machine('a');
  const d = add(a, 'M-1', A);
  a.saveDevice(d.id, { name: d.name, variants: [{ id: d.variants[0].id, code: 'M-1' }] });
  assert.equal(one(a, 'M-1').image, A);
});

test('lấy lại ảnh từ bản sao lưu, từ phiếu; bỏ qua thì không hỏi lại; không đoán cho món khác', async (t) => {
  const { root, machine } = setup(t);
  const a = machine('a', { backupDir: path.join(root, 'o-khac') });
  const d = add(a, 'M-1', A);
  const e = add(a, 'M-2', B);
  add(a, 'M-3', A);
  a.saveDevice(null, { name: 'Dây', variants: [{ spec: 'đỏ', image: A }] });
  a.backup.daily();
  const line = (x, image) => ({ name: x.name, code: x.variants[0].code, qty: 1, deviceId: x.id, variantId: x.variants[0].id, image });
  add(a, 'M-4', B);
  a.createRequest({ header: { project: 'P' }, lines: [line(card(a, 'M-4'), B)] });
  const { DatabaseSync } = await import('node:sqlite');
  // Như bản app cũ: ô ảnh bị ghi trống, không có dấu người dùng bỏ.
  const raw = new DatabaseSync(path.join(root, 'a', 'app.db'));
  raw.exec("UPDATE variants SET image='' WHERE code IN ('M-1','M-2','M-3','M-4') OR spec='đỏ'");
  raw.exec("UPDATE variants SET code='KHÁC-3' WHERE code='M-3'");
  raw.close();
  rmSync(path.join(a.imageDir, B));
  const list = a.lostImages.list();
  assert.deepEqual(list.map((x) => [x.name, x.image, x.from]), [['Món M-1', A, 'backup'], ['Món M-2', B, 'backup'], ['Dây', A, 'backup'], ['Món M-4', B, 'request']]);
  assert.ok(existsSync(path.join(a.imageDir, B)), 'file lấy lại từ nơi sao lưu');
  assert.deepEqual(a.lostImages.apply({ take: [d.variants[0].id], skip: [e.variants[0].id] }), { count: 1 });
  assert.equal(one(a, 'M-1').image, A);
  assert.equal(one(a, 'M-2').image, '');
  assert.deepEqual(a.lostImages.list().map((x) => x.name).sort(), ['Dây', 'Món M-4']);
});

test('mục Cài đặt: tải file cài có sẵn link, chỉ khi đã nối bằng link', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'filecai-'));
  const server = createApp({ dataDir: path.join(dir, 'data'), fetchImpl: async () => { throw new Error('không mạng'); } });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const get = (os) => fetch(`http://127.0.0.1:${server.address().port}/api/sync/installer/${os}`);
  assert.equal((await get('windows')).status, 409);
  const link = 'https://script.google.com/macros/s/AKfy_test/exec?key=khoa-thu-khoa-thu-12';
  server.sync.configure(link);
  if (!existsSync(path.join(ROOT, '.git'))) return;
  const bat = await get('windows');
  assert.match(bat.headers.get('content-disposition'), /cai-dat\.bat/);
  assert.ok((await bat.text()).includes(`set "LINK=${link}"\r\n`));
  assert.ok((await (await get('mac-linux')).text()).includes(`\nLINK='${link}'\n`));
  assert.throws(() => installerFor('windows', { root: ROOT, link: '' }), /chưa nối/);
});
