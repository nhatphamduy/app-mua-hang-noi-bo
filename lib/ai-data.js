import { codeKey, fold } from './stock.js';
import { nameOf } from '../public/match.js';
import { membersOf, setName } from '../public/sets.js';
import { REQUEST_STATUS, costOf, dueOf, groupProjects, lateness, promisedOf, receivedOf, shownStatus, statusOf, total } from '../public/status.js';

/**
 * Lớp tra cứu cho Chat AI. AI không chạm vào cơ sở dữ liệu: nó chỉ nêu loại dữ liệu và từ khóa, app tra rồi trả về các trường khai báo ở đây.
 * path: địa chỉ API của cùng loại dữ liệu, để quyền đọc của AI luôn đúng bằng quyền của người đang dùng.
 * Không có loại nào cho khóa AI, tài khoản, phiên đăng nhập hay link Sheet.
 */
export const KINDS = {
  projects: { label: 'Dự án', path: '/api/projects' },
  requests: { label: 'Phiếu', path: '/api/requests' },
  request: { label: 'Nội dung phiếu', path: '/api/requests/0' },
  stock: { label: 'Tồn kho', path: '/api/stock' },
  history: { label: 'Lịch sử mua và giá', path: '/api/history' },
  to_buy: { label: 'Món cần mua', path: '/api/to-buy' },
  orders: { label: 'Đơn đặt hàng', path: '/api/orders' },
};
const MAX_ROWS = 60;
const MAX_CHARS = 9000;
const LINE_STATUS = { todo: 'chưa đặt', ordered: 'đã đặt', part: 'về một phần', done: 'đã về đủ', stock: 'lấy kho' };
const ORDER_STATUS = { waiting: 'đang chờ', done: 'đã về đủ', cancelled: 'đã hủy' };
const APPROVAL = { none: 'chưa gửi duyệt', sent: 'chờ duyệt', approved: 'đã duyệt', returned: 'bị trả lại', changed: 'đã sửa sau khi duyệt' };

/** Bỏ link (có thể là link Sheet hay link riêng) và cắt ngắn chữ. Ô trống thì bỏ hẳn cho gọn. */
const tidy = (row) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)
  .map(([k, v]) => [k, typeof v === 'string' ? v.replace(/(?:https?:\/\/|www\.|(?:[\w-]+\.)+[a-z]{2,}\/)\S*/gi, '[link]').replace(/\s+/g, ' ').trim().slice(0, 300) : v]));

/** Hàng có đủ các từ; không hàng nào đủ thì lấy các hàng khớp nhiều từ nhất và báo là gần đúng. */
function search(rows, words) {
  const all = [...new Set(fold(words).split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
  if (!all.length) return { rows, near: false };
  const scored = rows.map((row) => {
    const text = fold(Object.values(row.find || row.show).join(' '));
    const tight = codeKey(text);
    return { row, n: all.filter((w) => text.includes(w) || tight.includes(codeKey(w))).length };
  });
  const full = scored.filter((x) => x.n === all.length);
  if (full.length) return { rows: full.map((x) => x.row), near: false };
  const best = Math.max(0, ...scored.map((x) => x.n));
  return { rows: best ? scored.filter((x) => x.n === best).map((x) => x.row) : [], near: best > 0 };
}

/** store: kho dữ liệu; requests: danh sách phiếu, kèm trạng thái duyệt nếu có; getStock: đọc tồn kho; allowed(path): người này có được xem không. */
export function createLookup({ store, requests, getStock, allowed, today }) {
  const lineRow = (l, header, receipts, orders, lines) => ({
    id: l.variantId, mon: l.name, hang: l.brand, ma: l.code, quycach: l.spec, donvi: l.unit, soluong: total(l), dave: l.issued || 0, danhan: receivedOf(l, receipts), trangthai: LINE_STATUS[statusOf(l)],
    dongia: l.price || null, kieugia: l.bundled ? (l.lead ? 'giá cả bộ' : 'trong giá bộ') : '', muatheobo: l.set ? setName(membersOf(lines, l)[0]) : '', thanhtien: costOf(l) || null, nhacungcap: l.supplier, canngay: dueOf(l, header), dondathang: orders?.[l.uid]?.list.map((o) => o.number).join(', '), nhacungcaphen: promisedOf(orders?.[l.uid]), ghichu: l.note,
  });
  const read = {
    projects: () => ({ rows: groupProjects(requests(), store.projects()).map((p) => {
      const sum = (key) => p.requests.reduce((n, r) => n + r[key], 0);
      return { show: { duan: p.name || 'Chưa ghi dự án', daxong: p.closed, sophieu: p.requests.length, monphaimua: sum('need'), monvedu: sum('done'), tongtien: sum('cost'), monchuacogia: sum('unpriced'), montre: p.closed ? 0 : lateness(p.requests.flatMap((r) => r.dues), today()).late } };
    }) }),
    requests: () => ({ rows: requests().map((r) => ({
      show: {
        phieu: r.id, ten: r.header.title, so: r.header.number, duan: r.header.project, nguoidenghi: r.header.requester, bophan: r.header.department, ngaylap: r.header.date, canngay: r.header.deliveryDate, trangthai: REQUEST_STATUS[shownStatus(r)],
        monphaimua: r.need, monvedu: r.done, mondanhandu: r.received, monvechuanhan: r.unreceived, tongtien: r.cost, monchuacogia: r.unpriced, montre: lateness(r.dues, today()).late, duyet: APPROVAL[r.approval?.state],
      },
      find: [`#${r.id}`, ...Object.values(r.header), REQUEST_STATUS[shownStatus(r)], ...r.items],
    })) }),
    request: ({ request }) => {
      if (!requests().some((r) => r.id === request)) return { rows: [], note: `Không có phiếu số ${request}.` };
      const { id, header, lines, sentAt, receipts, orders } = store.getRequest(request);
      const { title, project, requester, department, date, deliveryDate, number, contract } = header;
      return { head: { phieu: id, ten: title, duan: project, nguoidenghi: requester, bophan: department, ngaylap: date, canngay: deliveryDate, so: number, hopdong: contract, trangthai: sentAt ? 'đã gửi mua hàng' : 'đang soạn' }, rows: lines.filter((l) => l.name).map((l) => ({ show: lineRow(l, header, receipts, orders, lines) })) };
    },
    stock: async () => {
      const s = await getStock();
      if (!s.connected) return { rows: [], note: 'Hiện không đọc được tồn kho.' };
      const name = new Map(s.stocks.map((x) => [x.id, x.name]));
      const lost = s.stocks.filter((x) => x.on && !x.connected).map((x) => x.name);
      const several = s.stocks.filter((x) => x.on).length > 1;
      const note = [several && 'Mỗi hàng là số tồn ở một kho.', lost.length > 0 && `Chưa đọc được ${lost.join(', ')} nên số tồn có thể chưa đủ.`].filter(Boolean).join(' ');
      return { note, rows: s.items.map((i) => ({ show: { kho: several ? name.get(i.stock) : '', mon: i.name, ma: i.code, hang: i.brand, tonkho: i.qty, donvi: i.unit, thung: i.boxes.join(', '), ghichu: i.note, laysonhap: i.fromReceived } })) };
    },
    history: () => ({ rows: store.history().map((x) => ({ show: { ngay: x.date, phieu: x.requestId, duan: x.project, mon: x.name, hang: x.brand, ma: x.code, soluong: x.total, donvi: x.unit, dongia: x.price || null, kieugia: x.bundle ? 'theo bộ' : '', nhacungcap: x.supplier } })) }),
    to_buy: () => ({ rows: store.toBuy().map((x) => ({ show: { phieu: x.requestId, duan: x.project, bophan: x.department, id: x.variantId, mon: x.name, hang: x.brand, ma: x.code, conthieu: x.left, donvi: x.unit, canngay: x.due, trangthai: LINE_STATUS[x.status], dondathang: x.orders.map((o) => o.number).join(', '), nhacungcaphen: x.promised, nhacungcap: x.supplier } })) }),
    orders: () => ({ rows: store.orders.list().flatMap((o) => o.lines.map((x) => ({ show: {
      don: o.number, nhacungcap: o.supplier, ngaydat: o.date, hengiao: o.due, trangthai: o.status === 'waiting' && o.due && o.due < today() ? 'quá hẹn' : ORDER_STATUS[o.status], phieu: x.requestId, duan: x.project,
      mon: x.name, hang: x.brand, ma: x.code, soluong: x.qty, donvi: x.unit, dave: x.arrived, dongia: x.price || null, luuy: x.changes.join('; '),
    } }))) }),
  };

  /** Trả về { what, label, rows, text }: text là phần gửi cho AI, rows là số hàng đã gửi. */
  return async ({ what, words, request }) => {
    const kind = KINDS[what];
    const asked = { loai: what, ...(what === 'request' ? { phieu: request } : {}), ...(words && { tukhoa: words }) };
    const label = what === 'request' ? `Phiếu #${request}` : `${kind.label}${words ? ` "${words}"` : ''}`;
    if (!allowed(kind.path)) return { what, label, rows: 0, text: JSON.stringify({ ...asked, ghichu: 'Người dùng không có quyền xem loại dữ liệu này.' }) };
    const { rows, head, note } = await read[what]({ request });
    const { rows: hits, near } = search(rows, words);
    const out = [];
    let size = 0;
    for (const { show } of hits.slice(0, MAX_ROWS)) {
      const row = tidy(show);
      size += JSON.stringify(row).length;
      if (size > MAX_CHARS) break;
      out.push(row);
    }
    const about = [note, near && 'Không hàng nào khớp đủ từ khóa, đây là các hàng gần đúng.', out.length < hits.length && `Mới gửi ${out.length} trên ${hits.length} hàng, hãy tra hẹp hơn hoặc nói rõ là chưa xem hết.`, !hits.length && what !== 'request' && 'Không tìm thấy.'].filter(Boolean).join(' ');
    return { what, label, rows: out.length, text: JSON.stringify({ ...asked, ...(head && { dauphieu: tidy(head) }), tong: hits.length, ...(about && { ghichu: about }), hang: out }) };
  };
}

/** Mọi mã trong danh mục, để biết thiết bị AI soạn đã có chưa. */
export const catalogCodes = (devices) => new Map(devices.flatMap((d) => d.variants.filter((v) => v.code).map((v) => [codeKey(v.code), nameOf(d, v)])));
