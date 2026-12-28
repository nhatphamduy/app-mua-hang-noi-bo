import { codeKey, parseNumber } from '../public/match.js';

export { codeKey };

// Đọc hàng tồn kho từ Google Sheet. Không lưu số tồn xuống đĩa: mất kết nối thì báo mất kết nối,
// không đưa số cũ ra như số mới.
const CACHE_MS = 60_000;
const TIMEOUT_MS = 10_000;
// Trong lúc đọc lại, số cũ còn được hiện (kèm giờ đọc) nếu chưa quá mức này.
const KEEP_MS = 30 * 60_000;

export const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').replace(/\s+/g, ' ').trim();

/** Đổi link Sheet người dùng dán vào thành link tải CSV. Trả về null nếu không phải link Google Sheet. */
export function csvUrl(link) {
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/.exec(String(link || '').trim());
  if (!m) return null;
  const gid = /[?#&]gid=(\d+)/.exec(link)?.[1] || '0';
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
}

export function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}

const HEADERS = {
  name: 'ten san pham', code: 'ma san pham', brand: 'hang', unit: 'don vi',
  received: 'so luong nhap', left: 'so luong sau khi xuat', note: 'note', box: 'thung so',
};

/**
 * Gộp các dòng cùng mã và cùng tên (một món nằm ở nhiều thùng).
 * Số tồn = "số lượng sau khi xuất"; ô đó trống thì lấy "số lượng nhập" và đánh dấu fromReceived.
 */
export function readStock(csv) {
  const rows = parseCsv(csv);
  const at = rows.findIndex((r) => r.some((c) => fold(c) === HEADERS.code));
  if (at < 0) throw new Error('Sheet không có cột "MÃ SẢN PHẨM".');
  const head = rows[at].map(fold);
  const col = Object.fromEntries(Object.entries(HEADERS).map(([k, h]) => [k, head.indexOf(h)]));
  if (col.name < 0 || col.received < 0 || col.left < 0) throw new Error('Sheet thiếu cột tên sản phẩm hoặc số lượng.');
  const items = new Map();
  for (const r of rows.slice(at + 1)) {
    const get = (k) => (col[k] < 0 ? '' : String(r[col[k]] ?? '').trim());
    const code = get('code').replace(/·+$/, '').replace(/\s+/g, ' ');
    const name = get('name').replace(/\s+/g, ' ') || code;
    const received = parseNumber(get('received'));
    const left = parseNumber(get('left'));
    // Dòng chỉ có tên chung ("Hàng vision"), không mã, không số lượng: không phải một món hàng cụ thể.
    if (!name || (!code && received === null && left === null)) continue;
    const id = `${codeKey(code)}|${fold(name)}`;
    const item = items.get(id) || { id, name, code, brand: get('brand'), unit: get('unit'), qty: null, fromReceived: false, notes: [], boxes: [] };
    const qty = left ?? received;
    if (qty !== null) item.qty = (item.qty ?? 0) + qty;
    if (left === null && received !== null) item.fromReceived = true;
    if (get('note')) item.notes.push(get('note'));
    if (get('box') && !item.boxes.includes(get('box'))) item.boxes.push(get('box'));
    items.set(id, item);
  }
  return [...items.values()].map(({ notes, ...x }) => ({ ...x, note: notes.join('\n') }));
}

export function createStock({ getLink, onItems, fetchImpl = fetch }) {
  let cache = null;
  let running = null;

  async function load(link) {
    const url = csvUrl(link);
    if (!url) return { connected: false, error: 'Chưa có link Google Sheet tồn kho.' };
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 401 || res.status === 403) throw new Error('Sheet không cho phép xem.');
      if (res.status === 404) throw new Error('Không tìm thấy Sheet hoặc trang tính này.');
      if (!res.ok) throw new Error(`Google trả về lỗi ${res.status}.`);
      // Sheet bị khóa thì Google trả về trang đăng nhập dạng HTML thay vì CSV.
      if (!(res.headers.get('content-type') || '').includes('text/csv')) throw new Error('Sheet đang yêu cầu đăng nhập, app không đọc được.');
      const items = readStock(await res.text());
      onItems(items);
      return { connected: true, at: new Date().toISOString(), items };
    } catch (e) {
      const offline = e.name === 'TimeoutError' || e instanceof TypeError;
      if (offline) console.error('Tồn kho:', e.cause?.code || e.message);
      return { connected: false, error: offline ? 'Không kết nối được tới Google Sheet.' : e.message };
    }
  }

  return {
    /** Kết quả đang có, không chờ Google. reading: số này đã cũ hoặc chưa có, nơi gọi cần gọi get() ở nền rồi cập nhật. */
    peek() {
      const age = cache?.link === getLink() ? Date.now() - cache.time : Infinity;
      return { ...(age < KEEP_MS ? cache.result : { connected: false }), reading: age >= CACHE_MS };
    },
    async get(force = false) {
      const link = getLink();
      if (!force && cache?.link === link && Date.now() - cache.time < CACHE_MS) return cache.result;
      if (running?.link !== link) {
        const job = { link };
        job.promise = load(link).then((result) => {
          cache = result.connected ? { link, time: Date.now(), result } : null;
          if (running === job) running = null;
          return result;
        });
        running = job;
      }
      return running.promise;
    },
  };
}

/**
 * Đọc nhiều kho cùng lúc. list() trả về [{ id, name, link, on }]. Kho nào lỗi thì chỉ kho đó không có số, các kho khác vẫn dùng được.
 * get(force): force là true thì đọc lại mọi kho, là id thì chỉ đọc lại kho đó. Trả về { connected, stocks: kho kèm kết quả đọc, items: hàng kèm stock là id kho }.
 */
export function createStocks({ list, onItems, fetchImpl }) {
  const readers = new Map();
  const readerOf = (id) => {
    if (!readers.has(id)) readers.set(id, createStock({ getLink: () => list().find((s) => s.id === id)?.link || '', onItems, fetchImpl }));
    return readers.get(id);
  };
  /** read: kết quả của từng kho theo thứ tự trong all, trống nếu kho đang tắt. */
  const gather = (all, read) => {
    const items = [];
    const stocks = all.map((s, i) => {
      if (!read[i]) return { ...s, connected: false };
      const { items: found = [], ...state } = read[i];
      // Hai kho đều có một món thì hàng của mỗi kho vẫn là một dòng riêng.
      for (const x of found) items.push({ ...x, stock: s.id });
      return { ...s, ...state, count: found.length };
    });
    return { connected: stocks.some((s) => s.connected), reading: stocks.some((s) => s.reading), stocks, items };
  };
  return {
    peek() {
      const all = list();
      return gather(all, all.map((s) => (s.on ? readerOf(s.id).peek() : null)));
    },
    async get(force = false) {
      const all = list();
      return gather(all, await Promise.all(all.map((s) => (s.on ? readerOf(s.id).get(force === true || force === s.id) : null))));
    },
    /** Đọc ngay một link, kèm hàng, không đưa gì vào danh mục. */
    read: (link) => createStock({ getLink: () => link, onItems() {}, fetchImpl }).get(true),
    /** Đọc thử một link, không đưa gì vào danh mục. */
    async check(link) {
      const { items = [], ...state } = await createStock({ getLink: () => link, onItems() {}, fetchImpl }).get(true);
      return { ...state, count: items.length };
    },
  };
}
