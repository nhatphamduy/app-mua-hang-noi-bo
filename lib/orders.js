import { HttpError } from './db.js';
import { inSetPrice, membersOf, setBundled, setKey, setName } from '../public/sets.js';
import { isPending, lacksPrice, markOrdered, placeOrders, statusOf, total } from '../public/status.js';

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
/** Ngày có thật dạng yyyy-mm-dd: 30/02 thì không nhận. */
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const round = (n) => Math.round(n * 1e6) / 1e6;
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12 ? round(v) : NaN);
const MAX_LINES = 500;
const MAX_EDITS = 50;
const KEPT = ['name', 'code', 'brand', 'spec', 'unit', 'image', 'link'];
const NUMBER = /^DH(\d{4})-(\d+)$/i;

/**
 * Đơn đặt hàng gửi nhà cung cấp. Mỗi dòng của đơn lấy từ một dòng phiếu (requestId, line) và giữ nguyên nội dung lúc đặt:
 * phiếu sửa hay xóa về sau thì đơn không đổi, chỉ báo chỗ lệch. Số đã về không ghi trong đơn mà tính từ cột "Đã về" của phiếu.
 * had: số đã về, need: số cần của dòng phiếu lúc đặt.
 * readRequest: đọc một phiếu, null nếu đã xóa (trashed: lấy cả phiếu trong thùng rác, để lấy lại phiếu thì dấu đã đặt vẫn đúng với đơn); saveRequest: ghi lại các dòng của phiếu.
 */
export function createOrders({ db, tx, readRequest, saveRequest }) {
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, cancelled_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT ''
  )`);
  const setOf = (x) => (x.set ? `${x.requestId}|${x.set}` : '');
  /** Món của một bộ đứng liền nhau, động cơ đứng đầu. */
  function gather(lines) {
    const sets = Map.groupBy(lines, setOf);
    return lines.filter((x) => !x.set || sets.get(setOf(x)).find((y) => y.lead) === x || !sets.get(setOf(x)).some((y) => y.lead)).flatMap((x) => (x.lead ? [x, ...sets.get(setOf(x)).filter((y) => y !== x)] : [x]));
  }
  /**
   * Bộ ghi một giá chung thì cả bộ phải nằm trong một đơn: một giá không chia cho hai đơn được, và về thiếu món nào thì vẫn biết bộ đó chưa đủ.
   * Món lấy từ kho, đã về hay đã ở đơn khác từ trước thì không cần đặt nữa. before: các dòng của đơn trước khi sửa.
   */
  function checkBundles(lines, before = []) {
    for (const [key, list] of Map.groupBy(lines.filter((x) => x.set), setOf)) {
      if (!list.some((x) => x.bundled)) continue;
      const lead = list.find((x) => x.lead);
      const request = readRequest(list[0].requestId);
      const members = request ? request.lines.filter((l) => l.set && `${request.id}|${l.set}` === key) : [];
      const name = setName(lead || members.find((l) => l.lead) || list[0]);
      const other = `Hãy đưa cả bộ vào đơn, hoặc chuyển sang "Giá từng món".`;
      if (!lead) throw new HttpError(409, `"${name}" ở phiếu #${list[0].requestId} đang ghi giá cả bộ nhưng đơn không có động cơ. ${other}`);
      const placed = request ? of(request) : {};
      const lack = members.filter((l) => !list.some((x) => x.line === l.uid) && isPending(l) && (before.some((x) => x.requestId === lead.requestId && x.line === l.uid) || !(placed[l.uid] && !(placed[l.uid].rest > 0))));
      if (lack.length) throw new HttpError(409, `"${name}" ở phiếu #${lead.requestId} đang ghi giá cả bộ mà đơn thiếu ${lack.map((l) => l.code || l.name).join(', ')}. ${other}`);
      const odd = list.find((x) => x.need === lead.need && x.qty !== lead.qty);
      if (odd) throw new HttpError(409, `"${name}" ghi giá cả bộ nên các món phải đặt cùng số lượng: động cơ ${lead.qty}, ${odd.code || odd.name} ${odd.qty}.`);
    }
    for (const x of lines) if (inSetPrice(x)) x.price = 0;
    return lines;
  }
  /** Phiếu ghi cùng kiểu giá với đơn. Trả về mã các dòng vừa đổi kiểu, để giá của đơn được ghi đè vào. */
  function matchBundles(request, lines) {
    const changed = new Set();
    for (const x of lines) {
      const l = x.set && request.lines.find((y) => y.uid === x.line && y.set);
      if (!l || Boolean(l.bundled) === Boolean(x.bundled)) continue;
      const members = membersOf(request.lines, l);
      setBundled(members, Boolean(x.bundled));
      for (const m of members) changed.add(m.uid);
    }
    return changed;
  }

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

  /** Thông tin món ở phiếu đã khác lúc đặt, thường là vì thiết bị vừa được sửa. */
  const stale = (l, x) => KEPT.slice(0, 5).some((k) => l[k] !== x[k]);
  /** Đơn kèm số đã về, chỗ lệch với phiếu và trạng thái. */
  function view(order, map, requests = new Map()) {
    const lines = order.lines.map((x) => {
      if (!requests.has(x.requestId)) requests.set(x.requestId, readRequest(x.requestId));
      const request = requests.get(x.requestId);
      const l = request?.lines.find((y) => y.uid === x.line);
      const { list, rest } = l && !order.cancelledAt ? placeOrders(l, map.get(x.requestId)?.get(x.line) || []) : { list: [], rest: 0 };
      const at = list.findIndex((o) => o.id === order.id);
      const arrived = list[at]?.arrived || 0;
      // Đơn đặt trước của cùng dòng còn thiếu thì hàng về tính cho đơn đó trước.
      const ahead = list.slice(0, Math.max(0, at)).filter((o) => o.arrived < o.qty).map((o) => o.number);
      const changes = !request ? [`Phiếu #${x.requestId} đã bị xóa`] : !l ? [`Món này không còn trong phiếu #${x.requestId}`] : [
        stale(l, x) && `Phiếu #${x.requestId} đã đổi thành: ${[l.name, l.brand, l.code, l.spec, l.unit].filter(Boolean).join(' · ')}`,
        total(l) !== x.need && `Phiếu #${x.requestId} đổi số lượng từ ${x.need} thành ${total(l)}`].filter(Boolean);
      return { ...x, project: request?.header.project ?? x.project, requester: request?.header.requester || '', arrived, rest, ahead, issued: l?.issued || 0, arrivedOn: l?.actualDate || '', arrivals: l?.arrivals || [], ...(x.set ? { setKey: l?.set ? setKey(membersOf(request.lines, l)) : '', setName: setName(order.lines.find((y) => y.lead && setOf(y) === setOf(x)) || (l?.set ? membersOf(request.lines, l)[0] : x)) } : {}), gone: !l, stale: Boolean(l) && stale(l, x), changes };
    });
    const live = lines.filter((x) => !x.gone);
    const done = live.length > 0 && live.every((x) => x.arrived >= x.qty);
    return {
      ...order, lines, status: order.cancelledAt ? 'cancelled' : done ? 'done' : 'waiting',
      cost: lines.reduce((n, x) => n + Math.round(x.price * x.qty), 0), unpriced: lines.filter((x) => (x.bundled ? lacksPrice(x) : !(x.price > 0))).length,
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

  /** Danh sách món người dùng gửi lên: có món, không quá nhiều, không món nào lặp. */
  function picks(input) {
    const picked = Array.isArray(input) ? input : [];
    if (!picked.length) throw new HttpError(400, 'Chưa chọn món nào.');
    if (picked.length > MAX_LINES) throw new HttpError(400, `Một đơn chứa tối đa ${MAX_LINES} dòng.`);
    if (new Set(picked.map((x) => `${x?.requestId}|${x?.uid}`)).size < picked.length) throw new HttpError(400, 'Có món bị chọn hai lần.');
    return picked;
  }
  function amounts(x, name) {
    const [qty, price] = [amount(x.qty), amount(x.price ?? 0)];
    if (!(qty > 0)) throw new HttpError(400, `"${name}": số lượng đặt phải lớn hơn 0.`);
    if (Number.isNaN(price)) throw new HttpError(400, `"${name}": đơn giá không hợp lệ.`);
    return { qty, price };
  }
  /** Lấy một dòng phiếu còn phải mua vào đơn. requests: các phiếu đã đọc trong lượt này, kèm phần đã đặt lúc đọc. */
  function takeLine(x, requests) {
    const id = Number(x?.requestId);
    if (!requests.has(id)) { const r = readRequest(id); requests.set(id, r && { ...r, placed: of(r) }); }
    const request = requests.get(id);
    const l = request?.lines.find((y) => y.uid === x.uid);
    if (!l || !request.sentAt) throw new HttpError(409, `Phiếu #${id} vừa thay đổi. Danh sách đã được tải lại, hãy chọn lại.`);
    const placed = request.placed[l.uid];
    if (!isPending(l) || (placed ? !(placed.rest > 0) : statusOf(l) === 'ordered')) throw new HttpError(409, `"${l.name}" ở phiếu #${id} đã được đặt hoặc đã về đủ.`);
    return { requestId: id, line: l.uid, ...amounts(x, l.name), ...(l.set ? { set: l.set, lead: l.lead, bundled: Boolean(x.bundled ?? l.bundled) } : {}), had: l.issued, need: total(l), project: request.header.project, ...Object.fromEntries(KEPT.map((k) => [k, l[k] || ''])) };
  }
  /** Ghi giá và nhà cung cấp của đơn vào dòng phiếu để tính chi phí. overwrite: đè giá đang có; không thì chỉ điền chỗ còn trống. */
  function fillCost(l, { price, supplier }, overwrite) {
    const next = { price: price > 0 && (overwrite || !(l.price > 0)) ? price : l.price, supplier: supplier && (overwrite || !l.supplier) ? supplier : l.supplier };
    const changed = next.price !== l.price || next.supplier !== l.supplier;
    Object.assign(l, next);
    return changed;
  }

  const same = (x, line) => x.requestId === line.requestId && x.line === line.line;
  const money = (n) => (n > 0 ? `${n.toLocaleString('vi-VN')} đ` : 'chưa có');
  /** Các món mới của một đơn đang sửa, kèm lời kể đã đổi gì. Món đã về thì không bỏ được và không giảm xuống dưới số đã về. */
  function editLines(order, items) {
    const now = view(order, book()).lines;
    const requests = new Map();
    const changes = [];
    const name = (x) => `${[x.name, x.code].filter(Boolean).join(' ')} (phiếu #${x.requestId})`;
    const lines = picks(items).map((x) => {
      const old = now.find((y) => y.requestId === Number(x?.requestId) && y.line === x.uid);
      if (!old) {
        const added = takeLine(x, requests);
        changes.push(`Thêm ${name(added)}: ${added.qty} ${added.unit}`.trim());
        return added;
      }
      const { qty, price } = amounts(x, old.name);
      if (qty < old.arrived) throw new HttpError(409, `"${old.name}" ở phiếu #${old.requestId} đã về ${old.arrived}, không giảm xuống dưới số này được.`);
      if (qty !== old.qty) changes.push(`${name(old)}: số lượng ${old.qty} thành ${qty}`);
      const bundled = Boolean(old.set) && Boolean(x.bundled ?? old.bundled);
      if (old.lead && bundled !== Boolean(old.bundled)) changes.push(`${setName(old)} (phiếu #${old.requestId}): đổi sang ${bundled ? 'giá cả bộ' : 'giá từng món'}`);
      if (price !== old.price && !(bundled && !old.lead)) changes.push(`${name(old)}: đơn giá ${money(old.price)} thành ${money(price)}`);
      const kept = order.lines.find((y) => same(y, old));
      // Sửa số lượng là đã xem phiếu đổi gì, nên từ đây so với số cần hiện tại.
      const l = qty !== old.qty && readRequest(old.requestId)?.lines.find((y) => y.uid === old.line);
      return { ...kept, qty, price, ...(old.set ? { bundled } : {}), need: l ? total(l) : kept.need };
    });
    for (const x of now.filter((y) => !lines.some((l) => same(l, y)))) {
      if (x.arrived > 0) throw new HttpError(409, `"${x.name}" ở phiếu #${x.requestId} đã về ${x.arrived} nên không bỏ được. Hãy giảm số lượng đặt xuống ${x.arrived}.`);
      changes.push(`Bỏ ${name(x)}: ${x.qty} ${x.unit}`.trim());
    }
    return { lines: gather(checkBundles(lines, order.lines)), changes };
  }
  /** Lấy lại tên, mã, hãng, quy cách của các món theo phiếu bây giờ. Số lượng, giá giữ nguyên. */
  function renew(order) {
    const changes = [];
    const lines = order.lines.map((x) => {
      const l = readRequest(x.requestId)?.lines.find((y) => y.uid === x.line);
      if (!l || !stale(l, x)) return x;
      changes.push(`${[x.name, x.code].filter(Boolean).join(' ')} thành ${[l.name, l.brand, l.code, l.spec, l.unit].filter(Boolean).join(' · ')} (phiếu #${x.requestId})`);
      return { ...x, ...Object.fromEntries(KEPT.map((k) => [k, l[k] || ''])) };
    });
    return { lines, changes };
  }
  /** Số đã về của các đơn khác có chung dòng với đơn này. Sửa đơn này không được làm số đó nhảy sang đơn khác. */
  function othersArrived(id, lines) {
    const map = book();
    return lines.flatMap((x) => {
      const l = readRequest(x.requestId, true)?.lines.find((y) => y.uid === x.line);
      return l ? placeOrders(l, map.get(x.requestId)?.get(x.line) || []).list.filter((o) => o.id !== id).map((o) => ({ ...o, name: x.name })) : [];
    });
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
      const picked = picks(input.lines);
      return tx(() => {
        const info = head(input);
        const requests = new Map();
        const lines = gather(checkBundles(picked.map((x) => takeLine(x, requests))));
        const { lastInsertRowid } = db.prepare('INSERT INTO orders (body, created_at, created_by) VALUES (?,?,?)').run(JSON.stringify({ ...info, lines }), new Date().toISOString(), user?.name || '');
        for (const request of requests.values()) {
          const mine = lines.filter((x) => x.requestId === request.id);
          const touched = request.lines.filter((l) => mine.some((x) => x.line === l.uid));
          let changed = mark(request, touched);
          const switched = matchBundles(request, mine);
          if (switched.size) changed = true;
          for (const l of touched) {
            // Giá và nhà cung cấp cũng ghi vào phiếu để tính chi phí. Dòng chia nhiều đơn thì chỉ điền chỗ còn trống.
            const { price } = mine.find((x) => x.line === l.uid);
            const whole = !request.placed[l.uid] && markOrdered(l.note, true) === l.note;
            if (fillCost(l, { price, supplier: info.supplier }, whole || switched.has(l.uid))) changed = true;
          }
          if (changed) saveRequest(request);
        }
        return view(getRow(Number(lastInsertRowid)), book());
      });
    },
    /**
     * Sửa đơn: phần đầu, và các món nếu có input.items: [{ requestId, uid, qty, price }] là toàn bộ món của đơn sau khi sửa.
     * Phiếu theo đơn: món bỏ ra hay giảm số thì phần thiếu trở lại "Chưa mua"; giá, nhà cung cấp vừa đổi thì ghi lại vào phiếu.
     * Ghi hết hoặc không ghi gì.
     */
    update(id, input, user) {
      return tx(() => {
        const order = getRow(id, input.version ?? NaN);
        if (order.cancelledAt) throw new HttpError(409, 'Đơn đã hủy nên không sửa được.');
        const info = head(input, id);
        const { lines, changes } = input.refresh ? renew(order) : input.items === undefined ? { lines: order.lines, changes: [] } : editLines(order, input.items);
        const all = [...order.lines, ...lines.filter((x) => !order.lines.some((y) => same(x, y)))];
        const before = othersArrived(id, all);
        // edits: các lần sửa món hay giá, để biết file đã gửi nhà cung cấp có còn đúng không.
        const edits = [...(order.edits || []), ...(changes.length ? [{ at: new Date().toISOString(), by: user?.name || '', changes }] : [])].slice(-MAX_EDITS);
        db.prepare('UPDATE orders SET body=?, version=version+1 WHERE id=?').run(JSON.stringify({ ...info, lines, ...(edits.length ? { edits } : {}) }), id);
        const moved = othersArrived(id, all).find((o, i) => o.arrived !== before[i].arrived);
        if (moved) throw new HttpError(409, `"${moved.name}" còn nằm trong đơn ${moved.number} đã có hàng về, sửa ở đây thì số về của đơn đó bị lệch. Hãy sửa ở đơn ${moved.number} hoặc tạo đơn mới.`);
        for (const requestId of new Set(all.map((x) => x.requestId))) {
          const request = readRequest(requestId, true);
          if (!request) continue;
          const placed = of(request);
          const mine = all.filter((x) => x.requestId === requestId).map((x) => ({ l: request.lines.find((l) => l.uid === x.line), old: order.lines.find((y) => same(x, y)), now: lines.find((y) => same(x, y)) })).filter((x) => x.l);
          let changed = changes.length > 0 && mark(request, mine.map((x) => x.l));
          const switched = matchBundles(request, mine.filter((x) => x.now).map((x) => x.now));
          if (switched.size) changed = true;
          for (const { l, old, now } of mine) {
            if (!now) continue;
            const price = now.price === old?.price && !switched.has(l.uid) ? 0 : now.price;
            const supplier = old && info.supplier === order.supplier ? '' : info.supplier;
            // Dòng chỉ nằm trong đơn này thì phiếu theo đơn. Chia nhiều đơn thì chỉ sửa khi phiếu đang ghi đúng giá trị cũ của đơn này.
            const only = placed[l.uid]?.list.length === 1;
            if (fillCost(l, { price }, only || switched.has(l.uid) || l.price === old?.price)) changed = true;
            if (fillCost(l, { supplier }, only || l.supplier === order.supplier)) changed = true;
          }
          if (changed) saveRequest(request);
        }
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
          const request = readRequest(requestId, true);
          const uids = new Set(order.lines.filter((x) => x.requestId === requestId).map((x) => x.line));
          if (request && mark(request, request.lines.filter((l) => uids.has(l.uid)))) saveRequest(request);
        }
        return view(getRow(id), book());
      });
    },
  };
}
