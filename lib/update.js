// Báo và cài bản app mới. App cài bằng "git clone" mới dùng được; dữ liệu trong data/ không nằm trong git nên giữ nguyên.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const exec = (cmd, args, cwd, timeout, shell = false) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd, timeout, shell, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim().slice(-400))) : resolve(out.trim())));
});

export function createUpdater({ root }) {
  const git = (...args) => exec('git', args, root, 60_000);
  const supported = existsSync(path.join(root, '.git'));
  let last = { supported, available: false, notes: [], error: '' };

  /** Hỏi GitHub xem có bản mới hơn không. Mất mạng hay thiếu git thì giữ kết quả cũ, app vẫn chạy. */
  async function check() {
    if (!supported) return last;
    try {
      await git('fetch', '--quiet', 'origin', 'main');
      const notes = (await git('log', '--format=%s', 'HEAD..FETCH_HEAD')).split('\n').filter(Boolean);
      last = { supported, available: notes.length > 0, notes: notes.slice(0, 20), error: '' };
    } catch (e) {
      last = { ...last, error: e.message };
    }
    return last;
  }

  /** Tải bản mới về. Chỉ tiến thẳng lên bản mới: file sửa tay trên máy mà vướng thì dừng, không đè. */
  async function run() {
    const now = await check();
    if (now.error) throw Object.assign(new Error('Không tải được bản mới. Hãy kiểm tra mạng rồi thử lại.'), { status: 502 });
    if (!now.available) return false;
    const before = await git('rev-parse', 'HEAD');
    try {
      await git('merge', '--ff-only', '--quiet', 'FETCH_HEAD');
    } catch (e) {
      console.error('Cập nhật:', e.message);
      throw Object.assign(new Error('Không cập nhật được vì có file app đã bị sửa trên máy này. Bản đang chạy giữ nguyên.'), { status: 409 });
    }
    if (await git('diff', '--name-only', before, 'HEAD', '--', 'package.json')) {
      try {
        await exec('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], root, 300_000, process.platform === 'win32');
      } catch (e) {
        await git('reset', '--keep', before);
        console.error('Cập nhật:', e.message);
        throw Object.assign(new Error('Không cài được thư viện cho bản mới. Bản đang chạy giữ nguyên.'), { status: 502 });
      }
    }
    last = { supported, available: false, notes: [], error: '' };
    return true;
  }

  /** Bấm hai lần, hay hai cửa sổ cùng bấm, thì chỉ cập nhật một lượt và cùng nhận một kết quả. */
  let working = null;
  const apply = () => { working ||= run().finally(() => { working = null; }); return working; };

  return { check, apply, status: () => last };
}
