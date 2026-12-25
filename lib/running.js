import { spawn } from 'node:child_process';
import net from 'node:net';

/** Chữ nhận ra app này khi hỏi một cổng xem ai đang chạy ở đó. */
export const APP_ID = 'app-de-nghi-mua-hang';
export const siteOf = (env = process.env) => {
  const host = env.HOST && !['0.0.0.0', '::'].includes(env.HOST) ? env.HOST : 'localhost';
  return `http://${host.includes(':') ? `[${host}]` : host}:${Number(env.PORT) || 3210}`;
};

/** 'app': app này đang chạy ở đó; 'other': phần mềm khác đang dùng cổng; '': cổng đang trống. */
export async function whoIs(site) {
  const { hostname, port } = new URL(site);
  // Hỏi thẳng địa chỉ IP: Windows thử lại nhiều lần trước khi báo cổng đóng, hỏi "localhost" thì phải chờ gấp đôi.
  const host = hostname === 'localhost' ? '127.0.0.1' : hostname.replace(/^\[|\]$/g, '');
  const open = await new Promise((resolve) => {
    const socket = net.connect({ host, port: Number(port) || 80, timeout: 5000 });
    const end = (x) => { socket.destroy(); resolve(x); };
    socket.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false));
  });
  if (!open) return '';
  try {
    const res = await fetch(`http://${net.isIPv6(host) ? `[${host}]` : host}:${port || 80}/api/app`, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    return res.ok && (await res.json()).app === APP_ID ? 'app' : 'other';
  } catch { return 'other'; }
}

/** Nhờ app đang chạy tự cập nhật. Trả về true nếu app đang khởi động lại bằng bản mới; bản cũ chưa biết việc này thì trả về false. */
export async function askUpdate(site) {
  try {
    const res = await fetch(`${site.replace('//localhost', '//127.0.0.1')}/api/updates/auto`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(30_000) });
    return res.ok && (await res.json()).updated === true;
  } catch { return false; }
}

export const busyText = (site) => `Cổng ${new URL(site).port || 80} đang được phần mềm khác dùng, hoặc bản cũ của app còn mở. Hãy đóng cửa sổ đen của bản cũ rồi mở lại. Nếu vẫn báo thì đổi PORT trong data/cau-hinh.txt.`;

/** Lệnh mở trang trong trình duyệt mặc định của từng hệ điều hành. null là máy không có màn hình, chỉ in địa chỉ. */
export function browserCommand(site, platform = process.platform, env = process.env) {
  if (env.KHONG_MO_TRANG) return null;
  if (platform === 'win32') return ['cmd.exe', ['/c', 'start', '', site]];
  if (platform === 'darwin') return ['open', [site]];
  return env.DISPLAY || env.WAYLAND_DISPLAY ? ['xdg-open', [site]] : null;
}
export function openBrowser(site) {
  console.log(`Mở ${site}`);
  const command = browserCommand(site);
  if (command) spawn(...command, { windowsHide: true, detached: true, stdio: 'ignore' }).on('error', (e) => console.error('Không mở được trình duyệt:', e.message)).unref();
}
