// Ba vai trò làm việc, chọn ở Cài đặt > Vai trò. File này không đụng tới trang, để kiểm thử được.

/** [mã, tên, hình, trang mở đầu tiên, làm được gì]. Mã cũng là tên quyền của tài khoản, xem ROLES trong lib/auth.js. */
export const WORK = [
  ['request', 'Người đề nghị', 'pen', '#/', 'Lập dự án, lập phiếu, gửi mua hàng, theo dõi và ghi "Đã nhận".'],
  ['buy', 'Người mua hàng', 'cart', '#/to-buy', 'Mở phiếu, tạo đơn đặt hàng, đánh dấu "Đặt" và "Về".'],
  ['stock', 'Thủ kho', 'box', '#/', 'Xem dự án, phiếu và hàng đang về. Không lập, không sửa phiếu.'],
];
export const homeOf = (role) => WORK.find(([k]) => k === role)?.[3] || '#/';

/** Các vai trò người này được chọn. user: null khi chưa đăng nhập; enabled: app có bật đăng nhập không. */
export const allowedWork = ({ enabled, user }) => WORK.map(([k]) => k).filter((k) => !enabled || Boolean(user?.roles.some((r) => r === k || r === 'admin')));
/** Vai trò đang dùng: vai trò máy này đã nhớ nếu còn được phép, không thì vai trò đầu tiên được phép. Trống là không có vai trò nào, ví dụ người chỉ duyệt. */
export const workRole = (saved, allowed) => (allowed.includes(saved) ? saved : allowed[0] || '');

/**
 * Việc làm được trên màn hình. Thủ kho chỉ xem dự án và phiếu, kể cả khi tài khoản có thêm quyền khác, nên lập hay sửa phiếu thì phải đổi vai trò.
 * Hai vai trò kia không giới hạn nhau, như trước.
 */
export const workRights = (role, allowed) => {
  const keeper = role === 'stock';
  const [request, buy] = ['request', 'buy'].map((k) => !keeper && allowed.includes(k));
  return { request, buy };
};
