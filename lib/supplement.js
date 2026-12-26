// File bổ sung thông tin: hãng, quy cách, link mua hàng tra được cho các món người dùng tự thêm, nên không có sẵn trong app.
// App chỉ liệt kê, người dùng xem rồi bấm mới ghi. Chỉ điền ô trống; ảnh minh họa của app thì đề nghị thay bằng ảnh đúng mã hoặc cùng dòng.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { isDuplicate, nameOf } from '../public/match.js';

export const KIND = 'bo-sung-thiet-bi';
const MAX_ITEMS = 5000;
/** Ảnh có sẵn của app, từ ảnh minh họa tới ảnh đúng mã. Ảnh người dùng tự thêm có tên khác nên không bao giờ bị thay. */
const RANK = { 'mau-': 1, 'dong-': 2, 'anh-': 3 };
const rank = (image) => RANK[/^(mau|dong|anh)-/.exec(image || '')?.[0]] || 0;

/** clean: { brand, text, link, image } viết giá trị đúng dạng như trong danh mục; fill([{ id, sid, brand, spec }]): đưa vào phiếu đang nối món đó. */
export function createSupplement({ db, tx, catalog, imageDir, backup, sidOf, touch, clean, fill, HttpError }) {
  /** Việc làm được với danh mục lúc này: [{ id, name, code, image, add: { brand?, spec?, link?, image? } }]. */
  function plan(file) {
    if (file?.kind !== KIND || !Array.isArray(file.items)) throw new HttpError(400, 'Đây không phải file bổ sung thông tin của app.');
    if (file.items.length > MAX_ITEMS) throw new HttpError(400, `File có quá nhiều món (tối đa ${MAX_ITEMS}).`);
    const all = catalog().flatMap((d) => d.variants.map((v) => ({ d, v })));
    const bySid = new Map(all.filter((x) => x.v.sid).map((x) => [x.v.sid, x]));
    const off = new Set(db.prepare('SELECT id FROM variants WHERE image_off=1').all().map((r) => r.id));
    const todo = new Map();
    let missing = 0;
    for (const x of file.items) {
      const item = x && typeof x === 'object' ? x : {};
      const find = { name: clean.text(item.name), brand: '', code: clean.text(item.code), spec: clean.text(item.was) };
      // Đúng mã ẩn của món, không thì phải chỉ một món trùng tên, mã và quy cách.
      const same = all.filter(({ d, v }) => find.name && isDuplicate(find, { name: nameOf(d, v), brand: '', code: v.code, spec: v.spec }));
      const hit = (item.sid && bySid.get(sidOf(String(item.sid)))) || (same.length === 1 ? same[0] : null);
      if (!hit) { missing += 1; continue; }
      const { d, v } = hit;
      if (todo.has(v.id)) continue;
      const add = Object.fromEntries([['brand', clean.brand(item.brand)], ['spec', clean.text(item.spec)], ['link', clean.link(item.link)]].filter(([k, value]) => value && !v[k]));
      const image = clean.image(item.image);
      if (!off.has(v.id) && rank(image) > rank(v.image) && (!v.image || rank(v.image)) && existsSync(path.join(imageDir, image))) add.image = image;
      if (Object.keys(add).length) todo.set(v.id, { id: v.id, sid: v.sid, device: d.id, name: nameOf(d, v), code: v.code, image: v.image, add });
    }
    return { missing, items: [...todo.values()] };
  }

  const list = (file) => { const { missing, items } = plan(file); return { missing, items: items.map(({ sid, device, ...x }) => x) }; };

  /** take: id các món người dùng giữ lại sau khi xem. */
  function apply(file, take) {
    const items = plan(file).items.filter((x) => take.includes(x.id));
    if (!items.length) return { count: 0 };
    try { backup.beforeArrange(); } catch (e) { throw new HttpError(500, `Chưa ghi gì vì không sao lưu được: ${e.message}`); }
    return tx(() => {
      for (const { id, device, add } of items) {
        for (const k of ['brand', 'spec', 'link']) if (add[k]) db.prepare(`UPDATE variants SET ${k}=? WHERE id=? AND ${k}=''`).run(add[k], id);
        if (add.image) db.prepare("UPDATE variants SET image=?, image_url='' WHERE id=?").run(add.image, id);
        touch(device);
      }
      fill(items.map(({ id, sid, add }) => ({ id, sid, brand: add.brand || '', spec: add.spec || '' })));
      return { count: items.length };
    });
  }

  return { list, apply };
}
