// Nhận ra dự án từ tên người dùng nhắn: thiếu dấu, thiếu chữ, sai một hai chữ cái, hay chỉ viết các chữ đầu.
import { projectKey } from '../public/status.js';
import { distance } from './find.js';

const FILLER = /^(?:(?:a|ah|da|vang|uh|la|cua|cho|phieu|anh|nay|thuoc|vao|o|du an|da|project)\s+)+|(?:\s+(?:nhe|nha|nhen|a|di|em|anh|ban|ay|day|do))+$/g;
const words = (s) => projectKey(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const sorted = (w) => [...w].sort().join('');
/** Con số và chữ ngắn phải đúng y: "Máy A" với "Máy B", "Máy 1" với "Máy 2" là hai dự án khác nhau, không phải gõ nhầm. */
const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && !/\d/.test(a + b) && (distance(a, b, 2) <= (a.length >= 8 ? 2 : 1) || sorted(a) === sorted(b)));
/** "Máy đóng gói 2" viết tắt là "mdg2". */
const initials = (list) => list.map((w) => (/\d/.test(w) ? w : w[0])).join('');

/** Các chữ của said lần lượt khớp với chữ nào trong own, mỗi chữ chỉ dùng một lần. Trả về số chữ của said không khớp. */
function unmatched(said, own) {
  const left = [...own];
  return said.filter((w) => {
    let i = left.indexOf(w);
    if (i < 0) i = left.findIndex((x) => near(w, x));
    // "mitsu" là Mitsubishi.
    if (i < 0 && w.length >= 3 && !/\d/.test(w)) i = left.findIndex((x) => x.startsWith(w));
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}

/**
 * names: tên các dự án. Trả về { sure: tên dự án khi chỉ một dự án khớp rõ, near: các dự án gần giống để người dùng chọn }.
 * Trùng đúng tên (không kể dấu, hoa thường, khoảng trắng) thì lấy luôn, dù có dự án khác gần giống.
 */
export function findProject(text, names) {
  const all = names.map((name) => ({ name, own: words(name) })).filter((x) => x.own.length);
  const whole = words(text);
  // Thử cả câu trước, rồi bỏ các chữ đệm: "phiếu này của dự án Máy A nhé".
  const tries = [whole, words(whole.join(' ').replace(FILLER, ''))].filter((x) => x.length).map((said) => match(said, all));
  return tries.find((x) => x.sure !== null) || tries.find((x) => x.near.length) || { sure: null, near: [] };
}
function match(said, all) {
  const flat = said.join('');
  const same = all.filter((x) => x.own.join('') === flat);
  if (same.length === 1) return { sure: same[0].name, near: [] };
  // Một chữ cái thì chỉ nhận khi trùng đúng tên: "à" không phải là Máy A.
  if (flat.length < 2) return { sure: null, near: same.map((x) => x.name) };
  if (same.length) return { sure: null, near: same.map((x) => x.name) };
  const hits = all.flatMap(({ name, own }) => {
    const extra = unmatched(said, own);
    if (!extra.length || (flat.length >= 2 && own.length >= 2 && flat === initials(own))) return [{ name, clear: true }];
    // Nhắn dư chữ so với tên dự án: có thể là dự án đó, có thể là dự án khác chưa có trong app, nên phải hỏi. Dư con số thì chắc chắn là dự án khác.
    return !unmatched(own, said).length && !extra.some((w) => /\d/.test(w) || w.length < 2) ? [{ name, clear: false }] : [];
  });
  return hits.length === 1 && hits[0].clear ? { sure: hits[0].name, near: [] } : { sure: null, near: hits.map((x) => x.name) };
}
