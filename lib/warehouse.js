// Sổ kho: hàng nhập, yêu cầu xuất và số còn trong kho. Chỉ có số lượng, không có giá.
import { HttpError } from './db.js';
import { codeKey, fold } from './stock.js';
import { nameOf } from '../public/match.js';
import { fromStock, projectKey, total } from '../public/status.js';
import { unitKey } from '../public/units.js';
import { samePaper } from '../public/receive-plan.js';
import { isDay } from './orders.js';

const MAX_LINES = 500;
const KEEP_KEYS_MS = 30 * 864e5;
const round = (n) => Math.round(n * 1e6) / 1e6;
const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e9 ? round(v) : 0);
/** Giờ cần hàng: giờ trên máy người ghi, không kèm múi giờ. */
const isMoment = (v) => /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v) && isDay(v.slice(0, 10));
/** So chữ theo thứ tự tiếng Việt. Dùng chung một bộ so: localeCompare dựng lại mỗi lần gọi nên chậm hẳn khi có vài nghìn dòng. */
const ABC = new Intl.Collator('vi').compare;
const FACTS = ['name', 'code', 'brand', 'spec', 'unit'];

/**
 * Hàng về là một lô: số lượng, ngày về, dự án. Xuất thì trừ vào lô về trước, nên phiếu xuất ghi được ngày về và số nhập của từng món.
 * Không có dòng nào bị xóa: hủy phiếu chỉ là đánh dấu đã hủy, số còn luôn tính lại từ sổ nên không lệch được.
 * projectNow(tên): tên đang dùng của dự án, khi màn hình còn mở theo tên cũ.
 * arrive([{ requestId, uid, from, add, day }]): ghi "Về" vào phiếu mua, chạy trong cùng một lượt ghi với sổ kho. sidOf: mã ẩn đang dùng của một mã ẩn.
 */
export function createWarehouse({ db, tx: write, catalog, sidOf, readRequest, allRequests, arrive, closedProjects, projectNow = (name) => name }) {
  // stock_in.kind: 'in' là hàng về, 'open' là tồn đầu lấy từ Google Sheet (source: kho nào). stock_lots.added: số đã ghi thêm vào "Về" của phiếu mua khi nhập lô này.
  // stock_in_edits: mỗi lần sửa phiếu nhập một dòng; changes: [{ ids: các lô, name, code, unit, from, to }].
  // stock_out.state: wait là đang chờ thủ kho, done là đã xuất, cancel là đã hủy. stock_picks: lô nào bị trừ bao nhiêu khi xuất.
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_in (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      by_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT NOT NULL DEFAULT '', cancelled_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS stock_lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT, in_id INTEGER NOT NULL, project TEXT NOT NULL DEFAULT '', sid TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', qty REAL NOT NULL,
      request_id INTEGER, line TEXT NOT NULL DEFAULT '', added REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS stock_out (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL DEFAULT '', taker TEXT NOT NULL DEFAULT '', need_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      by_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL, state TEXT NOT NULL,
      done_at TEXT NOT NULL DEFAULT '', done_day TEXT NOT NULL DEFAULT '', done_by TEXT NOT NULL DEFAULT '', ended_at TEXT NOT NULL DEFAULT '', ended_by TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS stock_out_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, out_id INTEGER NOT NULL, project TEXT NOT NULL DEFAULT '', sid TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', qty REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_picks (line_id INTEGER NOT NULL, lot_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (line_id, lot_id));
    CREATE TABLE IF NOT EXISTS stock_in_edits (
      id INTEGER PRIMARY KEY AUTOINCREMENT, in_id INTEGER NOT NULL, at TEXT NOT NULL, by_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', user_id INTEGER, changes TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS stock_lots_in ON stock_lots(in_id);
    CREATE INDEX IF NOT EXISTS stock_out_lines_out ON stock_out_lines(out_id);
    CREATE INDEX IF NOT EXISTS stock_picks_lot ON stock_picks(lot_id);
  `);

  // Mỗi cửa sổ ghi kho mang một mã riêng. Mất mạng đúng lúc bấm thì trang không biết đã ghi chưa, bấm lại cũng mang mã đó nên không ghi hai lần.
  db.exec('CREATE TABLE IF NOT EXISTS stock_keys (key TEXT PRIMARY KEY, body TEXT NOT NULL, result TEXT NOT NULL, at INTEGER NOT NULL)');
  let turn = null;
  const tx = (fn) => write(() => {
    const out = fn();
    if (turn) {
      db.prepare('DELETE FROM stock_keys WHERE at<?').run(Date.now() - KEEP_KEYS_MS);
      db.prepare('INSERT INTO stock_keys VALUES (?,?,?,?)').run(turn.key, turn.body, JSON.stringify(out ?? null), Date.now());
    }
    return out;
  });
  /** Chạy một lượt ghi kho đúng một lần cho mỗi mã. body: dấu của nội dung gửi lên; cùng mã mà nội dung khác nghĩa là lần trước đã ghi rồi người dùng mới sửa. */
  function once({ key, body }, run) {
    if (!/^[0-9a-f]{32}$/.test(key || '')) return run();
    const old = db.prepare('SELECT body, result FROM stock_keys WHERE key=?').get(key);
    if (old && old.body !== body) throw new HttpError(409, 'Lần bấm trước đã ghi xong rồi. Hãy đóng cửa sổ này và xem lại phiếu vừa ghi.');
    if (old) return JSON.parse(old.result);
    turn = { key, body };
    try { return run(); } finally { turn = null; }
  }

  // supplier, slip: nhà cung cấp và số phiếu giao hàng của họ; photos: tên các file ảnh chụp phiếu đó.
  const have = new Set(db.prepare('PRAGMA table_info(stock_in)').all().map((c) => c.name));
  for (const [name, empty] of [['supplier', ''], ['slip', ''], ['photos', '[]']]) if (!have.has(name)) db.exec(`ALTER TABLE stock_in ADD COLUMN ${name} TEXT NOT NULL DEFAULT '${empty}'`);

  /** Hai lần ghi là cùng một món: cùng mã hàng trong danh mục, không nối danh mục thì cùng mã, tên, quy cách và đơn vị. */
  const itemKey = (x) => (x.sid ? `s:${sidOf(x.sid)}|${unitKey(x.unit)}` : `t:${codeKey(x.code)}|${fold(x.name)}|${fold(x.spec)}|${unitKey(x.unit)}`);
  const groupKey = (x) => `${itemKey(x)}|${projectKey(x.project)}`;

  /** Tra danh mục: theo mã ẩn, theo mã hàng khi chỉ một món mang mã đó. */
  function shelf() {
    const all = catalog().flatMap((d) => d.variants.map((v) => ({ sid: v.sid, image: v.image, name: nameOf(d, v), code: v.code, brand: v.brand, spec: v.spec, unit: d.unit })));
    const bySid = new Map(all.map((x) => [x.sid, x]));
    const byCode = Map.groupBy(all.filter((x) => codeKey(x.code)), (x) => codeKey(x.code));
    const find = (x) => {
      if (x.sid) return bySid.get(sidOf(x.sid)) || null;
      const same = byCode.get(codeKey(x.code)) || [];
      return same.length === 1 ? same[0] : same.find((y) => fold(y.name) === fold(x.name) && fold(y.spec) === fold(x.spec)) || null;
    };
    return { find };
  }

  /** Các lô còn hiệu lực kèm số còn, lô về trước đứng trước. */
  const lots = () => db.prepare(`
    SELECT l.*, i.day, i.kind, l.qty - COALESCE((SELECT SUM(p.qty) FROM stock_picks p JOIN stock_out_lines x ON x.id=p.line_id JOIN stock_out o ON o.id=x.out_id WHERE p.lot_id=l.id AND o.state='done'), 0) AS rest
    FROM stock_lots l JOIN stock_in i ON i.id=l.in_id WHERE i.cancelled_at='' ORDER BY i.day, l.id`).all().map(({ rest, ...x }) => ({ ...x, left: round(rest) }));
  const stockedOf = () => {
    const out = new Map();
    for (const l of db.prepare("SELECT l.request_id AS id, l.line, SUM(l.qty) AS qty FROM stock_lots l JOIN stock_in i ON i.id=l.in_id WHERE i.cancelled_at='' AND l.request_id IS NOT NULL GROUP BY 1, 2").all()) out.set(`${l.id}|${l.line}`, round(l.qty));
    return out;
  };
  const waitingLines = () => db.prepare("SELECT x.* FROM stock_out_lines x JOIN stock_out o ON o.id=x.out_id WHERE o.state='wait'").all();

  /** Hàng còn trong kho: mỗi món của mỗi dự án một dòng. */
  function rows() {
    const { find } = shelf();
    const groups = Map.groupBy(lots().filter((l) => l.left > 0), groupKey);
    const waits = Map.groupBy(waitingLines(), groupKey);
    return [...groups].map(([id, list]) => {
      const last = list.at(-1);
      const image = find(last)?.image || '';
      return {
        id, image, project: last.project, ...Object.fromEntries(FACTS.map((k) => [k, last[k]])), left: round(list.reduce((n, l) => n + l.left, 0)),
        waiting: round((waits.get(id) || []).reduce((n, x) => n + x.qty, 0)), days: [...new Set(list.map((l) => l.day))], places: [...new Set(list.map((l) => l.place).filter(Boolean))],
      };
    }).sort((a, b) => ABC(a.name, b.name) || ABC(a.code, b.code) || ABC(a.project, b.project));
  }

  const whoOf = (who, input) => {
    const name = who.user?.name || text(input.by, 100);
    if (!name) throw new HttpError(400, 'Hãy ghi tên người làm.');
    return { name, id: who.user?.id ?? null, role: who.role || '' };
  };
  const listOf = (input) => {
    const list = Array.isArray(input.lines) ? input.lines : [];
    if (!list.length) throw new HttpError(400, 'Chưa chọn món nào.');
    if (list.length > MAX_LINES) throw new HttpError(400, `Một phiếu chứa tối đa ${MAX_LINES} dòng.`);
    return list;
  };
  const addLot = db.prepare('INSERT INTO stock_lots (in_id, project, sid, name, code, brand, spec, unit, place, qty, request_id, line, added) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const putIn = (kind, source, day, note, who, { supplier = '', slip = '', photos = [] } = {}) => Number(db.prepare('INSERT INTO stock_in (kind, source, day, note, by_name, role, user_id, created_at, supplier, slip, photos) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(kind, source, day, note, who.name, who.role, who.id, new Date().toISOString(), supplier, slip, JSON.stringify(photos)).lastInsertRowid);
  const papers = () => db.prepare("SELECT id, day, supplier, slip, cancelled_at AS cancelledAt FROM stock_in WHERE kind='in' AND cancelled_at='' AND slip<>''").all();

  /**
   * Nhập hàng về. lines: [{ requestId, uid, from, stocked, qty }] là món của phiếu mua (from: số "Về" và stocked: số đã nhập kho mà màn hình đang thấy),
   * hoặc [{ project, name, code, brand, spec, unit, sid, qty }] là món ghi tay. Ghi hết hoặc không ghi gì.
   * supplier, slip, photos: nhà cung cấp, số phiếu giao hàng và ảnh của phiếu đó. again: đã được nhắc là phiếu này nhập rồi mà vẫn nhập.
   */
  function receive(input, who, today) {
    const list = listOf(input);
    const day = text(input.day, 10);
    if (!isDay(day)) throw new HttpError(400, 'Hãy chọn ngày về.');
    if (day > today) throw new HttpError(400, 'Ngày về đang sau hôm nay.');
    const by = whoOf(who, input);
    const paper = { supplier: text(input.supplier, 300), slip: text(input.slip, 100), photos: input.photos || [] };
    if (!paper.supplier) throw new HttpError(400, 'Hãy ghi nhà cung cấp.');
    return tx(() => {
      const [twin] = samePaper(papers(), paper).same;
      if (twin && input.again !== true) throw new HttpError(409, `Phiếu giao ${twin.slip} của ${twin.supplier} đã nhập ngày ${twin.day.split('-').reverse().join('/')} (phiếu nhập #${twin.id}).`);
      const { find } = shelf();
      const id = putIn('in', '', day, text(input.note, 1000), by, paper);
      const stocked = stockedOf();
      const marks = [];
      const seen = new Set();
      for (const x of list) {
        const qty = amount(x?.qty);
        if (!x?.requestId) {
          const name = text(x?.name);
          if (!name) throw new HttpError(400, 'Có món chưa ghi tên.');
          if (!qty) throw new HttpError(400, `"${name}": số lượng phải lớn hơn 0.`);
          const own = { name, code: text(x.code, 200), brand: text(x.brand, 100), spec: text(x.spec, 2000), unit: text(x.unit, 50), sid: text(x.sid, 40) };
          const hit = find(own);
          addLot.run(id, projectNow(text(x.project)), hit?.sid || '', own.name, own.code, own.brand || hit?.brand || '', own.spec, own.unit || hit?.unit || '', '', qty, null, '', 0);
          continue;
        }
        const request = readRequest(Number(x.requestId));
        const l = request?.lines.find((y) => y.uid === x.uid && y.name);
        const key = `${x.requestId}|${x.uid}`;
        if (!l || !request.sentAt) throw new HttpError(409, `Phiếu #${Number(x.requestId)} vừa được sửa. Hãy tải lại trang rồi nhập lại.`);
        if (!qty) throw new HttpError(400, `"${l.name}": số lượng phải lớn hơn 0.`);
        if (seen.has(key)) throw new HttpError(400, `"${l.name}" bị ghi hai lần.`);
        seen.add(key);
        const [issued, had] = [Number(l.issued) || 0, stocked.get(key) || 0];
        // Người khác vừa nhập hay vừa ghi "Về" món này thì dừng, để một lần hàng về không bị ghi hai lần.
        if (issued !== x.from || had !== x.stocked) throw new HttpError(409, `"${l.name}" ở phiếu #${request.id} vừa được ghi ở nơi khác. Hãy tải lại trang rồi nhập lại.`);
        // Người mua đã ghi "Về" trước thì chỉ phần vượt quá mới ghi thêm vào phiếu.
        const added = round(Math.max(0, had + qty - issued));
        if (added > 0) marks.push({ requestId: request.id, uid: l.uid, from: issued, add: added, day });
        addLot.run(id, request.header.project || '', l.sid || find(l)?.sid || '', l.name, l.code || '', l.brand || '', l.spec || '', l.unit || '', '', qty, request.id, l.uid, added);
      }
      if (marks.length) arrive(marks);
      return id;
    });
  }

  /** Hủy phiếu nhập ghi nhầm. Hàng của phiếu đã xuất đi một phần thì phải hủy phiếu xuất trước. */
  function cancelIn(id, who, input = {}) {
    const by = whoOf(who, input);
    tx(() => {
      const doc = db.prepare('SELECT * FROM stock_in WHERE id=?').get(id);
      if (!doc) throw new HttpError(404, 'Không tìm thấy phiếu nhập này.');
      if (doc.cancelled_at) throw new HttpError(409, 'Phiếu nhập này đã hủy rồi.');
      const mine = lots().filter((l) => l.in_id === id);
      const used = mine.find((l) => l.left < l.qty);
      if (used) throw new HttpError(409, `"${used.name}" của phiếu này đã xuất ${round(used.qty - used.left)}. Hãy hủy phiếu xuất đó trước.`);
      const marks = [];
      for (const l of mine) {
        if (!(l.added > 0)) continue;
        const line = readRequest(l.request_id)?.lines.find((x) => x.uid === l.line);
        const issued = Number(line?.issued) || 0;
        // Phiếu đã xóa, món đã bỏ, hay số "Về" đã được sửa nhỏ đi thì chỉ bớt phần còn bớt được.
        if (issued > 0) marks.push({ requestId: l.request_id, uid: l.line, from: issued, add: -Math.min(issued, l.added), day: line.actualDate });
      }
      if (marks.length) arrive(marks);
      db.prepare('UPDATE stock_in SET cancelled_at=?, cancelled_by=? WHERE id=?').run(new Date().toISOString(), by.name, id);
    });
  }

  /**
   * Sửa số lượng của phiếu đã nhập. lines: [{ ids, from, qty }]: các lô của một món (một món về cho nhiều phiếu mua thì nằm ở nhiều lô), số màn hình đang thấy và số đúng; 0 là bỏ món đó.
   * Số tồn và số "Về" của phiếu mua đổi theo như thể ngay từ đầu đã nhập số đúng. Không sửa xuống dưới số đã xuất.
   */
  // Màn hình gộp các lô ghi giống hệt nhau thành một món.
  const sameLot = (a, b) => ['name', 'code', 'spec', 'unit', 'project'].every((k) => a[k] === b[k]);
  function editIn(id, who, input = {}) {
    const by = whoOf(who, input);
    const list = listOf(input);
    tx(() => {
      const doc = db.prepare('SELECT * FROM stock_in WHERE id=?').get(id);
      if (!doc || doc.kind !== 'in') throw new HttpError(404, 'Không tìm thấy phiếu nhập này.');
      if (doc.cancelled_at) throw new HttpError(409, 'Phiếu nhập này đã hủy rồi.');
      const mine = new Map(lots().filter((l) => l.in_id === id).map((l) => [l.id, l]));
      const waiting = new Map(coming().map((x) => [`${x.requestId}|${x.uid}`, round(x.left + x.ready)]));
      const setLot = db.prepare('UPDATE stock_lots SET qty=?, added=? WHERE id=?');
      const [marks, changes, seen] = [[], [], new Set()];
      const put = (l, qty) => {
        const step = round(qty - l.qty);
        if (!step) return;
        const line = l.request_id === null ? null : readRequest(l.request_id)?.lines.find((x) => x.uid === l.line);
        const issued = Number(line?.issued) || 0;
        // Người mua đã ghi "Về" trước thì phần đó là của họ: chỉ thêm phần vượt quá, và chỉ bớt phần lần nhập này đã thêm.
        const added = !line ? l.added : step > 0 ? round(l.added + Math.max(0, (stocked.get(`${l.request_id}|${l.line}`) || 0) + step - issued)) : round(Math.max(0, l.added + step));
        const move = round(Math.max(-issued, added - l.added));
        if (line && move) marks.push({ requestId: l.request_id, uid: l.line, from: issued, add: move, day: move > 0 ? doc.day : line.actualDate });
        setLot.run(qty, added, l.id);
        mine.set(l.id, { ...l, qty, added });
      };
      const stocked = stockedOf();
      for (const x of list) {
        const own = [...new Set(Array.isArray(x?.ids) ? x.ids : [])].map((n) => mine.get(n));
        if (!own.length || own.some((l) => !l || seen.has(l.id) || !sameLot(l, own[0]))) throw new HttpError(409, 'Phiếu này vừa đổi ở nơi khác. Hãy tải lại trang rồi sửa lại.');
        for (const l of own) seen.add(l.id);
        const [first] = own;
        const [had, used] = [round(own.reduce((n, l) => n + l.qty, 0)), round(own.reduce((n, l) => n + l.qty - l.left, 0))];
        const to = x.qty === 0 ? 0 : amount(x.qty);
        if (x.qty !== 0 && !to) throw new HttpError(400, `"${first.name}": số lượng phải từ 0 trở lên.`);
        if (had !== x.from) throw new HttpError(409, `"${first.name}" vừa được sửa ở nơi khác, giờ là ${had}. Hãy tải lại trang rồi sửa lại.`);
        if (to < used) throw new HttpError(409, `"${first.name}" của phiếu này đã xuất ${used} nên không sửa xuống ${to} được, số tồn sẽ bị âm. Nếu xuất nhầm thì hủy phiếu xuất đó trước.`);
        if (to === had) continue;
        changes.push({ ids: own.map((l) => l.id), name: first.name, code: first.code, unit: first.unit, from: had, to });
        let rest = round(to - had);
        // Bớt: lấy ở phần không thuộc phiếu mua trước, rồi tới phiếu mua lập sau cùng.
        if (rest < 0) for (const l of [...own].sort((a, b) => (a.request_id === null ? 0 : 1) - (b.request_id === null ? 0 : 1) || b.request_id - a.request_id)) { const off = Math.min(-rest, l.left); put(l, round(l.qty - off)); rest = round(rest + off); if (!rest) break; }
        // Thêm: phiếu mua nào còn chờ thì ghi cho phiếu đó, còn lại là hàng không thuộc phiếu nào.
        for (const l of own) { if (!(rest > 0)) break; const more = l.request_id === null ? 0 : Math.min(rest, waiting.get(`${l.request_id}|${l.line}`) || 0); if (more > 0) { put(l, round(l.qty + more)); rest = round(rest - more); } }
        if (rest > 0) {
          const free = own.find((l) => l.request_id === null);
          if (free) put(mine.get(free.id), round(free.qty + rest));
          else changes.at(-1).ids.push(Number(addLot.run(id, first.project, first.sid, first.name, first.code, first.brand, first.spec, first.unit, first.place, rest, null, '', 0).lastInsertRowid));
        }
      }
      if (!changes.length) throw new HttpError(400, 'Chưa sửa số nào.');
      if (!db.prepare('SELECT 1 FROM stock_lots WHERE in_id=? AND qty>0 LIMIT 1').get(id)) throw new HttpError(400, 'Bỏ hết mọi món thì hãy dùng "Hủy phiếu".');
      if (marks.length) arrive(marks);
      db.prepare('INSERT INTO stock_in_edits (in_id, at, by_name, role, user_id, changes) VALUES (?,?,?,?,?,?)').run(id, new Date().toISOString(), by.name, by.role, by.id, JSON.stringify(changes));
    });
  }

  /** Lấy số cho một món từ các lô về trước. Trả về [{ lot, qty }], báo lỗi khi không đủ. taken: số vừa lấy của từng lô trong cùng lượt. */
  function pick(line, groups, taken = new Map()) {
    let need = line.qty;
    const out = [];
    const list = groups.get(groupKey(line)) || [];
    for (const lot of list) {
      const free = round(lot.left - (taken.get(lot.id) || 0));
      const qty = round(Math.min(need, free));
      if (!(qty > 0)) continue;
      out.push({ lot, qty });
      taken.set(lot.id, round((taken.get(lot.id) || 0) + qty));
      need = round(need - qty);
      if (!need) break;
    }
    return { out, short: need };
  }
  const lotGroups = () => Map.groupBy(lots(), groupKey);
  const outLines = db.prepare('SELECT * FROM stock_out_lines WHERE out_id=? ORDER BY id');
  const linesOf = (id) => outLines.all(id);
  const picksOf = db.prepare('SELECT lot_id, qty FROM stock_picks WHERE line_id=? ORDER BY lot_id');
  const getOut = (id) => {
    const o = db.prepare('SELECT * FROM stock_out WHERE id=?').get(id);
    if (!o) throw new HttpError(404, 'Không tìm thấy phiếu xuất này.');
    return o;
  };
  /** Trừ kho. Gọi trong tx. */
  function finish(id, by, today) {
    const groups = lotGroups();
    const taken = new Map();
    for (const line of linesOf(id)) {
      const { out, short } = pick(line, groups, taken);
      if (short) throw new HttpError(409, `"${line.name}${line.code ? ` ${line.code}` : ''}" chỉ còn ${round(line.qty - short)}, không đủ ${line.qty} để xuất.`);
      for (const { lot, qty } of out) db.prepare('INSERT INTO stock_picks VALUES (?,?,?)').run(line.id, lot.id, qty);
    }
    db.prepare("UPDATE stock_out SET state='done', done_at=?, done_day=?, done_by=? WHERE id=?").run(new Date().toISOString(), today, by.name, id);
  }

  /** Yêu cầu xuất. lines: [{ id, qty }], id là dòng ở thẻ Hàng còn. now: thủ kho xuất luôn, không chờ xác nhận. */
  function ask(input, who, today) {
    const list = listOf(input);
    const needAt = text(input.needAt, 16);
    if (!isMoment(needAt)) throw new HttpError(400, 'Hãy chọn ngày và giờ cần hàng.');
    const taker = text(input.taker, 200);
    if (!taker) throw new HttpError(400, 'Hãy ghi xuất cho ai.');
    const by = whoOf(who, input);
    return tx(() => {
      const have = new Map(rows().map((r) => [r.id, r]));
      const sids = new Map(lots().map((l) => [groupKey(l), l.sid]));
      const id = Number(db.prepare("INSERT INTO stock_out (project, taker, need_at, note, by_name, role, user_id, created_at, state) VALUES (?,?,?,?,?,?,?,?,'wait')")
        .run(projectNow(text(input.project)), taker, needAt, text(input.note, 1000), by.name, by.role, by.id, new Date().toISOString()).lastInsertRowid);
      const seen = new Set();
      for (const x of list) {
        const r = have.get(x?.id);
        if (!r) throw new HttpError(409, 'Có món vừa xuất hết. Hãy tải lại trang rồi chọn lại.');
        if (seen.has(r.id)) throw new HttpError(400, `"${r.name}" bị chọn hai lần.`);
        seen.add(r.id);
        const qty = amount(x.qty);
        if (!qty) throw new HttpError(400, `"${r.name}": số lượng phải lớn hơn 0.`);
        if (qty > r.left) throw new HttpError(409, `"${r.name}${r.code ? ` ${r.code}` : ''}" chỉ còn ${r.left}, không xuất ${qty} được.`);
        db.prepare('INSERT INTO stock_out_lines (out_id, project, sid, name, code, brand, spec, unit, qty) VALUES (?,?,?,?,?,?,?,?,?)').run(id, r.project, sids.get(r.id) || '', r.name, r.code, r.brand, r.spec, r.unit, qty);
      }
      if (input.now === true) finish(id, by, today);
      return id;
    });
  }
  /** Thủ kho xác nhận đã xuất: lúc này số còn mới trừ. */
  function confirm(id, who, today, input = {}) {
    const by = whoOf(who, input);
    tx(() => {
      const { state } = getOut(id);
      if (state !== 'wait') throw new HttpError(409, state === 'done' ? 'Phiếu này đã xuất rồi.' : 'Yêu cầu này đã hủy.');
      finish(id, by, today);
    });
  }
  /** Hủy yêu cầu đang chờ, hoặc hủy phiếu đã xuất: số còn tự trả lại đúng lô. */
  function cancelOut(id, who, input = {}) {
    const by = whoOf(who, input);
    tx(() => {
      if (getOut(id).state === 'cancel') throw new HttpError(409, 'Phiếu này đã hủy rồi.');
      db.prepare("UPDATE stock_out SET state='cancel', ended_at=?, ended_by=?, reason=? WHERE id=?").run(new Date().toISOString(), by.name, text(input.reason, 500), id);
    });
  }

  /** Món của các phiếu mua đang chờ nhập kho. left: còn chờ về; ready: người mua đã ghi "Về" nhưng chưa nhập kho. */
  function coming() {
    const stocked = stockedOf();
    const closed = closedProjects();
    const { find } = shelf();
    return allRequests().filter((r) => r.sentAt).flatMap((r) => r.lines.filter((l) => l.name).flatMap((l) => {
      const need = total(l);
      const [issued, had] = [Number(l.issued) || 0, stocked.get(`${r.id}|${l.uid}`) || 0];
      const left = fromStock(l) || closed.has(projectKey(r.header.project)) ? 0 : round(Math.max(0, need - Math.max(issued, had)));
      const ready = round(Math.max(0, issued - had));
      if (!left && !ready) return [];
      return [{ requestId: r.id, uid: l.uid, title: r.header.title || '', project: r.header.project || '', contract: l.contract || r.header.contract || '', requester: r.header.requester || '', supplier: l.supplier || '', ...Object.fromEntries(FACTS.map((k) => [k, l[k] || ''])), sid: l.sid ? sidOf(l.sid) : find(l)?.sid || '', image: l.image || find(l)?.image || '', issued, stocked: had, need, left, ready }];
    }));
  }

  /** project: chỉ lấy phiếu có hàng của dự án đó; null là mọi phiếu. */
  const inDocs = (project = null) => {
    const all = Map.groupBy(db.prepare(`SELECT l.*, COALESCE((SELECT SUM(p.qty) FROM stock_picks p JOIN stock_out_lines x ON x.id=p.line_id JOIN stock_out o ON o.id=x.out_id WHERE p.lot_id=l.id AND o.state='done'), 0) AS used FROM stock_lots l ORDER BY l.id`).all(), (l) => l.in_id);
    const edits = Map.groupBy(db.prepare('SELECT * FROM stock_in_edits ORDER BY id').all(), (e) => e.in_id);
    return db.prepare('SELECT * FROM stock_in ORDER BY id DESC').all().filter((d) => project === null || (all.get(d.id) || []).some((l) => projectKey(l.project) === projectKey(project))).map((d) => ({
      id: d.id, kind: d.kind, source: d.source, day: d.day, note: d.note, by: d.by_name, role: d.role, createdAt: d.created_at, cancelledAt: d.cancelled_at, cancelledBy: d.cancelled_by, supplier: d.supplier, slip: d.slip, photos: JSON.parse(d.photos),
      edits: (edits.get(d.id) || []).map((e) => ({ at: e.at, by: e.by_name, changes: JSON.parse(e.changes) })),
      // Món đã bỏ khi sửa phiếu còn lô ghi số 0 để giữ lịch sử.
      lines: (all.get(d.id) || []).filter((l) => l.qty > 0).map((l) => ({ id: l.id, project: l.project, ...Object.fromEntries(FACTS.map((k) => [k, l[k]])), place: l.place, qty: l.qty, used: round(l.used), requestId: l.request_id })),
    }));
  };
  /** picks của mỗi dòng: lô đã trừ, hoặc lô sẽ trừ khi phiếu còn chờ. */
  function outDoc(o, lotById, groups) {
    const taken = new Map();
    return {
      id: o.id, project: o.project, taker: o.taker, needAt: o.need_at, note: o.note, by: o.by_name, role: o.role, userId: o.user_id, createdAt: o.created_at, state: o.state,
      doneAt: o.done_at, doneDay: o.done_day, doneBy: o.done_by, endedAt: o.ended_at, endedBy: o.ended_by, reason: o.reason,
      lines: linesOf(o.id).map((x) => {
        const { out, short } = o.state === 'wait' ? pick(x, groups, taken) : { out: picksOf.all(x.id).map((p) => ({ lot: lotById.get(p.lot_id), qty: p.qty })), short: 0 };
        return { id: x.id, project: x.project, ...Object.fromEntries(FACTS.map((k) => [k, x[k]])), qty: x.qty, short, cross: Boolean(projectKey(x.project)) && projectKey(x.project) !== projectKey(o.project), picks: out.map(({ lot, qty }) => ({ day: lot?.day || '', lot: lot?.qty ?? null, qty })) };
      }),
    };
  }
  const allLots = () => new Map(db.prepare('SELECT l.*, i.day FROM stock_lots l JOIN stock_in i ON i.id=l.in_id').all().map((l) => [l.id, l]));
  /** project: chỉ lấy phiếu giữ hàng của dự án đó hoặc xuất cho nó; null là mọi phiếu. */
  const outDocs = (project = null) => {
    const [byId, groups] = [allLots(), lotGroups()];
    const mine = (p) => projectKey(p) === projectKey(project);
    const from = project === null ? null : new Set(db.prepare('SELECT DISTINCT out_id AS id, project FROM stock_out_lines').all().filter((l) => mine(l.project)).map((l) => l.id));
    return db.prepare('SELECT * FROM stock_out ORDER BY id DESC').all().filter((o) => !from || from.has(o.id) || mine(o.project)).map((o) => outDoc(o, byId, groups));
  };

  return {
    once, rows, coming, receive, cancelIn, editIn, ask, confirm, cancelOut, inDocs, outDocs,
    ownerOf: (id) => { const o = getOut(id); return { state: o.state, userId: o.user_id }; },
    outDoc: (id) => outDoc(getOut(id), allLots(), lotGroups()),
    /** Tên các dự án có trong sổ kho, trừ hàng không thuộc dự án nào. Phiếu nhập đã hủy thì không kể. */
    projects: () => [...new Map(db.prepare("SELECT DISTINCT l.project AS p FROM stock_lots l JOIN stock_in i ON i.id=l.in_id WHERE i.cancelled_at='' AND l.project<>''").all().map(({ p }) => [projectKey(p), p])).values()],
    /** Yêu cầu xuất đang chờ của từng dự án đang giữ hàng: [{ project, count, needAt }], needAt là giờ cần sớm nhất. */
    waits: () => [...Map.groupBy(db.prepare("SELECT DISTINCT x.project, o.id, o.need_at FROM stock_out_lines x JOIN stock_out o ON o.id=x.out_id WHERE o.state='wait'").all(), (x) => projectKey(x.project))]
      .map(([, list]) => ({ project: list[0].project, count: new Set(list.map((x) => x.id)).size, needAt: list.map((x) => x.need_at).sort()[0] })),
    waiting: () => db.prepare("SELECT COUNT(*) AS n FROM stock_out WHERE state='wait'").get().n,
    /** Các lần nhập và xuất của một dòng ở thẻ Hàng còn, mới nhất trước. */
    moves(id) {
      const mine = (x) => groupKey(x) === id;
      const byId = allLots();
      const ins = inDocs().flatMap((d) => d.lines.filter((l) => mine(byId.get(l.id))).map((l) => ({ kind: d.kind, doc: d.id, at: d.day, qty: l.qty, by: d.by, note: d.note, off: Boolean(d.cancelledAt), edits: d.edits.flatMap((e) => e.changes.filter((c) => c.ids.includes(l.id)).map((c) => ({ at: e.at, by: e.by, from: c.from, to: c.to }))) })));
      const outs = db.prepare("SELECT x.*, o.id AS doc, o.state, o.done_day, o.need_at, o.by_name, o.taker, o.note FROM stock_out_lines x JOIN stock_out o ON o.id=x.out_id").all().filter(mine)
        .map((x) => ({ kind: x.state === 'wait' ? 'wait' : 'out', doc: x.doc, at: x.done_day || x.need_at.slice(0, 10), qty: -x.qty, by: x.by_name, taker: x.taker, note: x.note, off: x.state === 'cancel' }));
      return [...ins, ...outs].sort((a, b) => b.at.localeCompare(a.at) || b.doc - a.doc);
    },

    /** Các kho Google Sheet đã lấy tồn đầu: [{ source, day, id }]. */
    opened: () => db.prepare("SELECT id, source, day FROM stock_in WHERE kind='open' AND cancelled_at=''").all().map((x) => ({ ...x })),
    /** Lấy tồn đầu từ một kho Google Sheet, mỗi kho đúng một lần. items: hàng đọc được từ Sheet; skip: các món người dùng bỏ ra. */
    open({ source, name, items, skip = [] }, who, input, today) {
      const by = whoOf(who, input);
      const out = new Set(skip);
      const list = items.filter((i) => i.qty > 0 && !out.has(i.id));
      if (!list.length) throw new HttpError(400, 'Không có món nào có số lượng để lấy.');
      return tx(() => {
        if (db.prepare("SELECT 1 FROM stock_in WHERE kind='open' AND source=? AND cancelled_at=''").get(source)) throw new HttpError(409, `Đã lấy tồn đầu từ "${name}" rồi. Muốn lấy lại thì hủy phiếu tồn đầu trước.`);
        const { find } = shelf();
        const id = putIn('open', source, today, `Tồn đầu từ Google Sheet "${name}"`, by);
        for (const i of list) {
          const hit = find({ ...i, spec: '', sid: '' });
          addLot.run(id, '', hit?.sid || '', text(i.name), text(i.code, 200), text(i.brand, 100) || hit?.brand || '', hit?.spec || '', text(i.unit, 50) || hit?.unit || '', i.boxes?.length ? text(i.boxes.map((b) => (/^thùng/i.test(b) ? b : `Thùng ${b}`)).join(', ')) : '', round(i.qty), null, '', 0);
        }
        return { id, count: list.length };
      });
    },
    /** Số còn trong kho viết như một kho Google Sheet, để nhãn "Tồn" ở phiếu, thiết bị, Cần mua dùng số của app. */
    asStock(at) {
      const items = new Map();
      for (const r of lots().filter((l) => l.left > 0)) {
        const id = `${codeKey(r.code)}|${fold(r.name)}`;
        const x = items.get(id) || { id, name: r.name, code: r.code, brand: r.brand, unit: r.unit, qty: 0, fromReceived: false, note: '', boxes: [], stock: 'kho1' };
        x.qty = round(x.qty + r.left);
        items.set(id, x);
      }
      return { connected: true, reading: false, app: true, stocks: [{ id: 'kho1', name: 'Kho', on: true, connected: true, at, count: items.size }], items: [...items.values()] };
    },
    hasLots: () => Boolean(db.prepare("SELECT 1 FROM stock_in WHERE cancelled_at='' LIMIT 1").get()),
    /** Đổi tên dự án thì hàng của dự án đó trong kho cũng đổi theo. Gọi trong tx. */
    renameProject(from, to) {
      for (const [table, col] of [['stock_lots', 'project'], ['stock_out_lines', 'project'], ['stock_out', 'project']]) {
        for (const { p } of db.prepare(`SELECT DISTINCT ${col} AS p FROM ${table}`).all()) if (projectKey(p) === from && p !== to) db.prepare(`UPDATE ${table} SET ${col}=? WHERE ${col}=?`).run(to, p);
      }
    },
  };
}
