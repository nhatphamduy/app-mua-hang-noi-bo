// Mỗi dòng của phiếu có một mã riêng, để sổ "Đã nhận" và đơn đặt hàng vẫn nối đúng dòng khi người dùng đổi thứ tự, sửa hay xóa dòng khác.
const LINE_ID = /^[0-9a-f]{16}$/;
// Không dùng crypto.randomUUID: trình duyệt chỉ cho dùng ở trang HTTPS, còn máy trong mạng mở app bằng HTTP.
export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Dòng chưa có mã, hoặc trùng mã với dòng trên (vừa chép ra), thì nhận mã mới. Sửa thẳng vào các dòng. */
export function ensureIds(lines) {
  const seen = new Set();
  for (const l of lines) {
    if (!LINE_ID.test(l.uid || '') || seen.has(l.uid)) l.uid = newId();
    seen.add(l.uid);
  }
  return lines;
}
