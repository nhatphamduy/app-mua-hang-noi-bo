import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
