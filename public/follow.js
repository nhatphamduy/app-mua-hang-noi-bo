// Món trong phiếu đi theo mục Thiết bị. Không đụng tới giao diện nên máy chủ, trình duyệt và kiểm thử dùng chung.
import { nameOf } from './match.js';
import { unitKey, unitOf } from './units.js';

/** Các ô lấy từ thiết bị. Số lượng, ghi chú, ngày, giá, nhà cung cấp là của riêng phiếu nên không bao giờ đi theo. */
export const FOLLOWED = [['name', 'Tên'], ['brand', 'Hãng'], ['code', 'Mã hàng'], ['spec', 'Quy cách'], ['unit', 'Đơn vị'], ['emcCode', 'EMC code'], ['image', 'Ảnh'], ['link', 'Link mua']];
const plain = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const same = (key, a, b) => (key === 'unit' ? unitKey(a) === unitKey(b) : plain(a) === plain(b));

/** Thông tin hiện tại của một mã, đúng các ô mà dòng phiếu chép từ thiết bị. */
export const factsOf = (d, v) => ({ name: nameOf(d, v), brand: v.brand, code: v.code, spec: v.spec, unit: unitOf(d.unit), emcCode: v.emcCode, image: v.image, link: v.link });

/**
 * Cho một dòng đi theo thiết bị nó đang nối. line.base là thông tin thiết bị lúc dòng này khớp lần cuối, nhờ đó biết ô nào người dùng tự sửa trong phiếu:
 * ô còn bằng base mà thiết bị đã đổi thì đổi theo, ô khác base là chỗ tự sửa thì giữ nguyên.
 * day: phiếu đã gửi mua hoặc đang duyệt, đã duyệt thì để lại dấu line.was (thông tin trước đó và ngày đổi); trống là phiếu đang soạn, khỏi để dấu.
 * Trả về { changed: các ô vừa đổi, touched: có gì cần lưu }.
 */
export function followLine(line, now, day = '') {
  const base = { ...line.base };
  const was = { ...line.was };
  const changed = [];
  let touched = !line.base;
  const learn = (key) => { if (base[key] !== now[key]) { base[key] = now[key]; touched = true; } };
  for (const [key] of FOLLOWED) {
    if (same(key, line[key], now[key])) learn(key);
    // Phiếu có từ trước khi app ghi base: khác thiết bị thì không biết là tự sửa hay chưa kịp đổi, nên để người dùng chọn, xem unsureOf.
    else if (!(key in base)) continue;
    else if (!same(key, line[key], base[key])) learn(key);
    else {
      // Ảnh, link trước đây còn trống mà nay có thì không phải là thông tin cũ bị thay.
      if (day && (plain(line[key]) || !['image', 'link'].includes(key))) { was[key] ??= line[key]; was.at = day; }
      if (key in was && same(key, was[key], now[key])) delete was[key];
      line[key] = now[key];
      learn(key);
      changed.push(key);
    }
  }
  if (touched) line.base = base;
  if (changed.length) { if (FOLLOWED.some(([key]) => key in was)) line.was = was; else delete line.was; }
  return { changed, touched: touched || changed.length > 0 };
}

/** Các ô của phiếu cũ đang khác thiết bị mà app không biết vì sao: [{ key, label, from, to }]. */
export const unsureOf = (line, now) => FOLLOWED.filter(([key]) => !(key in (line.base || {})) && !same(key, line[key], now[key])).map(([key, label]) => ({ key, label, from: line[key], to: now[key] }));
/** Các ô đã đổi theo thiết bị sau khi phiếu gửi đi: [{ key, label, from, to }]. */
export const wasOf = (line) => (line.was ? FOLLOWED.filter(([key]) => key in line.was).map(([key, label]) => ({ key, label, from: line.was[key], to: line[key] })) : []);

/** Người dùng đã chọn cho các ô chưa rõ. take: lấy theo thiết bị, không thì giữ như phiếu. */
export function settleLine(line, now, take) {
  if (take) for (const { key, to } of unsureOf(line, now)) line[key] = to;
  line.base = { ...now, ...line.base, ...Object.fromEntries(FOLLOWED.filter(([key]) => !(key in (line.base || {}))).map(([key]) => [key, now[key]])) };
}
