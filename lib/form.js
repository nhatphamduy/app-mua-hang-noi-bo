// Định nghĩa form chung. Muốn thêm, bớt hoặc đổi thứ tự cột thì chỉ sửa danh sách COLUMNS.
// key: tên trường của dòng thiết bị; group: tiêu đề gộp phía trên; letter: ký hiệu ở hàng phụ.
export const COMPANY = {
  name: 'CÔNG TY TNHH ST4I',
  address: 'Địa chỉ:  285 đường Phúc Lợi, Phường Phúc Lợi, Quận Long Biên, Thành phố Hà Nội, Việt Nam',
};

export const REQUEST_TYPES = ['Mua theo dự án', 'Phát sinh', 'Sửa chữa'];

/** Món đã có trong phiếu khác trong vòng ngần này ngày thì cảnh báo mua trùng. */
export const RECENT_DAYS = 30;

/** Các cột thêm vào cuối bảng khi xuất kèm giá. Form chung không có các cột này. */
export const PRICE_COLUMNS = [
  { key: 'price', title: 'Đơn giá (đ)', width: 15, align: 'right', money: true },
  { key: 'cost', title: 'Thành tiền (đ)', width: 16, align: 'right', money: true },
  { key: 'supplier', title: 'Nhà cung cấp', width: 20, wrap: true },
];

export const COLUMNS = [
  { key: 'index', title: 'STT', letter: 'A', width: 6, align: 'center' },
  { key: 'name', title: 'Tên thiết bị, hàng hóa', letter: 'B', width: 28, wrap: true },
  { key: 'code', title: 'Mã hàng (Code)', letter: 'C', width: 24, wrap: true },
  { key: 'emcCode', title: 'EMC code', width: 11, align: 'center', wrap: true },
  { key: 'brand', title: 'Hãng (Maker)', width: 14, align: 'center', wrap: true },
  { key: 'spec', title: 'Quy cách', width: 38, wrap: true },
  { key: 'unit', title: 'Đơn vị tính', letter: 'D', width: 9, align: 'center' },
  { key: 'qty', title: 'Số lượng', group: 'Số lượng', sub: '1 bộ', width: 8, align: 'center', number: true },
  { key: 'sets', title: 'Số bộ', group: 'Số lượng', sub: 'Số bộ', width: 8, align: 'center', number: true },
  { key: 'total', title: 'Tổng yêu cầu', group: 'Số lượng', sub: 'Yêu cầu', width: 10, align: 'center', number: true },
  { key: 'issued', title: 'Thực tế xuất', group: 'Số lượng', sub: 'Thực tế xuất', width: 11, align: 'center', number: true },
  { key: 'deliveryDate', title: 'Ngày giao yêu cầu', group: 'Ngày giao hàng', sub: 'Yêu cầu', width: 13, align: 'center', date: true },
  { key: 'actualDate', title: 'Ngày giao thực tế', group: 'Ngày giao hàng', sub: 'Thực tế', width: 13, align: 'center', date: true },
  { key: 'type', title: 'Kiểu đề xuất', width: 16, align: 'center', wrap: true },
  { key: 'reason', title: 'Lý do xuất', width: 16, wrap: true },
  { key: 'confirm', title: 'Quản lý xác nhận', width: 12, wrap: true },
  { key: 'note', title: 'Ghi chú', width: 24, wrap: true },
  { key: 'image', title: 'Hình ảnh', width: 20, align: 'center' },
  { key: 'contract', title: 'Mã hợp đồng', width: 14, align: 'center', wrap: true },
];

/** Link mua hàng hiện gọn bằng tên trang, bấm vào vẫn mở đúng link. Khi đọc ngược file, app đổi lại thành link đầy đủ. */
export const linkText = (link) => (link ? `Link: ${URL.parse(link)?.hostname.replace(/^www\./, '') || link}` : '');
