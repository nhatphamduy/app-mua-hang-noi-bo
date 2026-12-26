// Chuyển tab: danh sách chưa đổi thì không tính lại, vừa đổi thì không bao giờ ra bản cũ; mở trang không chờ Google Sheet.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.js';
import { openStore } from '../lib/db.js';
import { createStocks } from '../lib/stock.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-tab-'));
const CSV = (left) => `TÊN SẢN PHẨM,MÃ SẢN PHẨM,HÃNG,ĐƠN VỊ,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT,NOTE\nMón kho,KHO-1,Omron,Cái,9,${left},`;
const csv = (left) => new Response(CSV(left), { headers: { 'content-type': 'text/csv' } });
let server;
let base;
before(async () => {
  server = createApp({ dataDir, fetchImpl: async () => new Response('', { status: 404 }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json();
  assert.equal(r.status, 200, `${method} ${url}: ${data.error}`);
  return data;
};
const LISTS = { '/api/catalog': (s) => s.catalog(), '/api/brands': (s) => s.brandAliases(), '/api/history': (s) => s.history(), '/api/requests': (s) => s.listRequests(), '/api/projects': (s) => s.projects(), '/api/to-buy': (s) => s.toBuy(), '/api/orders': (s) => s.orders.list() };
/** Đọc thẳng file dữ liệu bằng một kết nối vừa mở, nên không dính bộ nhớ nào của máy chủ. */
const direct = (work) => { const s = openStore({ dataDir, seedDir }); try { return work(s); } finally { s.close(); } };
const tags = {};
const ask = (url) => fetch(base + url, { headers: tags[url] ? { 'If-None-Match': tags[url] } : {} });
/** Như trình duyệt: gửi dấu lần trước. Danh sách trả về phải đúng bằng dữ liệu đang có; nói "không đổi" thì dữ liệu phải đúng là không đổi. */
const held = {};
async function look(when) {
  const real = direct((s) => Object.fromEntries(Object.entries(LISTS).map(([url, read]) => [url, JSON.parse(JSON.stringify(read(s)))])));
  for (const url of Object.keys(LISTS)) {
    const r = await ask(url);
    if (r.status !== 304) { held[url] = await r.json(); tags[url] = r.headers.get('etag'); }
    assert.deepEqual(held[url], real[url], `${url} sau khi ${when}`);
  }
}

test('danh sách: chưa đổi thì trả "không đổi", vừa ghi gì thì ra ngay bản mới', async () => {
  await look('mở app');
  for (const url of Object.keys(LISTS)) assert.equal((await ask(url)).status, 304, url);
  const day = '2026-12-26';
  const d = (await api('GET', '/api/catalog')).find((x) => x.variants.length === 1 && x.variants[0].code);
  const [v] = d.variants;
  const steps = {
    'tạo dự án': () => api('POST', '/api/projects', { name: 'Máy A' }),
    'tạo phiếu': async () => { steps.r = await api('POST', '/api/requests', { header: { project: 'Máy A' }, lines: [{ name: d.name, code: v.code, brand: v.brand, spec: v.spec, unit: 'Cái', qty: 5, sets: 1, variantId: v.id, deviceId: d.id, sid: v.sid }] }); },
    'gửi mua hàng': async () => { steps.r = await api('POST', `/api/requests/${steps.r.id}/send`, { on: true, version: steps.r.version }); },
    'sửa thiết bị': () => api('PUT', `/api/devices/${d.id}`, { ...d, name: 'Tên mới' }),
    'gắn nhãn hay dùng': () => api('PUT', `/api/variants/${v.id}/pin`, { pin: 1 }),
    'thêm thiết bị': () => api('POST', '/api/devices', { name: 'Món thêm', variants: [{ brand: 'Hang X', code: 'TAB-1' }] }),
    'sửa tên hãng': () => api('PUT', '/api/brands', { from: 'Hang X', to: 'Hãng X' }),
    'tạo đơn': async () => { const x = (await api('GET', `/api/requests/${steps.r.id}`)).lines[0]; steps.o = await api('POST', '/api/orders', { date: day, supplier: 'NCC', lines: [{ requestId: steps.r.id, uid: x.uid, qty: 3, price: 10 }] }); },
    'ghi hàng về': async () => { const x = (await api('GET', `/api/requests/${steps.r.id}`)).lines[0]; await api('POST', '/api/to-buy/arrive', { lines: [{ requestId: steps.r.id, uid: x.uid, from: 0, add: 2, day }] }); },
    'ghi đã nhận': async () => { const x = (await api('GET', `/api/requests/${steps.r.id}`)).lines[0]; await api('POST', `/api/requests/${steps.r.id}/receive`, { lines: [{ uid: x.uid, qty: 1 }] }); },
    'hủy đơn': () => api('POST', `/api/orders/${steps.o.id}/cancel`, { version: steps.o.version }),
    'sao lưu': () => api('POST', '/api/backups', {}),
    'xóa phiếu': () => api('DELETE', `/api/requests/${steps.r.id}`),
    'khôi phục phiếu': () => api('POST', `/api/trash/${steps.r.id}/restore`, {}),
    'khôi phục bản sao lưu': async () => api('POST', '/api/backups/restore', { name: (await api('GET', '/api/backups')).items[0].name }),
  };
  for (const [name, step] of Object.entries(steps)) { await step(); await look(name); }
  // Ghi từ một kết nối khác vào cùng file dữ liệu cũng phải thấy.
  direct((s) => s.createProject({ name: 'Máy B' }));
  await look('nơi khác ghi vào dữ liệu');
});

test('kho: số đang có trả về ngay, không chờ Google; số cũ được báo là cần đọc lại', async () => {
  const now = Date.now;
  let skew = 0;
  Date.now = () => now() + skew;
  try {
    let reads = 0;
    let answer = null;
    const stocks = createStocks({ list: () => [{ id: 'kho1', name: 'Kho 1', link: 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit#gid=0', on: true }], onItems() {}, fetchImpl: () => { reads += 1; return new Promise((r) => { answer = r; }); } });
    assert.deepEqual([stocks.peek().connected, stocks.peek().reading, reads], [false, true, 0]);
    let job = stocks.get();
    answer(csv(4));
    assert.equal((await job).items[0].qty, 4);
    assert.deepEqual([stocks.peek().connected, stocks.peek().reading, stocks.peek().items[0].qty], [true, false, 4]);
    skew = 61_000;
    assert.deepEqual([stocks.peek().reading, stocks.peek().items[0].qty], [true, 4]);
    // Trong lúc Google chưa trả lời vẫn lấy được số cũ, có số mới thì đổi theo.
    job = stocks.get();
    assert.equal(stocks.peek().items[0].qty, 4);
    answer(csv(1));
    await job;
    assert.deepEqual([stocks.peek().reading, stocks.peek().items[0].qty, reads], [false, 1, 2]);
    // Quá lâu thì không đưa số cũ ra nữa.
    skew += 31 * 60_000;
    assert.deepEqual([stocks.peek().connected, stocks.peek().reading, stocks.peek().items.length], [false, true, 0]);
    // Đọc lại mà lỗi thì cũng bỏ số cũ, như khi mất kết nối.
    skew = 61_000 * 2;
    job = stocks.get();
    answer(new Response('', { status: 500 }));
    assert.equal((await job).connected, false);
    assert.equal(stocks.peek().connected, false);
  } finally { Date.now = now; }
});

test('kho: máy chủ trả lời "?now" ngay cả khi Google chưa trả lời, không kèm link cho người không được sửa kho', async () => {
  const app = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-tab-')), fetchImpl: () => new Promise(() => {}) });
  await new Promise((r) => { app.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${app.address().port}`;
  const post = (to, body, cookie = '') => fetch(url + to, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  try {
    const first = await (await fetch(`${url}/api/stock?now`, { signal: AbortSignal.timeout(3000) })).json();
    assert.deepEqual([first.connected, first.reading, Boolean(first.stocks[0].link)], [false, true, true]);
    const boss = (await post('/api/auth/setup', { name: 'A', username: 'chu', password: 'matkhau-1' })).headers.get('set-cookie').split(';')[0];
    await post('/api/users', { name: 'B', username: 'kysu', password: 'matkhau-2', roles: ['request'] }, boss);
    const cookie = (await post('/api/auth/login', { username: 'kysu', password: 'matkhau-2' })).headers.get('set-cookie').split(';')[0];
    const seen = await (await fetch(`${url}/api/stock?now`, { headers: { cookie } })).json();
    assert.equal('link' in seen.stocks[0], false);
    assert.equal((await fetch(`${url}/api/requests`)).status, 401);
  } finally { app.closeAllConnections(); app.close(); }
});
