// Đồng bộ danh sách thiết bị qua một thư mục chung (ví dụ thư mục Google Drive trên máy).
// Món có sẵn trong máy lúc mới kết nối được ghi với thời điểm '0', nên không bao giờ đè lên bản người khác đã sửa.
// Mỗi máy chỉ ghi file của chính mình (thiet-bi/<mã máy>.json) nên Drive không phải gộp hai người ghi cùng một file.
// Đơn vị đồng bộ là một mã; bản sửa sau cùng được giữ. Riêng ảnh được xét riêng, xem lib/sync-image.js: bản mới hơn mà không có ảnh không xóa ảnh đang có.
// Xóa có mật khẩu thì xóa ở mọi máy, trừ khi có máy sửa món đó sau lúc xóa.
// Dự án, phiếu, đơn hàng, tài khoản, khóa AI và số tồn không bao giờ được ghi vào thư mục chung.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import path from 'node:path';
import { isDuplicate } from '../public/match.js';
import { createDeletePass } from './delete-pass.js';
import { bestImage, imageMark, nextTime } from './sync-image.js';
import { HttpError } from './db.js';
import { createCloud, folderIdOf, isLink, newKey, scriptFor } from './cloud.js';

const CARD = ['name', 'category', 'purpose', 'unit', 'params', 'departments'];
const OWN = ['brand', 'code', 'spec', 'emcCode', 'image', 'link', 'barcode', 'label', 'attrs'];
const IMAGE = /^[\w-]+_\d{1,5}x\d{1,5}\.(png|jpg)$/;

const hashOf = (r) => createHash('sha256').update(JSON.stringify([r.card, ...[...CARD, ...OWN].map((k) => r[k])])).digest('hex');

/** Chỉ nhận bản ghi đúng dạng: file trong thư mục chung có thể đang tải dở hoặc bị sửa tay. */
function validRecord(r) {
  return r && typeof r.sid === 'string' && typeof r.card === 'string' && typeof r.t === 'string' && typeof r.name === 'string' && r.name.trim()
    && ['category', 'purpose', 'unit', 'brand', 'code', 'spec', 'emcCode', 'image', 'link', 'barcode', 'label'].every((k) => typeof r[k] === 'string')
    && Array.isArray(r.params) && Array.isArray(r.departments) && r.attrs && typeof r.attrs === 'object'
    && (!r.image || IMAGE.test(r.image)) && (!r.link || /^https?:\/\//i.test(r.link));
}

export function createSync({ db, tx, getMeta, setMeta, imageDir, departments, dataDir, fetchImpl, moveVariant = () => {}, nowIs = () => {}, readyInfo = () => ({}), ownSpec = (v) => v.spec, fillInfo = () => {}, seedOf = () => null, beforeJoin = () => {}, now = () => new Date().toISOString() }) {
  /** Tên, hãng, mã, quy cách để nhận ra món. Quy cách do app tự điền thì coi như trống, xem ownSpec trong lib/db.js. */
  const nameOfRecord = (r) => ({ name: r.label || r.name, brand: r.brand, code: r.code, spec: ownSpec(r) });
  /** Bản đang có trước khi app điền thông tin tra sẵn vào ô trống. Chỉ khác bấy nhiêu thì không phải người dùng vừa sửa món. */
  function beforeFill(was, record) {
    const ready = readyInfo({ name: record.label || record.name, code: record.code, spec: record.spec });
    const filled = ['brand', 'spec', 'link', 'image'].filter((k) => record[k] && was[k] === '' && ready[k] === record[k]);
    return filled.length ? { ...record, ...Object.fromEntries(filled.map((k) => [k, ''])) } : null;
  }

  // Nối qua web thì gộp trên bản chép của thư mục chung, mỗi đường link một bản chép riêng.
  const cacheOf = (link) => path.join(dataDir, 'chung', createHash('sha256').update(link).digest('hex').slice(0, 12));
  const link = () => getMeta('syncLink') || '';
  const folderOf = () => (link() ? cacheOf(link()) : getMeta('syncFolder') || '');
  const columns = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const table of ['devices', 'variants']) if (!columns(table).has('sid')) db.exec(`ALTER TABLE ${table} ADD COLUMN sid TEXT NOT NULL DEFAULT ''`);
  // Bản đã đồng bộ gần nhất của từng mã trên máy này, để biết mã nào vừa được sửa tại đây.
  db.exec('CREATE TABLE IF NOT EXISTS sync_state (sid TEXT PRIMARY KEY, hash TEXT NOT NULL, t TEXT NOT NULL, record TEXT NOT NULL, mine INTEGER NOT NULL)');

  let last = { at: '', error: '', received: 0, sent: 0 };
  const deletePass = createDeletePass({ getMeta, setMeta });

  /** Mã riêng của máy. Chép nguyên thư mục data sang máy khác thì máy đó nhận mã mới. */
  function machineId() {
    const [id, host] = (getMeta('syncMachine') || '').split('|');
    if (id && host === hostname()) return id;
    const fresh = randomUUID();
    setMeta('syncMachine', `${fresh}|${hostname()}`);
    return fresh;
  }

  /**
   * Quên những gì đã đồng bộ: lần sau coi như mới vào thư mục chung, bản trên thư mục chung được ưu tiên.
   * fill: máy trước đó đứng riêng, nên ô nào bản chung còn trống thì nhận phần người dùng đã điền ở máy này. Máy vừa rời một kết nối khác
   * hay vừa khôi phục bản cũ thì không, vì ô trống ở bản chung có thể là người khác đã xóa đi.
   */
  function forget(fill = false) {
    setMeta('syncNoFill', fill ? '' : '1');
    db.exec('DELETE FROM sync_state');
    setMeta('syncDeleted', '{}');
    setMeta('syncJoined', '');
  }

  const markOfLink = (url) => createHash('sha256').update(url).digest('hex').slice(0, 16);

  /** value: đường dẫn thư mục trên máy, hoặc link kết nối Apps Script. Để trống là ngắt. auto: link lấy từ link-chung.txt của app. */
  function configure(value, auto = false) {
    let text = String(value ?? '').trim().replace(/^"(.*)"$/, '$1');
    const web = /^https?:/i.test(text);
    if (web) {
      if (folderIdOf(text)) throw bad('Đây là link thư mục. Hãy dán vào ô "Link thư mục Drive" để lấy mã Apps Script.');
      if (!isLink(text)) throw bad('Link kết nối phải là link Web app của Apps Script, kết thúc bằng /exec.');
      // Link vừa lấy từ Apps Script chưa có khóa: ghép khóa đã đặt trong mã.
      if (!text.includes('?key=')) {
        if (!getMeta('syncKey')) throw bad('Link này thiếu khóa. Hãy dán đầy đủ link kết nối, hoặc lấy mã Apps Script trên máy này trước.');
        text += `?key=${getMeta('syncKey')}`;
      }
    } else if (text && (!path.isAbsolute(text) || !statSync(text, { throwIfNoEntry: false })?.isDirectory())) {
      throw bad('Không thấy thư mục này trên máy. Hãy chép đúng đường dẫn đầy đủ của thư mục.');
    }
    const [folder, url] = web ? ['', text] : [text, ''];
    if (folder !== (getMeta('syncFolder') || '') || url !== link()) {
      const before = Boolean(folderOf());
      tx(() => { forget(!before); setMeta('syncFolder', folder); setMeta('syncLink', url); setMeta('syncAuto', auto ? markOfLink(url) : ''); });
    }
    // Người dùng tự ngắt thì app không tự nối lại.
    setMeta('syncOff', text ? '' : '1');
    last = { at: '', error: '', received: 0, sent: 0 };
    // Thư mục trên máy thì đồng bộ ngay; nối qua web thì nơi gọi chạy cycle().
    if (folder) run();
    return status();
  }
  const bad = (message) => new HttpError(400, message);

  /** Mã Apps Script cho thư mục Drive; khóa giữ nguyên giữa các lần lấy. */
  function script(folderLink) {
    const id = folderIdOf(folderLink);
    if (!id) throw bad('Hãy dán link thư mục, dạng https://drive.google.com/drive/folders/...');
    if (!getMeta('syncKey')) setMeta('syncKey', newKey());
    return scriptFor(id, getMeta('syncKey'));
  }

  /**
   * Nối theo yêu cầu từ trang Cài đặt. Trang không hiện link đang dùng, nên đang nối bằng link mà đổi sang link khác thì thử link mới trước:
   * không dùng được thì giữ nguyên kết nối cũ, kẻo mất cả hai.
   */
  async function connect(value) {
    const text = String(value ?? '').trim();
    if (!text) throw bad('Hãy dán link kết nối trước khi bấm Lưu.');
    if (link() && text !== link() && isLink(text) && text.includes('?key=')) {
      try { await createCloud({ cacheDir: cacheOf(text), imageDir, fetchImpl }).check(text); } catch (e) { throw bad(`Link mới chưa dùng được nên app giữ kết nối đang có. ${e.message}`); }
    }
    configure(text);
    // Lượt đồng bộ của kết nối cũ còn dở thì chờ xong mới chạy lượt mới.
    if (working) await working;
    return cycle();
  }

  /**
   * Theo link có sẵn của app (link-chung.txt), gọi mỗi lần mở app. Máy chưa nối bao giờ thì nối. Máy đang dùng link có sẵn mà file đã đổi link
   * thì chuyển theo, sau khi thử link mới. Máy đã tự ngắt, hay dùng link hoặc thư mục riêng, thì để yên.
   */
  async function followDefault(url) {
    if (!url) return;
    if (link() === url) { setMeta('syncAuto', markOfLink(url)); return; }
    // syncMachine có từ lần đồng bộ đầu: máy từng nối ở bản app cũ mà nay không nối là người dùng đã ngắt.
    if (!folderOf()) { if (!getMeta('syncOff') && !getMeta('syncMachine')) configure(url, true); return; }
    const old = link();
    if (!old || getMeta('syncAuto') !== markOfLink(old)) return;
    // Link cũ còn dùng được thì gửi nốt phần vừa sửa ở máy này.
    await cycle();
    try { await createCloud({ cacheDir: cacheOf(url), imageDir, fetchImpl }).check(url); } catch (e) { console.error('Link danh sách chung mới chưa dùng được, giữ kết nối cũ:', e.message); return; }
    if (link() !== old) return;
    configure(url, true);
    if (working) await working;
  }

  /** Phần trả về trang web. Link có khóa nên không bao giờ gửi ra, đường dẫn thư mục trên máy thì hiện được. */
  const view = () => {
    const { folder, web, ...rest } = status();
    return { connected: Boolean(folder), web, folder: web ? '' : folder, running: Boolean(working), ...rest };
  };

  const status = () => ({ folder: link() || getMeta('syncFolder') || '', web: Boolean(link()), ...last });

  /** Thời điểm của bản được điền thêm lúc mới nối: ngay sau bản cũ, lệch ngẫu nhiên một chút để hai máy cùng điền một món không ra hai bản cùng giờ. */
  function fillTime(t) {
    const n = Math.floor(Math.random() * 1000);
    const at = Date.parse(nextTime(t));
    return /^\d{4}-/.test(t) && !Number.isNaN(at) ? new Date(at + n).toISOString() : `${t}1${String(n).padStart(3, '0')}`;
  }
  /**
   * Máy vừa nối: món nào bản chung còn trống ô mà người dùng máy này đã điền thì ghép vào, rồi gửi cho mọi máy. Trả về các mã đã ghép.
   * Giá trị của danh mục mẫu và thông tin app tra sẵn không tính là người dùng điền: người khác có thể đã chủ động xóa chúng.
   */
  function fillBlanks(remote) {
    const filled = new Set();
    const empty = (x) => (Array.isArray(x) ? !x.length : !x);
    for (const row of localRows()) {
      const r = remote.get(row.sid);
      if (!r) continue;
      const mine = recordOf(row);
      const seed = seedOf({ code: mine.code, name: mine.label || mine.name }) || (mine.label && seedOf({ code: mine.code, name: mine.name })) || null;
      const ready = readyInfo({ name: mine.label || mine.name, code: mine.code, spec: mine.spec });
      const fields = ['brand', 'spec', 'emcCode', 'link', 'barcode', 'purpose', ...(seed ? [] : ['category', 'unit', 'departments', 'params'])];
      const add = Object.fromEntries(fields.filter((k) => empty(r[k]) && !empty(mine[k]) && ready[k] !== mine[k] && !seed?.has(`${k}|${mine[k]}`)).map((k) => [k, mine[k]]));
      if (!seed) {
        const attrs = Object.entries(mine.attrs).filter(([k, v]) => v && !r.attrs[k]);
        if (attrs.length) add.attrs = { ...r.attrs, ...Object.fromEntries(attrs) };
      }
      if (!Object.keys(add).length) continue;
      const mark = r.imageT ?? (r.image ? r.t : undefined);
      remote.set(r.sid, { ...r, ...add, ...(mark !== undefined && { imageT: mark }), t: fillTime(r.t) });
      filled.add(r.sid);
    }
    return filled;
  }

  /** Món người khác thêm hay sửa mà người dùng máy này chưa xem, mới nhất trước. */
  const news = () => JSON.parse(getMeta('syncNews') || '[]');
  function remember(changes) {
    if (!changes.length) return;
    const all = new Map(news().map((x) => [x.sid, x]));
    for (const x of changes) {
      const old = all.get(x.sid);
      all.delete(x.sid);
      all.set(x.sid, old?.kind === 'new' ? { ...x, kind: 'new' } : x);
    }
    setMeta('syncNews', JSON.stringify([...all.values()].slice(-500)));
  }
  /** Đã xem tới thời điểm này; món về sau đó vẫn còn báo. */
  const seen = (until) => setMeta('syncNews', JSON.stringify(news().filter((x) => x.at > String(until ?? ''))));

  function ensureSids() {
    for (const table of ['devices', 'variants']) {
      const set = db.prepare(`UPDATE ${table} SET sid=? WHERE id=?`);
      for (const { id } of db.prepare(`SELECT id FROM ${table} WHERE sid=''`).all()) set.run(randomUUID(), id);
    }
  }

  const SELECT = `SELECT v.id, v.sid, v.device_id, v.brand, v.code, v.spec, v.emc_code AS emcCode, v.image, v.link, v.barcode, v.label, v.attrs, v.info_done AS info,
    d.sid AS card, d.name, d.category, d.purpose, d.unit, d.params, d.departments FROM variants v JOIN devices d ON d.id = v.device_id`;
  const recordOf = (row) => ({
    sid: row.sid, card: row.card, info: row.info,
    ...Object.fromEntries([...CARD, ...OWN].map((k) => [k, row[k]])),
    params: JSON.parse(row.params), departments: JSON.parse(row.departments).sort(), attrs: JSON.parse(row.attrs),
  });
  // Hai câu này chạy cho từng món mỗi lượt đồng bộ, nên chỉ soạn một lần.
  const allRows = db.prepare(`${SELECT} ORDER BY v.id`);
  const oneRow = db.prepare(`${SELECT} WHERE v.sid=?`);
  const oneState = db.prepare('SELECT * FROM sync_state WHERE sid=?');
  const localRows = () => allRows.all();
  const rowOf = (sid) => oneRow.get(sid);

  const stateOf = (sid) => oneState.get(sid);
  /** record: món như đang hiện ở máy này. raw: bản ghi gốc ở thời điểm t, khác record khi phần chung của thẻ do mã khác mang tới. */
  const saveState = (record, t, mine, raw = record) => db.prepare('INSERT INTO sync_state VALUES (?,?,?,?,?) ON CONFLICT(sid) DO UPDATE SET hash=excluded.hash, t=excluded.t, record=excluded.record, mine=excluded.mine')
    .run(record.sid, hashOf(record), t, JSON.stringify({ ...raw, t }), mine ? 1 : 0);
  const rawOf = (state) => JSON.parse(state.record);

  /** Thời điểm sửa ở máy này phải sau bản đang có, kể cả khi đồng hồ máy này chạy chậm hơn máy đã sửa trước. */
  function after(t) {
    const at = now();
    return !t || at > t || Number.isNaN(Date.parse(t)) ? at : new Date(Date.parse(t) + 1).toISOString();
  }

  /** Mã đã bị người có quyền xóa: sid → lúc xóa và thông tin để nhận ra bản trùng. */
  const tombs = () => JSON.parse(getMeta('syncDeleted') || '{}');
  const validTomb = (x) => x && ['t', 'name', 'brand', 'code', 'spec'].every((k) => typeof x[k] === 'string');
  function addTombs(more) {
    const all = tombs();
    for (const [sid, x] of Object.entries(more || {})) if (validTomb(x) && !(all[sid]?.t >= x.t)) all[sid] = { t: x.t, name: x.name, brand: x.brand, code: x.code, spec: x.spec };
    setMeta('syncDeleted', JSON.stringify(all));
  }
  /**
   * Gọi trước khi xóa các mã (theo id) để nhớ chúng là gì, rồi gọi hàm trả về sau khi xóa xong
   * để lần đồng bộ sau xóa ở mọi máy. Lưu không thành công thì không ghi dấu xóa.
   */
  function markDeleted(ids) {
    if (!folderOf()) return () => {};
    ensureSids();
    const gone = localRows().filter((r) => ids.includes(r.id)).map((r) => [r.sid, { t: after(stateOf(r.sid)?.t), ...nameOfRecord(recordOf(r)) }]);
    // Tên, công dụng chung của thẻ có thể mới chỉ đi kèm mã sắp xóa: ghi lại vào các mã còn lại của thẻ.
    const cards = localRows().filter((r) => ids.includes(r.id)).map((r) => [r.device_id, stateOf(r.sid)?.t || '']);
    return () => {
      addTombs(Object.fromEntries(gone));
      for (const row of localRows()) {
        const state = stateOf(row.sid);
        const t = cards.filter(([id]) => id === row.device_id).map((x) => x[1]).sort().at(-1);
        if (state && t > state.t && state.hash === hashOf(recordOf(row))) saveState(recordOf(row), t, true, { ...recordOf(row), ...imageMark(rawOf(state), recordOf(row), t) });
      }
    };
  }
  const deletedBy = (r, [sid, x]) => sid === r.sid || isDuplicate(x, nameOfRecord(r));
  /** Bản ghi này cũ hơn một lần xóa của chính nó hoặc của món trùng với nó. */
  const isGone = (r, list) => list.some((x) => x[1].t >= r.t && deletedBy(r, x));

  /** Xóa ở máy này những mã người khác đã xóa, trừ mã được sửa sau lúc xóa. */
  function applyDeletes(changes, first, gone) {
    const list = Object.entries(tombs());
    if (!list.length) return;
    for (const row of localRows()) {
      const record = recordOf(row);
      const t = stateOf(record.sid)?.t || '';
      // gone: bản mới hơn của mã này đã bị xóa ở nơi khác, máy này còn giữ bản cũ.
      if (!isGone({ ...record, t }, list) && !(gone.get(record.sid) > t)) continue;
      db.prepare('DELETE FROM variants WHERE id=?').run(row.id);
      db.prepare('UPDATE devices SET version=version+1 WHERE id=?').run(row.device_id);
      db.prepare('DELETE FROM devices WHERE id=? AND NOT EXISTS (SELECT 1 FROM variants WHERE device_id=devices.id)').run(row.device_id);
      if (!first) changes.push({ sid: record.sid, kind: 'deleted', ...nameOfRecord(record), at: now() });
    }
  }

  /** Bản mới nhất của mỗi mã trong thư mục chung, kể cả file của máy này (để còn đủ sau khi khôi phục bản sao lưu). every: mọi bản của mỗi mã, để tìm ảnh. */
  function readRemote(dir, every = new Map()) {
    const out = new Map();
    const folder = path.join(dir, 'thiet-bi');
    if (!existsSync(folder)) return out;
    for (const file of readdirSync(folder)) {
      if (!file.endsWith('.json')) continue;
      let items = [];
      try {
        const body = JSON.parse(readFileSync(path.join(folder, file), 'utf8'));
        items = body.items;
        deletePass.adopt(body.deletePassword);
        addTombs(body.deleted);
      } catch { continue; }
      for (const r of Array.isArray(items) ? items : []) {
        if (!validRecord(r)) continue;
        if (!(out.get(r.sid)?.t >= r.t)) out.set(r.sid, r);
        every.set(r.sid, [...(every.get(r.sid) || []), r]);
      }
    }
    return out;
  }

  /** Máy vừa vào thư mục đã có dữ liệu: món trùng nhận mã chung và bản trên thư mục chung được ưu tiên. */
  function join(remote) {
    const records = [...remote.values()].sort((a, b) => a.sid.localeCompare(b.sid));
    // Mã chung đã có sẵn ở máy này (máy từng nối, vừa khôi phục bản sao lưu) thì không gán cho món khác.
    const used = new Set(localRows().map((r) => r.sid));
    for (const row of localRows()) {
      if (remote.has(row.sid)) continue;
      const mine = nameOfRecord(recordOf(row));
      const hit = records.find((r) => !used.has(r.sid) && isDuplicate(mine, nameOfRecord(r)));
      if (hit) {
        used.add(hit.sid);
        db.prepare('UPDATE variants SET sid=? WHERE id=?').run(hit.sid, row.id);
        renameMate(row.sid, hit.sid);
        if (!db.prepare('SELECT 1 FROM devices WHERE sid=?').get(hit.card)) db.prepare('UPDATE devices SET sid=? WHERE id=?').run(hit.card, row.device_id);
      }
    }
    // Món chưa ai có thì để lượt này gửi lên, ghi thời điểm '0' như món có sẵn, kẻo thêm xong mà máy khác không bao giờ thấy.
    for (const row of localRows()) if (remote.has(row.sid)) saveState(recordOf(row), '', false);
  }

  /** Mã ẩn đổi thì các động cơ đang ghi mã đó là món đi cùng cũng đổi theo, kể cả trong bản ghi sắp gửi cho máy khác. */
  function renameMate(from, to) {
    if (!from || from === to) return;
    db.prepare('UPDATE variants SET attrs=replace(attrs, ?, ?) WHERE instr(attrs, ?)>0').run(from, to, from);
    db.prepare('UPDATE sync_state SET record=replace(record, ?, ?) WHERE instr(record, ?)>0').run(from, to, from);
  }

  // Bản app trước ghi các mã trùng đã bỏ ở đây; nay dùng dấu xóa để mọi máy cùng biết.
  const dropped = () => new Set(JSON.parse(getMeta('syncDropped') || '[]'));

  /**
   * Hai máy tự thêm cùng một món thì nhập làm một: giữ mã nhỏ hơn, nội dung lấy bản sửa sau cùng, nên máy nào cũng ra cùng kết quả.
   * fresh: mã vừa thêm ở lượt này; touched: gồm cả mã vừa đổi thành món khác. Hai mã cùng vừa về từ nơi khác thì giữ nguyên như nơi đó.
   */
  function unify(dir, fresh, touched, changes) {
    for (const sid of [...touched].sort()) {
      const row = rowOf(sid);
      if (!row) continue;
      const mine = nameOfRecord(recordOf(row));
      const twin = localRows().filter((x) => x.sid !== sid && !(fresh.has(sid) && fresh.has(x.sid)) && isDuplicate(mine, nameOfRecord(recordOf(x))))
        .sort((x, y) => (x.sid < y.sid ? -1 : 1))[0];
      if (!twin) continue;
      const [win, lose] = row.sid < twin.sid ? [row, twin] : [twin, row];
      const [kept, gone] = win.id < lose.id ? [win, lose] : [lose, win];
      const [a, b] = [stateOf(win.sid), stateOf(lose.sid)];
      const newer = b.t > a.t ? lose : win;
      const { attrs, ...raw } = rawOf(newer === lose ? b : a);
      const picture = bestImage(raw, [rawOf(a), rawOf(b)], canShow(dir));
      const t = picture ? nextTime(b.t > a.t ? b.t : a.t) : b.t > a.t ? b.t : a.t;
      const record = { ...raw, ...picture, attrs: JSON.parse(JSON.stringify(attrs).replaceAll(lose.sid, win.sid)), sid: win.sid };
      db.prepare('DELETE FROM variants WHERE id=?').run(gone.id);
      db.prepare('UPDATE variants SET sid=? WHERE id=?').run(win.sid, kept.id);
      nowIs(lose.sid, win.sid);
      db.prepare('DELETE FROM sync_state WHERE sid=?').run(lose.sid);
      renameMate(lose.sid, win.sid);
      apply({ ...record, t });
      if (gone.device_id !== kept.device_id) {
        db.prepare('UPDATE devices SET version=version+1 WHERE id=?').run(gone.device_id);
        db.prepare('DELETE FROM devices WHERE id=? AND NOT EXISTS (SELECT 1 FROM variants WHERE device_id=devices.id)').run(gone.device_id);
      }
      saveState(recordOf(rowOf(win.sid)), t, Boolean(a.mine || newer === lose || picture), record);
      moveVariant(gone.id, kept.id);
      // Dấu xóa không kèm tên, nên chỉ bỏ đúng mã này, không đụng tới món đã nhập vào.
      addTombs({ [lose.sid]: { t: b.t || '0', name: '', brand: '', code: '', spec: '' } });
      const said = changes.findIndex((x) => x.sid === lose.sid || (x.sid === win.sid && x.kind === 'new'));
      if (said >= 0) {
        changes.splice(said, 1);
        const got = recordOf(rowOf(win.sid));
        if (newer !== kept) changes.push({ sid: win.sid, kind: 'changed', name: got.label || got.name, brand: got.brand, code: got.code, at: now() });
      }
    }
  }

  /** Ảnh đi kèm bản ghi. Trả về false khi Drive chưa tải ảnh về tới, để lần sau nhận tiếp. */
  function fetchImage(dir, name) {
    if (!name) return true;
    const to = path.join(imageDir, name);
    if (existsSync(to)) return true;
    const from = path.join(dir, 'anh', name);
    if (!statSync(from, { throwIfNoEntry: false })?.size) return false;
    copyFileSync(from, `${to}.tmp`);
    renameSync(`${to}.tmp`, to);
    return true;
  }

  /** Ảnh này có file để hiện không: ở máy này hoặc trong thư mục chung. */
  const canShow = (dir) => (name) => existsSync(path.join(imageDir, name)) || Boolean(statSync(path.join(dir, 'anh', name), { throwIfNoEntry: false })?.size);

  /** Bản ghi này đã được điền thông tin tra sẵn tới bản nào. Máy còn dùng app cũ không ghi, coi như chưa điền; đã điền rồi mà người dùng xóa đi thì không điền lại. */
  const infoAt = (r) => (Number.isInteger(r.info) && r.info > 0 && r.info < 1000 ? r.info : 0);

  /** Ghi một bản ghi nhận từ máy khác vào danh mục. cards: bản mới nhất của phần chung trong mỗi thẻ. */
  function apply(r) {
    const old = rowOf(r.sid);
    const known = departments.list();
    const fresh = r.departments.filter((n) => typeof n === 'string' && !known.some((d) => d.name.toLowerCase() === n.toLowerCase()));
    for (const name of fresh) try { departments.add({ name }); } catch { /* đã có dưới cách viết khác */ }
    const fields = [r.name, r.category, r.purpose, r.unit, JSON.stringify(r.params), JSON.stringify(r.departments)];
    let device = db.prepare('SELECT id FROM devices WHERE sid=?').get(r.card)?.id;
    // Phần chung của thẻ lấy theo lần sửa mới nhất trong các mã của thẻ.
    const newest = device && db.prepare('SELECT MAX(s.t) AS t FROM variants v JOIN sync_state s ON s.sid=v.sid WHERE v.device_id=? AND v.sid<>?').get(device, r.sid).t;
    if (device && newest > r.t) db.prepare('UPDATE devices SET version=version+1 WHERE id=?').run(device);
    else if (device) db.prepare('UPDATE devices SET name=?, category=?, purpose=?, unit=?, params=?, departments=?, version=version+1 WHERE id=?').run(...fields, device);
    else device = Number(db.prepare('INSERT INTO devices (name, category, purpose, unit, params, departments, sid) VALUES (?,?,?,?,?,?,?)').run(...fields, r.card).lastInsertRowid);
    const values = OWN.map((k) => (k === 'attrs' ? JSON.stringify(r.attrs) : r[k]));
    if (old) {
      db.prepare('UPDATE variants SET brand=?, code=?, spec=?, emc_code=?, image=?, link=?, barcode=?, label=?, attrs=?, device_id=?, info_done=? WHERE id=?').run(...values, device, infoAt(r), old.id);
      if (old.device_id !== device) {
        db.prepare('UPDATE devices SET version=version+1 WHERE id=?').run(old.device_id);
        db.prepare('DELETE FROM devices WHERE id=? AND NOT EXISTS (SELECT 1 FROM variants WHERE device_id=devices.id)').run(old.device_id);
      }
    } else {
      db.prepare('INSERT INTO variants (brand, code, spec, emc_code, image, link, barcode, label, attrs, device_id, sid, info_done) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...values, device, r.sid, infoAt(r));
    }
    // Người dùng ở máy khác đã chủ động bỏ ảnh thì máy này cũng không đề nghị lấy lại.
    db.prepare('UPDATE variants SET image_off=? WHERE sid=?').run(!r.image && r.imageT ? 1 : 0, r.sid);
  }

  /** Tên, công dụng, bộ phận chung của mỗi thẻ lấy theo bản ghi mới nhất trong các mã còn lại, nên máy nào cũng ra như nhau. */
  function settleCards() {
    for (const rows of Map.groupBy(localRows(), (r) => r.device_id).values()) {
      const best = rows.map((r) => rawOf(stateOf(r.sid))).filter((r) => r.card === rows[0].card).sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : a.sid < b.sid ? -1 : 1))[0];
      const now = recordOf(rows[0]);
      if (!best || CARD.every((k) => JSON.stringify(best[k]) === JSON.stringify(now[k]))) continue;
      db.prepare('UPDATE devices SET name=?, category=?, purpose=?, unit=?, params=?, departments=?, version=version+1 WHERE id=?')
        .run(best.name, best.category, best.purpose, best.unit, JSON.stringify(best.params), JSON.stringify(best.departments), rows[0].device_id);
    }
  }

  function writeOwn(dir, me) {
    const file = path.join(dir, 'thiet-bi', `${me}.json`);
    // Những gì file này đã có thì giữ, kể cả khi máy vừa khôi phục bản sao lưu cũ.
    const all = new Map();
    try { for (const r of JSON.parse(readFileSync(file, 'utf8')).items) if (validRecord(r)) all.set(r.sid, r); } catch { /* chưa có file */ }
    for (const x of db.prepare('SELECT record FROM sync_state WHERE mine=1').all()) { const r = JSON.parse(x.record); if (!(all.get(r.sid)?.t > r.t)) all.set(r.sid, r); }
    for (const sid of dropped()) all.delete(sid);
    let deleted = {};
    try { deleted = JSON.parse(readFileSync(file, 'utf8')).deleted || {}; } catch { /* chưa có file */ }
    deleted = { ...deleted, ...tombs() };
    const items = [...all.values()].sort((a, b) => a.sid.localeCompare(b.sid));
    mkdirSync(path.join(dir, 'thiet-bi'), { recursive: true });
    mkdirSync(path.join(dir, 'anh'), { recursive: true });
    for (const { image } of items) {
      const from = image && path.join(imageDir, image);
      if (image && existsSync(from) && !existsSync(path.join(dir, 'anh', image))) copyFileSync(from, path.join(dir, 'anh', image));
    }
    const text = JSON.stringify({ machine: hostname(), deletePassword: deletePass.value() || undefined, deleted: Object.keys(deleted).length ? deleted : undefined, items }, null, 1);
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
  }

  /** Một lượt: nhận bản mới của máy khác, rồi gửi những gì vừa sửa tại máy này. Lỗi thì ghi lại, lượt sau thử tiếp. */
  function run() {
    const dir = folderOf();
    if (!dir) return status();
    try {
      if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Không thấy thư mục chung. Hãy kiểm tra Google Drive đã mở chưa.');
      const me = machineId();
      let received = 0;
      let sent = 0;
      const every = new Map();
      const remote = readRemote(dir, every);
      // Nối vào danh sách đã có dữ liệu thì bản chung thay phần riêng của máy này: chép lại một bản trước. Không chép được thì chưa nối.
      if (!getMeta('syncJoined') && remote.size) try { beforeJoin(); } catch (e) { throw new Error(`Chưa sao lưu được nên app chưa nhận danh sách chung. ${e.message}`); }
      tx(() => {
        ensureSids();
        // Món nhận ở lượt trước từ máy chưa cập nhật có thể còn thiếu ảnh, hãng, quy cách mà app này biết: điền rồi gửi lại cho mọi máy.
        fillInfo();
        const first = !getMeta('syncJoined');
        if (first) {
          if (remote.size) join(remote);
          setMeta('syncJoined', '1');
        }
        // Mã đã xóa thì không nhận lại nữa.
        const list = Object.entries(tombs());
        const gone = new Map();
        for (const [sid, r] of remote) if (isGone(r, list)) { remote.delete(sid); gone.set(sid, r.t); }
        const filled = first && !getMeta('syncNoFill') ? fillBlanks(remote) : [];
        // Sửa tại máy này được ghi nhận trước, để bản cũ hơn của máy khác không đè lên.
        for (const row of localRows()) {
          const record = recordOf(row);
          const state = stateOf(record.sid);
          if (state && state.hash === hashOf(record)) continue;
          const was = state && rawOf(state);
          // App tự điền ô trống thì cũng chỉ nhích, và ảnh app điền thua mọi ảnh người dùng đã đặt.
          const bare = state && !first && beforeFill(was, record);
          if (bare && state.hash === hashOf(bare)) {
            saveState(record, nextTime(state.t), true, { ...record, ...imageMark(was, record, '0') });
            sent += 1;
            continue;
          }
          // Chỉ đổi ảnh thì nhích thời điểm vừa đủ, để không đè lên chỗ người khác vừa sửa ở các ô còn lại.
          const at = first ? '0' : after(state?.t);
          const t = state && !first && record.image && state.hash === hashOf({ ...record, image: was.image }) ? nextTime(state.t) : at;
          const off = !record.image && db.prepare('SELECT image_off AS off FROM variants WHERE id=?').get(row.id).off;
          saveState(record, t, true, { ...record, ...imageMark(was, record, at, off) });
          sent += 1;
        }
        // Bản mới nhất thiếu ảnh mà bản khác của đúng món đó có thì ghép ảnh vào, rồi gửi lại cho mọi máy.
        const healed = new Set(filled);
        for (const [sid, r] of remote) {
          const state = stateOf(sid);
          if (state && !rowOf(sid)) continue;
          const mine = state && rawOf(state);
          const newest = mine && state.t >= r.t ? mine : r;
          const picture = bestImage(newest, [...every.get(sid), ...(mine ? [mine] : [])], canShow(dir));
          if (!picture) continue;
          remote.set(sid, { ...newest, ...picture, sid, t: nextTime(newest.t) });
          healed.add(sid);
        }
        const incoming = [...remote.values()].filter((r) => {
          const state = stateOf(r.sid);
          return !dropped().has(r.sid) && (!state || r.t > state.t);
        }).sort((a, b) => a.t.localeCompare(b.t));
        const applied = [];
        const fresh = new Set();
        const touched = new Set();
        const changes = [];
        for (const r of incoming) {
          // Đã xóa trên máy này thì không thêm lại, trừ khi máy khác sửa nó sau lúc xóa: khi đó mọi máy đều còn món này.
          if (stateOf(r.sid) && !rowOf(r.sid) && !list.some((x) => deletedBy(r, x))) continue;
          if (!fetchImage(dir, r.image)) continue;
          const old = rowOf(r.sid);
          // Chỉ có ảnh quay lại thì không báo là người khác vừa sửa món.
          const factsOf = (record) => hashOf(healed.has(r.sid) ? { ...record, image: '' } : record);
          const before = old && factsOf(recordOf(old));
          const was = old && nameOfRecord(recordOf(old));
          apply(r);
          applied.push(r);
          const got = recordOf(rowOf(r.sid));
          if (!old) fresh.add(r.sid);
          if (!old || !isDuplicate(was, nameOfRecord(got), true)) touched.add(r.sid);
          if (!first && before !== factsOf(got)) changes.push({ sid: r.sid, kind: old ? 'changed' : 'new', name: got.label || got.name, brand: got.brand, code: got.code, at: now() });
          received += 1;
        }
        // Lấy đúng bản đang nằm trong máy sau khi ghi (phần chung của thẻ có thể do mã khác mang tới) để không gửi ngược lại.
        for (const r of applied) saveState(recordOf(rowOf(r.sid)), r.t, healed.has(r.sid), r);
        unify(dir, fresh, touched, changes);
        applyDeletes(changes, first, gone);
        settleCards();
        // Tên ảnh còn mà file ở máy này đã mất: lấy lại file từ thư mục chung.
        for (const { image } of localRows()) fetchImage(dir, image);
        for (const row of localRows()) {
          const record = recordOf(row);
          const state = stateOf(record.sid);
          if (state.hash !== hashOf(record)) saveState(record, state.t, Boolean(state.mine), rawOf(state));
        }
        remember(changes);
      });
      writeOwn(dir, me);
      last = { at: now(), error: '', received, sent };
    } catch (e) {
      console.error('Đồng bộ thiết bị:', e);
      last = { ...last, error: e.message };
    }
    return status();
  }

  /** Một lượt đầy đủ. Nối qua web thì tải về trước, gộp, rồi gửi lên; hai lượt không chạy chồng nhau. */
  let working = null;
  function cycle() {
    working ||= (async () => {
      const url = link();
      if (!url) return run();
      try {
        const cloud = createCloud({ cacheDir: cacheOf(url), imageDir, fetchImpl });
        mkdirSync(cacheOf(url), { recursive: true });
        const remote = await cloud.pull(url);
        if (url !== link()) return status();
        run();
        if (!last.error) await cloud.push(url, machineId(), remote);
      } catch (e) {
        console.error('Đồng bộ thiết bị:', e.message);
        last = { ...last, error: e.message };
      }
      return status();
    })().finally(() => { working = null; });
    return working;
  }

  return { run, markDeleted, deletePass, cycle, script, configure, connect, status, view, followDefault, forget, news: () => news().reverse(), seen };
}
