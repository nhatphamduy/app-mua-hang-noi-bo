// Bỏ giá khỏi mọi thứ gửi cho Thủ kho: dữ liệu của trang và dữ liệu trước khi ghi ra Excel.
const PRICE_KEYS = new Set(['price', 'prices', 'cost', 'unpriced', 'lastPrice']);
/** Ghi chú app tự thêm khi gộp hai món khác giá: "đơn giá 50.000 đ". Xem mergeLine ở public/match.js. */
const PRICE_NOTE = /(?:^|\.\s*|\n)\s*đơn giá [\d.,]+ ?đ(?=$|\.|\n)/gi;
const NOTES = new Set(['note', 'buyNote', 'remark']);

/** Bản chép của x không có giá. Bỏ hẳn ô giá chứ không để 0, để không nhầm là chưa có giá và không ai ghi 0 đè lên giá thật. */
export function hidePrice(x) {
  if (Array.isArray(x)) return x.map(hidePrice);
  if (!x || typeof x !== 'object' || x instanceof Date) return x;
  return Object.fromEntries(Object.entries(x).filter(([k]) => !PRICE_KEYS.has(k)).map(([k, v]) => {
    if (NOTES.has(k) && typeof v === 'string') return [k, v.replace(PRICE_NOTE, '').replace(/^\s*\.\s*/, '').trim()];
    // Nhật ký sửa đơn: "Rơ le: đơn giá 5.000 đ thành 6.000 đ".
    if (k === 'changes' && Array.isArray(v)) return [k, v.filter((s) => !/(?:đơn giá|giá cả bộ|giá từng món)/i.test(String(s))).map(hidePrice)];
    return [k, hidePrice(v)];
  }));
}
