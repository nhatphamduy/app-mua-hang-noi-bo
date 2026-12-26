import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedLinkIn } from '../lib/cloud.js';
import { openStore } from '../lib/db.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const LINK = 'https://script.google.com/macros/s/AKfy_test/exec';
const FOLDER = 'https://drive.google.com/drive/folders/1abcdefghijklmnopqrstuvwxyz123456?usp=sharing';

/** Chạy đúng đoạn mã Apps Script app sinh ra, trên một Drive giả trong bộ nhớ. */
function fakeGoogle() {
  let clock = 0;
  const iter = (list) => { let i = 0; return { hasNext: () => i < list.length, next: () => { if (i >= list.length) throw new Error('hết'); return list[i++]; } }; };
  const file = (blob) => ({ name: blob.name, bytes: blob.bytes, t: ++clock, getName() { return this.name; }, getLastUpdated() { return { getTime: () => this.t }; }, getBlob() { return { getBytes: () => this.bytes }; }, setContent(s) { this.bytes = Buffer.from(s); this.t = ++clock; } });
  const folder = (name) => ({ name, folders: [], files: [], getName: () => name, getFiles() { return iter(this.files); }, getFilesByName(n) { return iter(this.files.filter((f) => f.name === n)); }, getFoldersByName(n) { return iter(this.folders.filter((f) => f.name === n)); }, createFolder(n) { const f = folder(n); this.folders.push(f); return f; }, createFile(blob) { this.files.push(file(blob)); } });
  const root = folder('chung');
  let code = null;
  const context = {
    DriveApp: { getFolderById: () => root },
    Utilities: { base64Encode: (b) => Buffer.from(b).toString('base64'), base64Decode: (s) => Buffer.from(s, 'base64'), newBlob: (bytes, type, name) => ({ bytes, name, getDataAsString: () => Buffer.from(bytes).toString('utf8') }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
  };
  const calls = [];
  return {
    root, calls,
    deploy(source) { code = vm.createContext({ ...context }); vm.runInContext(source, code); },
    fetch: async (url, { body }) => {
      calls.push(JSON.parse(body).action);
      assert.doesNotMatch(url, /key=/);
      const out = code.doPost({ postData: { contents: body } });
      return { json: async () => JSON.parse(out.text) };
    },
  };
}

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  const stores = [];
  t.after(() => { for (const s of stores) s.close(); rmSync(dir, { recursive: true, force: true }); });
  const google = fakeGoogle();
  return { dir, google, machine: (n) => { const s = openStore({ dataDir: path.join(dir, n), seedDir, fetchImpl: google.fetch }); stores.push(s); return s; } };
}
const one = (s, code) => s.catalog().flatMap((d) => d.variants).find((v) => v.code === code);

test('hai máy đồng bộ qua Apps Script: gửi, nhận, ảnh, sai khóa', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  const stores = [];
  t.after(() => { for (const s of stores) s.close(); rmSync(dir, { recursive: true, force: true }); });
  const google = fakeGoogle();
  const machine = (n) => { const s = openStore({ dataDir: path.join(dir, n), seedDir, fetchImpl: google.fetch }); stores.push(s); return s; };
  const a = machine('a'); const b = machine('b');
  assert.throws(() => a.sync.configure(LINK), /thiếu khóa/);
  assert.throws(() => a.sync.configure(FOLDER), /link thư mục/);
  google.deploy(a.sync.script(FOLDER));
  writeFileSync(path.join(a.imageDir, 'anh-web_10x10.jpg'), 'hinh');
  a.saveDevice(null, { name: 'Món của A', variants: [{ code: 'W-1', image: 'anh-web_10x10.jpg' }] });
  a.sync.configure(LINK);
  assert.equal((await a.sync.cycle()).error, '');
  const link = a.sync.status().folder;
  assert.match(link, /\?key=.{20,}/);

  b.sync.configure(link);
  assert.equal((await b.sync.cycle()).error, '');
  const has = (s, code) => s.catalog().find((d) => d.variants.some((v) => v.code === code));
  assert.equal(has(b, 'W-1').name, 'Món của A');
  assert.ok(existsSync(path.join(b.imageDir, 'anh-web_10x10.jpg')));

  await new Promise((r) => { setTimeout(r, 5); });
  b.saveDevice(null, { name: 'Món của B', variants: [{ code: 'W-2' }] });
  await b.sync.cycle(); await a.sync.cycle();
  assert.equal(has(a, 'W-2').name, 'Món của B');

  google.calls.length = 0;
  await a.sync.cycle(); await a.sync.cycle();
  assert.ok(!google.calls.includes('put'), 'không đổi gì thì không gửi lại');

  // Link có khóa không nằm trong bản sao lưu, khôi phục thì giữ link đang dùng.
  a.backup.daily();
  const copy = path.join(dir, 'a', 'backups', a.backup.list().items[0].name);
  const saved = new (await import('node:sqlite')).DatabaseSync(copy);
  assert.equal(saved.prepare("SELECT COUNT(*) AS n FROM meta WHERE key IN ('syncKey','syncLink')").get().n, 0);
  saved.close();
  a.backup.restore(a.backup.list().items[0].name);
  assert.equal(a.sync.status().folder, link);

  b.sync.configure(link.replace(/key=.*/, 'key=sai-khoa-sai-khoa-sai'));
  assert.match((await b.sync.cycle()).error, /Sai khóa/);
});

test('ảnh và thông tin app tra sẵn đi qua Google Drive tới máy khác', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  const stores = [];
  t.after(() => { for (const s of stores) s.close(); rmSync(dir, { recursive: true, force: true }); });
  const google = fakeGoogle();
  const machine = (n) => { const s = openStore({ dataDir: path.join(dir, n), seedDir, fetchImpl: google.fetch }); stores.push(s); return s; };
  const [a, b] = [machine('a'), machine('b')];
  a.addStockItems([{ id: '60138|Dây', name: 'Dây', code: '60138', brand: '', unit: 'Sợi', category: '' }]);
  google.deploy(a.sync.script(FOLDER));
  a.sync.configure(LINK);
  assert.equal((await a.sync.cycle()).error, '');
  b.sync.configure(a.sync.status().folder);
  assert.equal((await b.sync.cycle()).error, '');
  const got = b.catalog().flatMap((d) => d.variants).filter((v) => v.code === '60138');
  assert.equal(got.length, 1);
  assert.equal(got[0].brand, 'Ugreen');
  assert.match(got[0].spec, /Micro USB/);
  assert.match(got[0].image, /^anh-ugreen-60138/);
  const files = google.root.folders.find((f) => f.name === 'anh').files.map((f) => f.name);
  assert.ok(files.includes(got[0].image) && existsSync(path.join(b.imageDir, got[0].image)));
});

test('đổi link: link mới không dùng được thì giữ kết nối cũ; lưu ô trống không làm mất kết nối', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cloud-'));
  const google = fakeGoogle();
  const a = openStore({ dataDir: path.join(dir, 'a'), seedDir, fetchImpl: google.fetch });
  t.after(() => { a.close(); rmSync(dir, { recursive: true, force: true }); });
  google.deploy(a.sync.script(FOLDER));
  await a.sync.connect(LINK);
  const link = a.sync.status().folder;
  assert.equal(a.sync.status().error, '');
  const joined = a.getMeta('syncJoined');
  await assert.rejects(a.sync.connect(link.replace(/key=.*/, 'key=sai-khoa-sai-khoa-sai')), /giữ kết nối đang có.*Sai khóa/);
  for (const wrong of ['', '  ', undefined, 'https://example.com/exec', 'khong/co']) await assert.rejects(a.sync.connect(wrong), { status: 400 });
  assert.deepEqual([a.sync.status().folder, a.sync.status().error, joined], [link, '', '1']);
  // Lưu lại đúng link đang dùng: không quên những gì đã đồng bộ.
  await a.sync.connect(link);
  assert.deepEqual([a.sync.status().folder, a.getMeta('syncJoined'), a.sync.status().error], [link, '1', '']);
  // Phần trả về trang không có link.
  assert.deepEqual([a.sync.view().connected, a.sync.view().web, a.sync.view().folder], [true, true, '']);
  assert.doesNotMatch(JSON.stringify(a.sync.view()), /script\.google|AKfy|key/);
  a.sync.configure('');
  assert.equal(a.sync.view().connected, false);
});

test('lần nối đầu: sao lưu trước, ô bản chung còn trống thì giữ phần người dùng đã điền; ô đã có thì theo bản chung', async (t) => {
  const { google, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  google.deploy(a.sync.script(FOLDER));
  a.saveDevice(null, { name: 'Món chung', variants: [{ code: 'BS-1' }] });
  a.saveDevice(null, { name: 'Món hai', purpose: 'Bản chung', variants: [{ code: 'BS-2', link: 'https://vi-du.vn/chung' }] });
  await a.sync.connect(LINK);
  b.saveDevice(null, { name: 'Món chung', variants: [{ code: 'BS-1' }] });
  b.saveDevice(null, { name: 'Món hai', purpose: 'Bản riêng', category: 'Loại riêng', params: ['Dài'], variants: [{ code: 'BS-2', link: 'https://vi-du.vn/rieng', brand: 'Hãng B', attrs: { Dài: '5m' } }] });
  b.saveDevice(null, { name: 'Chỉ máy B có', variants: [{ code: 'BS-3' }] });
  const file = { kind: 'bo-sung-thiet-bi', items: [{ name: 'Món chung', code: 'BS-1', spec: 'Tra sẵn', link: 'https://vi-du.vn/a' }] };
  b.supplement.apply(file, [one(b, 'BS-1').id]);
  await b.sync.connect(a.sync.status().folder);
  assert.equal(b.sync.status().error, '');
  assert.equal(b.backup.list().items.filter((x) => x.joining).length, 1);
  await a.sync.cycle();
  for (const s of [a, b]) {
    assert.deepEqual([one(s, 'BS-1').spec, one(s, 'BS-1').link], ['Tra sẵn', 'https://vi-du.vn/a']);
    const d = s.catalog().find((x) => x.variants.some((v) => v.code === 'BS-2'));
    assert.deepEqual([d.purpose, d.category, d.params, d.variants[0].link, d.variants[0].brand, d.variants[0].attrs], ['Bản chung', 'Loại riêng', ['Dài'], 'https://vi-du.vn/chung', 'Hãng B', { Dài: '5m' }]);
    assert.ok(one(s, 'BS-3'));
  }
  assert.deepEqual(b.sync.news(), [], 'lần nối đầu không báo món vừa sửa');
  // Đồng bộ tiếp thì yên, không sao lưu thêm, không gửi lại.
  google.calls.length = 0;
  await b.sync.cycle(); await a.sync.cycle(); await b.sync.cycle();
  assert.ok(!google.calls.includes('put'));
  assert.equal(b.backup.list().items.filter((x) => x.joining).length, 1);
});

test('lần nối đầu: không mang lại giá trị của danh mục mẫu, món đã xóa, hay ô bị xóa khi máy từng nối', async (t) => {
  const { google, machine } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  google.deploy(a.sync.script(FOLDER));
  const seed = a.catalog().find((d) => d.variants.some((v) => v.code === 'A9R30225'));
  assert.ok(one(a, 'A9R30225').spec);
  a.saveDevice(null, { name: 'Món D', variants: [{ code: 'D-1' }] });
  a.saveDevice(null, { name: 'Món E', variants: [{ code: 'E-1', spec: 'Sẽ bị xóa' }] });
  await a.sync.connect(LINK);
  const link = a.sync.status().folder;
  const pause = () => new Promise((r) => { setTimeout(r, 5); });
  await pause();
  a.saveDevice(seed.id, { ...seed, variants: seed.variants.map((v) => (v.code === 'A9R30225' ? { ...v, spec: '' } : v)) });
  const gone = one(a, 'D-1');
  const mark = a.sync.markDeleted([gone.id]);
  a.deleteVariant?.(gone.id);
  if (one(a, 'D-1')) a.deleteDevice(a.catalog().find((d) => d.variants.some((v) => v.code === 'D-1')).id);
  mark();
  await a.sync.cycle();
  b.saveDevice(null, { name: 'Món D', variants: [{ code: 'D-1', spec: 'Riêng' }] });
  await b.sync.connect(link);
  await a.sync.cycle(); await b.sync.cycle();
  assert.deepEqual([one(a, 'A9R30225').spec, one(b, 'A9R30225').spec], ['', '']);
  // Khôi phục bản sao lưu cũ: ô người khác đã xóa không quay lại.
  b.backup.daily();
  await pause();
  const e = a.catalog().find((d) => d.variants.some((v) => v.code === 'E-1'));
  a.saveDevice(e.id, { ...e, variants: [{ ...e.variants[0], spec: '' }] });
  await a.sync.cycle(); await b.sync.cycle();
  assert.equal(one(b, 'E-1').spec, '');
  b.backup.restore(b.backup.list().items.find((x) => !x.safety).name);
  assert.equal(one(b, 'E-1').spec, 'Sẽ bị xóa');
  await b.sync.cycle(); await a.sync.cycle();
  assert.deepEqual([one(a, 'E-1').spec, one(b, 'E-1').spec], ['', '']);
});

test('không sao lưu được thì chưa nhận danh sách chung', async (t) => {
  const { google, machine, dir } = setup(t);
  const [a, b] = [machine('a'), machine('b')];
  google.deploy(a.sync.script(FOLDER));
  await a.sync.connect(LINK);
  b.saveDevice(null, { name: 'Món B', variants: [{ code: 'B-1' }] });
  writeFileSync(path.join(dir, 'b', 'backups'), 'chắn chỗ');
  await b.sync.connect(a.sync.status().folder);
  assert.match(b.sync.status().error, /Chưa sao lưu được/);
  assert.equal(b.getMeta('syncJoined') || '', '');
  rmSync(path.join(dir, 'b', 'backups'));
  assert.equal((await b.sync.cycle()).error, '');
  assert.equal(b.getMeta('syncJoined'), '1');
});

test('link có sẵn: máy chưa nối thì nối, tự ngắt thì thôi, link riêng thì để yên, đổi link thì chuyển theo', async (t) => {
  const { google, machine } = setup(t);
  const [a, own] = [machine('a'), machine('rieng')];
  google.deploy(a.sync.script(FOLDER));
  await a.sync.connect(LINK);
  const first = a.sync.status().folder;
  await a.sync.followDefault('');
  assert.equal(a.sync.status().folder, first);
  const b = machine('b');
  await b.sync.followDefault(first);
  await b.sync.cycle();
  assert.deepEqual([b.sync.status().folder, b.sync.status().error], [first, '']);
  // Máy dán tay đúng link đó cũng coi như đang dùng link có sẵn.
  await a.sync.followDefault(first);
  const other = `${LINK.replace('AKfy_test', 'AKfy_rieng')}?key=${first.split('key=')[1]}`;
  own.sync.configure(other);
  // Đổi khóa: link mới chưa chạy thì giữ link cũ, chạy rồi thì chuyển theo, phần vừa sửa không mất.
  const key = 'khoa-moi-khoa-moi-12';
  const second = `${LINK}?key=${key}`;
  await b.sync.followDefault(second);
  assert.equal(b.sync.status().folder, first);
  b.saveDevice(null, { name: 'Vừa thêm', variants: [{ code: 'M-9' }] });
  google.deploy(a.sync.script(FOLDER).replace(/const KEY = '.*'/, `const KEY = '${key}'`));
  for (const s of [a, b, own]) { await s.sync.followDefault(second); await s.sync.cycle(); }
  assert.deepEqual([a, b, own].map((s) => s.sync.status().folder), [second, second, other]);
  await a.sync.cycle();
  assert.ok(one(a, 'M-9') && one(b, 'M-9'));
  // Tự ngắt thì không nối lại, kể cả sau khi khôi phục bản sao lưu.
  b.backup.daily();
  b.sync.configure('');
  await b.sync.followDefault(second);
  assert.equal(b.sync.status().folder, '');
  b.backup.restore(b.backup.list().items.find((x) => !x.safety).name);
  await b.sync.followDefault(second);
  assert.equal(b.sync.status().folder, '');
  // Bản app cũ không ghi dấu đã ngắt: máy từng đồng bộ mà nay không nối thì cũng là đã ngắt.
  b.setMeta('syncOff', '');
  await b.sync.followDefault(second);
  assert.equal(b.sync.status().folder, '');
});

test('đọc link-chung.txt: bỏ ghi chú, dòng trống, link sai dạng; file kèm app đọc được', () => {
  const link = `${LINK}?key=khoa-thu-khoa-thu-12`;
  assert.equal(sharedLinkIn(`\uFEFF# ghi chú\r\n\r\n  ${link}  \r\n`), link);
  assert.equal(sharedLinkIn(`${link}\n${link}3`), `${link}3`);
  for (const wrong of ['', `# ${link}`, LINK, 'https://example.com/?key=khoa-thu-khoa-thu-12', `${link} thừa`]) assert.equal(sharedLinkIn(wrong), '', wrong);
  assert.match(readFileSync(path.join(seedDir, '..', 'link-chung.txt'), 'utf8'), /^# Link danh sách/);
});
