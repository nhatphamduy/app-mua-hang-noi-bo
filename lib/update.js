// Báo và cài bản app mới. App cài bằng "git clone" mới dùng được; dữ liệu trong data/ không nằm trong git nên giữ nguyên.
// Mỗi lần mở app (launch.js) app tự lấy bản mới; đang mở trang thì chỉ báo và chờ bấm nút.
// Bản mới không khởi động được thì launch.js quay về bản cũ. Việc đang làm dở được ghi ở data/cap-nhat.json:
// { before, after, notes, at, state }, state: 'trying' là vừa cài, chưa biết chạy được không; 'ok'; 'failed' là đã quay về bản cũ.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const exec = (cmd, args, cwd, timeout, shell = false) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd, timeout, shell, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim().slice(-400))) : resolve(out.trim())));
});

/** Tự cập nhật đang bật không. Tắt bằng dòng AUTO_UPDATE=0 trong data/cau-hinh.txt. */
export const autoOn = (env = process.env) => !/^(0|off|no|khong|không|tat|tắt)$/i.test(env.AUTO_UPDATE || '');

/** fetchMs: chờ GitHub tối đa bấy lâu. */
export function createUpdater({ root, dataDir = path.join(root, 'data'), fetchMs = 60_000 }) {
  const git = (...args) => exec('git', args, root, 60_000);
  const supported = existsSync(path.join(root, '.git'));
  const file = path.join(dataDir, 'cap-nhat.json');
  let last = { supported, available: false, notes: [], error: '' };
  let target = '';

  const trial = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
  function note(x) {
    try { writeFileSync(`${file}.tmp`, JSON.stringify(x)); renameSync(`${file}.tmp`, file); } catch (e) { console.error('Không ghi được trạng thái cập nhật:', e.message); }
  }
  const fetch = async (branch) => { await exec('git', ['fetch', '--quiet', 'origin', branch], root, fetchMs); return git('rev-parse', 'FETCH_HEAD'); };
  const has = (commit) => git('merge-base', '--is-ancestor', 'HEAD', commit).then(() => true, () => false);

  /** Bản nên lên: nhánh đang đứng nếu nhánh đó chưa được gộp vào main, không thì main. */
  async function newest() {
    const main = await fetch('main');
    const branch = await git('symbolic-ref', '--quiet', '--short', 'HEAD').catch(() => '');
    if (!branch || branch === 'main' || await has(main)) return main;
    return fetch(branch).catch(() => main);
  }

  /** Hỏi GitHub xem có bản mới hơn không. Mất mạng hay thiếu git thì giữ kết quả cũ, app vẫn chạy. */
  async function check() {
    if (!supported) return last;
    try {
      target = await newest();
      const notes = (await git('log', '--no-merges', '--format=%s', `HEAD..${target}`)).split('\n').filter(Boolean);
      const count = Number(await git('rev-list', '--count', `HEAD..${target}`));
      last = { supported, available: count > 0, notes: notes.slice(0, 20), error: '' };
    } catch (e) {
      last = { ...last, error: e.message };
    }
    return last;
  }

  const install = () => exec('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], root, 300_000, process.platform === 'win32');
  const needsInstall = (from, to) => git('diff', '--name-only', from, to, '--', 'package.json');

  /** Tải bản mới về. Chỉ tiến thẳng lên bản mới: file sửa tay trên máy mà vướng thì dừng, không đè. */
  async function run() {
    const now = await check();
    if (now.error) throw Object.assign(new Error('Không tải được bản mới. Hãy kiểm tra mạng rồi thử lại.'), { status: 502 });
    if (!now.available) return false;
    const before = await git('rev-parse', 'HEAD');
    const after = target;
    try {
      await git('merge', '--ff-only', '--quiet', after);
    } catch (e) {
      console.error('Cập nhật:', e.message);
      throw Object.assign(new Error('Không cập nhật được vì có file app đã bị sửa trên máy này. Bản đang chạy giữ nguyên.'), { status: 409 });
    }
    if (await needsInstall(before, after)) {
      try { await install(); } catch (e) {
        await git('reset', '--keep', before);
        console.error('Cập nhật:', e.message);
        throw Object.assign(new Error('Không cài được thư viện cho bản mới. Bản đang chạy giữ nguyên.'), { status: 502 });
      }
    }
    note({ before, after, notes: now.notes, at: new Date().toISOString(), state: 'trying' });
    last = { supported, available: false, notes: [], error: '' };
    return true;
  }

  /** Bấm hai lần, hay hai cửa sổ cùng bấm, thì chỉ cập nhật một lượt và cùng nhận một kết quả. */
  let working = null;
  const apply = () => { working ||= run().finally(() => { working = null; }); return working; };

  /** Có bản mới nên tự cài không: máy không có file app sửa tay, và không phải bản từng hỏng trên máy này. */
  async function wanted() {
    if (!supported || !(await check()).available) return false;
    const old = trial();
    if (old?.state === 'failed' && old.after === target) return false;
    return !await git('status', '--porcelain', '--untracked-files=no').catch(() => 'không rõ');
  }

  /** Vừa cài bản mới mà chưa biết có chạy được không. */
  const pending = () => trial()?.state === 'trying';
  /** App đã chạy được với bản vừa cài. */
  const settled = () => { const x = trial(); if (x?.state === 'trying') note({ ...x, state: 'ok' }); };
  /** Bản vừa cài không khởi động được: quay về bản trước. Trả về false khi không có gì để quay về. */
  async function back() {
    const x = trial();
    if (!supported || x?.state !== 'trying' || await git('rev-parse', 'HEAD') !== x.after) return false;
    await git('reset', '--keep', x.before);
    if (await needsInstall(x.after, x.before)) await install();
    note({ ...x, state: 'failed' });
    return true;
  }
  /** Lần cập nhật gần nhất mà người dùng chưa xem: { state, notes, at }, null là không có gì mới. */
  const recent = () => { const x = trial(); return x && !x.seen && x.state !== 'trying' ? { state: x.state, notes: x.notes, at: x.at } : null; };
  const seen = () => { const x = trial(); if (x?.state === 'ok') rmSync(file, { force: true }); else if (x?.state === 'failed') note({ ...x, seen: true }); };

  return { check, apply, wanted, pending, settled, back, recent, seen, status: () => last };
}
