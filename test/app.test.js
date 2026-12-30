import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import ExcelJS from 'exceljs';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';
import { webImage, findImage, isPrivate } from '../lib/web-image.js';
import { openStore } from '../lib/db.js';
import { csvUrl, readStock } from '../lib/stock.js';
import { suggestGroups } from '../public/group.js';
import { canonBrand } from '../public/brands.js';
import { countRequests, monthsBefore } from '../public/history.js';
import { combine, indexStock, matchIn, readLinks, unsure, withLink } from '../public/stock-match.js';
import { groupItems, projectItems } from '../public/group-items.js';
import { groupProjects, lateness, placeOrders, receiptGap, requestStatus, statusOf } from '../public/status.js';
import { placeTip } from '../public/tip.js';
import { applyConfig, backupInBat, parseConfig } from '../lib/config.js';
import { logToFile } from '../lib/log.js';
import { inDepartment, suggestDepartment } from '../public/departments.js';
import { decode, familyOf, attrsOf, RULES } from '../public/decode.js';
import { toLines, guessColumns, matchLine, matchScan, sameItem, isDuplicate, mergeLine, parseNumber, stillLinked, purposeOf } from '../public/match.js';

const CSV = [
  ',Ngày nhập kho,THÙNG SỐ,TÊN SẢN PHẨM,MÃ SẢN PHẨM,HÃNG,ĐƠN VỊ,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT,NOTE',
  '1,,1,Cảm biến A,GT- 1,H,pcs,10,4,"a, ""b""\nc"',
  '2,,2,Len,MH1,,pcs,4,,', '3,,3,Len,MH1,,pcs,3,,',
  '4,,4,Công tắc vàng,GW1,,cái,5,,', '5,,4,Công tắc xanh,GW1,,cái,6,0,',
  '6,,5,Hàng vision,,,,,,', '7,,6,Aptomat,A9F 74210,Schneider,cái,2,1,',
].join('\r\n');
let reply;
const csvReply = () => new Response(CSV, { headers: { 'content-type': 'text/csv; charset=utf-8' } });

let server;
let base;
before(async () => {
  server = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-')), fetchImpl: async (url, init) => reply(url, init) });
  reply = csvReply;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await api('PUT', '/api/stocks/kho1', { link: 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit?gid=1' });
});
after(() => { server.closeAllConnections(); server.close(); });

const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};

test('danh mục được nạp sẵn từ các file mẫu', async () => {
  const { data } = await api('GET', '/api/catalog');
  const rccb = data.find((d) => d.name === 'Aptomat chống giật');
  assert.deepEqual(rccb.variants.map((v) => v.code).sort(), ['A9R30225', 'EZ9D34632']);
});

test('thêm hãng cho thiết bị giữ nguyên các hãng cũ', async () => {
  const { data: d } = await api('POST', '/api/devices', { name: 'PLC', category: 'PLC', variants: [{ brand: 'X', code: '1' }] });
  const { data: u } = await api('PUT', `/api/devices/${d.id}`, { ...d, variants: [...d.variants, { brand: 'Y', code: '2' }] });
  assert.deepEqual(u.variants.map((v) => v.brand), ['X', 'Y']);
  assert.equal(u.variants[0].id, d.variants[0].id);
  assert.equal((await api('POST', '/api/devices', { name: ' ', variants: [{}] })).status, 400);
});

test('không ghi đè phiếu vừa được sửa ở nơi khác', async () => {
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'P' }, lines: [] });
  assert.equal((await api('PUT', `/api/requests/${r.id}`, r)).status, 200);
  assert.equal((await api('PUT', `/api/requests/${r.id}`, r)).status, 409);
});

test('file Excel đúng form chung', async () => {
  const { data: r } = await api('POST', '/api/requests', {
    header: { project: 'Dự án/1', date: '2026-12-23', requester: 'Người A', checker: 'Người B', deliveryDate: '2026-12-31', type: 'Mua theo dự án', contract: 'PO1', note: 'Giao kho 1' },
    lines: [
      { name: 'Aptomat', brand: 'Schneider', code: 'A9F74210', unit: 'Cái', qty: 3, sets: 2, marked: true, note: 'Gấp', link: 'https://example.com/a' },
      { name: 'Dây', unit: 'PCS', qty: 1, deliveryDate: '2027-01-05', image: 'seed-usb-typec_593x323.png' },
    ],
  });
  const res = await fetch(`${base}/api/requests/${r.id}/excel`);
  assert.match(decodeURIComponent(res.headers.get('content-disposition')), /''DNMH 231226 Dự án-1 PO1\.xlsx$/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const ws = wb.getWorksheet('Đề nghị mua hàng');
  const at = (a) => ws.getCell(a).value;
  assert.equal(at('A4'), 'PHIẾU ĐỀ NGHỊ MUA HÀNG');
  assert.equal(at('E7'), 'Ngày 23 Tháng 12 Năm 2026');
  assert.deepEqual([at('A9'), at('A12')], ['Họ và tên người đề xuất: Người A', 'Dự án: Dự án/1']);
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F', 'H', 'J', 'K', 'L', 'M', 'N', 'O'].map((c) => at(`${c}14`)), ['STT', 'Tên, nhãn hiệu, quy cách, phẩm chất vật tư, dụng cụ sản phẩm, hàng hóa', 'Code', 'EMC code', 'Đơn vị tính', 'Số lượng', 'Ngày giao hàng', 'Kiểu đề xuất', 'Maker', 'Lý do xuất', 'Quản lý xác nhận', 'Note', 'Mã hợp đồng']);
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((c) => at(`${c}15`)), ['A', 'B', 'C', null, 'D', 'Yêu cầu', 'Thực tế xuất', 'Yêu cầu', 'Thực tế', null]);
  assert.equal(ws.getColumn('L').hidden, true);
  assert.deepEqual([at('A16'), at('B16'), at('C16'), at('E16'), at('F16')], [1, 'Aptomat', 'A9F74210', 'Cái', 6]);
  assert.deepEqual(at('K16'), { text: 'Schneider', hyperlink: 'https://example.com/a' });
  assert.equal(at('H16').toISOString().slice(0, 10), '2026-12-31');
  assert.equal(at('H17').toISOString().slice(0, 10), '2027-01-05');
  assert.deepEqual([at('M16'), at('N16'), at('O16')], ['Gấp', 'Giao kho 1', 'PO1']);
  // Note và Mã hợp đồng là ô gộp cho cả phiếu; hai dòng trống và một dòng cao như mẫu, rồi tới chữ ký.
  assert.deepEqual([ws.getCell('N19').master.address, ws.getCell('O24').master.address], ['N16', 'O16']);
  assert.equal(ws.getCell('A16').fill.fgColor.argb, 'FFFFFF00');
  assert.deepEqual([ws.getImages().length, wb.getWorksheet('Sheet1').getImages().length], [1, 1], 'ảnh món nằm ở trang ẩn');
  assert.deepEqual([at('A21'), at('G21'), at('L21')], ['Người lập phiếu', 'Người kiểm tra', 'Người duyệt']);
  assert.deepEqual([at('A24'), at('G24')], ['Người A', 'Người B']);
  assert.equal(ws.pageSetup.printArea, 'A1:O24');
});

test('đọc tồn kho, đưa vào danh mục, không thêm lại món đã xóa', async () => {
  const { data: s } = await api('GET', '/api/stock?refresh');
  const of = (name) => s.items.find((i) => i.name === name);
  assert.equal(s.connected, true);
  assert.deepEqual([of('Cảm biến A').qty, of('Cảm biến A').note], [4, 'a, "b"\nc']);
  assert.deepEqual([of('Len').qty, of('Len').fromReceived], [7, true]);
  assert.deepEqual([of('Công tắc vàng').qty, of('Công tắc xanh').qty], [5, 0]);
  assert.equal(of('Hàng vision'), undefined);
  let { data: c } = await api('GET', '/api/catalog');
  const len = c.find((d) => d.name === 'Len');
  assert.equal(len.variants.length, 1);
  assert.equal(c.find((d) => d.name === 'Aptomat').variants.length, 1);
  await api('DELETE', `/api/devices/${len.id}`);
  await api('GET', '/api/stock?refresh');
  ({ data: c } = await api('GET', '/api/catalog'));
  assert.equal(c.some((d) => d.name === 'Len'), false);
});

test('mất kết nối kho thì báo rõ và không trả số cũ', async () => {
  await api('GET', '/api/stock?refresh');
  for (const bad of [() => { throw new TypeError('fetch failed'); }, () => new Response('<html>', { headers: { 'content-type': 'text/html' } })]) {
    reply = bad;
    const { status, data } = await api('GET', '/api/stock?refresh');
    assert.equal(status, 200);
    assert.equal(data.connected, false);
    assert.deepEqual([data.items, data.stocks[0].connected], [[], false]);
    assert.ok(data.stocks[0].error);
  }
  reply = csvReply;
});

test('chỉ nhận link Google Sheet', async () => {
  assert.equal(csvUrl('http://127.0.0.1/'), null);
  assert.equal((await api('PUT', '/api/stocks/kho1', { link: 'https://example.com' })).status, 400);
  assert.equal((await api('POST', '/api/stocks/check', { link: 'http://localhost/' })).status, 400);
});

test('nhiều kho: link cũ thành kho đầu, một kho lỗi không ảnh hưởng kho khác, không thêm trùng', async () => {
  const sheet = (id, gid = 0) => `https://docs.google.com/spreadsheets/d/${id.padEnd(24, 'x')}/edit#gid=${gid}`;
  const csv = (rows) => () => new Response(['TÊN SẢN PHẨM,MÃ SẢN PHẨM,HÃNG,ĐƠN VỊ,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT,NOTE', ...rows].join('\n'), { headers: { 'content-type': 'text/csv' } });
  const pages = { aaa: csv(['Van,NK-1,SMC,Cái,9,4,', 'Dây,NK-2,,m,3,3,']), bbb: csv(['Van khí,nk-1,SMC,Cái,9,6,', 'Đèn,NK-3,,Cái,1,1,']) };
  const seen = [];
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-'));
  const start = async () => { const s = createApp({ dataDir, fetchImpl: async (u) => { seen.push(String(u)); return pages[/\/d\/(\w{3})/.exec(u)?.[1]]?.() ?? new Response('', { status: 404 }); } }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return [s, `http://127.0.0.1:${s.address().port}`]; };
  let [s, on] = await start();
  const call = async (method, url, body) => { const res = await fetch(on + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, data: await res.json() }; };
  // Bản app cũ chỉ lưu một link trong meta.
  await new Promise((r) => { s.close(r); s.closeAllConnections(); });
  const db = new DatabaseSync(path.join(dataDir, 'app.db'));
  db.prepare("INSERT INTO meta VALUES ('stockLink', ?)").run(sheet('aaa'));
  db.close();
  [s, on] = await start();
  let { data } = await call('GET', '/api/stock');
  assert.deepEqual(data.stocks.map((x) => [x.id, x.name, x.link, x.on, x.connected, x.count]), [['kho1', 'Kho 1', sheet('aaa'), true, true, 2]]);

  assert.deepEqual((({ connected, count }) => [connected, count])((await call('POST', '/api/stocks/check', { link: sheet('bbb') })).data), [true, 2]);
  assert.equal((await call('GET', '/api/catalog')).data.some((d) => d.name === 'Đèn' && d.variants[0].code === 'NK-3'), false, 'kiểm tra link không đưa gì vào danh mục');
  ({ data } = await call('POST', '/api/stocks', { name: ' Kho  Hà Nội ', link: sheet('bbb') }));
  assert.deepEqual(data.stocks.map((x) => [x.id, x.name, x.connected]), [['kho1', 'Kho 1', true], ['kho2', 'Kho Hà Nội', true]]);
  assert.deepEqual(data.items.map((i) => [i.stock, i.code, i.qty]), [['kho1', 'NK-1', 4], ['kho1', 'NK-2', 3], ['kho2', 'nk-1', 6], ['kho2', 'NK-3', 1]]);
  const catalog = (await call('GET', '/api/catalog')).data;
  assert.equal(catalog.flatMap((d) => d.variants).filter((v) => /^nk-1$/i.test(v.code)).length, 1, 'cùng mã ở hai kho chỉ vào danh mục một lần');
  assert.ok(catalog.some((d) => d.variants[0].code === 'NK-3'));

  for (const [body, status] of [[{ name: 'X', link: `${sheet('bbb', 0)}` }, 409], [{ name: 'kho hà nội', link: sheet('ccc') }, 409], [{ name: '', link: sheet('ccc') }, 400], [{ name: 'Y', link: 'https://evil.example/' }, 400]]) assert.equal((await call('POST', '/api/stocks', body)).status, status);
  assert.equal((await call('PUT', '/api/stocks/kho2', { link: sheet('aaa') })).status, 409);
  ({ data } = await call('POST', '/api/stocks', { name: 'Hỏng', link: sheet('ccc') }));
  assert.deepEqual([data.connected, data.stocks.map((x) => x.connected), data.items.length], [true, [true, true, false], 4]);
  assert.match(data.stocks[2].error, /Không tìm thấy/);

  seen.length = 0;
  ({ data } = await call('PUT', '/api/stocks/kho2', { on: false }));
  assert.deepEqual([data.stocks[1].on, data.items.map((i) => i.stock)], [false, ['kho1', 'kho1']]);
  await call('GET', '/api/stock?refresh');
  assert.equal(seen.some((u) => u.includes('/bbb')), false, 'kho tắt thì không đọc');
  await call('DELETE', '/api/stocks/kho3');
  ({ data } = await call('POST', '/api/stocks', { name: 'Mới', link: sheet('ddd') }));
  assert.equal(data.stocks.at(-1).id, 'kho4', 'số hiệu kho đã bỏ không dùng lại');
  assert.equal((await call('GET', '/api/catalog')).data.length, catalog.length, 'tắt, bỏ kho không xóa món');

  // Khôi phục bản sao lưu từ khi chưa có danh sách kho: danh sách hiện tại còn nguyên.
  await call('POST', '/api/backups', {});
  const { items: [{ name }], dir } = (await call('GET', '/api/backups')).data;
  const old = new DatabaseSync(path.join(dir, name));
  old.exec("DELETE FROM meta WHERE key='stocks'");
  old.close();
  assert.equal((await call('POST', '/api/backups/restore', { name })).status, 200);
  assert.deepEqual((await call('GET', '/api/stock')).data.stocks.map((x) => x.id), ['kho1', 'kho2', 'kho4']);

  // Có đăng nhập: người không phải quản trị không thấy link và không sửa được.
  const setup = await fetch(`${on}/api/auth/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'QT', username: 'qt', password: 'mat-khau-1' }) });
  const admin = setup.headers.get('set-cookie').split(';')[0];
  const as = (cookie, method, url, body) => fetch(on + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  await as(admin, 'POST', '/api/users', { name: 'KS', username: 'ks', password: 'mat-khau-2', roles: ['request', 'buy'] });
  const user = (await as('', 'POST', '/api/auth/login', { username: 'ks', password: 'mat-khau-2' })).headers.get('set-cookie').split(';')[0];
  assert.equal(JSON.stringify(await (await as(user, 'GET', '/api/stock')).json()).includes('docs.google'), false);
  assert.equal(JSON.stringify(await (await as(admin, 'GET', '/api/stock')).json()).includes('docs.google'), true);
  for (const [m, u, b] of [['POST', '/api/stocks', { name: 'Z', link: sheet('eee') }], ['PUT', '/api/stocks/kho1', { on: false }], ['DELETE', '/api/stocks/kho1'], ['POST', '/api/stocks/check', { link: sheet('eee') }], ['POST', '/api/stocks/kho1/refresh', {}]]) assert.equal((await as(user, m, u, b)).status, 403, `${m} ${u}`);
  await new Promise((r) => { s.close(r); s.closeAllConnections(); });
});

test('ghép món với từng kho và cộng số tồn', () => {
  const item = (stock, id, code, name, qty, o = {}) => ({ stock, id, code, name, qty, unit: 'Cái', note: '', boxes: [], fromReceived: false, ...o });
  const a = indexStock({ id: 'kho1', name: 'A' }, [item('kho1', 'V1|van', 'V1', 'Van', 4), item('kho1', '|den', '', 'Đèn', 1), item('kho1', 'M1|do', 'M1', 'Đỏ', 1), item('kho1', 'M1|xanh', 'M1', 'Xanh', 2)]);
  const b = indexStock({ id: 'kho2', name: 'B' }, [item('kho2', 'V1|van khi', 'V1', 'Van khí', 6), item('kho2', '|den', '', 'Đèn', 5), item('kho2', 'V-1B|van', 'V-1B', 'Van', 9)]);
  const qty = (name, v, missing) => { const x = combine([a, b].map((s) => matchIn(s, name, v)).filter(Boolean), missing); return x && [x.qty, x.parts.map((p) => p.qty)]; };
  assert.deepEqual(qty('Van', { code: 'v 1' }), [10, [4, 6]]);
  assert.deepEqual(qty('Xanh', { code: 'M1' }), [2, [2]]);
  assert.equal(qty('Khác', { code: 'KHAC' }), null);
  // Mối ghép ghi từ thời một kho: kho1 theo đúng dòng đó, kho khác có đúng dòng đó thì dùng, không thì tự khớp.
  assert.deepEqual(qty('Tên mới', { code: '', stockId: '|den' }), [6, [1, 5]]);
  assert.deepEqual(qty('Van', { code: 'V1', stockId: 'mat|roi' }), [6, [6]]);
  const linked = withLink('V1|van', 'kho2', 'V-1B|van');
  assert.deepEqual(readLinks(linked), { kho1: 'V1|van', kho2: 'V-1B|van' });
  assert.deepEqual(qty('Van', { code: 'V1', stockId: linked }), [13, [4, 9]]);
  assert.equal(withLink(linked, 'kho2', ''), 'V1|van');
  assert.equal(withLink(linked, 'kho1', ''), 'kho2=V-1B|van');
  assert.deepEqual(combine([item('kho1', 'x', 'x', 'x', 4)], ['B']).missing, ['B']);
  const mixed = combine([item('kho1', 'x', 'x', 'x', 4, { unit: 'Cuộn' }), item('kho2', 'x', 'x', 'x', 4, { unit: 'm' })]);
  assert.deepEqual([mixed.qty, mixed.mixed, unsure(mixed)], [null, true, true]);
  const partly = combine([item('kho1', 'x', 'x', 'x', 4), item('kho2', 'x', 'x', 'x', null)]);
  assert.deepEqual([partly.qty, unsure(partly)], [4, true]);
});

test('link và ảnh tra sẵn được điền một lần, link lạ bị bỏ', async () => {
  const { data: c } = await api('GET', '/api/catalog');
  const d = c.find((x) => x.name === 'Contactor');
  assert.match(d.variants[0].link, /lc1d25m7/i);
  assert.match(d.variants[0].image, /^anh-lc1d25m7_/);
  assert.equal((await fetch(`${base}/images/${d.variants[0].image}`)).status, 200);
  // Trùng mã nhưng khác màu thì ảnh cũng khác.
  const buttons = c.flatMap((x) => x.variants).filter((v) => v.code === 'LA38-11');
  assert.equal(new Set(buttons.map((v) => v.image)).size, 2);
  await api('PUT', `/api/variants/${d.variants[0].id}/image`, { image: 'abc_10x10.jpg' });
  const { data: u } = await api('PUT', `/api/devices/${d.id}`, { ...d, variants: [{ ...d.variants[0], image: 'abc_10x10.jpg', link: 'javascript:alert(1)' }] });
  assert.deepEqual([u.variants[0].link, u.variants[0].image], ['', 'abc_10x10.jpg']);
  assert.ok(!(await api('GET', '/api/pending-images')).data.some((j) => j.id === d.variants[0].id));
});

test('lấy ảnh từ trang sản phẩm, chặn địa chỉ nội bộ', async () => {
  const pages = {
    'https://shop.test/p': () => new Response('<meta property="og:image" content="/i.png?a=1&amp;b=2">', { headers: { 'content-type': 'text/html' } }),
    'https://shop.test/i.png?a=1&b=2': () => new Response('PNG', { headers: { 'content-type': 'image/png' } }),
    'https://shop.test/in': () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/' } }),
  };
  const opts = { fetchImpl: async (u) => pages[u](), resolve: async (host) => [{ address: host === '192.168.1.1' ? host : '93.184.216.34' }] };
  assert.equal((await webImage('https://shop.test/p', opts)).type, 'image/png');
  await assert.rejects(webImage('https://shop.test/in', opts), /nội bộ/);
  assert.deepEqual(['127.0.0.1', '::1', '::ffff:10.0.0.1', '8.8.8.8'].map(isPrivate), [true, true, true, false]);
  assert.equal(findImage('<p>', 'https://a.b'), null);
});

const upload = async (buffer) => {
  const r = await fetch(`${base}/api/import`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: buffer });
  return { status: r.status, data: await r.json() };
};

test('nhập lại file app xuất ra được đúng các dòng cũ', async () => {
  const { data: r } = await api('POST', '/api/requests', {
    header: { project: 'Dự án nhập', date: '2026-12-23', deliveryDate: '2026-12-31' },
    lines: [{ name: 'Aptomat', brand: 'Schneider', code: 'A9F74210', unit: 'Cái', qty: 3, sets: 2 }, { name: 'Dây', qty: 1.125 }],
  });
  const file = await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer();
  const { data } = await upload(Buffer.from(file));
  assert.equal(data.header.project, 'Dự án nhập');
  const lines = toLines(data.rows, data.map, data.extras);
  assert.deepEqual(lines.map(({ line: l }) => [l.name, l.code, l.brand, l.qty, l.sets, l.deliveryDate]),
    [['Aptomat', 'A9F74210', 'Schneider', 3, 2, '2026-12-31'], ['Dây', '', '', 1.125, 1, '2026-12-31']]);
});

test('nhập BOM dạng CSV, cột nhãn hiệu của mẫu cũ, file không đọc được', async () => {
  const { data } = await upload(Buffer.from('BOM tủ điện\nNo;Part Number;Manufacturer;Description;Qty\n1;ABC-1;Omron;Rơ le, 24V;1.500\n;;;Phần cơ khí;\n'));
  const lines = toLines(data.rows, data.map);
  assert.deepEqual([lines[0].line.name, lines[0].line.code, lines[0].line.brand, lines[0].line.qty], ['Rơ le, 24V', 'ABC-1', 'Omron', 1500]);
  assert.equal(lines[1].skip, true);
  const heads = (...h) => h.map((head) => ({ head, sub: '' }));
  assert.equal(guessColumns(heads('Tên thiết bị', 'Nhãn hiệu', 'Maker')).code, 1);
  assert.equal(guessColumns(heads('Tên thiết bị', 'Mã hàng', 'Nhãn hiệu')).brand, 2);
  assert.equal((await upload(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))).status, 400);
  assert.equal((await upload(Buffer.from('PKhỏng'))).status, 400);
});

test('chỉ tự khớp khi chắc chắn, còn lại phải hỏi', () => {
  const v = (id, brand, code, spec = '') => ({ id, brand, code, spec });
  const devices = [
    { id: 1, name: 'Aptomat', variants: [v(1, 'Schneider', 'A9F74210')] },
    { id: 2, name: 'Nút ấn', variants: [v(2, 'CML', 'LA38-11', 'Màu xanh'), v(3, 'CML', 'LA38-11', 'Màu đỏ')] },
    { id: 3, name: 'Dây', variants: [v(4, '', '', '0.3mm')] },
  ];
  const state = (line) => matchLine({ name: '', code: '', brand: '', spec: '', ...line }, devices).state;
  assert.equal(state({ code: 'a9f 74210' }), 'ok');
  assert.equal(state({ code: 'A9F74210', brand: 'LS' }), 'ask');
  assert.equal(state({ code: 'A9F74210X' }), 'ask');
  assert.equal(state({ code: 'LA38-11' }), 'ask');
  assert.equal(state({ name: 'Nút ấn', code: 'LA38-11', spec: 'màu đỏ' }), 'ok');
  assert.equal(state({ name: 'dây' }), 'ask');
  assert.equal(state({ name: 'Dây', spec: '0.3mm' }), 'ok');
  assert.equal(state({ name: 'Van', code: 'VX1' }), 'new');
  assert.equal(matchScan('A9F74210', devices).sure, true);
  assert.deepEqual([matchScan('https://x.vn/A9F74210?a=1', devices).sure, matchScan('https://x.vn/A9F74210?a=1', devices).options.length], [false, 1]);
  assert.equal(matchScan('3606480000000', devices).options.length, 0);
});

test('mã vạch đã gán được nhớ lại', async () => {
  const { data: d } = await api('POST', '/api/devices', { name: 'Có mã vạch', variants: [{ code: 'MV1', barcode: '8930000000019' }] });
  assert.equal(d.variants[0].barcode, '8930000000019');
  assert.equal(matchScan('8930000000019', (await api('GET', '/api/catalog')).data).sure, true);
});

test('bộ mẫu bỏ thông tin riêng của phiếu', async () => {
  assert.equal((await api('POST', '/api/kits', { name: '', lines: [{ name: 'A' }] })).status, 400);
  assert.equal((await api('POST', '/api/kits', { name: 'Rỗng', lines: [] })).status, 400);
  const { data } = await api('POST', '/api/kits', { name: 'Tủ PLC', lines: [{ name: 'A', qty: 2, note: 'Gấp', contract: 'PO1', deliveryDate: '2026-12-31' }] });
  const kit = data.find((k) => k.name === 'Tủ PLC');
  assert.deepEqual([kit.lines[0].qty, kit.lines[0].note, kit.lines[0].contract, kit.lines[0].deliveryDate], [2, '', '', '']);
  assert.equal((await api('DELETE', `/api/kits/${kit.id}`)).data.some((k) => k.id === kit.id), false);
});

test('lịch sử gồm mọi phiếu, mới nhất trước, nhân cả số bộ', async () => {
  for (const [project, date, qty] of [['Cũ', '2026-01-02', 1], ['Mới', '2026-02-03', 4]]) {
    await api('POST', '/api/requests', { header: { project, date }, lines: [{ name: 'Van', code: 'LS-01', brand: 'X', qty, sets: 2 }] });
  }
  const { data } = await api('GET', '/api/history');
  const van = data.filter((r) => sameItem({ code: 'ls-01', brand: '' }, r));
  assert.deepEqual(van.map((r) => [r.project, r.total]), [['Mới', 8], ['Cũ', 2]]);
  assert.equal(sameItem({ code: 'LS-01', brand: 'Y' }, van[0]), false);
});

test('đọc ngược file app xuất không mất thông tin, kể cả phần người mua điền', async () => {
  const header = { project: 'Dự án: A', number: '12', date: '2026-12-23', requester: 'Người A', position: 'KS', department: 'Điện', checker: 'Người B', approver: 'Người C', deliveryDate: '2026-12-31', type: 'Phát sinh', contract: 'PO1' };
  const { data: r } = await api('POST', '/api/requests', { header, lines: [
    { name: 'Aptomat', code: 'A9F74210', emcCode: 'E1', brand: 'Schneider', spec: '2P\n10A', unit: 'Cái', qty: 3, sets: 2, issued: 4, actualDate: '2026-12-30', note: 'Gấp\nĐã đặt', reason: 'Thay', marked: true, link: 'https://example.com/a' },
    { name: 'Dây', qty: 1, image: 'seed-usb-typec_593x323.png' },
  ] });
  const file = await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer();
  const { data } = await upload(Buffer.from(file));
  assert.equal(data.own, true);
  assert.equal(data.uid, r.uid);
  const { deliveryDate, type, contract, ...rest } = header;
  assert.deepEqual(data.header, { ...rest, note: '' });
  const [a, b] = toLines(data.rows, data.map, data.extras).map((x) => ({ ...x.line, ...data.extras[x.row] }));
  assert.deepEqual([a.spec, a.emcCode, a.qty, a.sets, a.issued, a.actualDate, a.reason, a.marked, a.link, a.note], ['2P\n10A', 'E1', 3, 2, 4, '2026-12-30', 'Thay', true, 'https://example.com/a', 'Gấp\nĐã đặt']);
  assert.deepEqual([a.deliveryDate, a.type, a.contract], ['2026-12-31', 'Phát sinh', 'PO1']);
  assert.match(b.image, /^data:image\/png;base64,/);
  assert.deepEqual([b.marked, b.link, b.issued, b.actualDate], [false, '', 0, '']);
});

test('AI: chỉ gửi danh mục, bỏ id lạ và mã tự nghĩ ra, đổi model khi hết lượt', async () => {
  const sent = [];
  const answer = { reply: 'Đã lập danh sách.', items: [
    { id: 1, name: 'x', brand: '', code: '', spec: '', unit: '', qty: 2, why: 'cần' },
    { id: 999999, name: 'Van khí', brand: 'SMC', code: 'BIA-1', spec: '24V', unit: 'cái', qty: -1, why: '' },
    { id: 0, name: 'Rơ le', brand: 'Omron', code: 'MY2N', spec: '', unit: '', qty: 1, why: '' },
  ], ask: ['Điện áp?'] };
  try {
    assert.equal((await api('POST', '/api/ai/chat', { messages: [{ role: 'user', text: 'a' }] })).status, 400);
    assert.deepEqual((await api('PUT', '/api/ai', { key: 'khoa-thu-nghiem' })).data, { ready: true });
    reply = (url, init) => {
      sent.push({ url, ...init, body: JSON.parse(init.body) });
      if (sent.length === 1) return new Response('{}', { status: 429 });
      return Response.json({ status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }] });
    };
    const { data } = await api('POST', '/api/ai/chat', { messages: [{ role: 'user', text: 'cần rơ le omron my2n' }] });
    assert.deepEqual(data.items.map((x) => [x.variantId, x.brand, x.code, x.qty]), [[1, '', '', 2], [null, '', '', 0], [null, 'Omron', 'MY2N', 1]]);
    assert.deepEqual(data.ask, ['Điện áp?']);
    assert.notEqual(sent[0].body.model, sent[1].body.model);
    assert.equal(sent[1].body.store, false);
    assert.equal(/Người A|Dự án nhập|Dự án: A/.test(sent[1].body.input), false);
    assert.equal(JSON.stringify((await api('GET', '/api/ai')).data).includes('khoa'), false);
    reply = () => new Response('{"error":{"message":"API key not valid"}}', { status: 400 });
    assert.match((await api('POST', '/api/ai/chat', { messages: [{ role: 'user', text: 'a' }] })).data.error, /Khóa AI/);
  } finally { reply = csvReply; }
});

test('danh mục không nhận món trùng mã, khác màu thì được', async () => {
  const make = (v, name = 'Nút thử') => api('POST', '/api/devices', { name, variants: [].concat(v) });
  const { data: d } = await make({ brand: 'X', code: 'NT-1', spec: 'Màu vàng' });
  assert.equal((await make({ code: 'nt- 1', spec: 'màu vàng' }, 'Tên khác')).status, 409);
  assert.equal((await make({ code: 'NT-1' })).status, 409);
  assert.equal((await make([{ code: 'NT-2' }, { code: 'NT-2' }])).status, 409);
  assert.equal((await make({ code: 'NT-1', spec: 'Màu xanh' })).status, 200);
  assert.equal((await api('PUT', `/api/devices/${d.id}`, { ...d, purpose: 'Tủ điện' })).status, 200);
  assert.equal((await api('PUT', `/api/devices/${d.id}`, { ...d, variants: [{ ...d.variants[0], spec: 'Màu xanh' }] })).status, 409);
  await make({ spec: 'Đỏ' }, 'Dây thử');
  assert.equal((await make({ spec: 'đỏ' }, 'dây thử')).status, 409);
  assert.equal((await make({ spec: 'Đen' }, 'Dây thử')).status, 200);
});

test('dòng trùng: so theo mã và quy cách, gộp không mất số lượng và thông tin', () => {
  assert.equal(isDuplicate({ code: 'A 1', spec: '' }, { code: 'a1', spec: 'đỏ' }), true);
  assert.equal(isDuplicate({ code: 'A 1', spec: '' }, { code: 'a1', spec: 'đỏ' }, true), false);
  assert.equal(isDuplicate({ code: 'A1', name: 'X' }, { code: 'A2', name: 'X' }), false);
  assert.equal(isDuplicate({ name: '' }, { name: '' }), false);
  const a = { qty: 2, sets: 3, note: 'Gấp', contract: '', deliveryDate: '' };
  mergeLine(a, { qty: 4, sets: 1, note: 'Gấp', contract: 'PO2', deliveryDate: '2027-01-05', unit: 'Cái' });
  assert.deepEqual([a.qty, a.sets, a.note], [10, 1, 'Gấp\n4 Cái: giao 05/01/2027, hợp đồng PO2']);
  const b = { qty: 0.1, sets: 2 };
  mergeLine(b, { qty: 0.2, sets: 2 });
  assert.deepEqual([b.qty, b.sets, b.note], [0.3, 2, '']);
});

test('giải thích mã: đúng nghĩa từng đoạn, không đoán đoạn lạ, không nhận mã hãng khác', () => {
  const read = (code, brand) => decode(code, brand)?.parts.filter((p) => !p.sep).map((p) => [p.text, p.mean]);
  assert.deepEqual(read('LC1D25M7', 'Schneider').at(-1), ['M7', 'Cuộn hút 220 V AC, 50/60 Hz']);
  assert.deepEqual(read('lc1d25b7').at(-1), ['B7', '']);
  assert.equal(decode('LC1D25M7', 'Chint'), null);
  assert.equal(decode('A9F77410'), null);
  assert.equal(decode('LA38-11', 'CML'), null);
  assert.equal(decode(''), null);
  assert.deepEqual(read('ETH13-L10-800-BR-M40B-C4-P', 'TOYO').map(([t]) => t), ['ETH', '13', 'L10', '800', 'BR', 'M', '40', 'B', 'C', '4', 'P']);
  assert.deepEqual(read('CABLE-RZSH5M0-114-TS').slice(1, 4).map(([, m]) => m), ['Cáp nguồn động cơ, loại có phanh', 'Cho servo AC', 'Dài 5 m']);
  assert.deepEqual(read('MY2-GSDC24(8PIN', 'OMRON').slice(-2), [['DC24', 'Cuộn hút DC 24 V'], ['(8PIN', '']]);
  // Ghép các đoạn lại phải ra đúng mã, và mỗi quy tắc có đủ nghĩa cho mọi đoạn.
  for (const c of ['KK60-10-C-400-A-1-F6-C-S2', 'ELM0H-0750FA80E', 'T110-3-C', 'E-SFJZ30-80-M6-N6-SC20', 'ECB17-L40-1600-RU-M75-C4-P', 'SFAB-600U-HQ10-2SV-M12', 'HG-KN73BJ-S100', 'MFMCA0050EED']) {
    assert.equal(decode(c)?.parts.map((p) => p.text).join(''), c);
  }
  for (const r of RULES) {
    assert.equal(new RegExp(`${r.re.source}|`).exec('').length - 1, r.means.length, r.re.source);
    assert.match(r.source, /^https:/);
  }
});

test('dự án: gom phiếu, đổi tên theo phiếu, chỉ xóa khi trống', async () => {
  const add = (project, lines = []) => api('POST', '/api/requests', { header: { project }, lines });
  assert.equal((await api('POST', '/api/projects', { name: 'Dự án mẫu' })).status, 200);
  assert.equal((await api('POST', '/api/projects', { name: 'dự án  mẫu' })).status, 409);
  assert.equal((await api('POST', '/api/projects', { name: ' ' })).status, 400);
  const { data: a } = await add('Dự án mẫu', [{ name: 'Van', code: 'V1', qty: 2, issued: 2 }, { name: 'Dây', qty: 1, note: 'Tồn kho' }]);
  const { data: b } = await add('DỰ ÁN MẪU', [{ name: 'Van', qty: 2, note: 'Đã đặt' }]);
  const { data: saved } = await api('GET', '/api/projects');
  const { data: requests } = await api('GET', '/api/requests');
  const mine = groupProjects(requests, saved).find((p) => p.name === 'Dự án mẫu');
  assert.deepEqual(mine.requests.map((r) => [r.id, r.status, r.done, r.need]).sort(), [[a.id, 'done', 1, 1], [b.id, 'doing', 0, 1]].sort());
  assert.equal((await api('DELETE', '/api/projects', { name: 'Dự án mẫu' })).status, 409);
  // Xác nhận thì xóa được dự án còn phiếu; phiếu vào thùng rác, khôi phục thì dự án hiện lại.
  const names = async () => (await api('GET', '/api/projects')).data.map((p) => p.name);
  const slips = (await api('GET', '/api/requests')).data.filter((r) => r.header.project.toLowerCase() === 'dự án mẫu').map((r) => r.id);
  assert.equal((await api('DELETE', '/api/projects', { name: 'Dự án mẫu', withRequests: true })).status, 200);
  assert.ok(!(await names()).includes('Dự án mẫu'));
  const trashed = (await api('GET', '/api/trash')).data.map((r) => r.id);
  assert.ok(slips.length && slips.every((id) => trashed.includes(id)));
  for (const id of slips) assert.equal((await api('POST', `/api/trash/${id}/restore`, {})).status, 200);
  assert.ok((await api('GET', '/api/requests')).data.some((r) => slips.includes(r.id)));
  assert.equal((await api('PUT', '/api/projects', { name: 'Dự án mẫu', closed: true })).status, 200);
  assert.equal((await api('PUT', '/api/projects', { name: 'Dự án mẫu', newName: 'Dự án khác' })).status, 200);
  assert.equal((await api('GET', `/api/requests/${b.id}`)).data.header.project, 'Dự án khác');
  assert.equal((await api('PUT', `/api/requests/${b.id}`, b)).status, 409);
  assert.equal((await api('GET', '/api/projects')).data.find((p) => p.name === 'Dự án khác').closed, true);
  await api('POST', '/api/projects', { name: 'Dự án mẫu' });
  assert.equal((await api('PUT', '/api/projects', { name: 'Dự án mẫu', newName: 'dự án khác' })).status, 409);
  await Promise.all([a, b].map((r) => api('DELETE', `/api/requests/${r.id}`)));
  for (const name of ['Dự án khác', 'Dự án mẫu']) assert.equal((await api('DELETE', '/api/projects', { name })).status, 200);
});

test('gộp và tách mã cùng loại: giữ id, tên riêng, thông số', async () => {
  const make = async (name, code, extra = {}) => (await api('POST', '/api/devices', { name, unit: 'Cái', variants: [{ code, ...extra }] })).data;
  const a = await make('QCE08-20-140 2AA', 'QCE08-20-140 2AA');
  const b = await make('Cảm biến an toàn', 'DK-QCE 12-20-220-2AA');
  assert.equal(familyOf(b.variants[0].code), 'Cảm biến vùng an toàn');
  assert.equal(familyOf('QCE08-20-150'), '');
  assert.equal(attrsOf(b.variants[0].code)['Chiều cao'], '220 mm');
  assert.equal((await api('POST', '/api/devices/merge', { ids: [a.id], name: 'X' })).status, 400);
  const { data: g } = await api('POST', '/api/devices/merge', { ids: [a.id, b.id], name: 'Cảm biến vùng', labels: { [b.variants[0].id]: 'Cảm biến an toàn' } });
  assert.deepEqual([g.id, g.name, g.variants.map((v) => [v.id, v.label])], [a.id, 'Cảm biến vùng', [[a.variants[0].id, ''], [b.variants[0].id, 'Cảm biến an toàn']]]);
  const { data: saved } = await api('PUT', `/api/devices/${g.id}`, { ...g, params: ['Tầm xa', 'Tầm xa', ''], variants: g.variants.map((v, i) => ({ ...v, attrs: { 'Tầm xa': i ? '6 m' : '' } })) });
  assert.deepEqual([saved.params, saved.variants.map((v) => v.attrs)], [['Tầm xa'], [{}, { 'Tầm xa': '6 m' }]]);
  const { data: out } = await api('POST', `/api/variants/${b.variants[0].id}/split`, {});
  assert.deepEqual([out.name, out.unit, out.variants.map((v) => [v.id, v.label, v.attrs['Tầm xa']])], ['Cảm biến an toàn', 'Cái', [[b.variants[0].id, '', '6 m']]]);
  assert.equal((await api('POST', `/api/variants/${a.variants[0].id}/split`, {})).status, 400);
  for (const id of [a.id, out.id]) await api('DELETE', `/api/devices/${id}`);
});

test('tên hãng: sửa lỗi chính tả đã biết, nhớ cách sửa của người dùng', async () => {
  assert.deepEqual(['zmotion', 'Misuni', 'HIK', 'Hilrobot', 'ADvantech', 'Hãng Lạ', ''].map((x) => canonBrand(x)), ['Zmotion', 'Misumi', 'Hikrobot', 'Hikrobot', 'Advantech', 'Hãng Lạ', '']);
  assert.equal(canonBrand('omron', {}, ['OMRON']), 'OMRON');
  const make = async (brand, code) => (await api('POST', '/api/devices', { name: `Thử ${code}`, variants: [{ brand, code }] })).data;
  const a = await make('Pakker', 'PK-1');
  assert.equal((await api('PUT', '/api/brands', { from: 'Pakker', to: 'Parker' })).status, 200);
  assert.equal((await api('PUT', '/api/brands', { from: 'Pakker', to: '' })).status, 400);
  const b = await make('PAKKER', 'PK-2');
  const c = await make('hik', 'PK-3');
  const brands = (await api('GET', '/api/catalog')).data.filter((d) => [a.id, b.id, c.id].includes(d.id)).map((d) => d.variants[0].brand);
  assert.deepEqual(brands, ['Parker', 'Parker', 'Hikrobot']);
  assert.equal(decode('MFMCA 0050EED', 'Panasonic').parts[1].text, '05');
  for (const d of [a, b, c]) await api('DELETE', `/api/devices/${d.id}`);
});

test('sửa tên đặt bừa: đổi tên, điền hãng, bỏ món trùng, giữ liên kết kho và tên người dùng đặt', async () => {
  const { data } = await api('GET', '/api/catalog');
  const twins = data.filter((d) => d.variants.some((v) => v.code === 'ETH13-L20-500-BC-M40-C4-P'));
  assert.equal(twins.length, 1);
  assert.equal(twins[0].name, 'Trục trượt vít me bi');
  const twin = twins[0].variants.find((v) => v.code === 'ETH13-L20-500-BC-M40-C4-P');
  assert.equal(purposeOf(twins[0], twin), 'Gắp sản phẩm từ tray, Gắp sản phẩm output');
  assert.equal(twin.spec, 'Motor: Leadshine 400W ethercat');
  const dir = mkdtempSync(path.join(tmpdir(), 'dnmh-ten-'));
  const seedDir = path.join(import.meta.dirname, '..', 'seed');
  let store = openStore({ dataDir: dir, seedDir });
  store.addStockItems([
    { id: '|motion control boud', name: 'Motion Control Boud', code: '', brand: '', unit: 'cái' },
    { id: 'MR-J3-500A|servor', name: 'Servor', code: 'MR-J3-500A', brand: 'Servor', unit: 'cái' },
  ]);
  const find = (name) => store.catalog().find((d) => d.name === name);
  assert.equal(find('Bo điều khiển chuyển động').variants[0].stockId, '|motion control boud');
  const servo = find('Driver servo 5kW');
  assert.deepEqual([servo.variants[0].brand, servo.variants[0].stockId], ['Mitsubishi', '']);
  store.saveDevice(servo.id, { ...servo, name: 'Tên tôi đặt' });
  store.close();
  store = openStore({ dataDir: dir, seedDir });
  assert.equal(find('Tên tôi đặt').id, servo.id);
  store.close();
});

test('đọc số kiểu Việt lẫn kiểu Mỹ, ở file nhập và ở kho', () => {
  assert.deepEqual(['1.500', '1,000', '1.234.567', '1,234.5', '1.234,5', '0,125', '0.125', '2,5', '-3', '7.', 12.5].map(parseNumber), [1500, 1000, 1234567, 1234.5, 1234.5, 0.125, 0.125, 2.5, -3, 7, 12.5]);
  assert.deepEqual(['', 'abc', '5 cái', '1.2.3', null].map(parseNumber), [null, null, null, null, null]);
  assert.deepEqual(['0,125', '5 cái', '1,234.5 m'].map((v) => toLines([['a', v]], { name: 0, qty: 1 })[0].line.qty), [0.125, 5, 1234.5]);
  assert.deepEqual(readStock('TÊN SẢN PHẨM,MÃ SẢN PHẨM,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT\na,1,"1,000",\nb,2,9,"0,5"').map((x) => x.qty), [1000, 0.5]);
});

test('gộp dòng không mất quy cách, ảnh, ngày về của dòng bị gộp', () => {
  const a = { code: 'A1', qty: 1, sets: 1, spec: '', brand: 'X' };
  mergeLine(a, { code: 'A1', qty: 2, sets: 1, spec: 'Đỏ', brand: 'Y', image: 'i', actualDate: '2026-12-01', issued: 2, variantId: 5, deviceId: 6 });
  assert.deepEqual([a.qty, a.spec, a.brand, a.image, a.actualDate, a.variantId, a.deviceId], [3, 'Đỏ', 'X', 'i', '2026-12-01', 5, 6]);
  assert.equal(statusOf({ qty: 1, sets: 1, note: 'Gấp. Tồn kho' }), 'stock');
});

test('sửa sang mã khác thì dòng không còn là món trong danh mục', () => {
  const v = { code: 'A9F74210', spec: '' };
  assert.equal(stillLinked({ code: 'a9f 74210', spec: 'ghi thêm' }, 'Aptomat', v), true);
  assert.equal(stillLinked({ code: 'A9F74216' }, 'Aptomat', v), false);
  assert.equal(stillLinked({ name: 'Dây', spec: 'Đỏ' }, 'dây', { code: '', spec: 'đỏ' }), true);
  assert.equal(stillLinked({ name: 'Dây', spec: 'Đen' }, 'Dây', { code: '', spec: 'Đỏ' }), false);
});

test('gợi ý gộp: cùng tên, cùng họ, mã gần giống, và phải cùng công dụng, cùng hãng', () => {
  let id = 0;
  const d = (name, code, { purpose = '', category = 'Điện', brand = 'H' } = {}) => ({ id: ++id, name, purpose, category, variants: [code].flat().map((c, i) => ({ id: id * 10 + i, brand: [brand].flat()[i] ?? [brand].flat()[0], code: c })) });
  const ids = (list) => suggestGroups(list).map((g) => g.devices.map((x) => list.indexOf(x) + 1));
  const base = [d('A', 'XYZ-12345-01'), d('B', 'LC1D09M7', { brand: 'Schneider' }), d('C', 'XYZ 12345 02'), d('D', 'LC1D25M7', { brand: 'Schneider' }), d('E', 'Q1'), d('e', 'Q2'), d('F', 'Q1')];
  assert.deepEqual(ids(base), [[1, 3], [2, 4], [5, 6]]);
  assert.equal(suggestGroups(base)[1].name, 'Contactor');
  const pair = (a, b) => ids([d('Van', 'V1', a), d('Van', 'V2', b)]).length;
  assert.equal(pair({ purpose: 'Khí nén' }, { purpose: ' khí  nén', category: 'Khác' }), 1, 'cùng công dụng');
  assert.equal(pair({ purpose: 'Khí nén' }, { purpose: 'Nước' }), 0, 'khác công dụng');
  assert.equal(pair({ purpose: 'Khí nén' }, {}), 0, 'một món chưa ghi công dụng');
  assert.equal(pair({}, { category: 'Nước' }), 0, 'chưa ghi công dụng, khác loại');
  assert.equal(pair({ category: '' }, { category: '' }), 0, 'thiếu cả công dụng lẫn loại');
  assert.equal(pair({ brand: 'Misumi' }, { brand: 'MISUNI' }), 1, 'hai cách viết của một hãng');
  assert.equal(pair({ brand: 'SMC' }, { brand: 'Festo' }), 0, 'khác hãng');
  assert.equal(pair({ brand: '' }, { brand: '' }), 0, 'thiếu hãng');
  assert.deepEqual(ids([d('Van', ['V1', 'V2'], { brand: ['SMC', 'Festo'] }), d('Van', 'V3', { brand: 'SMC' })]), [], 'món đã gộp nhiều hãng');
  assert.deepEqual(ids([d('Van', ['V1', 'V2'], { brand: ['SMC', 'smc'] }), d('Van', 'V3', { brand: 'SMC' })]), [[1, 2]], 'món đã gộp cùng hãng');
  // 1 giống 2 vì cùng tên, 2 giống 3 vì mã gần nhau, 1 và 3 không giống: không gộp cả ba.
  assert.deepEqual(ids([d('Van', 'AAAA-1'), d('Van', 'XYZ-12345-01'), d('Xi lanh', 'XYZ-12345-02')]), [[1, 2]]);
});

test('nhãn Hay dùng: đếm phiếu của đúng mã, trong đúng khoảng; gắn và bỏ tay được giữ lại', async () => {
  assert.deepEqual([['2026-12-24', 6], ['2026-08-31', 6], ['2026-03-31', 1]].map((x) => monthsBefore(...x)), ['2026-06-24', '2026-02-28', '2026-02-28']);
  const v = { id: 7, code: 'LA38-11', brand: 'CML' };
  const row = (requestId, date, o = {}) => ({ requestId, date, variantId: 7, code: 'LA38-11', brand: 'CML', ...o });
  const count = (...list) => countRequests(v, list, '2026-06-24');
  assert.equal(count(row(1, '2026-12-01'), row(1, '2026-12-01'), row(2, '2026-06-24'), row(3, '2026-06-23')), 2, 'một phiếu hai dòng tính một, quá hạn không tính');
  assert.equal(count(row(1, '2026-12-01', { variantId: 8 }), row(2, '2026-12-01', { variantId: null, code: 'la38-11' }), row(3, '2026-12-01', { variantId: null, brand: 'IDEC' })), 1, 'mã khác màu và khác hãng không tính');
  const { data: d } = await api('POST', '/api/devices', { name: 'Hay dùng', variants: [{ code: 'HD-1' }, { code: 'HD-2' }] });
  const pins = async () => (await api('GET', '/api/catalog')).data.find((x) => x.id === d.id).variants.map((x) => x.pin);
  assert.deepEqual(await pins(), [0, 0]);
  assert.equal((await api('PUT', `/api/variants/${d.variants[1].id}/pin`, { pin: 1 })).status, 200);
  assert.equal((await api('PUT', `/api/devices/${d.id}`, { ...d, purpose: 'Tủ' })).status, 200, 'gắn nhãn không làm hỏng cửa sổ đang sửa');
  assert.deepEqual(await pins(), [0, 1]);
  assert.equal((await api('PUT', `/api/variants/${d.variants[1].id}/pin`, { pin: 5 })).status, 400);
  assert.equal((await api('PUT', '/api/variants/999999/pin', { pin: 1 })).status, 404);
  await api('DELETE', `/api/devices/${d.id}`);
});

test('hai nơi cùng sửa một thiết bị: bản cũ không xóa mất mã vừa thêm', async () => {
  const { data: d } = await api('POST', '/api/devices', { name: 'Hai nơi', variants: [{ code: 'HN-1' }] });
  assert.equal((await api('PUT', `/api/devices/${d.id}`, { ...d, variants: [...d.variants, { code: 'HN-2' }] })).status, 200);
  assert.equal((await api('PUT', `/api/devices/${d.id}`, { ...d, purpose: 'Tủ' })).status, 409);
  const now = (await api('GET', '/api/catalog')).data.find((x) => x.id === d.id);
  assert.deepEqual(now.variants.map((v) => v.code), ['HN-1', 'HN-2']);
  await api('DELETE', `/api/devices/${d.id}`);
});

test('số phiếu đã xóa không dùng lại, danh sách luôn theo bản mới nhất', async () => {
  const make = async (project) => (await api('POST', '/api/requests', { header: { project }, lines: [{ name: 'A', qty: 1 }] })).data;
  const a = await make('Phiếu cũ');
  await api('DELETE', `/api/requests/${a.id}`);
  const b = await make('Phiếu mới');
  assert.ok(b.id > a.id);
  const listed = async () => (await api('GET', '/api/requests')).data.find((r) => r.id === b.id);
  assert.equal((await listed()).header.project, 'Phiếu mới');
  await api('PUT', `/api/requests/${b.id}`, { ...b, lines: [{ name: 'A', qty: 1, issued: 1 }] });
  assert.equal((await listed()).status, 'done');
  assert.equal((await api('POST', '/api/requests', { header: {}, lines: Array.from({ length: 2001 }, () => ({ name: 'A' })) })).status, 400);
  await api('DELETE', `/api/requests/${b.id}`);
});

test('server: từ chối tên miền lạ, dữ liệu hỏng, ảnh giả; file không đổi thì không tải lại', async () => {
  const status = (url, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: new URL(base).port, path: url, headers }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
  });
  assert.equal(await status('/api/requests', { host: 'trang-la.example:3210' }), 403);
  for (const host of ['localhost:3210', '192.168.1.5:3210', '[::1]:3210', 'MAY-KE-TOAN:3210', 'may.local']) assert.equal(await status('/api/config', { host }), 200, host);
  assert.deepEqual([await status('/%'), await status('//')], [404, 400]);
  assert.equal((await fetch(`${base}/api/devices`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' })).status, 400);
  const image = (body) => fetch(`${base}/api/images`, { method: 'POST', headers: { 'Content-Type': 'image/png', 'X-Image-Size': '2x2' }, body });
  assert.equal((await image('không phải ảnh')).status, 415);
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const names = [(await (await image(png)).json()).image, (await (await image(png)).json()).image];
  assert.equal(names[0], names[1]);
  const first = await fetch(`${base}/app.js`);
  await first.text();
  assert.equal((await fetch(`${base}/app.js`, { headers: { 'If-None-Match': first.headers.get('etag') } })).status, 304);
});

test('nhập CSV dạng UTF-16 của Excel, file quá dài thì báo', async () => {
  const { data } = await upload(Buffer.from('\ufeffTên\tMã hàng\tSố lượng\nRơ le\tMY2N\t3\n', 'utf16le'));
  assert.deepEqual(toLines(data.rows, data.map).map(({ line: l }) => [l.name, l.code, l.qty]), [['Rơ le', 'MY2N', 3]]);
  assert.equal(data.cut, false);
  const long = await upload(Buffer.from(`Tên,Số lượng\n${'A,1\n'.repeat(2001)}`));
  assert.deepEqual([long.data.cut, long.data.rows.length], [true, 2000]);
});

test('hai dòng chung ảnh thì file Excel chỉ chứa ảnh một lần', async () => {
  const image = 'seed-usb-typec_593x323.png';
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Ảnh chung' }, lines: [{ name: 'A', qty: 1, image }, { name: 'B', qty: 1, image }] });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer());
  assert.deepEqual([wb.model.media.length, wb.getWorksheet('Sheet1').getImages().length], [2, 2]);
});

test('thùng rác: phiếu xóa được lấy lại nguyên vẹn, xóa hẳn thì mất', async () => {
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Rác' }, lines: [{ name: 'Van', qty: 3 }] });
  await api('DELETE', `/api/requests/${r.id}`);
  assert.equal((await api('GET', `/api/requests/${r.id}`)).status, 404);
  assert.equal((await api('PUT', `/api/requests/${r.id}`, r)).status, 404);
  assert.equal((await api('GET', '/api/history')).data.some((x) => x.requestId === r.id), false);
  assert.deepEqual((await api('GET', '/api/trash')).data.find((x) => x.id === r.id).items, ['Van']);
  assert.equal((await api('POST', `/api/trash/${r.id}/restore`, {})).data.lines[0].qty, 3);
  assert.equal((await api('DELETE', `/api/trash/${r.id}`)).status, 404);
  await api('DELETE', `/api/requests/${r.id}`);
  assert.equal((await api('DELETE', `/api/trash/${r.id}`)).data.some((x) => x.id === r.id), false);
});

test('sao lưu: mỗi ngày một bản, không chứa khóa AI, khôi phục được và quay lại được', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dnmh-sl-'));
  const backupDir = path.join(mkdtempSync(path.join(tmpdir(), 'dnmh-o-khac-')), 'sao-luu');
  const store = openStore({ dataDir: dir, seedDir: path.join(import.meta.dirname, '..', 'seed'), backupDir });
  const { backup } = store;
  store.setMeta('aiKey', 'KHOA-BI-MAT-123');
  const a = store.createRequest({ header: { project: 'Trước' }, lines: [{ name: 'A', qty: 1 }] });
  assert.equal(backup.daily(), true);
  assert.equal(backup.daily(), false);
  const [first] = backup.list().items;
  assert.equal(backup.list().outside, true);
  assert.ok(existsSync(path.join(backupDir, 'images', 'seed-con-lan_564x220.png')));
  assert.equal(readFileSync(path.join(backupDir, first.name)).includes('KHOA-BI-MAT-123'), false);
  store.updateRequest(a.id, { ...a, header: { project: 'Sau' } });
  const b = store.createRequest({ header: { project: 'Mới' }, lines: [] });
  const count = store.catalog().length;
  store.deleteDevice(store.catalog()[0].id);
  backup.restore(first.name);
  assert.deepEqual(store.listRequests().map((r) => [r.id, r.header.project]), [[a.id, 'Trước']]);
  assert.equal(store.catalog().length, count);
  assert.equal(store.getMeta('aiKey'), 'KHOA-BI-MAT-123');
  assert.ok(store.createRequest({ header: {}, lines: [] }).id > b.id);
  assert.throws(() => store.updateRequest(a.id, { ...a, version: 2 }), { status: 409 });
  backup.restore(backup.list().items.find((x) => x.safety).name);
  assert.deepEqual(store.listRequests().map((r) => r.header.project).sort(), ['Mới', 'Sau']);
  assert.throws(() => backup.restore('../app.db'), { status: 404 });
  store.close();
});

test('trang web khác không gửi lệnh thay người dùng được', async () => {
  const post = (origin) => fetch(`${base}/api/variants/1/split`, { method: 'POST', headers: { Origin: origin } });
  assert.equal((await post('https://trang-la.example')).status, 403);
  assert.notEqual((await post(base)).status, 403);
});

const send = async (r, on = true, version = r.version) => api('POST', `/api/requests/${r.id}/send`, { on, version });
test('gửi mua hàng: phiếu đang soạn không vào Cần mua, kiểm tra trước khi gửi, rút lại khi chưa đặt', async () => {
  const make = async (lines, header = {}) => (await api('POST', '/api/requests', { header: { project: 'Gửi', ...header }, lines, sentAt: '2026-01-01' })).data;
  const buying = async (id) => (await api('GET', '/api/to-buy')).data.filter((l) => l.requestId === id).length;
  const r = await make([{ name: 'Van', code: 'GM-1', qty: 1 }, { name: 'Có sẵn', qty: 1, note: 'Tồn kho' }]);
  assert.equal(r.sentAt, '', 'phiếu mới luôn là đang soạn');
  assert.equal(await buying(r.id), 0);
  assert.equal((await send(r, true, r.version + 1)).status, 409, 'có người vừa sửa');
  const { data: sent } = await send(r);
  assert.ok(sent.sentAt);
  assert.equal(await buying(r.id), 1);
  assert.equal((await api('GET', '/api/requests')).data.find((x) => x.id === r.id).sentAt, sent.sentAt);
  const { data: saved } = await api('PUT', `/api/requests/${r.id}`, { ...sent, sentAt: '' });
  assert.equal(saved.sentAt, sent.sentAt, 'lưu phiếu không làm đổi trạng thái gửi');
  assert.equal((await send(saved, false)).data.sentAt, '');
  assert.equal(await buying(r.id), 0);
  await send(saved);
  const { data: bought } = await api('PUT', `/api/requests/${r.id}`, { ...saved, lines: [{ ...saved.lines[0], note: 'Đã đặt' }, saved.lines[1]] });
  const refused = await send(bought, false);
  assert.deepEqual([refused.status, /Đã có món được đặt/.test(refused.data.error)], [409, true]);
  for (const [lines, why] of [[[], /chưa có thiết bị/], [[{ name: '', qty: 1 }], /Dòng 1 chưa có tên/], [[{ name: 'A', qty: 1 }, { name: 'B', qty: 0 }], /Dòng 2 chưa có số lượng/], [[{ name: 'A', code: 'X-9', qty: 1 }, { name: 'B', code: 'x-9', qty: 1 }], /Dòng 2 trùng với dòng 1/]]) {
    const bad = await make(lines);
    const res = await send(bad);
    assert.equal(res.status, 400);
    assert.match(res.data.error, why);
    await api('DELETE', `/api/requests/${bad.id}`);
  }
  await api('DELETE', `/api/requests/${r.id}`);
  await api('POST', `/api/trash/${r.id}/restore`, {});
  assert.ok((await api('GET', `/api/requests/${r.id}`)).data.sentAt, 'lấy lại từ thùng rác vẫn là đã gửi');
  await api('DELETE', `/api/requests/${r.id}`);
});

test('đã nhận: người đề nghị ghi riêng, không đổi phiếu, đi theo từng dòng', async () => {
  const day = new Date();
  const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Nhận' }, lines: [{ name: 'A', qty: 5, uid: 'x' }, { name: 'B', qty: 2 }, { name: 'C', qty: 1, note: 'Tồn kho' }] });
  const [a, b, c] = r.lines.map((l) => l.uid);
  assert.equal(new Set([a, b, c]).size, 3);
  const receive = (lines, id = r.id) => api('POST', `/api/requests/${id}/receive`, { lines });
  const row = async (id = r.id) => (await api('GET', '/api/requests')).data.find((x) => x.id === id);
  assert.equal((await receive([{ uid: a, qty: 5 }])).status, 409, 'phiếu đang soạn chưa có hàng để nhận');
  await send(r);
  assert.deepEqual((await receive([{ uid: a, qty: 3 }, { uid: b, qty: 2 }])).data, { [a]: { qty: 3, day: today, by: '' }, [b]: { qty: 2, day: today, by: '' } });
  const now = (await api('GET', `/api/requests/${r.id}`)).data;
  assert.equal(now.version, r.version, 'ghi nhận không đổi phiếu');
  assert.deepEqual(now.lines, r.lines);
  assert.deepEqual([(await row()).received, (await row()).unreceived, (await row()).done, (await row()).need], [1, 0, 0, 2]);
  for (const bad of [[{ uid: a, qty: -1 }], [{ uid: a, qty: '3' }], [{ uid: a }], []]) assert.equal((await receive(bad)).status, 400);
  assert.equal((await receive([{ uid: b, qty: 0 }, { uid: 'khongco', qty: 1 }])).status, 409);
  assert.equal((await api('GET', `/api/requests/${r.id}`)).data.receipts[b].qty, 2, 'sai một món thì không ghi món nào');
  assert.equal((await send(r, false)).status, 409, 'đã nhận hàng thì không rút lại');

  // Người mua đang mở bản cũ vẫn lưu được; đổi thứ tự, chép dòng, xóa dòng không làm lệch sổ.
  const lines = [{ ...r.lines[1], issued: 2 }, { ...r.lines[0], issued: 5 }, { ...r.lines[0], name: 'A chép' }];
  const { data: saved, status } = await api('PUT', `/api/requests/${r.id}`, { ...r, lines });
  assert.equal(status, 200);
  assert.deepEqual(saved.lines.slice(0, 2).map((l) => l.uid), [b, a]);
  assert.ok(![a, b, c].includes(saved.lines[2].uid), 'dòng chép ra có mã riêng');
  assert.deepEqual([saved.receipts[a].qty, saved.receipts[b].qty], [3, 2]);
  assert.deepEqual([(await row()).done, (await row()).received, (await row()).unreceived], [2, 1, 1]);
  assert.equal((await api('PUT', `/api/requests/${r.id}`, { ...saved, lines: saved.lines.slice(1) })).status, 200);
  assert.equal((await receive([{ uid: b, qty: 1 }])).status, 409, 'dòng đã xóa');
  assert.equal((await receive([{ uid: a, qty: 0 }])).data[a], undefined);

  const { data: copy } = await api('POST', '/api/requests', saved);
  assert.deepEqual([copy.receipts, copy.lines.some((l) => [a, b, c].includes(l.uid))], [{}, false], 'bản sao để trống');
  for (const id of [r.id, copy.id]) await api('DELETE', `/api/requests/${id}`);
  await api('DELETE', `/api/trash/${r.id}`);
});

test('chú thích của nút: dưới nút, sát mép thì lùi vào, hết chỗ thì lên trên', () => {
  const [tip, view] = [{ width: 100, height: 30 }, { width: 400, height: 300 }];
  const at = (left, top) => placeTip({ left, top, width: 20, height: 20 }, tip, view);
  assert.deepEqual(at(200, 100), { left: 160, top: 128 });
  assert.deepEqual(at(0, 100), { left: 8, top: 128 });
  assert.deepEqual(at(380, 100), { left: 292, top: 128 });
  assert.deepEqual(at(200, 275), { left: 160, top: 237 });
});

test('so số về và số nhận: hàng lấy kho không báo lệch', () => {
  const l = (issued, note = '') => ({ name: 'A', qty: 5, issued, note, uid: 'u' });
  assert.equal(receiptGap(l(0), 0), '');
  assert.equal(receiptGap(l(5), 5), '');
  assert.match(receiptGap(l(5), 0), /ghi về 5, chưa nhận/);
  assert.match(receiptGap(l(5), 3), /ghi về 5, mới nhận 3/);
  assert.match(receiptGap(l(0), 2), /Đã nhận 2, người mua chưa ghi về/);
  assert.match(receiptGap(l(1), 2), /mới ghi về 1/);
  assert.equal(receiptGap(l(0, 'Tồn kho'), 5), '');
});

test('cần mua: gom cùng món ở nhiều phiếu, bỏ dự án đã xong, đánh dấu đặt một lần', async () => {
  const make = async (project, lines, deliveryDate = '') => (await api('POST', '/api/requests', { header: { project, deliveryDate }, lines })).data;
  const van = { name: 'Van gom', code: 'VG-1', brand: 'SMC', unit: 'Cái', qty: 2 };
  const a = await make('Gom A', [van, { name: 'Đã về', qty: 1, issued: 1 }, { name: 'Có sẵn', qty: 1, note: 'Tồn kho' }], '2026-12-20');
  const b = await make('Gom B', [{ name: 'Khác', qty: 1 }, { ...van, code: 'vg-1', brand: 'smc', sets: 3, issued: 1, spec: 'G1/4' }, { ...van, unit: 'Hộp' }], '2026-12-10');
  const c = await make('Gom C', [van]);
  await api('PUT', '/api/projects', { name: 'Gom C', closed: true });
  for (const r of [a, c]) await send(r);
  // Phiếu b có hai dòng khác đơn vị nên không gửi được cả ba dòng một lúc: gửi trước rồi thêm dòng sau.
  const { data: part } = await api('PUT', `/api/requests/${b.id}`, { ...b, lines: b.lines.slice(0, 2) });
  await send(part);
  await api('PUT', `/api/requests/${b.id}`, { ...b, version: part.version });
  const mine = (data) => data.filter((l) => [a.id, b.id, c.id].includes(l.requestId));
  const { data } = await api('GET', '/api/to-buy');
  assert.deepEqual(mine(data).map((l) => [l.requestId, l.index, l.left, l.status]).sort(), [[a.id, 0, 2, 'todo'], [b.id, 0, 1, 'todo'], [b.id, 1, 5, 'part'], [b.id, 2, 2, 'todo']].sort());
  const smc = groupItems(mine(data)).find((g) => g.title.toUpperCase() === 'SMC');
  assert.deepEqual(smc.items.map((x) => [x.unit, x.left, x.due, x.spec, x.lines.length]).sort(), [['Cái', 7, '2026-12-10', 'G1/4', 2], ['Hộp', 2, '2026-12-10', '', 1]]);
  const pick = (l) => ({ requestId: l.requestId, index: l.index, name: l.name, code: l.code, spec: l.spec });
  const todo = mine(data).filter((l) => l.code && l.status === 'todo').map(pick);
  assert.equal((await api('POST', '/api/to-buy/order', { on: true, lines: [...todo, { ...todo[0], name: 'Tên cũ' }] })).status, 409);
  assert.equal(mine((await api('GET', '/api/to-buy')).data).some((l) => l.status === 'ordered'), false);
  const { data: after } = await api('POST', '/api/to-buy/order', { on: true, lines: todo });
  assert.equal(mine(after).filter((l) => l.status === 'ordered').length, 2);
  assert.equal((await api('PUT', `/api/requests/${a.id}`, a)).status, 409);
  assert.equal((await api('POST', '/api/to-buy/order', { on: false, lines: todo })).status, 200);
  assert.equal((await api('GET', `/api/requests/${a.id}`)).data.lines[0].note, '');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (await fetch(`${base}/api/to-buy/excel?by=brand&status=part`)).arrayBuffer());
  const ws = wb.getWorksheet('Cần mua');
  assert.ok(ws.getColumn(2).values.includes('Van gom'));
  assert.equal(JSON.stringify(ws.getSheetValues()).includes('Gom B'), false);
  for (const r of [a, b, c]) await api('DELETE', `/api/requests/${r.id}`);
});

test('đơn đặt hàng: đặt một phần, tính số về, đổi ngày hẹn, hủy đơn, báo chỗ lệch', async () => {
  const make = async (project, lines) => { const { data: r } = await api('POST', '/api/requests', { header: { project, deliveryDate: '2027-01-10' }, lines }); return (await send(r)).data; };
  const read = async (r) => (await api('GET', `/api/requests/${r.id}`)).data;
  const buying = async (r) => (await api('GET', '/api/to-buy')).data.filter((l) => l.requestId === r.id).map((l) => [l.name, l.status, l.left]);
  const place = (lines, more = {}) => api('POST', '/api/orders', { date: '2026-12-24', supplier: 'NCC', due: '2027-01-20', ...more, lines });
  const a = await make('Đơn A', [{ name: 'Van', code: 'DH-V', brand: 'SMC', qty: 5, unit: 'Cái', note: 'Gấp' }, { name: 'Ống', code: 'DH-O', qty: 2 }, { name: 'Đặt tay', qty: 1, note: 'Đã đặt' }]);
  const b = await make('Đơn B', [{ name: 'Van', code: 'DH-V', brand: 'SMC', qty: 3, unit: 'Cái' }]);
  const [van, pipe, hand] = a.lines.map((l) => l.uid);
  const of = (r, uid, qty, price = 0) => ({ requestId: r.id, uid, qty, price });

  for (const [lines, more, status] of [[[], {}, 400], [[of(a, van, 0)], {}, 400], [[of(a, van, '2')], {}, 400], [[of(a, van, 1, -5)], {}, 400], [[of(a, van, 1), of(a, van, 1)], {}, 400], [[of(a, van, 1)], { supplier: ' ' }, 400],
    [[of(a, van, 1)], { due: '2026-12-01' }, 400], [[of(a, van, 1)], { date: '2026-02-30' }, 400], [[of(a, 'khongco', 1)], {}, 409], [[of(a, van, 1), of(a, hand, 1)], {}, 409]]) assert.equal((await place(lines, more)).status, status, JSON.stringify([lines, more]));
  assert.deepEqual((await api('GET', '/api/orders')).data, [], 'sai thì không ghi gì');
  const draft = (await api('POST', '/api/requests', { header: { project: 'Đơn A' }, lines: [{ name: 'Nháp', qty: 1 }] })).data;
  assert.equal((await place([of(draft, draft.lines[0].uid, 1)])).status, 409, 'phiếu đang soạn chưa đặt được');

  // Đơn đầu lấy 3 trong 5 van của phiếu a và cả 3 van của phiếu b.
  const { data: one, status } = await place([of(a, van, 3, 1000), of(b, b.lines[0].uid, 3, 1000)], { note: 'Giao sáng' });
  assert.equal(status, 200);
  assert.deepEqual([one.number, one.status, one.cost, one.lines[0].name], ['DH2026-001', 'waiting', 6000, 'Van']);
  assert.deepEqual(await buying(a), [['Van', 'todo', 2], ['Van', 'ordered', 3], ['Ống', 'todo', 2], ['Đặt tay', 'ordered', 1]]);
  let [ra, rb] = [await read(a), await read(b)];
  assert.deepEqual([ra.lines[0].note, ra.lines[0].price, ra.lines[0].supplier], ['Gấp', 1000, 'NCC'], 'đặt một phần thì chưa ghi Đã đặt');
  assert.deepEqual([rb.lines[0].note, rb.lines[0].price, rb.lines[0].supplier], ['Đã đặt', 1000, 'NCC']);
  assert.deepEqual([ra.orders[van].open, ra.orders[van].rest, ra.orders[van].list[0].number], [3, 2, 'DH2026-001']);
  assert.deepEqual((await api('GET', '/api/requests')).data.find((r) => r.id === a.id).status, 'doing');
  assert.equal((await send(ra, false)).status, 409, 'đã có đơn thì không rút lại');
  assert.equal((await api('POST', '/api/to-buy/order', { on: true, lines: [{ requestId: a.id, index: 0, name: 'Van', code: 'DH-V', spec: '' }] })).status, 409, 'món trong đơn không đánh dấu tay');

  // Đơn hai lấy nốt. Số đơn sửa được nhưng không trùng, số sau tự tăng.
  assert.equal((await place([of(a, van, 2)], { number: 'dh2026-001' })).status, 409);
  const { data: two } = await place([of(a, van, 2, 1200)], { number: 'DH2026-007', due: '' });
  assert.equal((await api('GET', '/api/orders/next')).data.number.slice(0, 2), 'DH');
  assert.equal((await place([of(a, van, 1)])).status, 409, 'đã đặt đủ');
  ra = await read(a);
  assert.deepEqual([ra.lines[0].note, ra.lines[0].price], ['Gấp. Đã đặt', 1000], 'dòng chia hai đơn thì giữ giá đã có');
  const { data: three } = await place([of(a, pipe, 2)]);
  assert.equal(three.number, 'DH2026-008');

  // Về 4: đơn đặt trước nhận đủ 3, đơn sau nhận 1. Người mua gõ mất chữ "Đã đặt" thì app ghi lại.
  ra = await read(a);
  ({ data: ra } = await api('PUT', `/api/requests/${a.id}`, { ...ra, lines: ra.lines.map((l, i) => (i ? { ...l, note: '' } : { ...l, issued: 4, actualDate: '2026-12-25' })) }));
  assert.deepEqual(ra.lines.map((l) => l.note), ['Gấp. Đã đặt', 'Đã đặt', '']);
  const order = async (o) => (await api('GET', `/api/orders/${o.id}`)).data;
  assert.deepEqual([(await order(one)).lines.map((l) => l.arrived), (await order(two)).lines[0].arrived], [[3, 0], 1]);
  rb = await read(b);
  await api('PUT', `/api/requests/${b.id}`, { ...rb, lines: [{ ...rb.lines[0], issued: 3 }] });
  assert.equal((await order(one)).status, 'done');
  assert.equal((await api('POST', `/api/orders/${one.id}/cancel`, { version: one.version })).status, 409, 'về đủ thì không hủy');

  // Hẹn giao đã qua thì phiếu báo trễ dù ngày cần chưa tới.
  assert.equal((await api('PUT', `/api/orders/${two.id}`, { ...two, due: '2026-12-26', version: 99 })).status, 409);
  const { data: moved } = await api('PUT', `/api/orders/${two.id}`, { ...two, due: '2026-12-26', lines: [] });
  assert.deepEqual([moved.due, moved.lines.length, moved.version], ['2026-12-26', 1, 2]);
  assert.ok((await api('GET', '/api/requests')).data.find((r) => r.id === a.id).dues.includes('2026-12-26'));
  assert.equal((await api('GET', '/api/to-buy')).data.find((l) => l.uid === van).promised, '2026-12-26');

  // Phiếu đổi sau khi đặt: đơn giữ nội dung cũ và báo.
  ra = await read(a);
  await api('PUT', `/api/requests/${a.id}`, { ...ra, lines: [{ ...ra.lines[0], code: 'DH-MOI', qty: 9 }, ra.lines[2]] });
  const changed = await order(two);
  assert.equal(changed.lines[0].code, 'DH-V');
  assert.deepEqual([/DH-MOI/.test(changed.lines[0].changes[0]), changed.lines[0].changes[1]], [true, `Phiếu #${a.id} đổi số lượng từ 5 thành 9`]);
  assert.match((await order(three)).lines[0].changes[0], /không còn trong phiếu/);
  assert.deepEqual((await buying(a)).slice(0, 2), [['Van', 'part', 4], ['Van', 'ordered', 1]], 'tăng số lượng thì phần thêm vẫn phải mua');

  // Hủy đơn: phần chưa về trở lại phải mua, số đã về giữ nguyên.
  const { data: gone } = await api('POST', `/api/orders/${two.id}/cancel`, { version: moved.version });
  assert.equal(gone.status, 'cancelled');
  assert.deepEqual((await buying(a))[0], ['Van', 'part', 5]);
  assert.equal((await read(a)).lines[0].note, 'Gấp');
  assert.equal((await api('PUT', `/api/orders/${two.id}`, { ...gone })).status, 409);
  assert.equal((await api('GET', '/api/orders')).data.length, 3, 'đơn hủy vẫn xem lại được');
  await api('DELETE', `/api/requests/${a.id}`);
  assert.match((await order(three)).lines[0].changes[0], /đã bị xóa/);

  // File gửi nhà cung cấp: gộp cùng món cùng giá, không lộ dự án, số phiếu, ghi chú nội bộ.
  const res = await fetch(`${base}/api/orders/${one.id}/excel`);
  assert.match(decodeURIComponent(res.headers.get('content-disposition')), /Đơn đặt hàng DH2026-001 NCC\.xlsx/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const ws = wb.getWorksheet('Đơn đặt hàng');
  assert.deepEqual([ws.getCell('B12').value, ws.getCell('G12').value, ws.getCell('H12').value, ws.getCell('I12').value.result, ws.getCell('I13').value.result], ['Van', 6, 1000, 6000, 6000]);
  const all = JSON.stringify(ws.getSheetValues());
  for (const x of ['Giao sáng', 'chưa gồm thuế', 'NCC', '20/01/2027']) assert.ok(all.includes(x), x);
  for (const x of ['Đơn A', 'Đơn B', 'Gấp', `#${a.id}`]) assert.equal(all.includes(x), false, x);
  for (const r of [b, draft]) await api('DELETE', `/api/requests/${r.id}`);
});

test('chia số đã về cho các đơn: đơn trước nhận trước, số về từ trước khi đặt không tính', () => {
  const on = (issued, list) => { const x = placeOrders({ qty: 10, issued }, list.map(([qty, had]) => ({ qty, had }))); return [x.list.map((o) => o.arrived), x.open, x.rest]; };
  assert.deepEqual(on(0, [[4, 0], [6, 0]]), [[0, 0], 10, 0]);
  assert.deepEqual(on(5, [[4, 0], [6, 0]]), [[4, 1], 5, 0]);
  assert.deepEqual(on(3, [[4, 3]]), [[0], 4, 3], 'đặt sau khi đã về 3');
  assert.deepEqual(on(5, [[4, 3]]), [[2], 2, 3]);
  assert.deepEqual(on(10, [[20, 0]]), [[10], 10, 0], 'đặt dư');
});

test('bộ phận: thiết bị thuộc nhiều bộ phận, đổi tên đổi theo, gợi ý chỉ ghi món chưa phân', async () => {
  const names = async () => (await api('GET', '/api/departments')).data.map((d) => d.name);
  assert.deepEqual(await names(), ['Điện', 'Cơ khí', 'Vision']);
  const add = async (name, departments) => api('POST', '/api/devices', { name, category: 'Camera', departments, variants: [{ code: `BP ${name}` }] });
  const { data: cam } = await add('Camera BP', ['vision', 'DIEN', 'Vision']);
  assert.deepEqual(cam.departments, ['Vision', 'Điện'], 'khác hoa thường hay dấu là một, ghi theo tên trong danh sách');
  assert.equal((await add('Sai BP', ['Kho'])).status, 400);
  const { data: free } = await add('Trống BP');
  assert.deepEqual(free.departments, []);
  const { departments: _, ...old } = cam;
  assert.deepEqual((await api('PUT', `/api/devices/${cam.id}`, { ...old, unit: 'Cái' })).data.departments, ['Vision', 'Điện'], 'không gửi bộ phận thì giữ nguyên');

  const { data: r } = await api('POST', '/api/requests', { header: { project: 'BP', department: 'vision ' }, lines: [{ name: 'A', qty: 1 }] });
  const { data: odd } = await api('POST', '/api/requests', { header: { project: 'BP', department: 'Phòng cũ' }, lines: [{ name: 'B', qty: 1 }] });
  assert.equal(r.header.department, 'vision', 'chữ trong phiếu giữ nguyên');
  assert.equal((await api('PUT', '/api/departments/vision', { name: 'điện' })).status, 409);
  assert.equal((await api('PUT', '/api/departments/vision', { name: ' ' })).status, 400);
  assert.equal((await api('PUT', '/api/departments/khongco', { name: 'X' })).status, 404);
  await api('PUT', '/api/departments/vision', { name: 'Thị giác máy' });
  const read = async (id) => (await api('GET', `/api/requests/${id}`)).data;
  assert.deepEqual([(await read(r.id)).header.department, (await read(odd.id)).header.department], ['Thị giác máy', 'Phòng cũ']);
  assert.equal((await api('PUT', `/api/requests/${r.id}`, r)).status, 409, 'cửa sổ đang giữ bản cũ không ghi đè');
  const device = async (id) => (await api('GET', '/api/catalog')).data.find((d) => d.id === id);
  assert.deepEqual((await device(cam.id)).departments, ['Thị giác máy', 'Điện']);
  assert.equal(suggestDepartment('Camera', (await api('GET', '/api/departments')).data), 'Thị giác máy', 'đổi tên thì gợi ý theo tên mới');

  const { data: done } = await api('PUT', '/api/devices/departments', { assign: [{ department: 'Cơ khí', ids: [free.id, cam.id] }] });
  assert.equal(done.count, 1, 'món đã phân không bị ghi đè');
  assert.deepEqual([(await device(free.id)).departments, (await device(cam.id)).departments], [['Cơ khí'], ['Thị giác máy', 'Điện']]);
  assert.equal((await api('PUT', '/api/devices/departments', { assign: [{ department: '', ids: [1] }] })).status, 400);

  await api('PUT', '/api/departments/vision', { name: 'Vision', hidden: true });
  assert.equal((await api('POST', '/api/departments', { name: 'VISION' })).status, 409, 'đang ẩn vẫn là đã có');
  assert.equal((await api('POST', '/api/departments', { name: 'Kho' })).data.at(-1).id, 'bp1');
  await api('PUT', '/api/departments/vision', { hidden: false });
  assert.deepEqual(await names(), ['Điện', 'Cơ khí', 'Vision', 'Kho']);

  // Gộp thì giữ bộ phận của cả hai, tách thì món tách ra có bộ phận như cũ.
  const { data: merged } = await api('POST', '/api/devices/merge', { ids: [cam.id, free.id], name: 'Gộp BP' });
  assert.deepEqual(merged.departments, ['Vision', 'Điện', 'Cơ khí']);
  const { data: split } = await api('POST', `/api/variants/${merged.variants[1].id}/split`);
  assert.deepEqual(split.departments, merged.departments);

  // Bảng tổng hợp và danh sách cần mua xuất theo bộ phận.
  for (const x of [await read(r.id), await read(odd.id)]) await send(x);
  const sheet = async (url) => { const wb = await openBook(await (await fetch(base + url)).arrayBuffer()); return JSON.stringify(wb.worksheets.map((ws) => ws.getSheetValues())); };
  const total = await sheet(`/api/projects/excel?merged&name=BP&department=${encodeURIComponent('phong cu')}`);
  assert.deepEqual([/Chỉ tính bộ phận Phòng cũ/.test(total), total.includes('"B"'), total.includes('"A"')], [true, true, false]);
  const list = await sheet('/api/to-buy/excel?department=vision');
  assert.deepEqual([list.includes('"A"'), list.includes('"B"')], [true, false]);
  assert.equal((await fetch(`${base}/api/projects/excel?merged&name=BP&department=!trong`)).status, 404);
  for (const id of [r.id, odd.id]) await api('DELETE', `/api/requests/${id}`);
  for (const id of [merged.id, split.id]) await api('DELETE', `/api/devices/${id}`);
});

test('gợi ý bộ phận theo loại', () => {
  const list = [{ id: 'dien', name: 'Điện' }, { id: 'co-khi', name: 'Cơ khí' }, { id: 'vision', name: 'Vision', hidden: true }];
  assert.deepEqual(['Aptomat', 'Dây & cáp', 'Servo motor', 'Đèn', 'Con lăn', 'Trục', 'Xylanh', 'Camera', 'Lạ', ''].map((x) => suggestDepartment(x, list)), ['Điện', 'Điện', 'Điện', 'Điện', 'Cơ khí', 'Cơ khí', 'Cơ khí', '', '', '']);
  assert.deepEqual([inDepartment('Cơ Khí', 'co khi'), inDepartment('', '!trong'), inDepartment('Điện', '!trong'), inDepartment('Điện', '')], [true, true, false, true]);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const projectFile = async (name, on = base) => fetch(`${on}/api/projects/excel?name=${encodeURIComponent(name)}`);
const openBook = async (data) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(data); return wb; };
const loadFile = async (body, query = '', on = base) => { const res = await fetch(`${on}/api/projects/import${query}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body }); return { status: res.status, data: await res.json() }; };
const requestsIn = async (name, on = base) => {
  const list = (await (await fetch(`${on}/api/requests`)).json()).filter((r) => r.header.project === name).sort((a, b) => a.id - b.id);
  return Promise.all(list.map(async (r) => (await fetch(`${on}/api/requests/${r.id}`)).json()));
};
const content = (list) => list.map(({ header: { project, ...header }, lines, receipts }) => ({ header, lines: lines.map(({ deviceId, variantId, uid, ...l }) => ({ ...l, receipt: receipts[uid] || null })) }));

test('xuất dữ liệu dự án: mọi phiếu và thiết bị trong một file, đúng tiền và trạng thái', async () => {
  await api('POST', '/api/projects', { name: 'Xuất: rỗng' });
  assert.equal((await projectFile('Xuất: rỗng')).status, 404);
  const { data: a } = await api('POST', '/api/requests', { header: { project: 'Xuất: thử/1', title: 'Tủ điện', requester: 'Nhất', date: '2026-12-20', deliveryDate: '2026-12-30' }, lines: [
    { name: 'Van', code: 'XD-1', unit: 'Cái', qty: 2, sets: 3, price: 1500000, supplier: 'NCC A', note: 'Đã đặt. Gấp', link: 'https://www.shop.vn/van' },
    { name: 'Kho', qty: 5, price: 100, note: 'Tồn kho' }, { name: 'Chưa giá', qty: 4, issued: 1, deliveryDate: '2027-01-05' }, { name: '=1+1', qty: 1, issued: 1, price: 10 }] });
  const { data: b } = await api('POST', '/api/requests', { header: { project: 'xuất:  THỬ/1' }, lines: [] });
  await send(a);
  const { data: gone } = await api('POST', '/api/requests', { header: { project: 'Xuất: thử/1' }, lines: [{ name: 'Đã xóa', qty: 1 }] });
  await api('DELETE', `/api/requests/${gone.id}`);
  const { data: other } = await api('POST', '/api/requests', { header: { project: 'Xuất khác' }, lines: [{ name: 'Của dự án khác', qty: 1 }] });
  const res = await projectFile('Xuất: thử/1');
  assert.match(decodeURIComponent(res.headers.get('content-disposition')), /Dữ liệu Xuất- thử-1 \d{4}-\d\d-\d\d\.xlsx/);
  const wb = await openBook(await res.arrayBuffer());
  assert.deepEqual(wb.worksheets.filter((ws) => ws.state === 'visible').map((ws) => ws.name), ['Tổng hợp', 'Thiết bị', 'Gộp theo món']);
  const row = (name, r) => {
    const ws = wb.getWorksheet(name);
    const show = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? '');
    return Object.fromEntries(ws.getRow(5).values.slice(1).map((head, i) => { const v = ws.getRow(r).getCell(i + 1).value; return [head, show(v?.hyperlink ?? (v?.formula ? v.result : v))]; }));
  };
  assert.match(wb.getWorksheet('Tổng hợp').getCell('A2').value, /2 phiếu · về 1 \/ 3 món · Tổng tiền: 9\.000\.010 đ \(1 món chưa có giá\)/);
  assert.match(wb.getWorksheet('Thiết bị').getCell('A3').value, /nội bộ/);
  const pick = (o, keys) => keys.map((k) => o[k]);
  const totals = ['Số món', 'Cần mua', 'Đã về đủ', 'Tổng tiền (đ)', 'Món chưa có giá'];
  assert.deepEqual(pick(row('Tổng hợp', 6), ['Số phiếu', 'Tên phiếu', 'Người đề xuất', 'Ngày lập', 'Ngày giao', 'Trạng thái', ...totals]), [`#${a.id}`, 'Tủ điện', 'Nhất', '2026-12-20', '2026-12-30', 'Đang mua', 4, 3, 1, 9000010, 1]);
  assert.deepEqual(pick(row('Tổng hợp', 7), ['Số phiếu', 'Trạng thái']), [`#${b.id}`, 'Đang soạn']);
  assert.deepEqual(pick(row('Tổng hợp', 8), totals), [4, 3, 1, 9000010, 1]);
  const keys = ['Tên thiết bị, hàng hóa', 'Tổng số lượng', 'Đã về', 'Trạng thái', 'Ngày giao', 'Đơn giá (đ)', 'Thành tiền (đ)', 'Nhà cung cấp', 'Link mua hàng'];
  assert.deepEqual(pick(row('Thiết bị', 6), keys), ['Van', 6, '', 'Đã đặt', '2026-12-30', 1500000, 9000000, 'NCC A', 'https://www.shop.vn/van']);
  assert.deepEqual(pick(row('Thiết bị', 7), keys), ['Kho', 5, '', 'Lấy kho', '2026-12-30', 100, '', '', '']);
  assert.deepEqual(pick(row('Thiết bị', 8), keys), ['Chưa giá', 4, 1, 'Về thiếu', '2027-01-05', '', '', '', '']);
  assert.equal(wb.getWorksheet('Thiết bị').getCell('D9').value, '=1+1');
  assert.equal(wb.getWorksheet('Thiết bị').rowCount, 9);
  for (const r of [a, b, other]) await api('DELETE', `/api/requests/${r.id}`);
});

test('tổng hợp dự án: gộp mọi phiếu theo món, tiền theo giá từng phiếu, khớp tổng của dự án', async () => {
  const name = 'Tổng hợp thử';
  const v = { name: 'Van', code: 'TH-1', brand: 'SMC', unit: 'Cái' };
  const { data: a } = await api('POST', '/api/requests', { header: { project: name, title: 'Đợt 1' }, lines: [{ ...v, qty: 2, sets: 2, price: 1000, supplier: 'A', issued: 3 }, { ...v, qty: 1, unit: 'Bộ', price: 5 }, { name: 'Dây', brand: 'Khác', qty: 5, note: 'Tồn kho', price: 99 }, { name: '', code: 'bỏ', qty: 1 }] });
  const { data: b } = await api('POST', '/api/requests', { header: { project: name }, lines: [{ ...v, code: 'th-1', brand: 'smc', qty: 0.5, price: 3000, supplier: 'B' }, { ...v, qty: 10 }, { name: 'Dây', brand: 'Khác', qty: 1, price: 20 }] });
  const list = (await api('GET', `/api/projects/requests?name=${encodeURIComponent(name)}`)).data;
  assert.deepEqual(list.map((r) => r.id), [a.id, b.id]);
  const [{ items, cost, unpriced }] = projectItems(list);
  const show = (x) => [x.name, x.unit, x.total, x.stock, x.issued, x.short, x.cost, x.prices, x.unpriced, x.suppliers, x.lines.map((l) => l.requestId)];
  assert.deepEqual(items.map(show), [
    ['Dây', '', 6, 5, 0, 1, 20, [20], 0, [], [a.id, b.id]],
    ['Van', 'Cái', 14.5, 0, 3, 11.5, 5500, [1000, 3000], 1, ['A', 'B'], [a.id, b.id, b.id]],
    ['Van', 'Bộ', 1, 0, 0, 1, 5, [5], 0, [], [a.id]],
  ]);
  const rows = (await api('GET', '/api/requests')).data.filter((r) => r.header.project === name);
  assert.deepEqual([cost, unpriced], [rows.reduce((n, r) => n + r.cost, 0), rows.reduce((n, r) => n + r.unpriced, 0)]);
  for (const by of ['brand', 'supplier']) assert.equal(projectItems(list, by).reduce((n, g) => n + g.cost, 0), cost);
  assert.deepEqual(projectItems(list, 'brand').map((g) => [g.title, g.cost]), [['Khác', 20], ['SMC', 5505]]);

  const res = await fetch(`${base}/api/projects/excel?merged&name=${encodeURIComponent(name)}`);
  assert.match(decodeURIComponent(res.headers.get('content-disposition')), /Báo cáo chi phí Tổng hợp thử/);
  const wb = await openBook(await res.arrayBuffer());
  assert.deepEqual(wb.worksheets.map((ws) => ws.name), ['Báo cáo', 'Theo món', 'Chi tiết']);
  const of = (sheet) => { const ws = wb.getWorksheet(sheet); return (at) => { const v = ws.getCell(at).value; return v?.formula ? v.result ?? 0 : v; }; };
  const [report, byItem, detail] = ['Báo cáo', 'Theo món', 'Chi tiết'].map(of);
  // Món nhiều tiền nhất đứng trên; dòng lấy kho không tính tiền; dòng chưa có giá để trống và tô vàng.
  assert.deepEqual([5, 6, 7, 8].map((r) => ['A', 'C', 'H', 'I', 'L', 'M'].map((c) => byItem(`${c}${r}`))), [[1, 'Van', 14.5, null, 1222, 5500], [2, 'Dây', 6, 5, 20, 20], [3, 'Van', 1, null, 5, 5], ['Cộng', null, null, null, null, 5525]]);
  const lines = [5, 6, 7, 8, 9, 10].map((r) => ['B', 'E', 'J', 'K', 'L', 'M', 'N', 'O', 'P'].map((c) => detail(`${c}${r}`)));
  assert.deepEqual(lines, [
    [`#${a.id}`, 'Van', 4, 3, 'Mua', 'Về thiếu', 1000, 4000, 3000], [`#${a.id}`, 'Van', 1, null, 'Mua', 'Chưa mua', 5, 5, 0], [`#${a.id}`, 'Dây', 5, null, 'Kho', 'Lấy kho', null, 0, 0],
    [`#${b.id}`, 'Van', 0.5, null, 'Mua', 'Chưa mua', 3000, 1500, 0], [`#${b.id}`, 'Van', 10, null, 'Mua', 'Chưa mua', null, 0, 0], [`#${b.id}`, 'Dây', 1, null, 'Mua', 'Chưa mua', 20, 20, 0],
  ]);
  assert.deepEqual([wb.getWorksheet('Chi tiết').getCell('N9').fill.fgColor?.argb, wb.getWorksheet('Chi tiết').getCell('N7').fill?.fgColor?.argb === 'FFFFF8DC'], ['FFFFF8DC', false]);
  // Bốn ô trên cùng: tiền hàng, đã về, chờ về, chưa đặt. Ba ô sau cộng lại bằng ô đầu.
  assert.deepEqual(['A10', 'C10', 'E10', 'G10'].map(report), [5525, 3000, 1000, 1525]);
  assert.match(report('A12'), /Còn 1 dòng chưa có giá/);
  const cells = []; wb.getWorksheet('Báo cáo').eachRow((r, n) => cells.push([n, r.getCell(1).value, r.getCell(2).value, r.getCell(5).value]));
  const at = (label) => cells.find(([, x, y]) => x === label || y === label);
  assert.equal(at('TỔNG CHI PHÍ DỰ ÁN')[3].result, 5525);
  assert.match(at('TỔNG CHI PHÍ DỰ ÁN')[3].formula, /^SUM\(E\d+:E\d+\)$/);
  for (const label of ['Tiền hàng', 'Thuế GTGT', 'Vận chuyển, bốc dỡ', 'Gia công, chế tạo ngoài', 'Nhân công, lắp đặt', 'Chi phí khác', 'Dự phòng phát sinh']) assert.ok(at(label), label);
  assert.equal(cells.filter(([, x]) => x === 'Cộng').length, 4);
  for (const [, x, , sum] of cells) if (x === 'Cộng') assert.equal(sum.result, 5525);
  assert.deepEqual((await loadFile(await (await projectFile(name)).arrayBuffer())).data.errors, [], 'trang gộp không làm hỏng việc nạp lại');
  for (const r of [a, b]) await api('DELETE', `/api/requests/${r.id}`);
});

test('nạp dự án: xuất rồi nạp lại ra đúng dữ liệu, nạp hai lần không nhân đôi, sang máy khác vẫn đủ ảnh', async () => {
  const { image } = await (await fetch(`${base}/api/images`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-image-size': '1x1' }, body: PNG })).json();
  const name = 'Nạp thử';
  const full = { name: 'Van "A" <b>', code: '1-2', emcCode: 'E1', brand: 'SMC', buyNote: 'người mua ghi', spec: 'Dòng 1\nDòng 2', unit: 'Cái', qty: 0.5, sets: 3, issued: 1, price: 1234.5, deliveryDate: '2026-12-30', actualDate: '2026-12-29', type: 'Phát sinh', reason: 'Hỏng', note: 'Đã đặt. Gấp', contract: 'HD-9', supplier: 'NCC', image, link: 'https://shop.vn/a?b=1&c=2', marked: true };
  const { data: a } = await api('POST', '/api/requests', { header: { project: name, title: 'Tủ', date: '2026-12-20', number: '007', requester: 'Nhất', position: 'KS', department: 'KT', checker: 'An', approver: 'Bình', deliveryDate: '2026-12-30', type: 'Mua theo dự án', contract: 'HD-1' }, lines: [full, { name: 'Theo phiếu', qty: 1 }, { name: '=HYPERLINK("x")', code: '0012', qty: 0 }] });
  const { data: b } = await api('POST', '/api/requests', { header: { project: name }, lines: [{ name: 'Món B', qty: 2 }] });
  await api('PUT', '/api/projects', { name, closed: true });
  // Dòng cuối chưa có số lượng nên gửi phiếu khi mới có hai dòng đầu, rồi mới thêm lại.
  const { data: two } = await api('PUT', `/api/requests/${a.id}`, { ...a, lines: a.lines.slice(0, 2) });
  await send(two);
  Object.assign(a, (await api('PUT', `/api/requests/${a.id}`, { ...a, version: two.version })).data);
  assert.equal((await api('POST', `/api/requests/${a.id}/receive`, { lines: [{ uid: a.lines[0].uid, qty: 1.25 }] })).status, 200);
  const file = await (await projectFile(name)).arrayBuffer();
  const before = content(await requestsIn(name));
  assert.equal(before[0].lines[0].receipt.qty, 1.25);
  const devices = (await api('GET', '/api/catalog')).data.length;

  const plan = (await loadFile(file)).data;
  assert.deepEqual([plan.name, plan.closed, plan.nameTaken, plan.errors, plan.missingImages, plan.requests.map((r) => [r.count, r.exists.id])], [name, true, true, [], 0, [[3, a.id], [1, b.id]]]);
  assert.equal((await loadFile(file, '?mode=add')).status, 409, 'phiếu đã có thì không thêm');
  assert.equal((await loadFile(file, `?mode=new&name=${encodeURIComponent('nạp  THỬ')}`)).status, 409, 'trùng tên');
  assert.equal((await loadFile(file, '?mode=new&name=')).status, 400);
  assert.equal((await loadFile(file, '?mode=xoa')).status, 400);
  assert.deepEqual((await loadFile(file, `?mode=new&name=${encodeURIComponent('Nạp bản hai')}`)).data, { name: 'Nạp bản hai', added: 2, skipped: 0 });
  const copy = await requestsIn('Nạp bản hai');
  assert.deepEqual(content(copy), before);
  assert.ok(copy.every((r) => r.id > b.id && ![a.uid, b.uid].includes(r.uid)), 'số mới, mã mới');
  assert.equal((await api('GET', '/api/projects')).data.find((p) => p.name === 'Nạp bản hai').closed, true);
  assert.equal((await api('GET', '/api/catalog')).data.length, devices, 'danh mục không đổi');

  // Phiếu b bị xóa: nạp lại chỉ thêm phiếu đó. Phiếu a chuyển dự án vẫn tính là đã có.
  await api('DELETE', `/api/requests/${b.id}`);
  await api('PUT', `/api/requests/${a.id}`, { ...a, header: { ...a.header, project: 'Nơi khác' } });
  assert.deepEqual((await loadFile(file)).data.requests.map((r) => r.exists?.project ?? null), ['Nơi khác', null]);
  assert.deepEqual((await loadFile(file, '?mode=add')).data, { name, added: 1, skipped: 1 });
  assert.equal((await loadFile(file, '?mode=add')).status, 409);

  // Máy khác, chưa có gì.
  const second = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-')), fetchImpl: async () => new Response('', { status: 404 }) });
  await new Promise((r) => second.listen(0, '127.0.0.1', r));
  const on = `http://127.0.0.1:${second.address().port}`;
  assert.equal((await loadFile(file, '', on)).data.nameTaken, false);
  assert.equal((await loadFile(file, `?mode=new&name=${encodeURIComponent(name)}`, on)).status, 200);
  assert.deepEqual(content(await requestsIn(name, on)), before);
  assert.deepEqual(Buffer.from(await (await fetch(`${on}/images/${image}`)).arrayBuffer()), PNG);
  assert.equal((await loadFile(file, '?mode=add', on)).status, 409);
  await new Promise((r) => second.close(r));
  for (const p of [name, 'Nạp bản hai', 'Nơi khác']) for (const r of await requestsIn(p)) await api('DELETE', `/api/requests/${r.id}`);
});

test('nạp dự án: file sửa trong Excel, chỉ rõ dòng sai và không ghi gì', async () => {
  const name = 'Nạp sửa';
  await api('POST', '/api/requests', { header: { project: name, date: '2026-12-20', deliveryDate: '2026-12-30' }, lines: [{ name: 'A', qty: 1 }, { name: 'B', qty: 1 }, { name: 'C', qty: 1 }] });
  const [r] = await requestsIn(name);
  const file = await (await projectFile(name)).arrayBuffer();
  const edit = async (fn) => { const wb = await openBook(file); const s = wb.getWorksheet('Tổng hợp'); const t = wb.getWorksheet('Thiết bị'); const at = (ws, row, head) => ws.getRow(row).getCell(ws.getRow(5).values.indexOf(head)); await fn({ s, t, at, wb }); return wb.xlsx.writeBuffer(); };
  const count = async () => (await api('GET', '/api/requests')).data.length;
  const n = await count();

  const bad = await edit(({ s, t, at }) => {
    at(t, 6, 'Số lượng 1 bộ').value = 'hai'; at(t, 6, 'Đơn giá (đ)').value = '1.500'; at(t, 6, 'Số bộ').value = 0;
    at(t, 7, 'Ngày về').value = '31/02/2027'; at(t, 7, 'Link mua hàng').value = 'javascript:alert(1)'; at(t, 7, 'Mã hàng').value = new Date('2027-01-02'); at(t, 7, 'Mã hàng').numFmt = 'dd/mm/yyyy';
    at(t, 8, 'Số phiếu').value = '#999'; at(t, 8, 'Số lượng 1 bộ').value = null;
    t.getRow(9).getCell(2).value = `#${r.id}`; at(t, 9, 'Số lượng 1 bộ').value = -1;
    s.getRow(7).values = [1, `#${r.id}`];
  });
  const { errors } = (await loadFile(bad)).data;
  const has = (...parts) => assert.ok(errors.some((e) => parts.every((p) => e.includes(p))), `${parts}: ${errors.join('\n')}`);
  has('"Thiết bị", dòng 6', 'Số lượng 1 bộ "hai"'); has('dòng 6', 'Đơn giá', '1.500'); has('dòng 6', 'Số bộ "0"');
  has('dòng 7', 'Ngày về'); has('dòng 7', 'Link mua hàng'); has('dòng 7', 'Mã hàng', 'đổi thành ngày');
  has('dòng 8', '#999'); has('dòng 8', 'thiếu số lượng'); has('dòng 9', 'thiếu tên thiết bị'); has('dòng 9', '"-1"'); has('"Tổng hợp", dòng 7', 'bị lặp');
  const refused = await loadFile(bad, `?mode=new&name=${encodeURIComponent('Nạp hỏng')}`);
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /chưa ghi gì/);
  assert.equal(await count(), n);

  // Sửa đúng: thêm phiếu, thêm món, gõ ngày dạng chữ, đặt ngày riêng cho một món.
  const good = await edit(({ s, t, at }) => {
    at(t, 6, 'Đơn giá (đ)').value = 1500; at(t, 6, 'Trạng thái').value = 'sửa chơi'; at(t, 7, 'Ngày giao').value = '5/1/2027';
    s.getRow(7).values = [2, 77, 'Phiếu thêm']; t.getRow(9).getCell(2).value = 77; at(t, 9, 'Tên thiết bị, hàng hóa').value = 'D'; at(t, 9, 'Số lượng 1 bộ').value = '4';
  });
  assert.deepEqual((await loadFile(good, '?mode=add')).data, { name, added: 1, skipped: 1 });
  assert.equal((await loadFile(good, '?mode=add')).status, 409, 'phiếu tự thêm trong Excel cũng không nhân đôi');
  assert.equal((await loadFile(good, `?mode=new&name=${encodeURIComponent('Nạp sửa 2')}`)).data.added, 2);
  const [x, y] = await requestsIn('Nạp sửa 2');
  assert.deepEqual(x.lines.map((l) => [l.name, l.price, l.deliveryDate]), [['A', 1500, ''], ['B', 0, '2027-01-05'], ['C', 0, '']]);
  assert.deepEqual([y.header.title, y.lines.map((l) => [l.name, l.qty, l.sets])], ['Phiếu thêm', [['D', 4, 1]]]);

  // Không phải file của app, bản mới hơn, thiếu cột, sai chỗ nạp.
  const form = await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer();
  assert.match((await loadFile(form)).data.error, /không phải file "Xuất dữ liệu"/);
  assert.equal((await loadFile('PKrác')).status, 400);
  assert.equal((await loadFile('a,b')).status, 400);
  assert.match((await loadFile(await edit(({ wb }) => { wb.getWorksheet('Thông tin app').getCell('B1').value = 2; }))).data.error, /mới hơn/);
  assert.match((await loadFile(await edit(({ t, at }) => { at(t, 5, 'Mã hàng').value = 'Mã'; }))).data.errors[0], /thiếu cột "Mã hàng"/);
  const wrong = await fetch(`${base}/api/import`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
  assert.equal(wrong.status, 400);
  assert.match((await wrong.json()).error, /Nạp dự án/);
  const big = Buffer.from(file);
  big.writeUInt32LE(0xfffffff0, big.readUInt32LE(big.lastIndexOf(Buffer.from('504b0506', 'hex')) + 16) + 24);
  assert.match((await loadFile(big)).data.error, /quá lớn/);
  for (const p of [name, 'Nạp sửa 2']) for (const q of await requestsIn(p)) await api('DELETE', `/api/requests/${q.id}`);
});

test('trễ hàng: chỉ tính món còn chờ, hạn riêng của món được ưu tiên', () => {
  const { dues } = requestStatus([{ name: 'A', qty: 1 }, { name: 'B', qty: 1, deliveryDate: '2027-01-30' }, { name: 'C', qty: 1, issued: 1 }, { name: 'D', qty: 1, note: 'Tồn kho' }, { name: '', qty: 1 }], { deliveryDate: '2026-12-31' });
  assert.deepEqual(dues, ['2026-12-31', '2027-01-30']);
  assert.deepEqual(['2026-12-27', '2026-12-28', '2026-12-31', '2027-01-01', '2027-02-01'].map((d) => Object.values(lateness(dues, d))), [[0, 0], [0, 1], [0, 1], [1, 0], [2, 0]]);
});

test('đơn giá: tổng tiền, không tính hàng kho, xuất kèm giá rồi đọc lại đúng, form chung không đổi', async () => {
  const lines = [{ name: 'Van', code: 'GIA-1', unit: 'Cái', qty: 2, sets: 3, price: 1500000, supplier: 'NCC A' }, { name: 'Kho', qty: 5, price: 100, note: 'Tồn kho' }, { name: 'Chưa giá', qty: 1 }];
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Giá' }, lines });
  const { cost, unpriced } = (await api('GET', '/api/requests')).data.find((x) => x.id === r.id);
  assert.deepEqual([cost, unpriced], [9000000, 1]);
  assert.deepEqual((await api('GET', '/api/history')).data.filter((x) => x.requestId === r.id && x.price).map((x) => [x.price, x.supplier])[0], [1500000, 'NCC A']);
  const read = async (query) => { const wb = new ExcelJS.Workbook(); const buffer = await (await fetch(`${base}/api/requests/${r.id}/excel${query}`)).arrayBuffer(); await wb.xlsx.load(buffer); return { ws: wb.getWorksheet('Đề nghị mua hàng'), data: (await upload(Buffer.from(buffer))).data }; };
  const plain = await read('');
  assert.equal(plain.ws.getCell('P14').value, null);
  assert.equal(JSON.stringify(plain.ws.getSheetValues()).includes('1500000'), false);
  assert.equal('price' in plain.data.map, false);
  const priced = await read('?price');
  assert.deepEqual([priced.ws.getCell('P16').value, priced.ws.getCell('Q16').value.formula, priced.ws.getCell('Q16').value.result, priced.ws.getCell('R16').value, priced.ws.getCell('Q17').value], [1500000, 'P16*F16', 9000000, 'NCC A', null]);
  assert.equal(priced.data.own, true);
  assert.deepEqual(toLines(priced.data.rows, priced.data.map).map(({ line: l }) => [l.price, l.supplier]), [[1500000, 'NCC A'], [100, ''], [0, '']]);
  assert.deepEqual(guessColumns([{ head: 'Tên hàng' }, { head: 'ĐVT' }, { head: 'Đơn giá' }, { head: 'Nhà cung cấp' }, { head: 'Hãng' }]), { name: 0, unit: 1, price: 2, supplier: 3, brand: 4 });
  const a = { code: 'A', qty: 1, sets: 1, price: 10 };
  mergeLine(a, { code: 'A', qty: 1, sets: 1, price: 20, supplier: 'B' });
  assert.deepEqual([a.price, a.supplier, a.note], [10, 'B', '1 món: đơn giá 20 đ']);
  await api('DELETE', `/api/requests/${r.id}`);
});

test('đăng nhập và duyệt: tắt thì như cũ, bật thì đúng quyền, duyệt chỉ ghi nhận', async () => {
  const app = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-dn-')), fetchImpl: async () => csvReply() });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${app.address().port}`;
  const as = (cookie = '') => async (method, url, body) => {
    const r = await fetch(at + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0], raw: r.headers.get('set-cookie') };
  };
  const guest = as();
  try {
    assert.deepEqual((await guest('GET', '/api/auth')).data, { enabled: false, user: null, canSetup: true, canStop: false });
    const { data: old } = await guest('POST', '/api/requests', { header: { project: 'P' }, lines: [{ name: 'Van', qty: 2, unit: 'Cái' }] });
    await guest('POST', `/api/requests/${old.id}/send`, { on: true, version: old.version });
    assert.equal('approval' in (await guest('GET', `/api/requests/${old.id}`)).data, false);
    assert.equal((await guest('POST', `/api/requests/${old.id}/approval`, { action: 'sent', version: 1 })).status, 409);
    assert.equal((await guest('POST', '/api/users', { username: 'x1', name: 'X', password: '12345678', roles: ['admin'] })).status, 409);
    assert.equal((await guest('POST', '/api/auth/setup', { username: 'sep', name: 'Sếp', password: 'ngan' })).status, 400);

    const setup = await guest('POST', '/api/auth/setup', { username: 'Sep', name: 'Sếp', password: 'mat-khau-1' });
    assert.deepEqual([setup.status, setup.data.user.username, setup.data.user.roles], [200, 'sep', ['request', 'buy', 'stock', 'approve', 'admin']]);
    assert.match(setup.raw, /HttpOnly; SameSite=Strict/);
    assert.equal((await guest('POST', '/api/auth/setup', { username: 'ke2', name: 'Kẻ', password: 'mat-khau-2' })).status, 409);
    for (const url of ['/api/requests', '/api/catalog', '/api/backups', `/api/requests/${old.id}/excel`, '/images/seed-con-lan_564x220.png']) assert.equal((await guest('GET', url)).status, 401, url);
    assert.equal((await fetch(`${at}/app.js`)).status, 200);

    const boss = as(setup.cookie);
    for (const [username, roles] of [['kysu', ['request']], ['muahang', ['buy']], ['duyet', ['approve']], ['thukho', ['stock']]]) assert.equal((await boss('POST', '/api/users', { username, name: `Người ${username}`, password: 'mat-khau-9', roles })).status, 200);
    assert.equal((await boss('POST', '/api/users', { username: 'KYSU', name: 'A', password: 'mat-khau-9', roles: ['buy'] })).status, 409);
    assert.equal((await boss('POST', '/api/users', { username: 'a b', name: 'A', password: 'mat-khau-9', roles: ['buy'] })).status, 400);
    assert.equal((await boss('POST', '/api/users', { username: 'ab', name: 'A', password: 'mat-khau-9', roles: ['vua'] })).status, 400);
    assert.equal(JSON.stringify((await boss('GET', '/api/users')).data).includes('hash'), false);
    const login = async (username, password = 'mat-khau-9') => as((await guest('POST', '/api/auth/login', { username, password })).cookie);
    const [engineer, buyer, approver, keeper] = [await login('kysu'), await login('MuaHang'), await login('duyet'), await login('thukho')];
    const list = [{ requestId: old.id, index: 0, name: 'Van', code: '', spec: '' }];
    const allowed = {
      kysu: [engineer, { edit: 200, order: 403, admin: 403, approve: 403, receive: 200 }], muahang: [buyer, { edit: 200, order: 200, admin: 403, approve: 403, receive: 403 }],
      // Thủ kho tạo được dự án, không sửa gì ở phiếu.
      thukho: [keeper, { project: 200, edit: 403, order: 403, admin: 403, approve: 403, receive: 403 }],
      duyet: [approver, { edit: 403, order: 403, admin: 403, approve: 200, receive: 403 }], sep: [boss, { edit: 200, order: 200, admin: 200, approve: 200, receive: 200 }],
    };
    for (const [who, [call, want]] of Object.entries(allowed)) {
      const version = async () => (await call('GET', `/api/requests/${old.id}`)).data.version;
      assert.equal((await call('POST', '/api/projects', { name: `Dự án của ${who}` })).status, want.project ?? want.edit, who);
      assert.equal((await call('POST', '/api/to-buy/order', { on: true, lines: list })).status, want.order, who);
      assert.equal((await call('POST', '/api/to-buy/arrive', { lines: [] })).status, want.order === 200 ? 400 : 403, `${who} ghi hàng về`);
      assert.equal((await call('POST', '/api/to-buy/note', { lines: [] })).status, want.order === 200 ? 400 : 403, `${who} ghi chú khi mua`);
      assert.equal((await call('POST', `/api/requests/${old.id}/send`, { on: true, version: await version() })).status, want.edit, `${who} gửi mua`);
      const { data: seen } = await call('GET', `/api/requests/${old.id}`);
      const took = await call('POST', `/api/requests/${old.id}/receive`, { lines: [{ uid: seen.lines[0].uid, qty: 1 }] });
      assert.equal(took.status, want.receive, `${who} nhận hàng`);
      if (took.status === 200) assert.ok(took.data[seen.lines[0].uid].by, 'có tên người nhận');
      assert.equal((await call('POST', '/api/orders', { lines: [] })).status, want.order === 200 ? 400 : 403, `${who} tạo đơn`);
      assert.equal((await call('GET', '/api/orders')).status, who === 'thukho' ? 403 : 200, `${who} xem đơn hàng`);
      assert.equal((await call('PUT', '/api/departments/dien', { hidden: false })).status, want.admin, `${who} sửa bộ phận`);
      assert.equal((await call('GET', '/api/users')).status, want.admin, who);
      assert.equal((await call('GET', '/api/backups')).status, want.admin, who);
      assert.equal((await call('PUT', '/api/ai', { key: 'khoa-thu-nghiem' })).status, want.admin, who);
      assert.equal((await call('POST', `/api/requests/${old.id}/approval`, { action: 'approved', version: await version() })).status, want.approve, who);
      assert.equal((await call('POST', `/api/requests/${old.id}/approval`, { action: 'sent', version: await version() })).status, want.edit, who);
    }

    const state = async () => (await engineer('GET', '/api/requests')).data.find((r) => r.id === old.id).approval;
    const read = async () => (await engineer('GET', `/api/requests/${old.id}`)).data;
    assert.equal((await approver('POST', `/api/requests/${old.id}/approval`, { action: 'approved', version: 1 })).status, 409);
    assert.equal((await approver('POST', `/api/requests/${old.id}/approval`, { action: 'returned', version: (await read()).version })).status, 400);
    await approver('POST', `/api/requests/${old.id}/approval`, { action: 'approved', version: (await read()).version });
    assert.deepEqual([(await state()).state, (await state()).by], ['approved', 'Người duyet']);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await (await fetch(`${at}/api/requests/${old.id}/excel`, { headers: { cookie: setup.cookie } })).arrayBuffer());
    assert.equal(wb.getWorksheet('Đề nghị mua hàng').getCell('L23').value, 'Người duyet');
    // Người mua ghi giá, "Đã đặt", "Về" thì vẫn là đã duyệt; đổi số lượng thì không còn.
    let r = await read();
    r = (await buyer('PUT', `/api/requests/${old.id}`, { ...r, lines: r.lines.map((l) => ({ ...l, note: 'Đã đặt', issued: 1, price: 5000 })) })).data;
    assert.equal(r.approval.state, 'approved');
    await engineer('POST', `/api/requests/${old.id}/receive`, { lines: [{ uid: r.lines[0].uid, qty: 2 }] });
    assert.equal((await read()).approval.state, 'approved', 'ghi nhận hàng không làm phiếu thành đã sửa');
    assert.equal((await engineer('PUT', '/api/projects/name', { name: r.header.project, newName: `${r.header.project} mới` })).status, 200);
    r = await read();
    assert.deepEqual([r.header.project.endsWith(' mới'), r.approval.state], [true, 'approved'], 'đổi tên dự án không làm phiếu thành đã sửa');
    r = (await engineer('PUT', `/api/requests/${old.id}`, { ...r, lines: r.lines.map((l) => ({ ...l, qty: 9 })) })).data;
    assert.equal(r.approval.state, 'changed');
    assert.equal((await buyer('GET', '/api/to-buy')).data.find((l) => l.requestId === old.id).approval.state, 'changed');
    assert.equal((await engineer('GET', `/api/requests/${old.id}/approval`)).data[0].action, 'approved');

    const users = (await boss('GET', '/api/users')).data;
    const idOf = (username) => users.find((u) => u.username === username).id;
    assert.equal((await boss('PUT', `/api/users/${idOf('sep')}`, { active: false })).status, 409);
    assert.equal((await boss('PUT', `/api/users/${idOf('sep')}`, { roles: ['buy'] })).status, 409);
    await boss('PUT', `/api/users/${idOf('kysu')}`, { active: false });
    assert.equal((await engineer('GET', '/api/requests')).status, 401);
    assert.equal((await guest('POST', '/api/auth/login', { username: 'kysu', password: 'mat-khau-9' })).status, 401);
    assert.equal((await buyer('PUT', '/api/auth/password', { old: 'sai-mat-khau', password: 'mat-khau-moi' })).status, 400);
    const changed = await buyer('PUT', '/api/auth/password', { old: 'mat-khau-9', password: 'mat-khau-moi' });
    assert.equal((await buyer('GET', '/api/requests')).status, 401);
    assert.equal((await as(changed.cookie)('GET', '/api/requests')).status, 200);
    await as(changed.cookie)('POST', '/api/auth/logout', {});
    assert.equal((await as(changed.cookie)('GET', '/api/requests')).status, 401);
    const tries = await Promise.all(Array.from({ length: 12 }, () => guest('POST', '/api/auth/login', { username: 'duyet', password: 'sai-mat-khau' })));
    assert.ok(tries.some((t) => t.status === 429));
    assert.equal((await guest('POST', '/api/auth/login', { username: 'duyet', password: 'mat-khau-9' })).status, 429);
  } finally { app.closeAllConnections(); app.close(); }
});

test('chat AI: nhớ các lượt trước, chỉ kèm danh sách mới nhất, câu hỏi thường không xóa danh sách', async () => {
  await api('PUT', '/api/ai', { key: 'khoa-thu-nghiem' });
  let input;
  const answers = (answer) => { reply = (url, init) => { input = JSON.parse(init.body).input; return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }] }); }; };
  const chat = (messages) => api('POST', '/api/ai/chat', { messages });
  try {
    answers({ reply: 'Đã thêm 2 van.', items: [{ id: 0, name: 'Van', brand: 'SMC', code: 'SY-3120', spec: '', unit: 'cái', qty: 2, why: '' }], ask: [] });
    const talk = [{ role: 'user', text: 'cần van SMC sy-3120' }, { role: 'ai', text: 'Đây.', items: [{ name: 'Danh sách rất cũ', qty: 1 }] }, { role: 'user', text: 'đổi' }, { role: 'ai', text: 'Đã đổi.', items: [{ name: 'Van', code: 'SY-3120', qty: 1 }] }, { role: 'user', text: 'tăng van lên 2' }];
    const { data } = await chat(talk);
    // Mã nêu ở lượt đầu vẫn được giữ ở lượt sau.
    assert.deepEqual([data.reply, data.items.map((x) => [x.name, x.brand, x.code, x.qty])], ['Đã thêm 2 van.', [['Van', 'SMC', 'SY-3120', 2]]]);
    assert.match(input, /NGƯỜI DÙNG: cần van SMC sy-3120[^]*TRỢ LÝ: Đã đổi\.\nDANH SÁCH HIỆN TẠI: \[.*SY-3120.*\][^]*NGƯỜI DÙNG: tăng van lên 2$/);
    assert.equal(input.includes('Danh sách rất cũ'), false);
    answers({ reply: 'Tôi không thấy tồn kho.', items: [], ask: [] });
    assert.deepEqual((({ log, ...x }) => x)((await chat([{ role: 'user', text: 'kho còn không' }])).data), { reply: 'Tôi không thấy tồn kho.', items: [], ask: [], plan: [], read: [] });
    answers({ reply: '', items: [], ask: [] });
    assert.equal((await chat([{ role: 'user', text: 'a' }])).status, 502);
    answers({ reply: 'ok', items: [], ask: [] });
    await chat([...Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'ai' : 'user', text: `lượt ${i}.` })), { role: 'user', text: 'cuối' }]);
    assert.equal(input.includes('lượt 11.'), true);
    assert.equal(input.includes('lượt 10.'), false);
    for (const bad of [undefined, [], [{ role: 'user', text: ' ' }], [{ role: 'user', text: 'a' }, { role: 'ai', text: 'b' }], [{ role: 'system', text: 'a' }], [{ role: 'user', text: 'x'.repeat(6001) }], [null]]) assert.equal((await chat(bad)).status, 400);
  } finally { reply = csvReply; }
});

test('món mới trong seed/additions.json: máy đang dùng nhận đúng một lần, không trùng, xóa rồi không thêm lại', () => {
  const seedDir = path.join(import.meta.dirname, '..', 'seed');
  const dir = mkdtempSync(path.join(tmpdir(), 'dnmh-mon-moi-'));
  let store = openStore({ dataDir: dir, seedDir });
  const reopen = () => { store.close(); store = openStore({ dataDir: dir, seedDir }); };
  const cable = () => store.catalog().filter((d) => d.variants.some((v) => v.code === 'Y1082'));
  const others = () => JSON.stringify(store.catalog().filter((d) => !d.variants.some((v) => v.code === 'Y1082')));
  // Giả làm máy cài từ bản trước: chưa có món này, chưa từng nghe tới danh sách món mới.
  const asOld = () => { for (const d of cable()) store.deleteDevice(d.id); store.setMeta('additions', '[]'); };

  const [d] = cable();
  assert.equal(cable().length, 1);
  assert.deepEqual([d.name, d.category, d.unit, d.variants[0].brand], ['Cáp USB 2.0 sang RS422/RS485', 'Dây & cáp', '', 'Unitek']);
  assert.match(d.variants[0].link, /^https:\/\/phongvu\.vn\/.*y1082--s1701817$/);
  assert.equal(store.pendingImages().some((x) => x.id === d.variants[0].id), true);

  asOld();
  const before = others();
  reopen();
  assert.equal(cable().length, 1);
  assert.equal(others(), before);
  reopen();
  assert.equal(cable().length, 1);

  store.deleteDevice(cable()[0].id);
  reopen();
  assert.equal(cable().length, 0);

  // Người dùng đã tự thêm, kể cả viết mã khác kiểu hay để hãng khác: giữ nguyên món của họ và app vẫn mở được.
  for (const mine of [{ brand: '', code: 'y-1082', spec: 'của tôi' }, { brand: 'Hãng khác', code: 'Y1082', spec: '' }]) {
    asOld();
    const saved = store.saveDevice(null, { name: 'Cáp tôi tự thêm', variants: [mine] });
    reopen();
    const same = store.catalog().filter((x) => x.variants.some((v) => v.code.replace('-', '').toUpperCase() === 'Y1082'));
    assert.deepEqual(same.map((x) => [x.id, x.name, x.variants[0].brand, x.variants[0].spec]), [[saved.id, 'Cáp tôi tự thêm', mine.brand, mine.spec]]);
    store.deleteDevice(saved.id);
  }
  store.close();
});

test('tên phiếu: đổi được, phiếu cũ không có tên vẫn dùng, không hiện trên form Excel, không làm phiếu thành "đã sửa"', async () => {
  const { data: r } = await api('POST', '/api/requests', { header: { project: 'Tên phiếu', number: 'S-1' }, lines: [{ name: 'Van', qty: 1 }] });
  assert.equal(r.header.title, '');
  const named = (await api('PUT', `/api/requests/${r.id}`, { ...r, header: { ...r.header, title: '  Tủ điện chính ' } })).data;
  assert.deepEqual([named.id, named.header.title, named.header.number, named.header.project], [r.id, 'Tủ điện chính', 'S-1', 'Tên phiếu']);
  assert.equal((await api('GET', '/api/requests')).data.find((x) => x.id === r.id).header.title, 'Tủ điện chính');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await (await fetch(`${base}/api/requests/${r.id}/excel`)).arrayBuffer());
  assert.equal(JSON.stringify(wb.worksheets.filter((ws) => ws.state === 'visible').map((ws) => ws.getSheetValues())).includes('Tủ điện chính'), false);
  assert.equal((await api('PUT', '/api/projects', { name: 'Tên phiếu', newName: 'Tên phiếu 2' })).status, 200);
  assert.equal((await api('GET', `/api/requests/${r.id}`)).data.header.title, 'Tủ điện chính');
  await api('DELETE', `/api/requests/${r.id}`);
  assert.equal((await api('GET', '/api/trash')).data.find((x) => x.id === r.id).title, 'Tủ điện chính');

  // Phiếu lưu từ bản trước, trong nội dung chưa có ô tên.
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-ten-phieu-'));
  const seedDir = path.join(import.meta.dirname, '..', 'seed');
  let store = openStore({ dataDir, seedDir });
  const made = store.createRequest({ header: { project: 'Cũ' }, lines: [{ name: 'A', qty: 1 }] });
  store.close();
  const db = new DatabaseSync(path.join(dataDir, 'app.db'));
  db.exec("UPDATE requests SET body=json_remove(body, '$.header.title')");
  db.close();
  store = openStore({ dataDir, seedDir });
  const old = store.getRequest(made.id);
  assert.equal(old.header.title, undefined);
  assert.equal(store.listRequests()[0].header.project, 'Cũ');
  store.approval.add(old, { action: 'approved', version: 1 }, { id: 1, name: 'Sếp' });
  const after = store.updateRequest(made.id, { ...old, header: { ...old.header, title: 'Mới đặt' } });
  assert.deepEqual([after.header.title, store.approval.of(after).state], ['Mới đặt', 'approved']);
  store.close();
});

test('cài đặt của máy: biến môi trường, rồi cau-hinh.txt, rồi dòng cũ trong start.bat', () => {
  assert.deepEqual(parseConfig('\uFEFF# PORT=1\r\n BACKUP_DIR = "D:\\new\\Sao luu" \r\nPORT=\r\nLA=1\r\nHOST=0.0.0.0'), { BACKUP_DIR: 'D:\\new\\Sao luu', HOST: '0.0.0.0' });
  assert.equal(backupInBat('rem set "BACKUP_DIR=D:\\Cu"\r\n'), '');
  assert.equal(backupInBat('@echo off\r\nset "BACKUP_DIR=E:\\Sao luu"\r\nnode'), 'E:\\Sao luu');
  const root = mkdtempSync(path.join(tmpdir(), 'dnmh-'));
  const env = { DATA_DIR: root, PORT: '4000' };
  writeFileSync(path.join(root, 'start.bat'), 'set BACKUP_DIR=E:\\Cu\r\n');
  assert.equal(applyConfig(root, env), root);
  assert.equal(env.BACKUP_DIR, 'E:\\Cu');
  delete env.BACKUP_DIR;
  writeFileSync(path.join(root, 'cau-hinh.txt'), 'BACKUP_DIR=D:\\Moi\r\nPORT=5000\r\n');
  applyConfig(root, env);
  assert.deepEqual([env.BACKUP_DIR, env.PORT], ['D:\\Moi', '4000']);
});

test('nhật ký chạy ẩn không vượt quá giới hạn', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'dnmh-')), 'app.log');
  const target = {};
  logToFile(file, { max: 1000, target });
  for (let i = 0; i < 100; i += 1) target.error('Lỗi', new Error(`số ${i}`).message, 'x'.repeat(50));
  assert.ok(statSync(file).size < 1200 && statSync(`${file}.cu`).size < 1200);
  assert.match(readFileSync(file, 'utf8'), /số 99/);
});

test('file .bat đúng dạng Windows, không có chữ có dấu', () => {
  for (const name of ['start.bat', 'mo-app.bat', 'go-app.bat']) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text), name);
    assert.equal(text.replaceAll('\r\n', '').includes('\n'), false, name);
  }
});

test('tắt app: chỉ trên máy chạy app, khi bật đăng nhập thì chỉ quản trị', async () => {
  let stopped = 0;
  const app = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-')), onStop: () => { stopped += 1; } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = async (url, body) => { const r = await fetch(at + url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] }; };
  try {
    assert.equal((await call('/api/auth')).data.canStop, true);
    assert.equal((await call('/api/stop', {})).status, 200);
    assert.equal((await fetch(`${at}/api/stop`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://la.example' }, body: '{}' })).status, 403, 'trang web khác không tắt được');
    const boss = (await call('/api/auth/setup', { username: 'sep', name: 'Sếp', password: 'mat-khau-1' })).cookie;
    assert.equal((await call('/api/stop', {})).status, 401);
    assert.deepEqual((await call('/api/app')).data, { app: 'app-de-nghi-mua-hang' });
    cookie = boss;
    await call('/api/users', { username: 'mua', name: 'Mua', password: 'mat-khau-2', roles: ['buy', 'request'] });
    cookie = '';
    cookie = (await call('/api/auth/login', { username: 'mua', password: 'mat-khau-2' })).cookie;
    assert.deepEqual([(await call('/api/auth')).data.canStop, (await call('/api/stop', {})).status], [false, 403]);
    cookie = boss;
    assert.equal((await call('/api/stop', {})).status, 200);
    assert.equal(stopped, 2);
  } finally { app.closeAllConnections(); app.close(); }
  assert.equal((await api('GET', '/api/auth')).data.canStop, false, 'mở kiểu khác thì không có nút tắt');
});

test('mở app chạy ẩn: mở, mở lại không chạy bản thứ hai, tắt, cổng bị chiếm thì báo', { skip: process.platform === 'win32' && 'mở trình duyệt thật' }, async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-'));
  const port = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => r(p)); }); });
  const run = () => new Promise((r) => {
    let out = '';
    const p = spawn(process.execPath, ['launch.js', 'hien'], { cwd: path.dirname(import.meta.dirname), env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), KHONG_MO_TRANG: '1', AUTO_UPDATE: '0', LINK_CHUNG: '0' } });
    for (const s of [p.stdout, p.stderr]) s.on('data', (x) => { out += x; });
    p.on('close', (code) => r([code, out]));
  });
  const at = `http://127.0.0.1:${port}`;
  const alive = () => fetch(`${at}/api/app`).then(() => true, () => false);
  assert.equal((await run())[0], 0);
  assert.equal((await run())[0], 0, 'đang chạy thì chỉ mở trang');
  assert.equal(readFileSync(path.join(dataDir, 'app.log'), 'utf8').match(/App đang chạy/g).length, 1);
  assert.ok(existsSync(path.join(dataDir, 'cau-hinh.txt')));
  await fetch(`${at}/api/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  for (let i = 0; i < 50 && await alive(); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(await alive(), false);
  const other = http.createServer((q, r) => r.end('khác')).listen(port, '127.0.0.1');
  const [code, out] = await run();
  other.closeAllConnections();
  other.close();
  assert.deepEqual([code, /đang được phần mềm khác dùng/.test(out)], [1, true]);
});
