// Tạo bộ cài cho máy khác: bản app đang chạy (kèm .git để nút Cập nhật dùng được), thư viện, và link kết nối danh sách chung.
// Không chép data/, nên không có dự án, phiếu, tài khoản hay khóa AI.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function makeSetup({ root, link, zip = true }) {
  if (!link) throw new Error('Máy này chưa nối danh sách chung bằng link. Hãy nối trong Cài đặt > Danh sách chung trước.');
  const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'pipe', windowsHide: true }).toString().trim();
  const out = path.join(root, 'bo-cai');
  const app = path.join(out, 'app-mua-hang');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  run('git', ['clone', '--quiet', '--no-hardlinks', root, app], root);
  run('git', ['remote', 'set-url', 'origin', run('git', ['remote', 'get-url', 'origin'], root)], app);
  cpSync(path.join(root, 'node_modules'), path.join(app, 'node_modules'), { recursive: true });
  writeFileSync(path.join(app, 'ket-noi.txt'), `${link}\n`);
  if (!zip) return app;
  const file = path.join(out, 'app-mua-hang.zip');
  // tar của Windows 10 trở lên ghi được zip và giữ cả thư mục ẩn .git.
  run(process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'bsdtar', ['-a', '-cf', file, 'app-mua-hang'], out);
  rmSync(app, { recursive: true, force: true });
  return file;
}
