// Gỡ app khỏi máy, dùng chung cho Windows, Mac và Linux. go-app.bat và go-app.sh gọi file này.
// Chạy với chữ "tat" (file cài gọi khi máy đã có app) thì chỉ tắt app đang chạy, để lần mở sau dùng bản mới và link vừa ghi.
// Chạy với chữ "nhan-lai" (file cài gọi) thì đưa dữ liệu đã giữ lần gỡ trước vào app vừa cài.
// Dữ liệu (dự án, phiếu, ảnh, bản sao lưu) được chuyển ra ngoài trước khi xóa, trừ khi người dùng gõ XOA.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { applyConfig } from './config.js';
import { siteOf, whoIs } from './running.js';

// Mọi thứ của app ở tầng ngoài cùng: file lấy từ GitHub, rồi thứ app tự tạo. Thêm file mới ở tầng này thì thêm vào đây.
export const SHIPPED = ['.gitattributes', '.gitignore', 'README.md', 'cai-dat.sh', 'go-app.bat', 'go-app.sh', 'launch.js', 'lib', 'link-chung.txt', 'mo-app.bat', 'mo-app.sh', 'package-lock.json', 'package.json', 'public', 'seed', 'server.js', 'start.bat', 'test'];
const MADE = ['.git', 'node_modules', 'data', 'ket-noi.txt', 'loi-tat.txt', 'bo-cai', '.DS_Store', 'desktop.ini', 'Thumbs.db'];
const KEPT = 'App mua hang - du lieu ';
const NODE_MARK = 'cua-app-mua-hang.txt';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const isAppFolder = (root) => {
  try { return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).name === 'app-de-nghi-mua-hang' && existsSync(path.join(root, 'launch.js')); } catch { return false; }
};

/** File người dùng tự để trong thư mục app. */
export const strangers = (root) => readdirSync(root).filter((f) => !SHIPPED.includes(f) && !MADE.includes(f));
const isIn = (child, parent) => { const x = path.relative(path.resolve(parent), path.resolve(child)); return x !== '..' && !x.startsWith(`..${path.sep}`) && !path.isAbsolute(x); };

/** Lý do không được gỡ thư mục này, null là gỡ được. Chỉ đọc, không đổi gì trên đĩa. */
export function whyNot({ root, home, dataDir, backupDir }) {
  // Đường dẫn trống hay tương đối thì Node hiểu là thư mục đang đứng, nên chỉ nhận đường dẫn đầy đủ.
  if (!root || !path.isAbsolute(root) || path.resolve(root) === path.parse(path.resolve(root)).root) return [`"${root ?? ''}" không phải thư mục của app.`];
  if (isIn(home, root)) return [`${root} chứa thư mục người dùng nên không xóa.`];
  if (!isAppFolder(root)) return [`${root} không phải thư mục của app.`];
  const extra = strangers(root);
  if (extra.length) return ['Trong thư mục app có thứ không phải của app:', ...extra.slice(0, 10).map((f) => `  ${path.join(root, f)}`), 'Hãy chuyển ra chỗ khác rồi chạy lại file gỡ.'];
  // Dữ liệu hay bản sao lưu được đặt ở chỗ khác trong thư mục app thì không xóa kèm.
  for (const f of [dataDir, backupDir && path.resolve(root, backupDir)]) {
    if (f && existsSync(f) && isIn(f, root) && !isIn(f, path.join(root, 'data'))) return [`Dữ liệu đang để trong ${f}, nằm trong thư mục app. Hãy chuyển ra chỗ khác rồi chạy lại file gỡ.`];
  }
  return null;
}

/** Tắt app đang chạy ở cổng của máy này. Trả về câu báo khi không tắt được. */
export async function stopApp(site, file = 'file gỡ') {
  if (await whoIs(site) !== 'app') return '';
  const at = site.replace('//localhost', '//127.0.0.1');
  const res = await fetch(`${at}/api/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
  if (res && !res.ok) return 'App đang chạy và cần tài khoản quản trị để tắt. Hãy mở app, vào Cài đặt, bấm Tắt app, rồi chạy lại ' + file + '. Không đăng nhập được thì khởi động lại máy rồi chạy lại ' + file + '.';
  // Cổng đóng trước, dữ liệu đóng ngay sau đó: chờ thêm một nhịp.
  for (let i = 0; i < 50; i += 1) { if (await whoIs(site) !== 'app') { await wait(1000); return ''; } await wait(200); }
  return `App vẫn đang chạy. Hãy tắt app rồi chạy lại ${file}.`;
}

/** Lối tắt do file cài tạo. Chỉ nhận đúng tên đã đặt và nằm trong thư mục của người dùng. */
function shortcuts(root, home, platform) {
  if (platform === 'win32') {
    const script = "$f=Join-Path ([Environment]::GetFolderPath('Desktop')) 'App mua hang.lnk'; if (Test-Path -LiteralPath $f) { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($f); if ($s.TargetPath -eq (Join-Path $env:APP_ROOT 'mo-app.bat')) { [Console]::OutputEncoding=[Text.Encoding]::UTF8; $f } }";
    try { return execFileSync('powershell', ['-NoProfile', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, APP_ROOT: root } }).toString().split(/\r?\n/).filter(Boolean); } catch { return []; }
  }
  let list = [];
  try { list = readFileSync(path.join(root, 'loi-tat.txt'), 'utf8').split('\n').filter(Boolean); } catch { return []; }
  return list.filter((f) => ['App mua hang.app', 'app-mua-hang.desktop'].includes(path.basename(f)) && path.resolve(f).startsWith(home + path.sep) && existsSync(f));
}

function move(from, to) {
  try { renameSync(from, to); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    // Khác ổ đĩa: chép xong hết mới xóa bản gốc.
    cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    rmSync(from, { recursive: true, force: true });
  }
}

const pad = (n) => String(n).padStart(2, '0');

/** ask(câu hỏi) trả về câu trả lời, null khi không còn ai trả lời. Trả về true khi đã gỡ. */
export async function uninstall({ root, home = homedir(), platform = process.platform, ask, log = console.log, env = process.env, now = new Date() }) {
  const stop = (...lines) => { log(['', ...lines, 'Chưa gỡ gì.'].join('\n')); return false; };
  const dataDir = applyConfig(root, env);
  const problems = whyNot({ root, home, dataDir, backupDir: env.BACKUP_DIR });
  if (problems) return stop(...problems);
  const local = path.join(root, 'data');
  const inside = existsSync(local);
  log(`\nGỡ App mua hàng khỏi máy này: ${root}`);
  log('Danh sách thiết bị dùng chung và các máy khác không bị ảnh hưởng.');
  if (!isIn(dataDir, root)) log(`Dữ liệu ở ${dataDir} giữ nguyên.`);
  if (env.BACKUP_DIR && !isIn(path.resolve(root, env.BACKUP_DIR), local)) log(`Bản sao lưu ở ${env.BACKUP_DIR} giữ nguyên.`);
  let keep = true;
  if (inside) {
    log('\nDự án, phiếu, đơn hàng, ảnh trên máy này:\n  1. Giữ lại, chuyển ra một thư mục riêng\n  2. Xóa hẳn, gồm cả bản sao lưu trong thư mục app');
    const pick = await ask('Gõ 1 hoặc 2 rồi Enter (chỉ bấm Enter là giữ lại):');
    if (pick === null) return stop();
    if (!['', '1', '2'].includes(pick.trim())) return stop('Câu trả lời không phải 1 hoặc 2.');
    if (pick.trim() === '2') {
      if ((await ask('Xóa hẳn thì không lấy lại được. Gõ XOA rồi Enter để chắc chắn:'))?.trim() !== 'XOA') return stop();
      keep = false;
    }
  }
  if ((await ask(`${keep ? 'Gỡ app, giữ dữ liệu' : 'Gỡ app và xóa dữ liệu'}. Gõ GO rồi Enter để gỡ:`))?.trim().toUpperCase() !== 'GO') return stop();

  const problem = await stopApp(siteOf(env));
  if (problem) return stop(problem);
  let kept = '';
  if (inside && keep) {
    const name = `${KEPT}${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    kept = path.join(home, name);
    if (existsSync(kept)) return stop(`Đã có thư mục ${kept}.`);
    // Windows còn giữ file một lúc sau khi app tắt, nên thử lại vài lần.
    for (let i = 0; ; i += 1) {
      try { move(local, kept); break; } catch (e) {
        if (i === 10) return stop(`Không chuyển được dữ liệu ra ngoài: ${e.message}`);
        await wait(500);
      }
    }
  }
  // Từ đây dữ liệu đã an toàn. Xóa không hết thì nói rõ còn lại ở đâu.
  const left = [];
  const drop = async (f) => { try { await rm(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { left.push(`${f} (${e.code || e.message})`); } };
  for (const f of shortcuts(root, home, platform)) await drop(f);
  const node = `${root}-node`;
  if (existsSync(path.join(node, NODE_MARK)) && lstatSync(node).isDirectory()) await drop(node);
  await drop(root);
  log(left.length ? `\nGần xong, còn chỗ chưa xóa được, bạn xóa tay giúp:\n${left.map((f) => `  ${f}`).join('\n')}` : '\nĐã gỡ app.');
  if (kept) log(`Dữ liệu nằm ở: ${kept}\nCài lại app bằng file cài thì app hỏi để dùng tiếp dữ liệu này.`);
  log('Git và Node.js cài chung cho máy thì giữ nguyên, vì phần mềm khác có thể đang dùng.');
  return !left.length;
}

/** Máy vừa cài lại, chưa có dữ liệu: hỏi để dùng tiếp bản đã giữ mới nhất. Chép chứ không chuyển, nên bản đã giữ vẫn còn. */
export async function takeBack({ root, home = homedir(), ask, log = console.log }) {
  const data = path.join(root, 'data');
  const kept = readdirSync(home).filter((f) => f.startsWith(KEPT) && existsSync(path.join(home, f, 'app.db'))).sort().at(-1);
  if (!kept || existsSync(path.join(data, 'app.db'))) return false;
  const from = path.join(home, kept);
  log(`\nMáy này có dữ liệu giữ lại từ lần gỡ trước: ${from}`);
  const answer = await ask('Dùng tiếp dữ liệu này? Bấm Enter để đồng ý, gõ k để bắt đầu mới:');
  if (answer === null || /^k/i.test(answer.trim())) { log('Chưa dùng dữ liệu cũ. Dữ liệu đó vẫn còn nguyên.'); return false; }
  // Chép vào thư mục tạm rồi mới đổi tên, để đứt giữa chừng thì không thành dữ liệu thiếu.
  const tmp = path.join(root, '_data');
  rmSync(tmp, { recursive: true, force: true });
  cpSync(from, tmp, { recursive: true });
  const old = path.join(root, '_data-cu');
  if (existsSync(data)) renameSync(data, old);
  renameSync(tmp, data);
  if (existsSync(old)) renameSync(old, path.join(data, `truoc-khi-nhan-lai-${Date.now()}`));
  log('Đã đưa dữ liệu cũ vào app. Khi thấy đủ phiếu rồi thì bạn xóa thư mục giữ lại kia cũng được.');
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rl = createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (question) => { process.stdout.write(`\n${question} `); const { value, done } = await lines.next(); return done ? null : value; };
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const jobs = {
    'nhan-lai': () => takeBack({ root, ask }).then(() => true),
    tat: async () => { applyConfig(root); const problem = await stopApp(siteOf(), 'file cài'); if (problem) console.error(problem); return !problem; },
  };
  const done = await (jobs[process.argv[2]] || (() => uninstall({ root, ask })))().catch((e) => { console.error(e.message); return false; });
  rl.close();
  process.exitCode = done ? 0 : 1;
}
