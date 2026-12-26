import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** File cài đặt của máy đang chạy app, nằm trong thư mục dữ liệu nên cập nhật app không mất. */
export const CONFIG_FILE = 'cau-hinh.txt';
const KEYS = ['BACKUP_DIR', 'PORT', 'HOST', 'ALLOWED_HOSTS', 'AUTO_UPDATE', 'LINK_CHUNG'];
const TEMPLATE = `# Cài đặt của máy chạy app. Bỏ dấu # ở đầu dòng rồi sửa, lưu file, tắt và mở lại app.

# Nơi lưu bản sao lưu, nên để ở ổ khác:
# BACKUP_DIR=D:\\Sao luu mua hang

# Cho máy khác trong mạng mở app (nên bật đăng nhập trước):
# HOST=0.0.0.0
# ALLOWED_HOSTS=muahang.congty.vn

# Đổi cổng khi cổng 3210 bị phần mềm khác dùng:
# PORT=3210

# App tự lấy bản mới mỗi lần mở. Muốn tự bấm nút Cập nhật thì tắt:
# AUTO_UPDATE=0

# Máy chưa nối thì app tự nối danh sách thiết bị chung theo file link-chung.txt. Không muốn thì tắt:
# LINK_CHUNG=0
`;

/** Mỗi dòng một cài đặt dạng TÊN=giá trị. Không hiểu dấu \ là ký tự đặc biệt, vì đường dẫn Windows có dấu này. */
export function parseConfig(text) {
  const out = {};
  for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const [, key, value] = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line) || [];
    if (KEYS.includes(key) && value) out[key] = value.replace(/^"(.*)"$/, '$1');
  }
  return out;
}
/** Người dùng cũ sửa nơi sao lưu ngay trong start.bat: vẫn đọc dòng đó, để mở app cách nào cũng sao lưu về một chỗ. */
export const backupInBat = (text) => /^[ \t]*set[ \t]+"?BACKUP_DIR=([^"\r\n]+)"?[ \t]*$/im.exec(String(text))?.[1].trim() || '';

const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

/** Người dùng đã tắt một cài đặt bật sẵn, ví dụ AUTO_UPDATE=0. */
export const isOff = (value) => /^(0|off|no|khong|không|tat|tắt)$/i.test(value || '');

/** Điền các cài đặt chưa có vào env. Biến môi trường đứng trước, rồi tới cau-hinh.txt, rồi tới start.bat. Trả về thư mục dữ liệu. */
export function applyConfig(root, env = process.env) {
  const dataDir = env.DATA_DIR || path.join(root, 'data');
  const file = parseConfig(read(path.join(dataDir, CONFIG_FILE)));
  for (const [key, value] of Object.entries(file)) if (!env[key]) env[key] = value;
  if (!env.BACKUP_DIR) { const old = backupInBat(read(path.join(root, 'start.bat'))); if (old) env.BACKUP_DIR = old; }
  return dataDir;
}
/** Ghi file mẫu khi chưa có. Không ghi được thì thôi, app vẫn chạy với mặc định. */
export function writeTemplate(dataDir) {
  const file = path.join(dataDir, CONFIG_FILE);
  try { if (!existsSync(file)) writeFileSync(file, TEMPLATE.replaceAll('\n', '\r\n'), { flag: 'wx' }); } catch (e) { console.error('Không ghi được file cài đặt mẫu:', e.message); }
}
