import { HttpError } from './db.js';
import { isPending, markOrdered, placeOrders, statusOf, total } from '../public/status.js';

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
/** Ngày có thật dạng yyyy-mm-dd: 30/02 thì không nhận. */
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const round = (n) => Math.round(n * 1e6) / 1e6;
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12 ? round(v) : NaN);
const MAX_LINES = 500;
const KEPT = ['name', 'code', 'brand', 'spec', 'unit', 'image', 'link'];
const NUMBER = /^DH(\d{4})-(\d+)$/i;

/**
 * Đơn đặt hàng gửi nhà cung cấp. Mỗi dòng của đơn lấy từ một dòng phiếu (requestId, line) và giữ nguyên nội dung lúc đặt:
 * phiếu sửa hay xóa về sau thì đơn không đổi, chỉ báo chỗ lệch. Số đã về không ghi trong đơn mà tính từ cột "Đã về" của phiếu.
 * had: số đã về, need: số cần của dòng phiếu lúc đặt.
 * readRequest: đọc một phiếu, null nếu đã xóa; saveRequest: ghi lại các dòng của phiếu.
 */
export function createOrders({ db, tx, readRequest, saveRequest }) {
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, cancelled_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT ''
  )`);
  const orderOf = (r) => ({ id: r.id, version: r.version, cancelledAt: r.cancelled_at, createdAt: r.created_at, createdBy: r.created_by, ...JSON.parse(r.body) });
  const readAll = () => db.prepare('SELECT * FROM orders ORDER BY id').all().map(orderOf);

  /** Các đơn chưa hủy của từng dòng phiếu, đơn cũ đứng trước: số phiếu → mã dòng → [đơn]. */
  function book() {
    const out = new Map();
    for (const { id, number, supplier, due, lines, cancelledAt } of readAll()) {
      if (cancelledAt) continue;
      for (const { requestId, line, qty, had } of lines) {
        if (!out.has(requestId)) out.set(requestId, new Map());
        const at = out.get(requestId);
        if (!at.has(line)) at.set(line, []);
        at.get(line).push({ id, number, supplier, due, qty, had });
      }
    }
    return out;
  }
  /** Phần đã đặt theo đơn của từng dòng: mã dòng → { list, open, rest }. Dòng không có trong đơn nào thì không có mặt. */
  const of = (request, map = book()) => {
    const at = map.get(request.id);
    return at ? Object.fromEntries(request.lines.filter((l) => at.has(l.uid)).map((l) => [l.uid, placeOrders(l, at.get(l.uid))])) : {};
  };

  /** Đơn kèm số đã về, chỗ lệch với phiếu và trạng thái. */
  function view(order, map, requests = new Map()) {
    const lines = order.lines.map((x) => {
      if (!requests.has(x.requestId)) requests.set(x.requestId, readRequest(x.requestId));
      const request = requests.get(x.requestId);
      const l = request?.lines.find((y) => y.uid === x.line);
      const list = l && !order.cancelledAt ? placeOrders(l, map.get(x.requestId)?.get(x.line) || []).list : [];
      const at = list.findIndex((o) => o.id === order.id);
      const arrived = list[at]?.arrived || 0;
      // Đơn đặt trước của cùng dòng còn thiếu thì hàng về tính cho đơn đó trước.
      const ahead = list.slice(0, Math.max(0, at)).filter((o) => o.arrived < o.qty).map((o) => o.number);
      const changes = !request ? [`Phiếu #${x.requestId} đã bị xóa`] : !l ? [`Món này không còn trong phiếu #${x.requestId}`] : [
        KEPT.slice(0, 5).some((k) => l[k] !== x[k]) && `Phiếu #${x.requestId} đã đổi thành: ${[l.name, l.brand, l.code, l.spec, l.unit].filter(Boolean).join(' · ')}`,
        total(l) !== x.need && `Phiếu #${x.requestId} đổi số lượng từ ${x.need} thành ${total(l)}`].filter(Boolean);
      return { ...x, project: request?.header.project ?? x.project, arrived, ahead, issued: l?.issued || 0, arrivedOn: l?.actualDate || '', gone: !l, changes };
    });
    const live = lines.filter((x) => !x.gone);
    const done = live.length > 0 && live.every((x) => x.arrived >= x.qty);
    return {
      ...order, lines, status: order.cancelledAt ? 'cancelled' : done ? 'done' : 'waiting',
      cost: lines.reduce((n, x) => n + Math.round(x.price * x.qty), 0), unpriced: lines.filter((x) => !(x.price > 0)).length,
    };
  }

  const nextNumber = (date) => {
    const year = date.slice(0, 4);
    const used = readAll().map((o) => NUMBER.exec(o.number)).filter((m) => m?.[1] === year).map((m) => Number(m[2]));
    return `DH${year}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
  };
  /** Phần đầu của đơn. id: đơn đang sửa, để số đơn của chính nó không tính là trùng. */
  function head(input, id = 0) {
    const date = text(input.date, 20);
    if (!isDay(date)) throw new HttpError(400, 'Hãy chọn ngày đặt.');
    const due = text(input.due, 20);
    if (due && !isDay(due)) throw new HttpError(400, 'Ngày hẹn giao không hợp lệ.');
    if (due && due < date) throw new HttpError(400, 'Ngày hẹn giao đang trước ngày đặt.');
    const supplier = text(input.supplier);
    if (!supplier) throw new HttpError(400, 'Hãy ghi nhà cung cấp.');
    const number = text(input.number, 60) || nextNumber(date);
    if (readAll().some((o) => o.id !== id && o.number.toLowerCase() === number.toLowerCase())) throw new HttpError(409, `Đã có đơn số "${number}". Hãy đặt số khác.`);
    return { number, date, supplier, due, note: text(input.note, 2000) };
  }
  function getRow(id, version) {
    const r = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    if (!r) throw new HttpError(404, 'Không tìm thấy đơn này.');
    if (version !== undefined && Number(version) !== r.version) throw new HttpError(409, 'Đơn này vừa được sửa ở nơi khác. Hãy tải lại trang.');
    return orderOf(r);
  }
  /** Ghi hoặc bỏ dấu "Đã đặt" theo phần đã đặt của các dòng nằm trong đơn. Dòng đánh dấu tay, không có đơn, thì không đụng tới. */
  function mark(request, lines) {
    const placed = of(request);
    let changed = false;
    for (const l of lines) {
      const note = markOrdered(l.note, placed[l.uid]?.rest === 0);
      if (note !== l.note) { l.note = note; changed = true; }
    }
    return changed;
  }

  return {
    of,
    book,
    nextNumber,
    list() {
      const [map, requests] = [book(), new Map()];
      return readAll().reverse().map((o) => view(o, map, requests));
    },
    get: (id) => view(getRow(id), book()),
    /** Dòng đang có trong đơn thì dấu "Đã đặt" theo đúng số đã đặt, không theo chữ người dùng gõ. Gọi trước khi ghi phiếu. */
    keepMarks(request) {
      const placed = of(request);
      mark(request, request.lines.filter((l) => placed[l.uid]));
    },
    /** input.lines: [{ requestId, uid, qty, price }]. Ghi hết hoặc không ghi gì. */
    create(input, user) {
      const picked = Array.isArray(input.lines) ? input.lines : [];
      if (!picked.length) throw new HttpError(400, 'Chưa chọn món nào.');
      if (picked.length > MAX_LINES) throw new HttpError(400, `Một đơn chứa tối đa ${MAX_LINES} dòng.`);
      if (new Set(picked.map((x) => `${x?.requestId}|${x?.uid}`)).size < picked.length) throw new HttpError(400, 'Có món bị chọn hai lần.');
      return tx(() => {
        const info = head(input);
        const requests = new Map();
        const lines = picked.map((x) => {
          const id = Number(x?.requestId);
          if (!requests.has(id)) { const r = readRequest(id); requests.set(id, r && { ...r, placed: of(r) }); }
          const request = requests.get(id);
          const l = request?.lines.find((y) => y.uid === x.uid);
          if (!l || !request.sentAt) throw new HttpError(409, `Phiếu #${id} vừa thay đổi. Danh sách đã được tải lại, hãy chọn lại.`);
          const placed = request.placed[l.uid];
          if (!isPending(l) || (placed ? !(placed.rest > 0) : statusOf(l) === 'ordered')) throw new HttpError(409, `"${l.name}" ở phiếu #${id} đã được đặt hoặc đã về đủ.`);
          const [qty, price] = [amount(x.qty), amount(x.price ?? 0)];
          if (!(qty > 0)) throw new HttpError(400, `"${l.name}": số lượng đặt phải lớn hơn 0.`);
          if (Number.isNaN(price)) throw new HttpError(400, `"${l.name}": đơn giá không hợp lệ.`);
          return { requestId: id, line: l.uid, qty, price, had: l.issued, need: total(l), project: request.header.project, ...Object.fromEntries(KEPT.map((k) => [k, l[k] || ''])) };
        });
        const { lastInsertRowid } = db.prepare('INSERT INTO orders (body, created_at, created_by) VALUES (?,?,?)').run(JSON.stringify({ ...info, lines }), new Date().toISOString(), user?.name || '');
        for (const request of requests.values()) {
          const mine = lines.filter((x) => x.requestId === request.id);
          const touched = request.lines.filter((l) => mine.some((x) => x.line === l.uid));
          let changed = mark(request, touched);
          for (const l of touched) {
            // Giá và nhà cung cấp cũng ghi vào phiếu để tính chi phí. Dòng chia nhiều đơn thì chỉ điền chỗ còn trống.
            const { price } = mine.find((x) => x.line === l.uid);
            const whole = !request.placed[l.uid] && markOrdered(l.note, true) === l.note;
            if (price > 0 && price !== l.price && (whole || !(l.price > 0))) { l.price = price; changed = true; }
            if (info.supplier !== l.supplier && (whole || !l.supplier)) { l.supplier = info.supplier; changed = true; }
          }
          if (changed) saveRequest(request);
        }
        return view(getRow(Number(lastInsertRowid)), book());
      });
    },
    /** Sửa phần đầu của đơn: số đơn, ngày, nhà cung cấp, ngày hẹn, ghi chú. Các món thì không sửa, đặt nhầm thì hủy đơn. */
    update(id, input) {
      return tx(() => {
        const order = getRow(id, input.version ?? NaN);
        if (order.cancelledAt) throw new HttpError(409, 'Đơn đã hủy nên không sửa được.');
        db.prepare('UPDATE orders SET body=?, version=version+1 WHERE id=?').run(JSON.stringify({ ...head(input, id), lines: order.lines }), id);
        return view(getRow(id), book());
      });
    },
    /** Hủy đơn: các món chưa về trở lại "Chưa mua". Đơn vẫn còn để xem lại. */
    cancel(id, { version }) {
      return tx(() => {
        const order = getRow(id, version ?? NaN);
        if (order.cancelledAt) throw new HttpError(409, 'Đơn này đã hủy rồi.');
        if (view(order, book()).status === 'done') throw new HttpError(409, 'Đơn đã về đủ nên không hủy được.');
        db.prepare('UPDATE orders SET cancelled_at=?, version=version+1 WHERE id=?').run(new Date().toISOString(), id);
        for (const requestId of new Set(order.lines.map((x) => x.requestId))) {
          const request = readRequest(requestId);
          const uids = new Set(order.lines.filter((x) => x.requestId === requestId).map((x) => x.line));
          if (request && mark(request, request.lines.filter((l) => uids.has(l.uid)))) saveRequest(request);
        }
        return view(getRow(id), book());
      });
    },
  };
}
