import { fold } from './stock.js';

/** Hiểu những câu trả lời ngắn trong cuộc chat Zalo mà không cần hỏi AI: chọn số, số lượng, bỏ qua, xem thêm, mã hàng. */
export const flat = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const YES = /^(dong y|ok|oke|okay|okie|chot|xac nhan|dong y ghi|ok dong y|dong y nhe|chot nhe|ok chot|ok nhe)$/;
/** Chỉ tính khi app vừa hỏi "đúng món này không?". */
export const RIGHT = /^(dung|dung roi|dung no|phai|phai roi|chinh no|u|uh|co|lay no|lay cai do|lay di)$/;
export const NO = /^(bo|huy|thoi|khong dong y|huy bo|bo di|huy di|thoi bo|bo phieu|huy phieu|bo ban nhap)$/;
export const HI = /^(help|huong dan|tro giup|menu|bat dau|start|xin chao|chao|chao bot|hello|hi|alo)$/;
export const RESET = /^(chat moi|lam lai|lam lai tu dau|bat dau lai|phieu moi)$/;
export const NONE = /^(0|so 0|khong|khong co|khong dung|khong phai|sai|sai roi|khac|loai khac|tu nhap|toi tu nhap|nhap ma|tu nhap ma|khong co (?:ma|loai|cai)(?: nao)?(?: dung)?|deu khong(?: dung| phai)?)$/;
export const MORE = /^(xem them|xem tiep|tiep|con nua khong|con (?:loai|cai|ma) nao(?: khac)?(?: khong)?|con gi nua(?: khong)?|xem (?:them )?(?:loai|ma) khac|them lua chon)$/;
export const SKIP = /^(bo qua|khong can|de trong|khong ghi|khong biet|chua co|chua biet|bo qua di|khong co ma|de sau|thoi bo qua)$/;
export const SKIP_ALL = /^(bo qua|de trong) (het|tat ca)$/;
/** "gửi file phiếu 12", "xuất excel phiếu 12", "gửi lại file". Câu có ý đặt mua thì không phải. */
export const FILE_ASK = /^(?:cho toi |cho minh |cho )?(?:gui|xuat|lay|tai|xin|file|excel)\b(?=.*\b(?:file|excel|phieu)\b)/;
export const ORDERING = /\b(them|dat|mua|can|bo sung|lap|tao|sua|doi)\b/;

const UNIT = '(?:cai|chiec|con|bo|met|m|cuon|hop|set|soi|thanh|cap|goi|tui|cay|c)';
const TAIL = '(?: (?:nhe|nha|di|a|do|nay|kia|luon|ay|thoi))*';
const ORDINAL = { mot: 1, nhat: 1, dau: 1, 'dau tien': 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, cuoi: -1, 'cuoi cung': -1 };
const WORDY = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
const PICK = new RegExp(`^((?:khong|a|lay|chon|mua|dat|cho|toi|minh|em|la|thi|doi lai|doi sang|doi thanh|cai|con|so|loai|ma|mon|phuong an|muc|bo|thu) )*(\\d{1,2}|dau tien|dau|nhat|hai|ba|bon|nam|cuoi cung|cuoi)${TAIL}(?: (?:so luong |sl |x |lay |mua )?(\\d{1,5})(?: ${UNIT})?${TAIL})?$`);

/** Chọn số trong danh sách: "2", "lấy cái thứ 2", "cái đầu tiên", "số 2, 3 cái". { at: bắt đầu từ 0, -1 là cái cuối; qty; bare: chỉ có con số }. */
export function readPick(text) {
  // "bỏ món 2" là xóa; bỏ dấu rồi thì lẫn với "bộ 2" nên xem lúc còn dấu.
  if (/^\s*bỏ/iu.test(String(text).normalize('NFC')) || readRemove(text)) return null;
  const [, lead, n, qty] = PICK.exec(flat(text)) || [];
  if (!n) return null;
  // "hai", "ba" đứng một mình dễ là số lượng, chỉ tính khi có "cái thứ", "số".
  if (!/^\d/.test(n) && !lead && !/dau|cuoi/.test(n)) return null;
  const at = /^\d/.test(n) ? Number(n) : ORDINAL[n];
  return at === 0 ? null : { at: at < 0 ? -1 : at - 1, qty: Number(qty) || 0, bare: !lead };
}
/** Số lượng: "5", "5 cái", "lấy 5 bộ thôi", "năm cái". bare: chỉ có con số. */
export function readQty(text) {
  const s = fold(text).replace(/(\d),(\d)/g, '$1.$2').replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/\.(?!\d)/g, ' ').trim();
  const [, n, unit] = new RegExp(`^(?:(?:lay|mua|dat|can|cho|toi|minh|chi|doi thanh|sua thanh|thanh|so luong|sl|la|con) )*(\\d{1,6}(?:\\.\\d{1,3})?|${Object.keys(WORDY).join('|')})(?: ?(${UNIT}))?${TAIL}$`).exec(s) || [];
  if (!n || (WORDY[n] && !unit)) return null;
  const qty = WORDY[n] || Number(n);
  return qty > 0 ? { qty, bare: !unit } : null;
}
/** "thêm 3 cái nữa" là +3, "bớt 1" là -1. */
export function readChange(text) {
  const [, up, n] = new RegExp(`^(them|tang|tang them|cong them|bot|giam|bot di|giam di)(?: cho toi)? (\\d{1,5})(?: ${UNIT})?(?: (?:nua|di))*${TAIL}$`).exec(flat(text)) || [];
  return n ? (/^(?:bot|giam)/.test(up) ? -1 : 1) * Number(n) : 0;
}
/** "bỏ món 2", "xóa cái thứ 3", "bỏ món này". Trả về vị trí, -1 là món cuối, null nếu không phải. this: món đang nói tới. */
export function readRemove(text) {
  const [, n] = /^(?:bo|xoa|huy)(?: (?:cai|mon|dong))+(?: (?:thu|so))? (\d{1,3}|nay|do|cuoi|cuoi cung|dau|dau tien)$/.exec(flat(text)) || [];
  if (!n) return null;
  return /^\d/.test(n) ? { at: Number(n) - 1 } : /^(nay|do)$/.test(n) ? { focus: true } : { at: ORDINAL[n] < 0 ? -1 : 0 };
}
/** "đổi sang loại có phanh", "lấy loại 750W": phần yêu cầu mới, trống nếu không phải. */
export function readSwap(text) {
  const s = String(text).normalize('NFC').trim();
  const m = /^(?:cho (?:tôi|toi|mình|minh) )?(?:đổi|doi|chuyển|chuyen|thay|lấy|lay)(?: lại| lai)?(?: sang| thành| thanh| qua| bằng| bang)?(?: loại| loai| con| cái| cai| mã| ma| hãng| hang| bộ| bo)* (.+)$/iu.exec(s);
  return m && !/\b(mon|phieu|du an)\b/.test(flat(m[1])) && !/^\d+ /.test(flat(m[1])) ? m[1] : '';
}
const SPEC = /^\d{1,4}(?:[.,]\d+)?[a-z]{0,3}$/i;
/**
 * Mã hàng người dùng tự gõ, trống nếu câu không phải là mã. isBrand(chữ): chữ đó là tên hãng thì bỏ ra.
 * strict: dùng khi app chưa hỏi mã, cả câu chỉ được có đúng một mã. Thông số như "750W", "2 cực 10A" không phải mã.
 */
export function readCode(text, { strict = false, isBrand = () => false } = {}) {
  const all = String(text).trim().replace(/[.?!,;]+$/, '').split(/\s+/);
  if (all.length > 8 || text.length > 120) return '';
  const words = all.filter((w) => !isBrand(w) && !/^(?:mã|ma|hàng|hang|code|là|la|driver)$/iu.test(w.replace(/:$/, '')));
  const code = strict ? words : words.filter((w) => /^[\x21-\x7e]+$/.test(w) && (/\d/.test(w) || w === w.toUpperCase()));
  if (!code.some((w) => /^[\x21-\x7e]{3,}$/.test(w) && /\d/.test(w) && !SPEC.test(w))) return '';
  return !strict || (code.length === 1 && code[0].length >= 5) ? code.join(' ') : '';
}

const NAME_QTY = /^(?:[-•*]\s*)?(?:(?:cho tôi|cho mình|tôi cần|tôi muốn|mua|đặt|cần|lấy|thêm|cho toi|can|dat|lay|them)\s+)*(\d+(?:[.,]\d+)?)\s*(cái|chiếc|con|bộ|mét|cuộn|hộp|set|sợi|thanh|cai|chiec|bo|met|cuon|hop|soi)?\s+(.{2,})$/iu;
const QTY_LAST = /^(?:[-•*]\s*)?(.{2,}?)\s*(?:[:x×]|số lượng|sl)?\s*(\d+)\s*(cái|chiếc|con|bộ|cuộn|hộp|set|cai|chiec|bo|cuon|hop)$/iu;
/** Đọc danh sách đơn giản khi AI không dùng được: "Dự án X: 2 aptomat, 5 nút nhấn đỏ". null nếu câu không rõ là danh sách món. */
export function readPlain(text) {
  const s = String(text).normalize('NFC').trim();
  const [head, project] = /^d[ựu]\s?[áa]n\s+([^:\n]{2,60}?)\s*[:\n]/iu.exec(s) || ['', ''];
  const items = s.slice(head.length).split(/\n|[;+]|,(?!\d)|\s(?:và|va)\s(?=\d)/iu).map((x) => x.trim().replace(/[.?!]+$/, '')).filter(Boolean).map((part) => {
    const [, n, unit, name] = NAME_QTY.exec(part) || [];
    if (n) return { want: part, name, unit: unit || '', qty: Number(n.replace(',', '.')) };
    const [, last, m, u] = QTY_LAST.exec(part) || [];
    return last ? { want: part, name: last, unit: u, qty: Number(m) } : null;
  });
  return items.length && items.every(Boolean) ? { project: project || '', items } : null;
}
