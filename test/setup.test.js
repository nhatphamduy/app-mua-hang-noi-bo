import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeSetup } from '../lib/setup.js';
import { openStore } from '../lib/db.js';
import { createApp } from '../server.js';

const LINK = 'https://script.google.com/macros/s/AKfy_test/exec?key=khoa-thu-khoa-thu-12';

test('bộ cài có app, thư viện, link; không có data', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'setup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: root, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  writeFileSync(path.join(root, 'server.js'), '//');
  writeFileSync(path.join(root, '.gitignore'), 'data/\nnode_modules/\nbo-cai/\n');
  git('add', '-A'); git('commit', '-qm', 'x'); git('remote', 'add', 'origin', 'https://example.com/app.git');
  for (const d of ['data', 'node_modules/exceljs']) mkdirSync(path.join(root, d), { recursive: true });
  writeFileSync(path.join(root, 'data', 'app.db'), 'bi mat');
  assert.throws(() => makeSetup({ root, link: '' }), /chưa nối/);
  const app = makeSetup({ root, link: LINK, zip: false });
  assert.equal(readFileSync(path.join(app, 'ket-noi.txt'), 'utf8').trim(), LINK);
  assert.ok(existsSync(path.join(app, '.git')) && existsSync(path.join(app, 'node_modules', 'exceljs')));
  assert.ok(!existsSync(path.join(app, 'data')));
  const bat = readFileSync(path.join(root, 'bo-cai', 'cai-dat.bat'), 'utf8');
  assert.ok(bat.includes(`set "LINK=${LINK}"\r\n`) && bat.includes('set "REPO=https://example.com/app.git"'));
  assert.ok(bat.includes('%LOCALAPPDATA%\\app-mua-hang') && !/__|[^\r]\n/.test(bat));
});

test('máy mới tự nối theo ket-noi.txt một lần, ngắt rồi thì thôi', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ketnoi-'));
  const server = createApp({ dataDir: path.join(dir, 'data'), fetchImpl: async () => { throw new Error('không mạng'); } });
  t.after(() => { server.emit('close'); rmSync(dir, { recursive: true, force: true }); });
  const file = path.join(dir, 'ket-noi.txt');
  writeFileSync(file, `${LINK}\n`);
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, LINK);
  server.sync.configure('');
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, '');
  // Chạy lại file cài (file được ghi mới) thì nối lại, dù đã tự ngắt.
  const later = (s) => { const at = new Date(Date.now() + s * 1000); utimesSync(file, at, at); };
  later(5);
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, LINK);
  // Đang nối thì file cài không đổi link, và ngắt sau đó không bị file cũ nối lại.
  const other = LINK.replace('AKfy_test', 'AKfy_khac');
  server.sync.configure(other);
  later(10);
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, other);
  server.sync.configure('');
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, '');
});

test('máy từng dùng bản app cũ: đã ngắt thì không tự nối theo file cũ, chạy file cài mới thì nối', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ketnoi-'));
  const file = path.join(dir, 'ket-noi.txt');
  const dataDir = path.join(dir, 'data');
  const db = openStore({ dataDir, seedDir: path.join(import.meta.dirname, '..', 'seed') });
  db.setMeta('syncDefaultUsed', '1');
  db.close();
  const server = createApp({ dataDir, fetchImpl: async () => { throw new Error('không mạng'); } });
  t.after(() => { server.emit('close'); rmSync(dir, { recursive: true, force: true }); });
  writeFileSync(file, `${LINK}\n`);
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(file, old, old);
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, '');
  writeFileSync(file, `${LINK}\n`);
  server.defaultLink(file);
  assert.equal(server.sync.status().folder, LINK);
});

test('app không gửi link có khóa về trang ở bất kỳ đâu', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'an-link-'));
  const server = createApp({ dataDir: path.join(dir, 'data'), fetchImpl: async () => ({ json: async () => ({ files: [] }) }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  assert.deepEqual(JSON.parse((await call('GET', '/api/shared')).text), { connected: false });
  // Lỗi nhập sai phải nói rõ, không phải "App gặp lỗi".
  assert.match((await call('PUT', '/api/sync', { folder: 'https://example.com' })).text, /phải là link Web app/);
  const replies = [await call('PUT', '/api/sync', { folder: LINK }), await call('POST', '/api/sync', {}), await call('PUT', '/api/sync', { folder: '' }), await call('POST', '/api/sync/script', { folder: 'https://drive.google.com/drive/folders/1abcdefghijklmnopqrstuvwxyz123456' })];
  assert.deepEqual(replies.map((x) => x.status), [200, 200, 400, 409]);
  for (const url of ['sync', 'shared', 'updates', 'config', 'app', 'auth', 'backups', 'stock', 'catalog', 'ai', 'ai/log', 'zalo', 'zalo-kho', 'projects', 'requests', 'trash', 'departments', 'pending-images']) replies.push(await call('GET', `/api/${url}`));
  for (const x of replies) assert.doesNotMatch(x.text, /AKfy_test|khoa-thu|script\.google\.com/);
  assert.equal(server.sync.status().folder, LINK, 'lưu ô trống không ngắt');
  assert.deepEqual(JSON.parse((await call('GET', '/api/shared')).text), { connected: true });
  assert.equal(JSON.parse((await call('DELETE', '/api/sync')).text).connected, false);
  // Nối bằng thư mục trên máy: đường dẫn không có khóa nên hiện được.
  const shared = path.join(dir, 'chung'); mkdirSync(shared);
  assert.equal(JSON.parse((await call('PUT', '/api/sync', { folder: shared })).text).folder, shared);
});

test('đồng bộ khi mở trang', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mo-'));
  const shared = path.join(dir, 'chung'); mkdirSync(shared);
  const server = createApp({ dataDir: path.join(dir, 'data') });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  server.sync.configure(shared);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const before = server.sync.status().at;
  await new Promise((r) => { setTimeout(r, 10); });
  await (await fetch(`http://127.0.0.1:${server.address().port}/`)).text();
  await new Promise((r) => { setTimeout(r, 100); });
  assert.ok(server.sync.status().at > before);
});

test('xóa thiết bị hay bỏ mã cần mật khẩu; mật khẩu đi theo thư mục chung', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'xoa-'));
  const shared = path.join(dir, 'chung'); mkdirSync(shared);
  const open = async (n) => { const s = createApp({ dataDir: path.join(dir, n) }); await new Promise((r) => { s.listen(0, '127.0.0.1', r); }); return s; };
  const a = await open('a'); const b = await open('b');
  t.after(async () => { for (const s of [a, b]) await new Promise((r) => { s.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const call = async (s, method, url, body, password) => {
    const res = await fetch(`http://127.0.0.1:${s.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(password && { 'X-Delete-Password': password }) }, body: body && JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call(a, 'PUT', '/api/delete-password', { password: 'mat-khau-1' })).status, 200);
  assert.equal((await call(a, 'PUT', '/api/delete-password', { password: 'khac-1' })).status, 403);
  a.sync.configure(shared); b.sync.configure(shared);
  const made = (await call(b, 'POST', '/api/devices', { name: 'Món xóa thử', variants: [{ code: 'D-1' }, { code: 'D-2' }] })).data;
  const fewer = { ...made, variants: [made.variants[0]] };
  assert.equal((await call(b, 'PUT', `/api/devices/${made.id}`, fewer)).data.needPassword, true);
  assert.equal((await call(b, 'DELETE', `/api/devices/${made.id}`, undefined, 'sai')).status, 403);
  // Lưu không được (thiết bị vừa sửa nơi khác) thì không được xóa mã ở máy nào.
  a.sync.run(); b.sync.run();
  assert.equal((await call(b, 'PUT', `/api/devices/${made.id}`, { ...fewer, version: 999 }, 'mat-khau-1')).status, 409);
  b.sync.run(); a.sync.run(); b.sync.run();
  for (const s of [a, b]) {
    const list = (await call(s, 'GET', '/api/catalog', undefined, 'mat-khau-1')).data;
    const codes = (list.devices || list).flatMap((d) => d.variants.map((v) => v.code));
    assert.ok(codes.includes('D-1') && codes.includes('D-2'));
  }
  // Tách một mã khỏi nhóm: máy kia cũng thấy thành món riêng, không mất mã nào.
  const groupsOf = async (s) => { const c = (await call(s, 'GET', '/api/catalog')).data; return (c.devices || c).filter((d) => d.variants.some((v) => /^D-/.test(v.code))).map((d) => d.variants.map((v) => v.code).sort().join(',')).sort(); };
  const before = (await call(a, 'GET', '/api/catalog')).data;
  const d2 = (before.devices || before).flatMap((d) => d.variants).find((v) => v.code === 'D-2');
  assert.equal((await call(a, 'POST', `/api/variants/${d2.id}/split`, {})).status, 200);
  a.sync.run(); b.sync.run(); a.sync.run(); b.sync.run();
  assert.deepEqual(await groupsOf(a), ['D-1', 'D-2']);
  assert.deepEqual(await groupsOf(b), ['D-1', 'D-2']);
  // Xóa đúng một mã: cần mật khẩu, mã còn lại giữ nguyên ở cả hai máy.
  assert.equal((await call(a, 'DELETE', `/api/variants/${d2.id}`)).status, 403);
  assert.equal((await call(a, 'DELETE', `/api/variants/${d2.id}`, undefined, 'mat-khau-1')).status, 200);
  b.sync.run(); a.sync.run(); b.sync.run();
  assert.deepEqual(await groupsOf(a), ['D-1']);
  assert.deepEqual(await groupsOf(b), ['D-1']);
  const merged = (await call(b, 'POST', '/api/devices', { name: made.name, variants: [{ brand: 'X', code: 'D-3' }] })).data;
  assert.ok(merged.id);
  const all = (await call(b, 'GET', '/api/catalog')).data;
  const first = (all.devices || all).find((d) => d.variants.some((v) => v.code === 'D-1'));
  assert.equal((await call(b, 'POST', '/api/devices/merge', { ids: [first.id, merged.id], name: made.name })).status, 200);
  const now = (await call(b, 'GET', '/api/catalog')).data;
  const current = (now.devices || now).find((d) => d.id === made.id);
  assert.equal((await call(b, 'PUT', `/api/devices/${made.id}`, { ...current, variants: current.variants.filter((v) => v.code === 'D-1') }, 'mat-khau-1')).status, 200);
  assert.equal((await call(b, 'DELETE', `/api/devices/${made.id}`, undefined, 'mat-khau-1')).status, 200);
});

test('app có sẵn link: file cài không link không chặn việc tự nối; ngắt rồi bấm "Nối lại"; link không lộ ra', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'co-san-'));
  let link = '';
  const server = createApp({ dataDir: path.join(dir, 'data'), sharedLink: () => link, fetchImpl: async () => ({ json: async () => ({ files: [] }) }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await new Promise((r) => { server.close(r); }); rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, body) => { const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); const text = await res.text(); assert.doesNotMatch(text, /AKfy_test|khoa-thu/); return { status: res.status, data: JSON.parse(text) }; };
  const file = path.join(dir, 'ket-noi.txt');
  writeFileSync(file, '\r\n');
  const start = async () => { server.defaultLink(file); await server.sharedLink(); await server.sync.cycle(); };
  await start();
  assert.deepEqual([(await call('GET', '/api/sync')).data.connected, (await call('GET', '/api/sync')).data.ready, (await call('POST', '/api/sync/default', {})).status], [false, false, 409]);
  link = LINK;
  await start();
  assert.deepEqual([(await call('GET', '/api/sync')).data.connected, server.sync.status().folder], [true, LINK]);
  assert.equal((await call('POST', '/api/sync/default', {})).status, 409);
  await call('DELETE', '/api/sync');
  await start();
  const off = (await call('GET', '/api/sync')).data;
  assert.deepEqual([off.connected, off.ready], [false, true]);
  assert.equal((await call('POST', '/api/sync/default', {})).data.connected, true);
  // ket-noi.txt có link thì đứng trước link có sẵn.
  await call('DELETE', '/api/sync');
  const other = LINK.replace('AKfy_test', 'AKfy_khac');
  writeFileSync(file, other);
  await start();
  assert.equal(server.sync.status().folder, other);
});
