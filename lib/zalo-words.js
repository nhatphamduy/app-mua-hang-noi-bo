import { fold } from './stock.js';

/** Hiểu những câu trả lời ngắn trong cuộc chat Zalo mà không cần hỏi AI: chọn số, số lượng, bỏ qua, xem thêm, mã hàng. */
export const flat = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const YES = /^(dong y|ok|oke|okay|okie|chot|xac nhan|dong y ghi|ok dong y|dong y nhe|chot nhe|ok chot|ok nhe|ok em|ok ban|ok luon|duyet|duoc|duoc roi|ghi di|ghi luon|ghi phieu|lam di|chot luon|chot phieu|chot don|dong y luon|yes|dung roi ghi di|ok cam on|dong y cam on|chuan|chuan roi|dung vay)$/;
/** Chỉ tính khi app vừa hỏi "đúng món này không?". */
export const RIGHT = /^(dung|dung roi|dung no|phai|phai roi|chinh no|u|uh|co|lay no|lay cai do|lay di)$/;
export const NO = /^(bo|huy|thoi|khong dong y|huy bo|bo di|huy di|thoi bo|bo phieu|huy phieu|bo ban nhap|(?:thoi )?khong (?:mua|dat|can|lay) nua(?: dau)?|thoi khong (?:mua|dat|can|lay))$/;
export const HI = /^(help|huong dan|tro giup|menu|bat dau|start|xin chao|chao|chao bot|hello|hi|alo|e bot|bot oi|bot|e|co do khong|co day khong)$/;
export const RESET = /^(chat moi|lam lai|lam lai tu dau|bat dau lai|phieu moi)$/;
export const NONE = /^(0|so 0|khong|khong co|khong dung|khong phai|sai|sai roi|khac|loai khac|tu nhap|toi tu nhap|nhap ma|tu nhap ma|khong co (?:ma|loai|cai)(?: nao)?(?: dung)?|deu khong(?: dung| phai)?)$/;
export const MORE = /^(xem them|xem tiep|tiep|con nua khong|con (?:loai|cai|ma) nao(?: khac)?(?: khong)?|con gi nua(?: khong)?|xem (?:them )?(?:loai|ma) khac|them lua chon)$/;
export const SKIP = /^(bo qua|khong can|de trong|khong ghi|khong biet|chua co|chua biet|bo qua di|khong co ma|de sau|thoi bo qua)$/;
/** "gửi file phiếu 12", "xuất excel phiếu 12", "gửi lại file". Câu có ý đặt mua thì không phải. */
export const FILE_ASK = /^(?:file|excel)(?: excel| phieu)* dau\b|^(?:cho toi |cho minh |cho )?(?:gui|xuat|lay|tai|xin|file|excel)\b(?=.*\b(?:file|excel|phieu)\b)/;
export const ORDERING = /\b(them|dat|mua|can|bo sung|lap|tao|sua|doi)\b/;

const UNIT = '(?:cai|chiec|con|bo|met|m|cuon|hop|set|soi|thanh|cap|goi|tui|cay|c)';
/** Viết lại đơn vị cho có dấu. */
const UNIT_TEXT = { cai: 'cái', chiec: 'chiếc', con: 'con', bo: 'bộ', met: 'mét', m: 'mét', cuon: 'cuộn', hop: 'hộp', set: 'bộ', soi: 'sợi', thanh: 'thanh', cap: 'cặp', goi: 'gói', tui: 'túi', cay: 'cây' };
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
  return qty > 0 ? { qty, bare: !unit, unit: (unit && UNIT_TEXT[unit]) || '' } : null;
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

/** "nhớ cặp này", chỉ tính khi app vừa hỏi có muốn nhớ một bộ không. */
export const KEEP_PAIR = /^(?:co |u |ok )?(?:nho|ghi nho|luu)(?: di| nhe| nha| lai| cap nay| bo nay| giup)*$/;
/** Bỏ các chữ đệm khi sửa lời: "sai rồi, 3 cái chứ", "à nhầm, 3 cái mới đúng". */
export const plainFix = (text) => text.normalize('NFC').trim().replace(/^(?:(?:à|ơ|ủa|ấy|ừ|ừm|thôi|khoan|(?:sai|nhầm)(?: rồi)?|chưa đúng|không đúng|không phải|không(?=\s*,))[,.! ]+)+(?=\S)/iu, '').replace(/\s+(?:chứ|cơ|mới đúng|mới phải|cơ mà|mà)[.! ]*$/iu, '').replace(/\s+cho đủ(?:\s+\d+)?(?:\s+\p{L}{2,5})?[.! ]*$/iu, '');
/** Câu hỏi về danh mục: { kind: 'find' có loại nào, 'price' giá, 'stock' tồn kho; words: tên món }. null nếu không phải. */
export function readFind(text) {
  const s = flat(text);
  if (s.length > 100 || /\b(?:dat|mua|lay|them|can) \d/.test(s)) return null;
  const kind = /\b(?:gia|bao nhieu tien)\b/.test(s) ? 'price' : /\bton(?: kho)?\b|\btrong kho\b|\bcon (?:khong|ko|k|hang)\b|\bcon (?:bao nhieu|may)\b/.test(s) ? 'stock'
    : /^(?:tim|kiem|liet ke|xem)\b|\b(?:loai|ma|hang) (?:nao|gi)\b|^(?:co|trong app co|app co|danh muc co)\b.*\b(?:khong|ko|k|nao|gi)$|(?<!\d.*)\bnhung (?:loai|ma)\b|^(?:cho )?(?:toi |em |minh |anh )?xem (?:cac|may)\b|\bco (?:may|bao nhieu) loai\b/.test(s) ? 'find' : '';
  if (!kind) return null;
  // Giữ chữ có dấu của người dùng để tìm cho đúng, chỉ bỏ các chữ dùng để hỏi.
  const drop = new Set('thang nam tuan hoi dot vua ngay trong mua cho giup xem toi minh em anh chi hoi bot oi the vay trong app danh muc kho hien dang co con nhung cac may loai ma hang cai tim kiem liet ke la cua bao nhieu gia ton tien lan truoc gan nhat het nao gi khong ko k nhe a nhi vay roi khong ta hien tai nay'.split(' '));
  const words = String(text).normalize('NFC').split(/[\s?!,.:;]+(?!\d)/).filter((w) => w && !drop.has(flat(w))).join(' ');
  return words.length > 1 ? { kind, words } : null;
}
