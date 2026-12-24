// Danh sách kho Google Sheet người dùng khai trong Cài đặt.
import { HttpError } from './db.js';
import { csvUrl, fold } from './stock.js';

const MAX_STOCKS = 20;
const NAME = 60;

/**
 * Lưu trong meta 'stocks': { next, list: [{ id, name, link, on }] }. id dạng kho1, kho2… không dùng lại sau khi bỏ kho,
 * vì món trong danh mục có thể còn ghi mối ghép theo id cũ. Chưa có danh sách thì link đang dùng (hoặc link mặc định) là kho đầu tiên.
 */
export function createStockList({ getMeta, setMeta, defaultLink }) {
  const read = () => {
    const saved = getMeta('stocks');
    if (saved) return JSON.parse(saved);
    const link = getMeta('stockLink') ?? defaultLink;
    return { next: 2, list: link ? [{ id: 'kho1', name: 'Kho 1', link, on: true }] : [] };
  };
  const save = (data) => { setMeta('stocks', JSON.stringify(data)); };

  /** Kiểm tra tên và link, không để hai kho cùng một trang tính vì số tồn sẽ bị cộng đôi. */
  function clean({ name, link }, others) {
    const s = { name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME), link: String(link ?? '').trim() };
    if (!s.name) throw new HttpError(400, 'Hãy đặt tên cho kho.');
    const url = csvUrl(s.link);
    if (!url) throw new HttpError(400, 'Đây không phải link Google Sheet.');
    if (others.some((x) => fold(x.name) === fold(s.name))) throw new HttpError(409, `Đã có kho tên "${s.name}".`);
    const twin = others.find((x) => csvUrl(x.link) === url);
    if (twin) throw new HttpError(409, `Trang tính này đã có ở kho "${twin.name}".`);
    return s;
  }
  const find = (data, id) => {
    const s = data.list.find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'Không tìm thấy kho này, có thể đã bị bỏ.');
    return s;
  };

  return {
    list: () => read().list,
    add(input) {
      const data = read();
      if (data.list.length >= MAX_STOCKS) throw new HttpError(400, `App đọc tối đa ${MAX_STOCKS} kho.`);
      const s = { id: `kho${data.next}`, ...clean(input, data.list), on: true };
      save({ next: data.next + 1, list: [...data.list, s] });
      return s.id;
    },
    /** Chỉ đổi những gì có trong input: name, link, on. */
    update(id, input) {
      const data = read();
      const s = find(data, id);
      Object.assign(s, input.name === undefined && input.link === undefined ? {} : clean({ ...s, ...input }, data.list.filter((x) => x !== s)));
      if (input.on !== undefined) s.on = Boolean(input.on);
      save(data);
    },
    remove(id) {
      const data = read();
      const s = find(data, id);
      save({ ...data, list: data.list.filter((x) => x !== s) });
    },
  };
}
