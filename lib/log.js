import { appendFileSync, renameSync, statSync } from 'node:fs';
import { format } from 'node:util';

const MAX = 1024 * 1024;

/**
 * Chạy ẩn thì không có cửa sổ để xem lỗi, nên ghi vào file. Quá max thì đổi thành .cu (đè bản cũ trước đó) và ghi file mới,
 * nên hai file không bao giờ vượt quá hai lần max.
 */
export function logToFile(file, { max = MAX, target = console } = {}) {
  const write = (...args) => {
    try {
      if ((statSync(file, { throwIfNoEntry: false })?.size || 0) > max) renameSync(file, `${file}.cu`);
      appendFileSync(file, `${new Date().toLocaleString('sv-SE')} ${format(...args).slice(0, 20000)}\n`);
    } catch { /* ổ đầy hay file đang bị khóa thì bỏ qua dòng này, không làm hỏng app */ }
  };
  for (const name of ['log', 'warn', 'error']) target[name] = write;
}
