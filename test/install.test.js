// Cài, mở và gỡ app: file cho Mac và Linux, và phần gỡ dùng chung cho mọi hệ điều hành.
// Phần gỡ chỉ được chạy thật trong thư mục tạm do bài thử tạo. Đường dẫn sai thì chỉ thử whyNot, hàm này không xóa gì.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browserCommand } from '../lib/running.js';
import { makeShellInstaller } from '../lib/setup.js';
import { SHIPPED, takeBack, uninstall, whyNot } from '../lib/uninstall.js';

const ROOT = path.dirname(import.meta.dirname);
const unix = process.platform !== 'win32';
const LINK = "https://script.google.com/macros/s/AKfy_test/exec?key=khoa'thu-khoa-thu-12";
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');

test('danh sách file của app trong phần gỡ khớp với những gì có trên GitHub', { skip: !existsSync(path.join(ROOT, '.git')) && 'không có git' }, () => {
  const own = [...new Set(execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT }).toString().split('\n').filter(Boolean).map((f) => f.split('/')[0]))];
  assert.deepEqual(own.filter((f) => !SHIPPED.includes(f)), []);
});

test('mở trang đúng lệnh của từng hệ điều hành', () => {
  const site = 'http://localhost:3210';
  assert.deepEqual(browserCommand(site, 'win32', {}), ['cmd.exe', ['/c', 'start', '', site]]);
  assert.deepEqual(browserCommand(site, 'darwin', {}), ['open', [site]]);
  assert.deepEqual(browserCommand(site, 'linux', { DISPLAY: ':0' }), ['xdg-open', [site]]);
  assert.equal(browserCommand(site, 'linux', {}), null);
});

test('file .sh và .bat: đúng kiểu xuống dòng, bản trên GitHub không có link; bản tạo riêng có link', () => {
  for (const f of ['cai-dat.sh', 'mo-app.sh', 'go-app.sh']) {
    assert.equal(read(f).includes('\r'), false, f);
    if (unix) { assert.ok(statSync(path.join(ROOT, f)).mode & 0o100, f); execFileSync('sh', ['-n', path.join(ROOT, f)]); }
  }
  const script = read('cai-dat.sh');
  assert.match(script, /^LINK=''$/m);
  assert.doesNotMatch(script, /script\.google\.com|key=/);
  const made = makeShellInstaller(script.replaceAll('\n', '\r\n'), 'https://example.com/app.git', LINK);
  assert.equal(made.includes('\r'), false);
  const lines = made.split('\n').filter((l) => /^(REPO|LINK)=/.test(l)).join('\n');
  if (unix) assert.equal(execFileSync('sh', ['-c', `${lines}\nprintf '%s %s' "$REPO" "$LINK"`]).toString(), `https://example.com/app.git ${LINK}`);
});

/** Một bản cài giả trong thư mục tạm, tên có dấu cách và dấu tiếng Việt. */
function setup(t) {
  const home = mkdtempSync(path.join(tmpdir(), 'gỡ app-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'Phần mềm của tôi');
  mkdirSync(path.join(root, 'data', 'images'), { recursive: true });
  mkdirSync(path.join(root, 'lib'));
  for (const f of ['package.json', 'launch.js']) copyFileSync(path.join(ROOT, f), path.join(root, f));
  writeFileSync(path.join(root, 'data', 'app.db'), 'phiếu');
  writeFileSync(path.join(root, 'data', 'images', 'a.png'), 'ảnh');
  const said = [];
  const run = (answers, env = {}) => { const list = [...answers]; return uninstall({ root, home, platform: 'linux', env: { PORT: '1', ...env }, log: (x) => said.push(x), ask: async () => (list.length ? list.shift() : null) }); };
  const kept = () => readdirSync(home).filter((f) => f.startsWith('App mua hang - du lieu '));
  return { home, root, run, kept, said };
}

test('gỡ app: đường dẫn trống, sai hoặc là thư mục khác thì từ chối', (t) => {
  const { home, root } = setup(t);
  const other = path.join(home, 'khác');
  mkdirSync(other);
  writeFileSync(path.join(other, 'package.json'), '{"name":"phan-mem-khac"}');
  writeFileSync(path.join(other, 'launch.js'), '');
  const no = (x) => whyNot({ root: x, home, dataDir: path.join(String(x), 'data') });
  for (const wrong of [undefined, '', '.', 'lib', path.parse(ROOT).root, path.dirname(home), other, path.join(home, 'không có'), path.join(root, 'lib')]) assert.ok(no(wrong), String(wrong));
  // Thư mục người dùng có đủ file của app vẫn không được xóa.
  for (const f of ['package.json', 'launch.js']) copyFileSync(path.join(ROOT, f), path.join(home, f));
  assert.match(no(home)[0], /thư mục người dùng/);
  assert.equal(no(root), null);
});

test('gỡ app: có file riêng của người dùng hay dữ liệu đặt chỗ lạ trong thư mục app thì từ chối', (t) => {
  const { home, root } = setup(t);
  const ask = (o = {}) => whyNot({ root, home, dataDir: path.join(root, 'data'), ...o });
  mkdirSync(path.join(root, 'lib', 'sao-luu'));
  assert.ok(ask({ backupDir: 'lib/sao-luu' }));
  assert.ok(ask({ dataDir: path.join(root, 'lib', 'sao-luu') }));
  assert.equal(ask({ backupDir: 'data/backups' }), null);
  writeFileSync(path.join(root, 'báo giá.xlsx'), 'của tôi');
  assert.match(ask().join(), /báo giá\.xlsx/);
});

test('gỡ app: mặc định giữ dữ liệu, cài lại thì nhận lại được', async (t) => {
  const { home, root, run, kept } = setup(t);
  assert.equal(await run(['', 'go']), true);
  assert.equal(existsSync(root), false);
  assert.equal(kept().length, 1);
  const saved = path.join(home, kept()[0]);
  assert.equal(readFileSync(path.join(saved, 'images', 'a.png'), 'utf8'), 'ảnh');
  // Cài lại: máy chưa có dữ liệu thì hỏi, đồng ý thì chép vào, bản giữ lại vẫn còn.
  const data = path.join(root, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(data, 'cau-hinh.txt'), 'mới');
  const back = (answer) => takeBack({ root, home, log() {}, ask: async () => answer });
  assert.deepEqual([await back('k'), await back(null), existsSync(path.join(data, 'app.db'))], [false, false, false]);
  assert.equal(await back(''), true);
  assert.equal(readFileSync(path.join(data, 'app.db'), 'utf8'), 'phiếu');
  assert.equal(readFileSync(path.join(data, readdirSync(data).find((f) => f.startsWith('truoc-khi')), 'cau-hinh.txt'), 'utf8'), 'mới');
  assert.equal(readFileSync(path.join(saved, 'app.db'), 'utf8'), 'phiếu');
  writeFileSync(path.join(data, 'app.db'), 'đang dùng');
  assert.equal(await back(''), false, 'đã có dữ liệu thì không đè');
  assert.equal(readFileSync(path.join(data, 'app.db'), 'utf8'), 'đang dùng');
  assert.deepEqual(readdirSync(root), ['data']);
});

test('gỡ app: không chắc chắn thì không xóa gì', async (t) => {
  const { root, run, kept } = setup(t);
  for (const answers of [[], [''], ['', ''], ['', 'khong'], ['2'], ['2', 'xoa', 'go'], ['2', 'XOA', ''], ['3', 'GO']]) {
    assert.equal(await run(answers), false, JSON.stringify(answers));
    assert.ok(existsSync(path.join(root, 'data', 'app.db')) && existsSync(path.join(root, 'launch.js')) && !kept().length, JSON.stringify(answers));
  }
});

test('gỡ app: chọn xóa hẳn; sao lưu, dữ liệu ngoài, lối tắt lạ và Node.js không phải của app giữ nguyên', async (t) => {
  const { home, root, run, kept } = setup(t);
  const at = (...p) => path.join(home, ...p);
  for (const d of ['sao lưu', 'dữ liệu ngoài', 'Phần mềm của tôi-node', 'apps']) mkdirSync(at(d));
  writeFileSync(at('apps', 'app-mua-hang.desktop'), '');
  writeFileSync(at('apps', 'khac.desktop'), '');
  writeFileSync(path.join(root, 'loi-tat.txt'), `${at('apps', 'app-mua-hang.desktop')}\n${at('apps', 'khac.desktop')}\n`);
  assert.equal(await run(['2', 'XOA', 'GO'], { BACKUP_DIR: at('sao lưu'), DATA_DIR: at('dữ liệu ngoài') }), true);
  assert.deepEqual([kept().length, existsSync(root)], [0, false]);
  assert.deepEqual(readdirSync(home).sort(), ['Phần mềm của tôi-node', 'apps', 'dữ liệu ngoài', 'sao lưu'].sort());
  assert.deepEqual(readdirSync(at('apps')), ['khac.desktop']);
});

test('gỡ app: Node.js riêng của app được xóa, data là lối tắt thì đích của nó còn nguyên', { skip: !unix && 'tạo lối tắt cần quyền trên Windows' }, async (t) => {
  const { home, root, run } = setup(t);
  mkdirSync(`${root}-node`);
  writeFileSync(path.join(`${root}-node`, 'cua-app-mua-hang.txt'), '');
  renameSync(path.join(root, 'data'), path.join(home, 'ổ khác'));
  symlinkSync(path.join(home, 'ổ khác'), path.join(root, 'data'));
  assert.equal(await run(['2', 'XOA', 'GO']), true);
  assert.deepEqual(readdirSync(home), ['ổ khác']);
  assert.ok(existsSync(path.join(home, 'ổ khác', 'app.db')));
});

test('gỡ app: app đang chạy mà không tắt được thì dừng', async (t) => {
  const { root, run, said } = setup(t);
  const server = http.createServer((req, res) => { res.statusCode = req.url === '/api/app' ? 200 : 401; res.end(JSON.stringify({ app: 'app-de-nghi-mua-hang' })); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  assert.equal(await run(['', 'GO'], { PORT: String(server.address().port) }), false);
  assert.match(said.at(-1), /cần tài khoản quản trị/);
  assert.ok(existsSync(path.join(root, 'data', 'app.db')));
});

test('file cài từ chối chạy bằng sudo', { skip: !unix && 'chỉ cho Mac và Linux' }, (t) => {
  const { home } = setup(t);
  const { status, stderr } = spawnSync('sh', [path.join(ROOT, 'cai-dat.sh')], { env: { PATH: process.env.PATH, HOME: home, KHONG_MO: '1', SUDO_USER: 'a', APP_DIR: path.join(home, 'app') }, input: '', encoding: 'utf8' });
  assert.deepEqual([status, /sudo/.test(stderr), existsSync(path.join(home, 'app'))], [1, true, false]);
});
