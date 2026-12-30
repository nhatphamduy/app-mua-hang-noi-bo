import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, copyFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createBackup } from './backup.js';
import { createSync } from './sync.js';
import { createAiLog } from './ai-log.js';
import { createAuth } from './auth.js';
import { createApproval } from './approval.js';
import { createReceipts } from './receipts.js';
import { createOrders, isDay } from './orders.js';
import { createWarehouse } from './warehouse.js';
import { createSlipInbox } from './slip-inbox.js';
import { createDepartments } from './departments.js';
import { createArrange } from './arrange.js';
import { createLostImages } from './lost-images.js';
import { createSupplement } from './supplement.js';
import { cleanSid, createFollow } from './follow.js';
import { codeKey, fold } from './stock.js';
import { kindOf } from '../public/kinds.js';
import { isDuplicate, loose, nameOf, firstProblem, PURPOSE, purposeOf } from '../public/match.js';
import { brandKey, canonBrand } from '../public/brands.js';
import { ensureIds } from '../public/line-id.js';
import { FOLLOWED } from '../public/follow.js';
import { ROLES, bundleOf, inSetPrice, membersOf, setKey, setName, tidySets } from '../public/sets.js';
import { batchesAfter, dueOf, isPending, markOrdered, projectKey, promisedOf, requestStatus, statusOf, total } from '../public/status.js';

const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const text = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

// Tăng số này mỗi khi thêm ảnh, hãng, quy cách hay link vào seed/product-info.json để app điền lại cho món còn thiếu.
const INFO_VERSION = 4;

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function openStore({ dataDir, seedDir, backupDir, fetchImpl }) {
  const imageDir = path.join(dataDir, 'images');
  mkdirSync(imageDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'app.db'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS variants (
      id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      brand TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL DEFAULT '',
      emc_code TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS variants_device ON variants(device_id);
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS stock_seen (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS projects (key TEXT PRIMARY KEY, name TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS project_trash (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, deleted_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kits (id INTEGER PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL);
  `);
  // stock_id: món trong kho đã được xác nhận; link: link mua hàng; image_url: ảnh chờ tải về;
  // pin: nhãn "Hay dùng", 1 là người dùng gắn, -1 là người dùng bỏ, 0 là để app tự tính;
  // sid: mã ẩn không bao giờ đổi của mã hàng, phiếu và các máy khác nhận ra món bằng mã này, xem lib/follow.js;
  // image_off: 1 là người dùng đã chủ động bỏ ảnh, để app không tự điền lại và máy khác cũng bỏ theo, xem lib/sync-image.js;
  // barcode: nội dung mã vạch người dùng đã gán; info_done: đã điền thông tin tra sẵn từ seed/product-info.json tới bản nào.
  const columns = new Set(db.prepare('PRAGMA table_info(variants)').all().map((c) => c.name));
  for (const [name, type] of [['stock_id', "TEXT NOT NULL DEFAULT ''"], ['link', "TEXT NOT NULL DEFAULT ''"], ['image_url', "TEXT NOT NULL DEFAULT ''"], ['info_done', 'INTEGER NOT NULL DEFAULT 0'], ['barcode', "TEXT NOT NULL DEFAULT ''"], ['label', "TEXT NOT NULL DEFAULT ''"], ['attrs', "TEXT NOT NULL DEFAULT '{}'"], ['pin', 'INTEGER NOT NULL DEFAULT 0'], ['sid', "TEXT NOT NULL DEFAULT ''"], ['image_off', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!columns.has(name)) db.exec(`ALTER TABLE variants ADD COLUMN ${name} ${type}`);
  }
  // Bản trước không điền thông tin cho món nhận từ danh sách chung; nay các máy điền ra cùng một nội dung nên món nào cũng được điền.
  db.exec('UPDATE variants SET info_done=0 WHERE info_done>=1000');
  // params: tên các thông số người dùng thêm vào bảng so sánh; attrs: giá trị của từng mã; label: tên riêng của mã trong nhóm.
  // version: tăng mỗi khi thiết bị đổi, để cửa sổ đang giữ bản cũ không ghi đè (và không xóa mất mã người khác vừa thêm).
  const deviceColumns = new Set(db.prepare('PRAGMA table_info(devices)').all().map((c) => c.name));
  if (!deviceColumns.has('params')) db.exec("ALTER TABLE devices ADD COLUMN params TEXT NOT NULL DEFAULT '[]'");
  if (!deviceColumns.has('version')) db.exec('ALTER TABLE devices ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  // departments: tên các bộ phận dùng thiết bị này, trống là chưa phân.
  if (!deviceColumns.has('departments')) db.exec("ALTER TABLE devices ADD COLUMN departments TEXT NOT NULL DEFAULT '[]'");
  // deleted_at: phiếu nằm trong thùng rác từ lúc nào, trống là phiếu đang dùng.
  if (!db.prepare('PRAGMA table_info(requests)').all().some((c) => c.name === 'deleted_at')) db.exec("ALTER TABLE requests ADD COLUMN deleted_at TEXT NOT NULL DEFAULT ''");
  const touch = (id) => db.prepare('UPDATE devices SET version=version+1 WHERE id=?').run(id);
  const productInfo = new Map(JSON.parse(readFileSync(path.join(seedDir, 'product-info.json'), 'utf8')).map((p) => [`${codeKey(p.code)}|${fold(p.spec || p.name)}`, p]));
  /** Món có nhiều màu chung một mã thì tra kèm quy cách, còn lại tra theo mã. Món không mã tra theo quy cách, rồi theo tên. */
  const infoOf = (v) => (v.code ? productInfo.get(`${codeKey(v.code)}|${fold(v.spec)}`) || productInfo.get(`${codeKey(v.code)}|`) : (v.spec && productInfo.get(`|${fold(v.spec)}`)) || productInfo.get(`|${fold(v.name)}`));

  /** Thông tin app tra sẵn cho món này, đã viết đúng dạng như trong danh mục. */
  const readyInfo = (v) => {
    const p = infoOf(v);
    return { brand: brandOf(p?.brand), spec: v.code ? text(p?.detail) : '', link: cleanLink(p?.link), image: imageName(p?.file), url: cleanLink(p?.image) };
  };
  /**
   * Quy cách do app điền không dùng để phân biệt món: máy khác, file Excel ghi quy cách kiểu khác vẫn là đúng món đó, như lúc ô này còn trống.
   * Hai món chung mã khác màu thì quy cách do người dùng hoặc kho ghi, nên không rơi vào đây.
   */
  const ownSpec = (v) => (v.code && v.spec && readyInfo(v).spec === v.spec ? '' : v.spec);

  let seeds = null;
  /** Món có sẵn trong danh mục mẫu: Set các giá trị mẫu dạng "ô|giá trị", null nếu là món người dùng hay kho thêm. */
  const seedOf = (v) => {
    const key = (code, name) => codeKey(code) || `|${fold(name)}`;
    if (!seeds) {
      seeds = new Map();
      for (const d of ['catalog', 'additions'].flatMap((f) => JSON.parse(readFileSync(path.join(seedDir, `${f}.json`), 'utf8')))) for (const x of d.variants) {
        const k = key(x.code, d.name);
        seeds.set(k, new Set([...(seeds.get(k) || []), ...['brand', 'spec', 'emcCode', 'link', 'barcode'].map((f) => `${f}|${x[f] || ''}`), `purpose|${d.purpose || ''}`]));
      }
    }
    return seeds.get(key(v.code, v.name)) || null;
  };

  const corrections = new Map(JSON.parse(readFileSync(path.join(seedDir, 'corrections.json'), 'utf8')).map((c) => [`${codeKey(c.code)}|${fold(c.was)}`, c]));

  const aliases = () => JSON.parse(db.prepare("SELECT value FROM meta WHERE key='brandAliases'").get()?.value || '{}');
  /** Các tên hãng đang có, tên dùng nhiều đứng trước. */
  const brandNames = () => db.prepare("SELECT brand FROM variants WHERE brand<>'' GROUP BY brand ORDER BY COUNT(*) DESC, MIN(id)").all().map((r) => r.brand);
  const brandOf = (name) => (text(name, 100) ? canonBrand(text(name, 100), aliases(), brandNames()) : '');
  /** Đưa mọi hãng trong danh mục về một cách viết. */
  function fixBrands() {
    const names = brandNames();
    for (const name of names) {
      const to = canonBrand(name, aliases(), names);
      if (to !== name) db.prepare('UPDATE variants SET brand=? WHERE brand=?').run(to, name);
    }
  }

  // Số dòng đã ghi qua kết nối này, và dấu của lần ghi từ kết nối khác.
  const changes = db.prepare('SELECT total_changes() AS n');
  const outside = db.prepare('PRAGMA data_version');
  /** Nội dung phiếu đã đọc, xem readAll. */
  const read = new Map();
  let follow = null;
  let inTx = false;
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    inTx = true;
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      // Danh mục và phiếu vừa trở lại như trước, nên phải dò lại từ đầu.
      read.clear();
      follow?.reset();
      throw e;
    } finally { inTx = false; }
  };
  // Ảnh không bị xóa theo dữ liệu, nên khôi phục bản cũ thì ảnh của bản đó vẫn còn.
  const backup = createBackup({ db, tx, dataDir, imageDir, dir: backupDir, onRestore: () => { read.clear(); follow?.reset(); addLineIds(); addNewSeeds(); fixCatalog(); store.sync?.forget(); } });
  // sent_at: phiếu được "Gửi mua hàng" lúc nào, trống là đang soạn. Phiếu có từ trước khi có nút này coi như đã gửi.
  if (!db.prepare('PRAGMA table_info(requests)').all().some((c) => c.name === 'sent_at')) {
    // Chép lại một bản trước khi đổi dữ liệu cũ. Chỉ thêm cột, nên chép lỗi thì app vẫn mở được.
    if (db.prepare('SELECT 1 FROM requests').get()) try { backup.beforeUpgrade(); } catch (e) { console.error('Sao lưu trước khi nâng cấp:', e); }
    tx(() => {
      db.exec("ALTER TABLE requests ADD COLUMN sent_at TEXT NOT NULL DEFAULT ''");
      db.exec('UPDATE requests SET sent_at=updated_at');
    });
  }

  /** Phiếu có từ trước khi mỗi dòng có mã riêng thì điền mã. Tăng version để cửa sổ còn giữ bản chưa có mã phải tải lại. */
  function addLineIds() {
    const lack = db.prepare('SELECT id, body FROM requests').all().map((r) => ({ id: r.id, body: JSON.parse(r.body) })).filter((r) => r.body.lines.some((l) => !l.uid));
    if (lack.length) tx(() => { for (const { id, body } of lack) { ensureIds(body.lines); db.prepare('UPDATE requests SET body=?, version=version+1 WHERE id=?').run(JSON.stringify(body), id); } });
  }
  addLineIds();
  const receipts = createReceipts({ db, tx });

  const variantOf = (v) => ({
    id: v.id, brand: v.brand, code: v.code, spec: v.spec, emcCode: v.emc_code, image: v.image, stockId: v.stock_id, link: v.link, barcode: v.barcode, pin: v.pin, label: v.label, ...unpackAttrs(v.attrs), sid: v.sid || '',
  });

  const deviceOf = (d) => ({ ...d, params: JSON.parse(d.params), departments: JSON.parse(d.departments) });

  function catalog() {
    const byDevice = new Map();
    for (const v of db.prepare('SELECT * FROM variants ORDER BY id').all()) {
      if (!byDevice.has(v.device_id)) byDevice.set(v.device_id, []);
      byDevice.get(v.device_id).push(variantOf(v));
    }
    return db.prepare('SELECT * FROM devices ORDER BY id').all()
      .map((d) => ({ ...deviceOf(d), variants: byDevice.get(d.id) || [] }));
  }

  function getDevice(id) {
    const d = db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
    if (!d) throw new HttpError(404, 'Không tìm thấy thiết bị, có thể đã bị xóa.');
    return { ...deviceOf(d), variants: db.prepare('SELECT * FROM variants WHERE device_id = ? ORDER BY id').all(id).map(variantOf) };
  }

  /** Danh mục không có hai món trùng. Món đã có sẵn và không đổi thì không xét lại. */
  function refuseDuplicates(id, name, variants) {
    const items = variants.map((v) => ({ id: v.id, name: text(v.label, 300) || name, brand: brandOf(v.brand), code: text(v.code, 200), spec: text(v.spec) }));
    const all = db.prepare("SELECT v.id, v.device_id, CASE WHEN v.label<>'' THEN v.label ELSE d.name END AS name, v.brand, v.code, v.spec FROM variants v JOIN devices d ON d.id = v.device_id").all();
    const others = all.filter((v) => v.device_id !== id);
    items.forEach((item, i) => {
      const old = all.find((v) => v.device_id === id && v.id === item.id);
      if (old && ['name', 'brand', 'code', 'spec'].every((k) => old[k] === item[k])) return;
      const bare = (v) => ({ ...v, spec: ownSpec(v) });
      const twin = others.find((v) => isDuplicate(bare(item), bare(v))) || items.find((x, j) => j !== i && isDuplicate(bare(item), bare(x)));
      if (!twin) return;
      const label = [twin.name, twin.brand, twin.code].filter(Boolean).join(' · ');
      throw new HttpError(409, `Đã có "${label}". Nếu là loại khác, hãy ghi mã hoặc quy cách khác nhau.`);
    });
  }

  function saveDevice(id, input) {
    const name = text(input.name, 300);
    if (!name) throw new HttpError(400, 'Hãy nhập tên thiết bị.');
    const variants = (Array.isArray(input.variants) ? input.variants : []).filter((v) => v && typeof v === 'object');
    if (!variants.length) throw new HttpError(400, 'Thiết bị cần ít nhất một dòng hãng / mã hàng.');
    return tx(() => {
      if (id && input.version !== undefined && getDevice(id).version !== Number(input.version)) {
        throw new HttpError(409, 'Thiết bị này vừa được sửa ở nơi khác. Hãy mở lại rồi sửa tiếp.');
      }
      refuseDuplicates(id, name, variants);
      const fields = [name, text(input.category, 100), text(input.purpose, 500), text(input.unit, 50), JSON.stringify(paramNames(input.params))];
      let deviceId = id;
      if (id) {
        const r = db.prepare('UPDATE devices SET name=?, category=?, purpose=?, unit=?, params=?, version=version+1 WHERE id=?').run(...fields, id);
        if (!r.changes) throw new HttpError(404, 'Không tìm thấy thiết bị, có thể đã bị xóa.');
      } else {
        deviceId = Number(db.prepare('INSERT INTO devices (name, category, purpose, unit, params) VALUES (?,?,?,?,?)').run(...fields).lastInsertRowid);
      }
      const existing = new Set(db.prepare('SELECT id FROM variants WHERE device_id=?').all(deviceId).map((v) => v.id));
      // Nơi gọi không gửi món đi cùng thì giữ như đang có.
      // Không gửi ô ảnh cũng vậy: chỉ khi ô ảnh được gửi lên mà trống mới là người dùng bỏ ảnh.
      const imageOf = (v) => (v.image === undefined && existing.has(v.id) ? db.prepare('SELECT image FROM variants WHERE id=?').get(v.id).image : imageName(v.image));
      const matesOfRow = (v) => v.mates ?? (existing.has(v.id) ? unpackAttrs(db.prepare('SELECT attrs FROM variants WHERE id=?').get(v.id).attrs).mates : {});
      for (const v of variants) {
        const vals = [brandOf(v.brand), text(v.code, 200), text(v.spec), text(v.emcCode, 100), imageOf(v), text(v.stockId, 4000), cleanLink(v.link), text(v.barcode, 500), text(v.label, 300), packAttrs(cleanAttrs(v.attrs), matesOfRow(v))];
        if (existing.delete(v.id)) {
          db.prepare("UPDATE variants SET image_off=CASE WHEN ?<>'' THEN 0 WHEN image<>'' THEN 1 ELSE image_off END WHERE id=?").run(vals[4], v.id);
          db.prepare('UPDATE variants SET brand=?, code=?, spec=?, emc_code=?, image=?, stock_id=?, link=?, barcode=?, label=?, attrs=? WHERE id=?').run(...vals, v.id);
          if (vals[4]) db.prepare("UPDATE variants SET image_url='' WHERE id=?").run(v.id);
        } else {
          db.prepare('INSERT INTO variants (brand, code, spec, emc_code, image, stock_id, link, barcode, label, attrs, device_id, sid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...vals, deviceId, randomUUID());
        }
      }
      // Nơi gọi không gửi bộ phận thì giữ như đang có.
      if (input.departments !== undefined) db.prepare('UPDATE devices SET departments=? WHERE id=?').run(JSON.stringify(store.departments.resolve(input.departments)), deviceId);
      for (const gone of existing) db.prepare('DELETE FROM variants WHERE id=?').run(gone);
      return getDevice(deviceId);
    });
  }

  /** Gộp các thiết bị cùng loại thành một. Mã giữ nguyên id nên phiếu, tồn kho, lịch sử không đổi. labels: tên riêng giữ lại. */
  function mergeDevices({ ids, name, labels = {} }) {
    const list = [...new Set(Array.isArray(ids) ? ids.map(Number) : [])].map(getDevice);
    if (list.length < 2) throw new HttpError(400, 'Hãy chọn ít nhất hai món để gộp.');
    if (!text(name)) throw new HttpError(400, 'Hãy nhập tên chung.');
    return tx(() => mergeInto(list, name, labels));
  }
  /**
   * Phần ghi của việc gộp. Thẻ còn lại là thẻ có mã chung nhỏ nhất, để hai máy cùng gộp một nhóm thì ra cùng một thẻ.
   * Các thẻ khác công dụng thì công dụng riêng ghi vào thông số "Công dụng" của từng mã, thẻ chung ghi đủ các công dụng.
   */
  function mergeInto(list, name, labels) {
    if (!text(name)) throw new HttpError(400, 'Hãy nhập tên chung.');
    const [target, ...rest] = [...list].sort((a, b) => (a.sid ? 0 : 1) - (b.sid ? 0 : 1) || (a.sid || '').localeCompare(b.sid || '') || a.id - b.id);
    const values = (key) => list.map((d) => d[key]).filter(Boolean);
    // Đơn vị, loại: lấy giá trị nhiều thẻ dùng nhất, bằng nhau thì lấy của thẻ đứng trước.
    const most = (key) => [...Map.groupBy(values(key), (x) => x)].sort((a, b) => b[1].length - a[1].length)[0]?.[0] || '';
    const uses = [...new Map(list.flatMap((d) => d.variants.map((v) => purposeOf(d, v)).concat(d.purpose)).map((x) => [fold(x), x])).values()];
    const own = new Set(list.flatMap((d) => d.variants.map((v) => fold(purposeOf(d, v))))).size > 1;
    for (const d of list) {
      for (const v of d.variants) {
        const attrs = own && purposeOf(d, v) ? { ...v.attrs, [PURPOSE]: text(purposeOf(d, v), 200) } : v.attrs;
        db.prepare('UPDATE variants SET device_id=?, label=?, attrs=? WHERE id=?').run(target.id, text(labels?.[v.id], 300), packAttrs(attrs, v.mates), v.id);
      }
    }
    for (const d of rest) db.prepare('DELETE FROM devices WHERE id=?').run(d.id);
    // Công dụng chung đã gồm trong một chuỗi dài hơn thì không ghi lại.
    const purpose = uses.filter((x) => x && !uses.some((y) => y !== x && y.split(', ').map(fold).includes(fold(x)))).join(', ');
    db.prepare('UPDATE devices SET name=?, category=?, purpose=?, unit=?, params=?, departments=?, version=version+1 WHERE id=?')
      .run(text(name, 300), most('category'), text(purpose, 500), most('unit'), JSON.stringify(paramNames([...(own ? [PURPOSE] : []), ...list.flatMap((d) => d.params)])),
        JSON.stringify([...new Set(list.flatMap((d) => d.departments))]), target.id);
    return getDevice(target.id);
  }

  /** Tách một mã ra thành thiết bị riêng. */
  function splitVariant(id) {
    const v = db.prepare('SELECT * FROM variants WHERE id=?').get(id);
    if (!v) throw new HttpError(404, 'Không tìm thấy mã này.');
    const d = getDevice(v.device_id);
    if (d.variants.length < 2) throw new HttpError(400, 'Món này chỉ có một mã.');
    return tx(() => {
      const r = db.prepare('INSERT INTO devices (name, category, purpose, unit, params, departments) VALUES (?,?,?,?,?,?)').run(nameOf(d, v), d.category, purposeOf(d, { attrs: JSON.parse(v.attrs) }), d.unit, JSON.stringify(d.params.filter((p) => p !== PURPOSE)), JSON.stringify(d.departments));
      const { [PURPOSE]: _, ...attrs } = JSON.parse(v.attrs);
      db.prepare("UPDATE variants SET device_id=?, label='', attrs=? WHERE id=?").run(Number(r.lastInsertRowid), JSON.stringify(attrs), id);
      touch(d.id);
      return getDevice(Number(r.lastInsertRowid));
    });
  }

  /**
   * Sửa tên đặt bừa trong phiếu cũ và kho theo seed/corrections.json. Chỉ sửa món còn đúng tên sai đã khai báo
   * và chỉ điền hãng khi đang trống, nên không đè tên người dùng tự đặt.
   */
  function fixNames() {
    const seen = new Set(db.prepare('SELECT id FROM stock_seen').all().map((r) => r.id));
    const fixOf = (d, v) => corrections.get(`${codeKey(v.code)}|${fold(nameOf(d, v))}`);
    for (const d of catalog()) {
      // Mọi mã của thiết bị cùng đổi sang một tên thì đổi tên thiết bị, không thì chỉ ghi tên riêng cho mã.
      const alone = d.variants.every((v) => fixOf(d, v)?.name === fixOf(d, d.variants[0])?.name);
      for (const v of d.variants) {
        const was = nameOf(d, v);
        const c = fixOf(d, v);
        // Đã đúng tên và đủ hãng thì thôi, kẻo mỗi lần mở app lại tính là vừa sửa.
        if (!c || (was === c.name && (v.brand || !c.brand))) continue;
        // Món không mã hoặc chung mã được ghép với kho bằng tên: đổi tên thì phải ghi lại mối ghép.
        const stockKey = `${codeKey(v.code)}|${fold(was)}`;
        const shared = !v.code || [...seen].filter((id) => id.startsWith(`${codeKey(v.code)}|`)).length > 1;
        db.prepare('UPDATE variants SET label=?, brand=?, spec=?, stock_id=? WHERE id=?')
          .run(alone || c.name === d.name ? '' : c.name, v.brand || c.brand || '', c.spec ?? v.spec, v.stockId || (shared && seen.has(stockKey) ? stockKey : ''), v.id);
        if (alone) db.prepare('UPDATE devices SET name=?, category=? WHERE id=?').run(c.name, c.category || d.category, d.id);
        touch(d.id);
        dropTwin(v.id);
      }
    }
  }

  /** Sửa tên xong mà trùng hẳn một món khác thì nhập làm một; phiếu đang dùng món bị bỏ được chuyển sang món còn lại. */
  function dropTwin(id) {
    const all = catalog().flatMap((d) => d.variants.map((v) => ({ ...v, device: d, name: nameOf(d, v) })));
    const gone = all.find((v) => v.id === id);
    const kept = all.find((v) => v.id !== id && isDuplicate({ ...gone, spec: ownSpec(gone) }, { ...v, spec: ownSpec(v) }));
    if (!kept || gone.device.variants.length > 1) return;
    const purposes = [...new Set([kept.device.purpose, gone.device.purpose].filter(Boolean))].join(', ');
    db.prepare("UPDATE variants SET image=CASE WHEN image='' THEN ? ELSE image END, link=CASE WHEN link='' THEN ? ELSE link END WHERE id=?").run(gone.image, gone.link, kept.id);
    db.prepare('UPDATE devices SET purpose=?, departments=? WHERE id=?').run(purposes, JSON.stringify([...new Set([...kept.device.departments, ...gone.device.departments])]), kept.device.id);
    moveVariant(id, kept.id);
    db.prepare('DELETE FROM devices WHERE id=?').run(gone.device.id);
  }

  /** Phiếu đang dùng mã này chuyển sang mã kia. */
  function moveVariant(from, to) {
    const { device_id: deviceId, sid } = db.prepare('SELECT device_id, sid FROM variants WHERE id=?').get(to);
    const old = db.prepare('SELECT sid FROM variants WHERE id=?').get(from)?.sid;
    // Động cơ nào đang đi cùng mã bị bỏ thì đi cùng mã còn lại.
    if (old && sid) db.prepare('UPDATE variants SET attrs=replace(attrs, ?, ?) WHERE instr(attrs, ?)>0').run(old, sid, old);
    for (const r of db.prepare('SELECT id, body FROM requests').all()) {
      const body = JSON.parse(r.body);
      const lines = body.lines.filter((l) => l.variantId === from);
      if (!lines.length) continue;
      for (const l of lines) Object.assign(l, { variantId: to, deviceId, sid: '' });
      // Không tăng version: người đang mở phiếu này vẫn lưu được, app chỉ đổi chỗ nối với danh mục.
      db.prepare('UPDATE requests SET body=? WHERE id=?').run(JSON.stringify(body), r.id);
      read.delete(r.id);
    }
  }

  /** Điền ảnh, hãng, quy cách và link đã tra sẵn vào ô còn trống. Bản mới có thêm thì món còn thiếu được điền tiếp, không đè dữ liệu người dùng. */
  function fillProductInfo() {
    const filled = new Map();
    for (const v of db.prepare("SELECT v.id, v.sid, v.device_id, v.brand, CASE WHEN v.label<>'' THEN v.label ELSE d.name END AS name, v.code, v.spec, v.link, v.image, v.image_off AS off FROM variants v JOIN devices d ON d.id = v.device_id WHERE v.info_done<?").all(INFO_VERSION)) {
      const p = readyInfo(v);
      // Người dùng đã bỏ ảnh thì không điền lại.
      const now = { brand: v.brand || p.brand, spec: v.spec || p.spec, link: v.link || p.link, image: v.image || (v.off ? '' : p.image) };
      db.prepare('UPDATE variants SET info_done=?, brand=?, spec=?, link=?, image=?, image_url=? WHERE id=?')
        .run(INFO_VERSION, now.brand, now.spec, now.link, now.image, now.image || v.off ? '' : p.url, v.id);
      if (now.brand !== v.brand || now.spec !== v.spec) filled.set(v.id, { sid: v.sid, brand: now.brand, spec: now.spec });
      if (Object.keys(now).some((k) => now[k] !== v[k])) touch(v.device_id);
    }
    if (filled.size) fillLines(filled);
  }

  /** Hãng, quy cách app vừa điền cũng vào ô trống của phiếu đang nối món đó. Đây không phải người dùng sửa món, nên không để dấu "đã đổi" ở phiếu đã gửi. */
  function fillLines(filled) {
    const bySid = new Map([...filled.values()].filter((x) => x.sid).map((x) => [x.sid, x]));
    for (const r of db.prepare('SELECT id, body FROM requests').all()) {
      const body = JSON.parse(r.body);
      let dirty = false;
      for (const l of body.lines) {
        const info = l.sid ? bySid.get(l.sid) : filled.get(l.variantId);
        for (const k of ['brand', 'spec']) if (info?.[k] && !l[k] && l.base && !l.base[k]) { l[k] = info[k]; l.base[k] = info[k]; dirty = true; }
      }
      if (!dirty) continue;
      db.prepare('UPDATE requests SET body=? WHERE id=?').run(JSON.stringify(body), r.id);
      read.delete(r.id);
    }
  }

  function fixCatalog() {
    tx(() => { fixBrands(); fixNames(); fixBrands(); });
    fillProductInfo();
  }

  /**
   * Món thêm sau vào seed/additions.json: máy mới lẫn máy đang dùng đều nhận đúng một lần, nhớ bằng id của món.
   * Đã có món cùng mã thì thôi; người dùng xóa rồi thì không thêm lại.
   */
  function addNewSeeds() {
    const done = new Set(JSON.parse(store.getMeta('additions') || '[]'));
    for (const { id, ...device } of JSON.parse(readFileSync(path.join(seedDir, 'additions.json'), 'utf8'))) {
      if (done.has(id)) continue;
      const have = new Set(catalog().flatMap((d) => d.variants.map((v) => loose(v.code))));
      if (!device.variants.some((v) => have.has(loose(v.code)))) saveDevice(null, device);
      done.add(id);
      store.setMeta('additions', JSON.stringify([...done]));
    }
  }

  /** Đưa hàng trong kho chưa từng thấy vào danh mục. Món người dùng đã xóa thì không thêm lại. */
  function addStockItems(items) {
    const seen = new Set(db.prepare('SELECT id FROM stock_seen').all().map((r) => r.id));
    const fresh = items.filter((i) => !seen.has(i.id));
    if (!fresh.length) return;
    tx(() => {
      const devices = catalog();
      const sameCode = (i) => items.filter((x) => codeKey(x.code) === codeKey(i.code)).length;
      for (const i of fresh) {
        db.prepare('INSERT INTO stock_seen VALUES (?)').run(i.id);
        const known = devices.some((d) => d.variants.some((v) => codeKey(v.code) === codeKey(i.code)
          && (fold(nameOf(d, v)) === fold(i.name) || (i.code && sameCode(i) === 1))));
        if (known) continue;
        // Mỗi món trong kho là một sản phẩm riêng, kể cả khi trùng tên chung như "Đèn" hay "Dây".
        // Nhiều món chung một mã (khác màu) thì tên trong kho là chỗ phân biệt, nên ghi vào quy cách.
        const r = db.prepare('INSERT INTO devices (name, category, unit) VALUES (?,?,?)').run(text(i.name, 300), kindOf(i).category, text(i.unit, 50));
        db.prepare('INSERT INTO variants (device_id, brand, code, spec, sid) VALUES (?,?,?,?,?)')
          .run(Number(r.lastInsertRowid), brandOf(i.brand), text(i.code, 200), i.code && sameCode(i) > 1 ? text(i.name, 300) : '', randomUUID());
      }
    });
    fixCatalog();
  }

  /** Ghi các đợt hàng về vào dòng. Chỉ máy chủ ghi, về một lần thì không cần ghi. */
  function keepBatches(old, l) {
    const list = batchesAfter(old, l);
    if (list.length > 1) l.arrivals = list; else delete l.arrivals;
  }

  /** Phần ghi vào cột body, bỏ các trường app tự thêm khi đọc. */
  const bodyOf = ({ header, lines, uid }) => JSON.stringify({ header, lines, uid });
  const requestOf = (r) => ({ id: r.id, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at, ...JSON.parse(r.body), sentAt: r.sent_at });

  /** Mọi phiếu. Nội dung đã đọc được giữ trong bộ nhớ, chỉ phiếu vừa đổi mới phải đọc lại. Người gọi không được sửa kết quả. */
  const allRequests = () => { follow?.all(); return readAll(); };
  function readAll() {
    const bodyOf = db.prepare('SELECT * FROM requests WHERE id=?');
    const rows = db.prepare("SELECT id, version, created_at, updated_at, sent_at FROM requests WHERE deleted_at=''").all();
    const now = new Map(rows.map((r) => {
      const key = `${r.version}|${r.created_at}|${r.updated_at}|${r.sent_at}`;
      const old = read.get(r.id);
      return [r.id, old?.key === key ? old : { key, value: requestOf(bodyOf.get(r.id)) }];
    }));
    read.clear();
    for (const [id, x] of now) read.set(id, x);
    return [...now.values()].map((x) => x.value);
  }

  function getRequest(id) {
    follow?.all();
    const r = db.prepare("SELECT * FROM requests WHERE id=? AND deleted_at=''").get(id);
    if (!r) throw new HttpError(404, 'Không tìm thấy phiếu, có thể đã bị xóa.');
    const request = requestOf(r);
    return { ...request, receipts: receipts.of(id), orders: orders.of(request) };
  }
  const orders = createOrders({
    db, tx,
    readRequest: (id, trashed = false) => { follow?.all(); const r = db.prepare('SELECT * FROM requests WHERE id=?').get(id); return r && (trashed || !r.deleted_at) ? requestOf(r) : null; },
    saveRequest: (r) => db.prepare('UPDATE requests SET body=?, version=version+1, updated_at=? WHERE id=?').run(bodyOf(r), new Date().toISOString(), r.id),
  });

  /** Ghi một phiếu mới, trả về số phiếu. Gọi trong tx. */
  function insertRequest(input) {
    const now = new Date().toISOString();
    const { header, lines } = cleanRequest(input);
    for (const l of lines) delete l.was;
    follow.prepare(lines);
    // Dòng của phiếu mới luôn nhận mã mới, kể cả khi chép từ phiếu khác.
    const body = bodyOf({ header, lines: ensureIds(lines.map((l) => ({ ...l, uid: '' }))), uid: UID.test(input.uid || '') ? input.uid : randomUUID() });
    // Không dùng lại số của phiếu đã xóa: cửa sổ còn mở phiếu cũ sẽ ghi đè lên phiếu mới cùng số.
    const id = Math.max(Number(store.getMeta('lastRequestId')) || 0, db.prepare('SELECT MAX(id) AS id FROM requests').get().id || 0) + 1;
    db.prepare('INSERT INTO requests (id, body, created_at, updated_at) VALUES (?,?,?,?)').run(id, body, now, now);
    store.setMeta('lastRequestId', String(id));
    return id;
  }

  const projectName = (v) => {
    const name = text(v, 300);
    if (!projectKey(name)) throw new HttpError(400, 'Hãy nhập tên dự án.');
    return name;
  };
  const requestsOf = (key) => allRequests().filter((r) => projectKey(r.header.project) === key);
  const projectExists = (key) => Boolean(db.prepare('SELECT 1 FROM projects WHERE key=?').get(key)) || requestsOf(key).length > 0;
  /** Hàng trong kho có ghi dự án này không. Có dự án chỉ có hàng trong kho, chưa có phiếu và chưa lưu trong bảng projects. */
  const hasStock = (key) => store.warehouse.projects().some((p) => projectKey(p) === key);
  /** Các phiếu vào thùng rác cùng lúc với một dự án. */
  const trashedWith = (p) => db.prepare('SELECT * FROM requests WHERE deleted_at=?').all(p.deleted_at).filter((r) => projectKey(requestOf(r).header.project) === projectKey(p.name)).map((r) => r.id);
  /** Tên cũ của các dự án đã đổi tên: { khóa tên cũ: tên đang dùng }. Màn hình ở máy khác còn mở theo tên cũ thì việc vẫn vào đúng dự án. */
  const renamed = () => JSON.parse(store.getMeta('renamedProjects') || '{}');
  const saveRenamed = (map) => store.setMeta('renamedProjects', JSON.stringify(Object.fromEntries(Object.entries(map).slice(-200))));
  const forgetRenamed = (key) => { const { [key]: old, ...rest } = renamed(); if (old !== undefined) saveRenamed(rest); };
  const saveProject = (name, closed, at = new Date().toISOString()) => db.prepare('INSERT INTO projects VALUES (?,?,?,?)').run(projectKey(name), name, closed ? 1 : 0, at);

  /** Phần ghi của arriveLines, gọi trong tx. */
  function markArrived(lines) {
    for (const [id, picked] of Map.groupBy(lines, (l) => Number(l?.requestId))) {
      const request = getRequest(id);
      if (!request.sentAt) throw new HttpError(409, `Phiếu #${id} đang soạn, chưa gửi mua hàng.`);
      for (const p of picked) {
        const l = request.lines.find((x) => x.uid === p.uid);
        const had = Number(l?.issued) || 0;
        if (!l || had !== p.from) throw new HttpError(409, `Phiếu #${id} vừa được sửa. Hãy tải lại trang rồi ghi lại.`);
        const issued = Math.round((had + (Number(p.add) || NaN)) * 1e6) / 1e6;
        if (!(issued >= 0 && issued <= 1e9)) throw new HttpError(400, `"${l.name}": số về không hợp lệ.`);
        const day = isDay(p.day) ? p.day : '';
        if (issued > 0 && !day) throw new HttpError(400, 'Hãy chọn ngày về.');
        const old = { ...l };
        Object.assign(l, { issued, actualDate: issued > 0 ? day : '' });
        keepBatches(old, l);
      }
      orders.keepMarks(request);
      db.prepare('UPDATE requests SET body=?, version=version+1, updated_at=? WHERE id=?').run(bodyOf(request), new Date().toISOString(), id);
    }
  }

  const store = {
    imageDir,
    addStockItems,
    pendingImages: () => db.prepare("SELECT id, image_url AS url FROM variants WHERE image_url<>'' AND image='' ORDER BY id").all(),
    /** Người dùng gắn (1) hay bỏ (-1) nhãn "Hay dùng" của một mã, 0 là để app tự tính. */
    pinVariant(id, pin) {
      if (![1, 0, -1].includes(pin)) throw new HttpError(400, 'Giá trị nhãn không hợp lệ.');
      if (!db.prepare('UPDATE variants SET pin=? WHERE id=?').run(pin, id).changes) throw new HttpError(404, 'Không tìm thấy mã này, có thể đã bị xóa.');
    },
    finishImage(id, image) {
      db.prepare("UPDATE devices SET version=version+1 WHERE id=(SELECT device_id FROM variants WHERE id=? AND image='') AND ?<>''").run(id, imageName(image));
      db.prepare("UPDATE variants SET image=CASE WHEN image='' THEN ? ELSE image END, image_url='' WHERE id=?").run(imageName(image), id);
    },
    getMeta: (key) => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value,
    setMeta(key, value) { db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value); },
    close: () => db.close(),
    /** Đổi mỗi khi có bất cứ gì được ghi vào dữ liệu, bằng đường nào cũng vậy. Còn như cũ thì đọc lại chắc chắn ra kết quả cũ. */
    turn: () => `${changes.get().n}.${outside.get().data_version}`,
    catalog,
    saveDevice,
    mergeDevices,
    brandAliases: aliases,
    /** Sửa tên hãng cho cả danh mục và nhớ cách viết cũ, để kho và file cũ về sau cũng ra tên đúng. */
    renameBrand(input) {
      const [from, to] = [text(input.from, 100), text(input.to, 100)];
      if (!brandKey(from) || !brandKey(to)) throw new HttpError(400, 'Hãy nhập tên hãng.');
      tx(() => {
        const map = aliases();
        for (const k of Object.keys(map)) if (brandKey(map[k]) === brandKey(from)) map[k] = to;
        map[brandKey(from)] = to;
        map[brandKey(to)] = to;
        db.prepare("INSERT INTO meta VALUES ('brandAliases', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(map));
        fixBrands();
      });
    },
    splitVariant,
    /** Xóa một mã; món chỉ còn mã đó thì xóa luôn món. */
    deleteVariant(id) {
      const v = db.prepare('SELECT device_id FROM variants WHERE id=?').get(id);
      if (!v) throw new HttpError(404, 'Không tìm thấy mã này.');
      tx(() => {
        db.prepare('DELETE FROM variants WHERE id=?').run(id);
        if (db.prepare('SELECT 1 FROM variants WHERE device_id=?').get(v.device_id)) touch(v.device_id);
        else db.prepare('DELETE FROM devices WHERE id=?').run(v.device_id);
      });
    },
    deleteDevice(id) { db.prepare('DELETE FROM devices WHERE id=?').run(id); },
    listRequests() {
      const [got, placed] = [receipts.all(), orders.book()];
      return allRequests().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id).map(({ header, lines, ...rest }) => {
        const byLine = orders.of({ id: rest.id, lines }, placed);
        const images = [...new Set(lines.map((l) => l.image).filter(Boolean))].slice(0, 4);
        const items = [...new Set(lines.flatMap((l) => [l.name, l.code]).filter(Boolean))];
        return { ...rest, header, lineCount: lines.length, ...requestStatus(lines, header, got.get(rest.id), byLine), images, items };
      });
    },
    // Dự án của một phiếu là tên dự án ghi trong phiếu. Bảng projects chỉ giữ dự án tạo trước khi có phiếu và dấu đã xong.
    projects: () => db.prepare('SELECT name, closed, created_at AS createdAt FROM projects').all().map((p) => ({ ...p, closed: Boolean(p.closed) })),
    /** Các phiếu của một dự án, phiếu lập trước đứng trước. */
    projectRequests: (name) => requestsOf(projectKey(name)).sort((a, b) => a.id - b.id).map((r) => ({ ...r, receipts: receipts.of(r.id), orders: orders.of(r) })),
    createProject(input) {
      const name = projectName(input.name);
      if (projectExists(projectKey(name))) throw new HttpError(409, `Đã có dự án "${name}".`);
      tx(() => { saveProject(name, false); forgetRenamed(projectKey(name)); });
    },
    /** Tên đang dùng của một dự án có thể vừa đổi tên ở máy khác. Tên vẫn đang có dự án thì giữ nguyên. */
    projectNow(name) {
      const now = renamed()[projectKey(name)];
      return now === undefined || projectExists(projectKey(name)) || hasStock(projectKey(name)) ? name : now;
    },
    renamedProjects: () => Object.fromEntries(Object.entries(renamed()).filter(([key]) => !projectExists(key) && !hasStock(key))),
    /** Đổi tên thì đổi luôn trong mọi phiếu của dự án, vì tên này nằm trong file Excel. */
    updateProject(input) {
      const key = projectKey(input.name);
      if (!key || !(projectExists(key) || hasStock(key))) throw new HttpError(404, 'Không tìm thấy dự án.');
      const old = db.prepare('SELECT * FROM projects WHERE key=?').get(key);
      const name = input.newName === undefined ? old?.name || projectName(input.name) : projectName(input.newName);
      const newKey = projectKey(name);
      if (newKey !== key && projectExists(newKey)) throw new HttpError(409, `Đã có dự án "${name}".`);
      // Hàng trong kho nhận ra dự án theo tên, nên đổi trùng tên thì hàng của hai dự án lẫn vào nhau và không tách lại được.
      if (newKey !== key && hasStock(newKey)) throw new HttpError(409, `Trong kho đã có hàng ghi dự án "${name}". Hãy chọn tên khác.`);
      tx(() => {
        if (input.newName !== undefined) {
          const put = (r) => {
            const next = { ...r, header: { ...r.header, project: name } };
            db.prepare('UPDATE requests SET body=?, version=version+1 WHERE id=?').run(bodyOf(next), r.id);
            store.approval.renamed(r, next);
          };
          for (const r of requestsOf(key)) put(r);
          // Phiếu xóa riêng, đang trong thùng rác, cũng theo tên mới, để khôi phục không sinh lại dự án tên cũ. Phiếu xóa cùng một dự án trùng tên trước đây thì theo dự án đó.
          const whole = new Set(db.prepare('SELECT name, deleted_at FROM project_trash').all().filter((p) => projectKey(p.name) === key).map((p) => p.deleted_at));
          for (const x of db.prepare("SELECT * FROM requests WHERE deleted_at<>''").all()) if (!whole.has(x.deleted_at)) { const r = requestOf(x); if (projectKey(r.header.project) === key) put(r); }
          store.warehouse.renameProject(key, name);
          store.slips.moveProject(key, name);
          const { [newKey]: _, ...rest } = renamed();
          saveRenamed({ ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, projectKey(v) === key ? name : v])), ...(newKey !== key && { [key]: name }) });
        }
        db.prepare('DELETE FROM projects WHERE key=?').run(key);
        saveProject(name, input.closed === undefined ? Boolean(old?.closed) : Boolean(input.closed), old?.created_at);
      });
    },
    deleteProject(input) {
      const key = projectKey(input.name);
      const list = requestsOf(key);
      if (list.length && !input.withRequests) throw new HttpError(409, 'Dự án còn phiếu. Hãy xác nhận xóa cả phiếu.');
      const saved = db.prepare('SELECT * FROM projects WHERE key=?').get(key);
      if (!key || !(saved || list.length || hasStock(key))) return;
      // Phiếu và dự án chỉ vào thùng rác, cùng một giờ xóa để khôi phục được cả cụm. Sổ kho không đổi gì: hàng còn và lịch sử vẫn ghi tên dự án này.
      const at = new Date().toISOString();
      tx(() => {
        for (const r of list) store.deleteRequest(r.id, at);
        db.prepare('INSERT INTO project_trash (name, closed, created_at, deleted_at) VALUES (?,?,?,?)').run(saved?.name || list[0]?.header.project || projectName(input.name), saved?.closed || 0, saved?.created_at || at, at);
        db.prepare('DELETE FROM projects WHERE key=?').run(key);
        forgetRenamed(key);
        store.slips.moveProject(key, null);
      });
    },
    /** Các dự án đã xóa, mới xóa đứng trước. requests: số phiếu còn khôi phục được cùng dự án. Dự án đã có lại mà không còn phiếu nào để lấy thì thôi không kể. */
    trashedProjects() {
      const seen = new Set();
      return db.prepare('SELECT * FROM project_trash ORDER BY id DESC').all().map((p) => ({ id: p.id, name: p.name, deletedAt: p.deleted_at, requests: trashedWith(p).length })).filter((p) => {
        const key = projectKey(p.name);
        const show = p.requests > 0 || !(seen.has(key) || projectExists(key));
        seen.add(key);
        return show;
      });
    },
    restoreProject(id) {
      const p = db.prepare('SELECT * FROM project_trash WHERE id=?').get(id);
      if (!p) throw new HttpError(404, 'Dự án này không có trong thùng rác.');
      tx(() => {
        for (const r of trashedWith(p)) store.restoreRequest(r);
        if (!db.prepare('SELECT 1 FROM projects WHERE key=?').get(projectKey(p.name))) saveProject(p.name, p.closed, p.created_at);
        db.prepare('DELETE FROM project_trash WHERE id=?').run(id);
      });
      return { name: p.name };
    },
    /** Tên các dự án có hàng hay có lịch sử trong kho. gone: dự án đã xóa, chỉ còn sổ kho. */
    stockProjects() {
      const gone = new Set(db.prepare('SELECT name FROM project_trash').all().map((p) => projectKey(p.name)));
      return store.warehouse.projects().map((name) => ({ name, gone: gone.has(projectKey(name)) && !projectExists(projectKey(name)) }));
    },
    /** Mọi dòng của mọi phiếu, mới nhất trước: dùng cho lịch sử mua và cảnh báo mua trùng. */
    history() {
      return allRequests()
        .flatMap(({ id, createdAt, header, lines }) => lines.filter((l) => l.name && l.qty > 0).map((l) => ({
          requestId: id, project: header.project, requester: header.requester, date: header.date || createdAt.slice(0, 10),
          variantId: l.variantId, name: l.name, code: l.code, brand: l.brand, unit: l.unit, total: l.qty * l.sets, note: l.note, price: l.price || 0, supplier: l.supplier || '', bundle: bundleOf(lines, l),
        }))).sort((a, b) => b.date.localeCompare(a.date) || b.requestId - a.requestId);
    },
    /** Mọi món còn phải mua hoặc đang chờ về, của các phiếu đã gửi mua hàng trong mọi dự án chưa xong. index: vị trí dòng trong phiếu. */
    toBuy() {
      const closed = new Set(db.prepare('SELECT key FROM projects WHERE closed=1').all().map((p) => p.key));
      const book = orders.book();
      return allRequests().filter((r) => r.sentAt && !closed.has(projectKey(r.header.project))).flatMap((r) => {
        const byLine = orders.of(r, book);
        return r.lines.flatMap((l, index) => {
          if (!l.name || !isPending(l)) return [];
          const at = {
            requestId: r.id, index, uid: l.uid, issued: l.issued || 0, arrivedOn: l.actualDate || '', project: r.header.project, department: r.header.department, requester: r.header.requester, due: dueOf(l, r.header), promised: '', orders: [],
            name: l.name, code: l.code, brand: l.brand, spec: l.spec, unit: l.unit, image: l.image, link: l.link, note: l.note, buyNote: l.buyNote || '', supplier: l.supplier || '', price: l.price || 0, variantId: l.variantId, ...(l.was ? { was: l.was } : {}),
            set: l.set || '', lead: Boolean(l.lead), bundled: Boolean(l.bundled), bundle: bundleOf(r.lines, l), setKey: l.set ? setKey(membersOf(r.lines, l)) : '', setName: l.set ? setName(membersOf(r.lines, l)[0]) : '',
          };
          const placed = byLine[l.uid];
          if (!placed) return [{ ...at, status: statusOf(l), left: Math.max(0, Math.round((total(l) - l.issued) * 1e6) / 1e6) }];
          // Dòng đặt theo đơn: phần đang chờ về và phần chưa đặt là hai mục riêng, để phần thiếu không bị quên.
          const list = placed.list.filter((o) => o.arrived < o.qty).map(({ id, number }) => ({ id, number }));
          return [placed.rest > 0 && { ...at, status: l.issued > 0 ? 'part' : 'todo', left: placed.rest, partly: true },
            placed.open > 0 && { ...at, status: 'ordered', left: placed.open, promised: promisedOf(placed), orders: list }].filter(Boolean);
        });
      });
    },
    /** Đánh dấu hoặc bỏ dấu "Đã đặt" cho nhiều dòng ở nhiều phiếu. Phiếu đã đổi so với danh sách đang xem thì không đánh dấu dòng nào. */
    orderLines({ lines, on }) {
      if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Chưa chọn món nào.');
      tx(() => {
        for (const [id, picked] of Map.groupBy(lines, (l) => Number(l?.requestId))) {
          const request = getRequest(id);
          for (const p of picked) {
            const l = request.lines[p.index];
            if (!l || l.name !== p.name || l.code !== p.code || l.spec !== p.spec) throw new HttpError(409, `Phiếu #${id} vừa được sửa. Danh sách đã được tải lại, hãy thử lại.`);
            if (request.orders[l.uid]) throw new HttpError(409, `"${l.name}" đang nằm trong đơn ${request.orders[l.uid].list.map((o) => o.number).join(', ')}. Đặt thêm hay bỏ đặt thì sửa ở đơn đó.`);
            l.note = text(markOrdered(l.note, on));
          }
          db.prepare('UPDATE requests SET body=?, version=version+1, updated_at=? WHERE id=?').run(bodyOf(request), new Date().toISOString(), id);
        }
      });
    },
    /** Ghi chú của người mua cho một món, ở mọi phiếu có món đó. lines: [{ requestId, uid }]. Chỉ đụng tới ô ghi chú này nên không cần so phiên bản. */
    noteLines({ lines, note }) {
      if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Chưa chọn món nào.');
      tx(() => {
        for (const [id, picked] of Map.groupBy(lines, (l) => Number(l?.requestId))) {
          const request = getRequest(id);
          for (const p of picked) {
            const l = request.lines.find((x) => x.uid === p.uid);
            if (!l) throw new HttpError(409, `Phiếu #${id} vừa được sửa. Hãy tải lại trang rồi ghi lại.`);
            l.buyNote = text(note);
          }
          db.prepare('UPDATE requests SET body=?, version=version+1, updated_at=? WHERE id=?').run(bodyOf(request), new Date().toISOString(), id);
        }
      });
    },
    /**
     * Ghi hàng về cho nhiều dòng ở nhiều phiếu. lines: [{ requestId, uid, from, add, day }]: from là tổng đã về mà màn hình đang thấy,
     * add là số vừa về (âm là hoàn tác). Số đã đổi ở nơi khác thì không ghi dòng nào, để bấm hai lần không cộng hai lần.
     */
    arriveLines({ lines }) {
      if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'Chưa chọn món nào.');
      tx(() => markArrived(lines));
    },
    kits: () => db.prepare('SELECT * FROM kits ORDER BY name').all().map((k) => ({ id: k.id, name: k.name, lines: follow.linked(JSON.parse(k.body)) })),
    createKit(input) {
      const name = text(input.name, 200);
      if (!name) throw new HttpError(400, 'Hãy đặt tên cho bộ.');
      // Ngày giao, hợp đồng, lý do là của từng phiếu nên không lưu vào bộ mẫu.
      const { lines } = cleanRequest({ header: {}, lines: input.lines });
      const kept = lines.filter((l) => l.name).map((l) => ({ ...l, deliveryDate: '', actualDate: '', issued: 0, contract: '', reason: '', note: '', buyNote: '', type: '', supplier: '', price: 0, marked: false, uid: undefined, base: undefined, was: undefined }));
      if (!kept.length) throw new HttpError(400, 'Bộ cần ít nhất một thiết bị.');
      db.prepare('INSERT INTO kits (name, body) VALUES (?,?)').run(name, JSON.stringify(kept));
    },
    deleteKit(id) { db.prepare('DELETE FROM kits WHERE id=?').run(id); },
    getRequest,
    /** Vừa sửa một thiết bị: các phiếu vừa đổi theo, [{ id, sent }]. */
    followed: () => follow.all(),
    sidOf: (sid) => follow.find(cleanSid(sid))?.sid || cleanSid(sid),
    /** Dự án trong file đã xuất so với app: tên đã có chưa, phiếu nào đang có trong app. */
    compareProject({ name, requests }) {
      const have = new Map(allRequests().map((r) => [r.uid, { id: r.id, project: r.header.project }]));
      return { nameTaken: Boolean(projectKey(name)) && projectExists(projectKey(name)), requests: requests.map((r) => ({ ...r, exists: have.get(r.uid) || null })) };
    },
    /**
     * Nạp dự án từ file. mode 'new': thành dự án mới, tên phải chưa có. mode 'add': chỉ thêm phiếu chưa có trong app, không đụng phiếu đang có.
     * Ghi hết hoặc không ghi gì.
     */
    importProject({ name, closed, requests }, mode, newName) {
      return tx(() => {
        const to = mode === 'new' ? projectName(newName) : name;
        const { nameTaken, requests: list } = store.compareProject({ name: to, requests });
        if (mode === 'new' && nameTaken) throw new HttpError(409, `Đã có dự án "${to}". Hãy đặt tên khác.`);
        const chosen = mode === 'new' ? list : list.filter((r) => !r.exists);
        if (!chosen.length) throw new HttpError(409, 'Mọi phiếu trong file đã có trong app.');
        if (projectKey(to) && !nameTaken) saveProject(to, closed);
        // Hai phiếu đang dùng không được chung mã, nên bản chép thứ hai nhận mã mới.
        for (const { uid, header, lines, exists } of chosen) {
          const id = insertRequest({ uid: exists ? '' : uid, header: { ...header, project: to }, lines });
          getRequest(id).lines.forEach(({ uid: line }, i) => {
            const { received, receivedDate, receivedBy } = lines[i];
            if (received > 0) receipts.put(id, line, { qty: received, day: receivedDate, by: text(receivedBy, 100) });
          });
        }
        return { name: to, added: chosen.length, skipped: list.length - chosen.length };
      });
    },
    createRequest(input) {
      return tx(() => getRequest(insertRequest(input)));
    },
    updateRequest(id, input) {
      const { header, lines } = cleanRequest(input);
      orders.keepMarks({ id, lines: ensureIds(lines) });
      const before = new Map(getRequest(id).lines.map((l) => [l.uid, l]));
      // Màn hình của Thủ kho không nhận giá. Phiếu gửi lên mà thiếu hẳn ô giá thì giữ giá đang có, không bao giờ ghi thành trống.
      const unpriced = new Set((Array.isArray(input.lines) ? input.lines : []).filter((l) => l?.uid && l.price === undefined).map((l) => l.uid));
      for (const l of lines) if (unpriced.has(l.uid) && before.get(l.uid)?.price > 0) l.price = before.get(l.uid).price;
      for (const l of lines) keepBatches(before.get(l.uid), l);
      follow.prepare(lines, before);
      const r = db.prepare("UPDATE requests SET body=?, version=version+1, updated_at=? WHERE id=? AND version=? AND deleted_at=''")
        .run(bodyOf({ header, lines, uid: getRequest(id).uid }), new Date().toISOString(), id, Number(input.version) || 0);
      if (!r.changes) {
        getRequest(id);
        throw new HttpError(409, 'Phiếu này vừa được sửa ở một cửa sổ khác.');
      }
      // Cửa sổ đang mở có thể vừa ghi lại thông tin thiết bị cũ.
      follow.run([getRequest(id)]);
      return getRequest(id);
    },
    /** Gửi phiếu cho người mua, hoặc rút lại về đang soạn. Chỉ rút được khi chưa món nào được đặt hay đã về. */
    sendRequest(id, { on, version }) {
      const r = getRequest(id);
      if (Number(version) !== r.version) throw new HttpError(409, 'Phiếu này vừa được sửa ở một cửa sổ khác.');
      if (Boolean(on) === Boolean(r.sentAt)) return r;
      if (on) {
        if (!r.lines.length) throw new HttpError(400, 'Phiếu chưa có thiết bị nào.');
        const problem = firstProblem(r.lines);
        if (problem) throw new HttpError(400, problem.message);
      } else if (r.lines.some((l) => ['ordered', 'part', 'done'].includes(statusOf(l)))) throw new HttpError(409, 'Đã có món được đặt hoặc đã về nên không rút lại được.');
      else if (Object.keys(r.orders).length) throw new HttpError(409, 'Phiếu có món nằm trong đơn đặt hàng nên không rút lại được.');
      else if (r.lines.some((l) => r.receipts[l.uid])) throw new HttpError(409, 'Đã có món được ghi là đã nhận nên không rút lại được.');
      db.prepare('UPDATE requests SET sent_at=? WHERE id=?').run(on ? new Date().toISOString() : '', id);
      return getRequest(id);
    },
    /** Người đề nghị ghi số đã nhận. Không đổi phiếu, không đổi version. */
    receive: (id, items, by) => receipts.save(getRequest(id), items, by),
    /** Sổ đã nhận của mọi phiếu: số phiếu → { mã dòng: { qty, day, by } }. */
    receipts: () => receipts.all(),
    deleteRequest(id, at = new Date().toISOString()) {
      const r = db.prepare("UPDATE requests SET deleted_at=?, version=version+1 WHERE id=? AND deleted_at=''").run(at, id);
      if (!r.changes) throw new HttpError(404, 'Không tìm thấy phiếu, có thể đã bị xóa.');
    },
    /** Phiếu đã xóa, mới xóa đứng trước. */
    trash: () => db.prepare("SELECT * FROM requests WHERE deleted_at<>'' ORDER BY deleted_at DESC").all().map((r) => {
      const { id, header, lines } = requestOf(r);
      return { id, deletedAt: r.deleted_at, title: header.title, project: header.project, requester: header.requester, date: header.date, items: lines.map((l) => l.name).filter(Boolean) };
    }),
    restoreRequest(id) {
      const r = db.prepare("UPDATE requests SET deleted_at='', version=version+1 WHERE id=? AND deleted_at<>''").run(id);
      if (!r.changes) throw new HttpError(404, 'Phiếu này không có trong thùng rác.');
      follow.run([getRequest(id)]);
      return getRequest(id);
    },
    purgeRequest(id) {
      tx(() => {
        const last = Math.max(Number(store.getMeta('lastRequestId')) || 0, db.prepare('SELECT MAX(id) AS id FROM requests').get().id || 0);
        store.setMeta('lastRequestId', String(last));
        const r = db.prepare("DELETE FROM requests WHERE id=? AND deleted_at<>''").run(id);
        if (!r.changes) throw new HttpError(404, 'Phiếu này không có trong thùng rác.');
        store.approval.purge(id);
        receipts.purge(id);
      });
    },
  };

  store.warehouse = createWarehouse({
    db, tx, catalog, sidOf: (sid) => store.sidOf(sid), allRequests, arrive: markArrived, projectNow: (name) => store.projectNow(name),
    readRequest: (id) => { try { return getRequest(id); } catch { return null; } },
    closedProjects: () => new Set(db.prepare('SELECT key FROM projects WHERE closed=1').all().map((p) => p.key)),
  });
  store.slips = createSlipInbox({ db, dir: path.join(dataDir, 'phieu-zalo'), receipt: (id) => Boolean(db.prepare("SELECT 1 FROM stock_in WHERE id=? AND cancelled_at=''").get(id)) });
  store.departments = createDepartments({ db, tx, getMeta: store.getMeta, setMeta: store.setMeta });

  // Ảnh có sẵn của app: chép cả khi cập nhật bản mới, bỏ qua ảnh đã có.
  for (const f of readdirSync(path.join(seedDir, 'images'))) {
    if (!existsSync(path.join(imageDir, f))) copyFileSync(path.join(seedDir, 'images', f), path.join(imageDir, f));
  }
  const isNew = !db.prepare("SELECT 1 FROM meta WHERE key='seeded'").get();
  if (isNew) {
    const seed = JSON.parse(readFileSync(path.join(seedDir, 'catalog.json'), 'utf8'));
    if (!catalog().length) for (const d of seed) saveDevice(null, d);
    db.prepare("INSERT INTO meta VALUES ('seeded', ?)").run(new Date().toISOString());
  }
  addNewSeeds();
  fixCatalog();
  store.sync = createSync({ db, tx, getMeta: store.getMeta, setMeta: store.setMeta, imageDir, departments: store.departments, dataDir, fetchImpl, moveVariant, readyInfo, ownSpec, fillInfo: fillProductInfo, seedOf, beforeJoin: backup.beforeJoin, nowIs: (from, to) => follow?.alias(from, to) });
  store.arrange = createArrange({ db, tx, catalog, getDevice, mergeInto, getMeta: store.getMeta, setMeta: store.setMeta, backup });
  if (isNew) store.arrange.arrangeSeed();
  store.auth = createAuth({ db, tx });
  store.approval = createApproval({ db });
  store.orders = orders;
  store.allRequests = allRequests;
  store.backup = backup;
  store.lostImages = createLostImages({
    db, tx, catalog, imageDir, backup, infoOf, touch, sidOf: (sid) => store.sidOf(sid),
    requests: () => db.prepare('SELECT * FROM requests').all().map(requestOf),
  });
  store.supplement = createSupplement({
    db, tx, catalog, imageDir, backup, touch, HttpError, sidOf: (sid) => store.sidOf(sid),
    clean: { brand: brandOf, text, link: cleanLink, image: imageName }, fill: (items) => fillLines(new Map(items.map((x) => [x.id, x]))),
  });
  // Dữ liệu từ bản chưa có nhật ký AI: chép lại một bản trước khi thêm bảng mới. Bảng cũ không bị đụng tới, nên chép lỗi thì app vẫn mở được.
  if (!isNew && !db.prepare("SELECT 1 FROM sqlite_master WHERE name='ai_log'").get()) {
    try { store.backup.beforeUpgrade(); } catch (e) { console.error('Sao lưu trước khi nâng cấp:', e); }
  }
  store.aiLog = createAiLog({ db });
  // Lần đầu có phần "phiếu đi theo thiết bị": mỗi dòng cũ được ghi thêm mã ẩn, nên chép lại một bản trước.
  const isOld = !db.prepare("SELECT 1 FROM sqlite_master WHERE name='sid_alias'").get();
  if (isOld && db.prepare('SELECT 1 FROM requests').get()) try { store.backup.beforeUpgrade(); } catch (e) { console.error('Sao lưu trước khi nâng cấp:', e); }
  const judged = (r) => (store.auth.enabled() ? store.approval.last(r.id) : '');
  follow = createFollow({
    db, catalog, readAll, together: (fn) => (inTx ? fn() : tx(fn)),
    save(r, lines, bump) {
      db.prepare(`UPDATE requests SET body=?${bump ? ', version=version+1' : ''} WHERE id=?`).run(bodyOf({ ...r, lines }), r.id);
      read.delete(r.id);
    },
    dayOf: (r) => (r.sentAt || ['sent', 'approved'].includes(judged(r)) ? localDay() : ''),
    watched: (r) => judged(r) === 'sent',
  });
  if (isOld) tx(() => {
    follow.run(db.prepare("SELECT * FROM requests WHERE deleted_at<>''").all().map(requestOf));
    for (const k of db.prepare('SELECT id, body FROM kits').all()) db.prepare('UPDATE kits SET body=? WHERE id=?').run(JSON.stringify(follow.linked(JSON.parse(k.body))), k.id);
  });
  follow.all();
  return store;
}

const paramNames = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => text(x, 40)).filter(Boolean))].slice(0, 12);
/**
 * Món đi cùng của một động cơ (mates: { Driver: mã ẩn }) nằm chung ô attrs với các thông số, tên có dấu ~ ở đầu.
 * Nhờ vậy danh sách chung giữa các máy mang theo được, máy còn bản app cũ sửa món cũng không làm mất.
 */
export const MATE = '~';
export const packAttrs = (attrs, mates = {}) => JSON.stringify({ ...attrs, ...Object.fromEntries(ROLES.filter((r) => cleanSid(mates?.[r])).map((r) => [MATE + r, mates[r]])) });
export function unpackAttrs(json) {
  const [attrs, mates] = [{}, {}];
  for (const [k, v] of Object.entries(JSON.parse(json))) if (!k.startsWith(MATE)) attrs[k] = v; else if (ROLES.includes(k.slice(1)) && cleanSid(v)) mates[k.slice(1)] = v;
  return { attrs, mates };
}
const cleanAttrs = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).map(([k, v]) => [text(k, 40), text(v, 100)]).filter(([k, v]) => k && v).slice(0, 30));
const UID = /^[0-9a-f-]{36}$/;
export const IMAGE_NAME = /^[\w-]+_\d{1,5}x\d{1,5}\.(png|jpg)$/;
const imageName = (v) => (IMAGE_NAME.test(v || '') ? v : '');

/** Chỉ nhận link http(s), bỏ những dạng như javascript: */
export function cleanLink(v) {
  const s = text(v);
  return ['http:', 'https:'].includes(URL.parse(s)?.protocol) ? s : '';
}

// title: tên phiếu người dùng tự đặt, chỉ dùng trong app, không vào form Excel. note: ghi chú chung của phiếu, ô "Note" trên form.
// Ở dòng: note là ghi chú của người đề nghị (và dấu "Đã đặt"), buyNote là ghi chú của người mua. Hai ô riêng để không ai ghi đè lên ai.
// setRows: 'one' là file Excel ghi mỗi bộ một dòng, trống là mỗi món một dòng.
const HEADER_FIELDS = ['title', 'setRows', 'project', 'date', 'number', 'requester', 'position', 'department', 'checker', 'approver', 'deliveryDate', 'type', 'contract', 'note'];
const LINE_FIELDS = ['name', 'code', 'emcCode', 'brand', 'spec', 'unit', 'deliveryDate', 'actualDate', 'type', 'reason', 'note', 'buyNote', 'contract', 'supplier'];
const quantity = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(Number(v), 1e12) : fallback);

const facts = (o) => Object.fromEntries(FOLLOWED.filter(([k]) => typeof o[k] === 'string').map(([k]) => [k, text(o[k])]));
const wasDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

const MAX_LINES = 2000;
export function cleanRequest(input) {
  if (!input || !input.header || typeof input.header !== 'object' || !Array.isArray(input.lines)) throw new HttpError(400, 'Dữ liệu phiếu không hợp lệ.');
  // Báo lỗi thay vì âm thầm bỏ bớt dòng.
  if (input.lines.length > MAX_LINES) throw new HttpError(400, `Một phiếu chứa tối đa ${MAX_LINES} dòng. Hãy tách thành nhiều phiếu.`);
  const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, text(obj?.[k])]));
  return {
    header: pick(input.header, HEADER_FIELDS),
    lines: tidySets(input.lines.map((l) => ({
      ...pick(l, LINE_FIELDS),
      uid: text(l?.uid, 16),
      deviceId: Number(l?.deviceId) || null,
      variantId: Number(l?.variantId) || null,
      qty: quantity(l?.qty, 0),
      sets: quantity(l?.sets, 1),
      issued: quantity(l?.issued, 0),
      price: quantity(l?.price, 0),
      image: imageName(l?.image),
      link: cleanLink(l?.link),
      marked: Boolean(l?.marked),
      // sid: mã ẩn của mã hàng đang nối. base, was: xem public/follow.js.
      sid: cleanSid(l?.sid),
      ...(l?.base ? { base: facts(l.base) } : {}),
      ...(l?.was && wasDay(l.was.at) ? { was: { ...facts(l.was), at: l.was.at } } : {}),
      // set, lead, bundled: món mua theo bộ, xem public/sets.js.
      set: text(l?.set, 16), lead: Boolean(l?.lead), bundled: Boolean(l?.bundled),
    }))),
  };
}
