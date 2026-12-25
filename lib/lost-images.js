// Tìm lại ảnh cho món đang thiếu ảnh, từ những gì còn trên máy: bản sao lưu, phiếu đã lập và ảnh có sẵn của app.
// Chỉ nhận ảnh của đúng món đó và còn file; không chắc thì thôi. App chỉ liệt kê, người dùng xem rồi bấm mới ghi, và chỉ điền chỗ trống.
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { codeKey, isDuplicate, nameOf } from '../public/match.js';

const sameThing = (a, b) => (a.code || b.code ? codeKey(a.code) === codeKey(b.code) && isDuplicate(a, b) : isDuplicate(a, b));

/**
 * catalog: danh mục; backup: list() và dir của các bản sao lưu; requests(): mọi phiếu; sidOf(mã ẩn): mã ẩn đang dùng;
 * infoOf(món): thông tin tra sẵn của app; touch(id thiết bị): thẻ vừa đổi.
 */
export function createLostImages({ db, tx, catalog, imageDir, backup, requests, sidOf, infoOf, touch }) {
  const has = (name) => Boolean(name) && existsSync(path.join(imageDir, name));
  /** File ảnh có dùng được không. Bản sao lưu để ở ổ khác thì ảnh cũng nằm ở đó, chép về để dùng. */
  function ready(name, dir) {
    if (has(name)) return true;
    const from = name && path.join(dir, 'images', path.basename(name));
    if (!from || !existsSync(from)) return false;
    const to = path.join(imageDir, path.basename(name));
    copyFileSync(from, `${to}.tmp`);
    renameSync(`${to}.tmp`, to);
    return true;
  }

  function fromBackup(file, find) {
    const old = new DatabaseSync(file, { readOnly: true });
    try {
      const have = new Set(old.prepare('PRAGMA table_info(variants)').all().map((c) => c.name));
      const [sid, label] = ['sid', 'label'].map((c) => (have.has(c) ? `v.${c}` : "''"));
      for (const v of old.prepare(`SELECT ${sid} AS sid, CASE WHEN ${label}<>'' THEN ${label} ELSE d.name END AS name, v.brand, v.code, v.spec, v.image FROM variants v JOIN devices d ON d.id=v.device_id WHERE v.image<>'' ORDER BY v.id`).all()) find(v);
    } finally { old.close(); }
  }

  /** Món thiếu ảnh mà tìm lại được: [{ id, name, brand, code, spec, image, from: 'backup' | 'request' | 'app', at }]. */
  function list() {
    const off = new Set(db.prepare('SELECT id FROM variants WHERE image_off=1').all().map((r) => r.id));
    const lost = new Map(catalog().flatMap((d) => d.variants.map((v) => ({ id: v.id, sid: v.sid, name: nameOf(d, v), brand: v.brand, code: v.code, spec: v.spec, image: v.image })))
      .filter((v) => !off.has(v.id) && !has(v.image)).map((v) => [v.id, v]));
    const found = [];
    const { dir, items } = backup.list();
    /** Món đang thiếu ảnh ứng với món cũ này: đúng mã ẩn, không thì phải chỉ một món trùng. */
    const match = (old) => {
      const sid = old.sid && sidOf(old.sid);
      const all = [...lost.values()].filter((v) => sameThing(v, old));
      return all.find((v) => sid && v.sid === sid) || (all.length === 1 ? all[0] : null);
    };
    const take = (old, from, at) => {
      const v = lost.size && match(old);
      if (!v || !ready(old.image, dir)) return;
      lost.delete(v.id);
      found.push({ id: v.id, name: v.name, brand: v.brand, code: v.code, spec: v.spec, image: old.image, from, at });
    };
    for (const x of items) {
      if (!lost.size) break;
      try { fromBackup(path.join(dir, x.name), (v) => take(v, 'backup', x.at)); } catch (e) { console.error('Tìm ảnh trong bản sao lưu:', x.name, e.message); }
    }
    // Phiếu mới sửa đứng trước. Phiếu đã gửi giữ cả ảnh trước lúc đổi.
    for (const r of lost.size ? requests().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []) {
      for (const l of r.lines) for (const image of [l.image, l.was?.image]) if (image && (l.sid || l.variantId)) take({ ...l, image }, 'request', String(r.id));
    }
    for (const v of [...lost.values()]) {
      const image = infoOf(v)?.file;
      if (has(image)) { lost.delete(v.id); found.push({ id: v.id, name: v.name, brand: v.brand, code: v.code, spec: v.spec, image, from: 'app', at: '' }); }
    }
    return found.sort((a, b) => a.id - b.id);
  }

  /** take: id các món nhận ảnh; skip: id các món người dùng không muốn, lần sau không đề nghị nữa. */
  function apply({ take = [], skip = [] }) {
    const now = new Map(list().map((x) => [x.id, x]));
    return tx(() => {
      let count = 0;
      for (const id of new Set(take)) {
        const x = now.get(id);
        if (!x) continue;
        db.prepare("UPDATE variants SET image=?, image_url='' WHERE id=?").run(x.image, id);
        touch(db.prepare('SELECT device_id AS id FROM variants WHERE id=?').get(id).id);
        count += 1;
      }
      for (const id of new Set(skip)) if (now.has(id) && !take.includes(id)) db.prepare("UPDATE variants SET image_off=1 WHERE id=?").run(id);
      return { count };
    });
  }

  return { list, apply };
}
