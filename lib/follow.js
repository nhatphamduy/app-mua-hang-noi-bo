// Nối món trong phiếu với mục Thiết bị bằng mã ẩn, và cho phiếu đổi theo khi thiết bị đổi.
import { randomUUID } from 'node:crypto';
import { factsOf, followLine } from '../public/follow.js';
import { codeKey } from '../public/match.js';

const SID = /^[0-9a-f-]{36}$/;
export const cleanSid = (v) => (SID.test(v || '') ? v : '');

/**
 * Mỗi mã hàng có một mã ẩn (sid) không bao giờ đổi, dùng chung giữa các máy nối cùng danh sách. Dòng phiếu giữ sid nên đổi tên, mã hàng, hãng, gộp hay tách thẻ
 * đều không đứt. variantId là số riêng của từng máy, có thể được cấp lại sau khi xóa, nên chỉ dùng khi dòng chưa có sid.
 * together: ghi hết hoặc không ghi gì; readAll: mọi phiếu đang dùng (không được sửa thẳng); save(r, lines, bump): ghi lại dòng của phiếu; dayOf(r): ngày để ghi dấu nếu phiếu đã có người làm theo, trống nếu còn soạn;
 * watched(r): có người đang xem để duyệt.
 */
export function createFollow({ db, catalog, readAll, together, save, dayOf, watched }) {
  // Máy khác đưa sang một mã ẩn lạ mà chắc chắn là món đang có thì nhớ lại ở đây. Danh sách chung nhập hai món làm một cũng ghi ở đây.
  db.exec("CREATE TABLE IF NOT EXISTS sid_alias (sid TEXT PRIMARY KEY, to_sid TEXT NOT NULL)");
  // Đếm số lần danh mục bị đổi, bằng bất cứ đường nào, để chỉ dò lại phiếu khi cần. Chỉ sống trong lúc app chạy.
  db.exec("CREATE TEMP TABLE IF NOT EXISTS catalog_turn (n INTEGER); DELETE FROM catalog_turn; INSERT INTO catalog_turn VALUES (1)");
  for (const table of ['devices', 'variants']) {
    for (const act of ['INSERT', 'UPDATE', 'DELETE']) db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS turn_${table}_${act} AFTER ${act} ON main.${table} BEGIN UPDATE catalog_turn SET n=n+1; END`);
  }
  db.exec("CREATE TEMP TRIGGER IF NOT EXISTS keep_sid AFTER UPDATE OF sid ON main.variants WHEN OLD.sid<>'' AND NEW.sid<>OLD.sid BEGIN INSERT OR REPLACE INTO sid_alias VALUES (OLD.sid, NEW.sid); END");
  const turn = db.prepare('SELECT n FROM temp.catalog_turn');
  const aliasOf = db.prepare('SELECT to_sid FROM sid_alias WHERE sid=?');
  const alias = (from, to) => { if (from && to && from !== to) db.prepare('INSERT OR REPLACE INTO sid_alias VALUES (?,?)').run(from, to); };

  let facts = null;
  let factsAt = -1;
  let followedAt = -1;
  /** Bảng tra mọi mã hàng, dựng lại khi danh mục đổi. */
  function known() {
    if (facts && factsAt === turn.get().n) return facts;
    for (const { id } of db.prepare("SELECT id FROM variants WHERE sid=''").all()) db.prepare('UPDATE variants SET sid=? WHERE id=?').run(randomUUID(), id);
    const all = catalog().flatMap((d) => d.variants.map((v) => ({ id: v.id, deviceId: d.id, sid: v.sid, now: factsOf(d, v) })));
    facts = { byId: new Map(all.map((x) => [x.id, x])), bySid: new Map(all.map((x) => [x.sid, x])) };
    factsAt = turn.get().n;
    return facts;
  }
  /** Mã hàng mang mã ẩn này, kể cả khi mã ẩn đã được nhập vào mã khác. */
  function find(sid) {
    const { bySid } = known();
    let at = sid;
    for (let i = 0; at && i < 8; i += 1) {
      if (bySid.has(at)) return bySid.get(at);
      at = aliasOf.get(at)?.to_sid;
    }
    return null;
  }
  /** Nối một dòng với danh mục theo mã ẩn. Không còn món đó thì bỏ số nối cũ, giữ mã ẩn để món quay lại thì nối tiếp. Trả về { hit, moved }. */
  function link(l) {
    const hit = l.sid ? find(l.sid) : known().byId.get(l.variantId);
    const to = hit ? { sid: hit.sid, variantId: hit.id, deviceId: hit.deviceId } : { variantId: null, deviceId: null };
    const moved = Object.entries(to).some(([k, v]) => (l[k] ?? null) !== v);
    if (moved) Object.assign(l, to);
    return { hit, moved };
  }

  /** Cho các phiếu này đi theo thiết bị. Trả về [{ id, sent }] của phiếu vừa đổi. */
  function run(requests) {
    const done = [];
    for (const r of requests) {
      if (!r.lines.some((l) => l.sid || l.variantId)) continue;
      const lines = r.lines.map((l) => ({ ...l }));
      const day = dayOf(r);
      let [dirty, changed] = [false, false];
      for (const l of lines) {
        if (!l.sid && !l.variantId) continue;
        const { hit, moved } = link(l);
        const out = hit ? followLine(l, hit.now, day) : { changed: [], touched: false };
        dirty ||= moved || out.touched;
        changed ||= out.changed.length > 0;
      }
      // Người duyệt đang xem bản cũ thì phải tải lại mới duyệt được.
      if (dirty) save(r, lines, changed && watched(r));
      if (changed) done.push({ id: r.id, sent: Boolean(r.sentAt) });
    }
    return done;
  }

  return {
    run,
    find,
    alias,
    /** Chạy trước khi đọc phiếu, chỉ làm gì khi danh mục vừa đổi: sửa thẻ, gộp thẻ, đổi tên hãng, nhận từ máy khác hay khôi phục đều qua đây. */
    all() {
      if (turn.get().n === followedAt) return [];
      const done = together(() => { known(); return run(readAll()); });
      followedAt = turn.get().n;
      return done;
    },
    /** Danh mục và phiếu vừa bị thay cả loạt (khôi phục bản sao lưu). */
    reset() { facts = null; followedAt = -1; },
    /**
     * Chuẩn bị các dòng sắp ghi vào phiếu. before: dòng đang lưu theo uid. Nội dung người dùng hay file đưa vào là chủ ý,
     * nên dòng mới coi như vừa khớp: chỗ nào khác thiết bị là chỗ tự ghi, về sau vẫn giữ.
     */
    prepare(lines, before = new Map()) {
      for (const l of lines) {
        const old = before.get(l.uid);
        // Cửa sổ mở từ bản app trước không gửi mã ẩn: lấy lại của dòng đang lưu.
        if (!l.sid && l.variantId && old?.variantId === l.variantId) l.sid = old.sid || '';
        const mine = l.variantId && known().byId.get(l.variantId);
        // File của máy không chung danh sách: mã ẩn lạ nhưng trình duyệt đã khớp chắc chắn theo mã hàng.
        if (l.sid && mine && l.sid !== old?.sid && !find(l.sid) && codeKey(mine.now.code) === codeKey(l.code)) alias(l.sid, mine.sid);
        if (!l.sid && !l.variantId) { delete l.base; delete l.was; continue; }
        const { hit } = link(l);
        if (!l.base) { if (old?.base && old.sid === l.sid) l.base = old.base; else if (hit) l.base = { ...hit.now }; }
      }
      return lines;
    },
    /** Bộ mẫu cũng nối bằng mã ẩn. */
    linked: (lines) => lines.map((l) => { const x = { ...l }; if (x.sid || x.variantId) link(x); return x; }),
  };
}
