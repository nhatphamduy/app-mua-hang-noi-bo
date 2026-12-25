import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/db.js';
import { askUpdate } from '../lib/running.js';
import { createUpdater } from '../lib/update.js';
import { createApp } from '../server.js';

test('nhận ra bản mới, cập nhật được, file sửa tay thì không đè', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'up-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: path.join(root, dir), stdio: 'pipe' });
  const commit = (text) => { writeFileSync(path.join(root, 'src', 'a.txt'), text); git('src', 'add', '-A'); git('src', 'commit', '-qm', text); };
  execFileSync('git', ['init', '-q', '-b', 'main', path.join(root, 'src')]);
  commit('mot');
  execFileSync('git', ['clone', '-q', path.join(root, 'src'), path.join(root, 'app')]);
  const up = createUpdater({ root: path.join(root, 'app') });
  assert.equal((await up.check()).available, false);
  commit('hai');
  assert.deepEqual((await up.check()).notes, ['hai']);
  assert.equal(await up.apply(), true);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'hai');
  // Bấm hai lần cùng lúc thì chỉ chạy một lượt, không vướng nhau.
  commit('hai ruoi');
  assert.deepEqual(await Promise.all([up.apply(), up.apply()]), [true, true]);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'hai ruoi');
  commit('ba');
  writeFileSync(path.join(root, 'app', 'a.txt'), 'sua tay');
  await assert.rejects(up.apply(), /đã bị sửa/);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'sua tay');
  assert.equal(createUpdater({ root }).status().supported, false);
});

const g = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'pipe' }).toString().trim();

test('máy đứng ở nhánh thử thì theo nhánh đó, gộp vào main rồi thì theo main', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'nhanh-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [src, app] = [path.join(root, 'src'), path.join(root, 'app')];
  const commit = (text, file = 'a.txt') => { writeFileSync(path.join(src, file), text); g(src, 'add', '-A'); g(src, 'commit', '-qm', text); };
  execFileSync('git', ['init', '-q', '-b', 'main', src]);
  commit('mot');
  g(src, 'switch', '-qc', 'thu'); commit('thu 1', 'b.txt');
  execFileSync('git', ['clone', '-q', '--branch', 'thu', src, app]);
  const up = createUpdater({ root: app, dataDir: root });
  g(src, 'switch', '-q', 'main'); commit('main 2');
  assert.equal(await up.wanted(), false, 'main có bản mới nhưng nhánh thử chưa có');
  g(src, 'switch', '-q', 'thu'); commit('thu 2', 'b.txt');
  assert.equal(await up.wanted(), true);
  assert.equal(await up.apply(), true);
  assert.equal(g(app, 'rev-parse', 'HEAD'), g(src, 'rev-parse', 'thu'));
  g(src, 'switch', '-q', 'main'); g(src, 'merge', '-q', '--no-edit', 'thu'); g(src, 'branch', '-qD', 'thu'); commit('main 3');
  assert.equal(await up.apply(), true);
  assert.equal(g(app, 'rev-parse', 'HEAD'), g(src, 'rev-parse', 'main'));
  // Bản cài xong không chạy được thì quay về, không tự cài lại đúng bản đó, bản sau nữa thì cài.
  assert.equal(up.recent(), null);
  assert.equal(await up.back(), true);
  assert.equal(up.recent().state, 'failed');
  assert.equal(await up.wanted(), false);
  up.seen();
  assert.equal(up.recent(), null);
  assert.equal(await up.wanted(), false);
  commit('main 4');
  assert.equal(await up.wanted(), true);
  await up.apply();
  up.settled();
  assert.equal(await up.back(), false, 'đã chạy tốt thì không quay về');
  assert.ok(up.recent().notes.includes('main 4'));
  writeFileSync(path.join(app, 'a.txt'), 'sua tay'); commit('main 5');
  assert.equal(await up.wanted(), false, 'có file sửa tay thì không tự cài');
});

test('mở app là tự lên bản mới, có sao lưu; bản hỏng thì mở lại bản cũ; tắt được', { skip: (process.platform === 'win32' || !existsSync(path.join(import.meta.dirname, '..', '.git'))) && 'cần git, không chạy trên Windows' }, async (t) => {
  const repo = path.dirname(import.meta.dirname);
  const root = mkdtempSync(path.join(tmpdir(), 'tu-cap-nhat-'));
  const [src, app, data] = ['src', 'app', 'app/data'].map((x) => path.join(root, x));
  mkdirSync(src);
  for (const f of ['package.json', 'launch.js', 'server.js', 'lib', 'public', 'seed', 'cai-dat.sh', '.gitignore']) cpSync(path.join(repo, f), path.join(src, f), { recursive: true });
  g(src, 'init', '-q', '-b', 'main');
  const commit = (text, change = () => {}) => { change(); writeFileSync(path.join(src, 'ban.txt'), text); g(src, 'add', '-A'); g(src, 'commit', '-qm', text); };
  commit('bản 1');
  execFileSync('git', ['clone', '-q', src, app]);
  symlinkSync(path.join(repo, 'node_modules'), path.join(app, 'node_modules'));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => r(p)); }); });
  const env = { ...process.env, PORT: String(port), KHONG_MO_TRANG: '1' };
  for (const k of ['DATA_DIR', 'BACKUP_DIR', 'AUTO_UPDATE']) delete env[k];
  const launch = (more = {}) => new Promise((r) => { let out = ''; const p = spawn(process.execPath, ['launch.js', 'hien'], { cwd: app, env: { ...env, ...more } }); for (const s of [p.stdout, p.stderr]) s.on('data', (x) => { out += x; }); p.on('close', (code) => r({ code, out })); });
  const call = async (method, url, body) => (await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const stop = async () => { await call('POST', '/api/stop', {}).catch(() => {}); for (let i = 0; i < 60 && await fetch(`http://127.0.0.1:${port}/api/app`).then(() => true, () => false); i += 1) await new Promise((r) => { setTimeout(r, 100); }); await new Promise((r) => { setTimeout(r, 300); }); };
  t.after(async () => { await stop(); rmSync(root, { recursive: true, force: true }); });
  const now = () => readFileSync(path.join(app, 'ban.txt'), 'utf8');
  const copies = () => readdirSync(path.join(data, 'backups')).filter((f) => f.includes('truoc-nang-cap')).length;

  assert.equal((await launch()).code, 0);
  await call('POST', '/api/projects', { name: 'Dự án giữ lại' });
  await stop();
  commit('bản 2');
  assert.equal((await launch({ AUTO_UPDATE: '0' })).code, 0);
  assert.equal(now(), 'bản 1', 'đã tắt thì không tự cập nhật');
  // App đang chạy, vừa có trang gọi tới: bấm mở app không làm nó khởi động lại.
  await call('GET', '/api/updates');
  await launch();
  assert.equal(now(), 'bản 1');
  await stop();
  const had = copies();
  const [first, second] = await Promise.all([launch(), launch()]);
  assert.deepEqual([first.code, second.code], [0, 0], first.out + second.out);
  assert.equal(now(), 'bản 2');
  assert.equal(copies(), had + 1);
  const said = await call('GET', '/api/updates');
  assert.deepEqual([said.recent.state, said.recent.notes], ['ok', ['bản 2']]);
  await call('POST', '/api/updates/seen', { app: true });
  assert.equal((await call('GET', '/api/updates')).recent, null);
  assert.ok((await call('GET', '/api/projects')).some((p) => p.name === 'Dự án giữ lại'));
  await stop();

  commit('bản 3 hỏng', () => { const f = path.join(src, 'server.js'); writeFileSync(f, `throw new Error('hỏng');\n${readFileSync(f, 'utf8')}`); });
  const bad = await launch();
  assert.equal(bad.code, 0, bad.out);
  assert.equal(now(), 'bản 2');
  assert.equal((await call('GET', '/api/updates')).recent.state, 'failed');
  assert.ok((await call('GET', '/api/projects')).some((p) => p.name === 'Dự án giữ lại'));
  await stop();
  // Mất mạng: vẫn mở được.
  renameSync(src, `${src}-mat`);
  assert.equal((await launch()).code, 0);
  assert.equal(now(), 'bản 2');
});

test('app đang chạy ẩn, không có trang nào mở: nhờ là tự cập nhật; đang có người dùng thì thôi', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'an-'));
  let restarted = 0;
  const updater = { status: () => ({}), check: async () => ({}), wanted: async () => true, apply: async () => true, recent: () => null };
  const open = async (quietMs, name) => { const s = createApp({ dataDir: path.join(dir, name), updater, quietMs, onRestart: () => { restarted += 1; } }); await new Promise((r) => { s.listen(0, '127.0.0.1', r); }); t.after(() => new Promise((r) => { s.close(r); s.closeAllConnections(); })); return `http://127.0.0.1:${s.address().port}`; };
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(await askUpdate(await open(60_000, 'a')), false);
  assert.equal(restarted, 0);
  const quiet = await open(5, 'b');
  await new Promise((r) => { setTimeout(r, 30); });
  assert.equal(await askUpdate(quiet), true);
  assert.equal(restarted, 1);
  assert.equal(await askUpdate('http://127.0.0.1:9'), false);
});

test('app cũ vừa tắt còn đang giữ file dữ liệu thì bản mới chờ, không hỏng', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'khoa-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seedDir = path.join(import.meta.dirname, '..', 'seed');
  openStore({ dataDir: dir, seedDir }).close();
  const code = "import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.env.DB); d.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE zz (a)'); console.log('giu'); setTimeout(() => { d.exec('ROLLBACK'); d.close(); }, 700);";
  const p = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, DB: path.join(dir, 'app.db') } });
  await new Promise((r) => { p.stdout.once('data', r); });
  openStore({ dataDir: dir, seedDir }).close();
});
