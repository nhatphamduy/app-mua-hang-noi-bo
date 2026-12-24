// Mật khẩu quyền xóa thiết bị. Chỉ giữ dạng băm; không ghi mật khẩu vào mã nguồn (repo công khai).
// Đây là lớp chặn xóa nhầm trong app, không chống được người có toàn quyền trên máy.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY = 'deletePassword';
const hashOf = (password, salt) => scryptSync(password, salt, 32).toString('hex');

export function createDeletePass({ getMeta, setMeta }) {
  const read = () => { try { const x = JSON.parse(getMeta(KEY) || 'null'); return x?.hash && x.salt ? x : null; } catch { return null; } };
  const check = (password) => {
    const x = read();
    return !x || (Boolean(password) && timingSafeEqual(Buffer.from(hashOf(String(password), x.salt), 'hex'), Buffer.from(x.hash, 'hex')));
  };
  return {
    check,
    value: read,
    /** Đổi mật khẩu thì phải nhập đúng mật khẩu đang dùng. */
    set(password, current) {
      if (!check(current)) throw Object.assign(new Error('Mật khẩu hiện tại không đúng.'), { status: 403 });
      if (String(password ?? '').length < 4) throw Object.assign(new Error('Mật khẩu cần ít nhất 4 ký tự.'), { status: 400 });
      const salt = randomBytes(16).toString('hex');
      setMeta(KEY, JSON.stringify({ salt, hash: hashOf(String(password), salt), t: new Date().toISOString() }));
    },
    /** Mật khẩu đặt ở máy khác, nhận qua thư mục chung. Bản đặt sau cùng được giữ. */
    adopt(x) {
      if (/^[0-9a-f]{32}$/.test(x?.salt) && /^[0-9a-f]{64}$/.test(x.hash) && typeof x.t === 'string' && !(read()?.t >= x.t)) setMeta(KEY, JSON.stringify({ salt: x.salt, hash: x.hash, t: x.t }));
    },
  };
}
