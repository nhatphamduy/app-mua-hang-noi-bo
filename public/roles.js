// Ba vai trò làm việc, chọn ở Cài đặt > Vai trò. File này không đụng tới trang, để kiểm thử được.

/** [mã, tên, hình, trang mở đầu tiên, làm được gì]. Mã cũng là tên quyền của tài khoản, xem ROLES trong lib/auth.js. */
export const WORK = [
  ['request', 'Người đề nghị', 'pen', '#/', 'Lập dự án, lập phiếu, gửi mua hàng, theo dõi, ghi "Đã nhận" và yêu cầu xuất kho.'],
  ['buy', 'Người mua hàng', 'cart', '#/to-buy', 'Mở phiếu, tạo đơn đặt hàng, đánh dấu "Đặt" và "Về", yêu cầu xuất kho.'],
  ['stock', 'Thủ kho', 'box', '#/', 'Nhập hàng, xem hàng còn, xác nhận xuất trong từng dự án; tạo, đổi tên và xóa dự án. Không thấy giá, không thấy phiếu mua.'],
];
export const homeOf = (role) => WORK.find(([k]) => k === role)?.[3] || '#/';

/** Các vai trò người này được chọn. user: null khi chưa đăng nhập; enabled: app có bật đăng nhập không. */
export const allowedWork = ({ enabled, user }) => WORK.map(([k]) => k).filter((k) => !enabled || Boolean(user?.roles.some((r) => r === k || r === 'admin')));
/** Vai trò đang dùng: vai trò máy này đã nhớ nếu còn được phép, không thì vai trò đầu tiên được phép. Trống là không có vai trò nào, ví dụ người chỉ duyệt. */
export const workRole = (saved, allowed) => (allowed.includes(saved) ? saved : allowed[0] || '');

/**
 * Việc làm được trên màn hình với phiếu mua. Thủ kho không lập, không sửa phiếu, kể cả khi tài khoản có thêm quyền khác, nên muốn làm thì phải đổi vai trò.
 * Hai vai trò kia không giới hạn nhau, như trước.
 */
export const workRights = (role, allowed) => {
  const keeper = role === 'stock';
  const [request, buy] = ['request', 'buy'].map((k) => !keeper && allowed.includes(k));
  return { request, buy };
};
/** Việc trong kho theo vai trò đang dùng. ask: yêu cầu xuất; store: nhập hàng về; keep: xác nhận xuất, hủy phiếu, lấy tồn đầu. */
export const stockRights = (role) => ({ ask: Boolean(role), store: role === 'stock', keep: role === 'stock' });
/** Thủ kho không cần biết giá nên màn hình không hiện, máy chủ cũng không gửi. */
export const seesPrice = (role) => role !== 'stock';
/** Thủ kho làm việc theo dự án và số hàng, nên màn hình không hiện phiếu mua, Cần mua và Đơn hàng. */
export const seesPapers = (role) => role !== 'stock';
