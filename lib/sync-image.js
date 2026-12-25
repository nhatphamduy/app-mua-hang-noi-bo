// Ảnh trong danh sách chung được xét riêng, không đi theo cả bản ghi: máy còn giữ bản chưa có ảnh mà sửa tên, loại
// thì bản của máy đó mới hơn, nhưng không được làm mất ảnh máy khác đã thêm.
// imageT: lúc ảnh được đặt, hoặc được người dùng chủ động bỏ. Bản app cũ không ghi ô này: có ảnh thì tính theo thời điểm của bản ghi,
// không có ảnh thì coi như chưa biết, không phải là đã bỏ.
import { codeKey, isDuplicate } from '../public/match.js';

const markOf = (r) => r.imageT ?? (r.image ? r.t : null);

/** Thời điểm ngay sau t, đủ để thay bản ở t mà không vượt qua lần sửa thật nào sau đó. Mọi máy tính ra cùng một giá trị. */
export function nextTime(t) {
  const at = /^\d{4}-/.test(t) ? Date.parse(t) : NaN;
  return Number.isNaN(at) ? `${t}1` : new Date(at + 1).toISOString();
}

/** Ô imageT của bản sắp ghi. was: bản trước đó của món này; at: lúc sửa; off: người dùng vừa chủ động bỏ ảnh. */
export function imageMark(was, now, at, off = false) {
  if (!was) return {};
  if (was.image !== now.image) return now.image || off ? { imageT: at } : {};
  const mark = markOf(was);
  return mark === null ? {} : { imageT: mark };
}

const names = (r) => ({ name: r.label || r.name, brand: r.brand, code: r.code, spec: r.spec });
/** Mã ẩn giống nhau nhưng món có thể đã được sửa thành món khác; khi đó ảnh cũ không còn đúng. */
const sameThing = (a, b) => (a.code || b.code ? codeKey(a.code) === codeKey(b.code) : isDuplicate(names(a), names(b)));

/**
 * Ảnh đúng cho bản newest, chọn trong mọi bản đang có của món: { image, imageT }, hoặc null nếu newest đã đúng.
 * canShow(tên ảnh): có file ảnh để dùng không.
 */
export function bestImage(newest, records, canShow) {
  let best = newest;
  for (const r of records) {
    const [a, b] = [markOf(r), markOf(best)];
    if (a === null || !sameThing(r, newest) || (r.image && !canShow(r.image))) continue;
    if (b === null || a > b || (a === b && r.image > best.image)) best = r;
  }
  return best.image === newest.image ? null : { image: best.image, imageT: markOf(best) };
}
