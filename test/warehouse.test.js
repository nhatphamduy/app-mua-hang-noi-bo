// Kho: nhập hàng về, yêu cầu xuất, hàng còn, phiếu xuất theo mẫu, tồn đầu, sao lưu, và giá không tới tay thủ kho.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../server.js';
import { ISSUE_ROWS, issueRows } from '../public/issue-rows.js';
import { linkedLines, planHands, samePaper, waitingThings } from '../public/receive-plan.js';

const CSV = ['TÊN SẢN PHẨM,MÃ SẢN PHẨM,HÃNG,ĐƠN VỊ,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT,NOTE,THÙNG SỐ', 'Rơ le kho,TD-1,Omron,Cái,9,7,,A1', 'Dây kho,TD-2,Lapp,Mét,50,,Xuất 5 cho anh Ba,', 'Hết rồi,TD-3,Omron,Cái,4,0,,'].join('\n');
const fetchImpl = async (url) => (String(url).includes('docs.google.com') ? new Response(CSV, { headers: { 'content-type': 'text/csv' } }) : new Response('', { status: 404 }));
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const TODAY = localDay();
const servers = [];
async function open() {
  const server = createApp({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-kho-')), fetchImpl });
  servers.push(server);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (headers = {}) => async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  const excel = async (url, headers = {}) => {
    const r = await fetch(base + url, { headers });
    assert.equal(r.status, 200, url);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await r.arrayBuffer());
    return wb;
  };
  return { server, base, call, api: call(), excel };
}
let app;
let api;
before(async () => { app = await open(); api = app.api; });
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });

const line = (name, code, qty, more = {}) => ({ name, code, brand: 'H', spec: '', unit: 'Cái', qty, sets: 1, issued: 0, note: '', ...more });
async function sent(call, project, lines) {
  const { data: r } = await call('POST', '/api/requests', { header: { project, requester: 'An' }, lines });
  return (await call('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version })).data;
}
const request = async (id) => (await api('GET', `/api/requests/${id}`)).data;
const coming = async (r) => (await api('GET', '/api/kho/coming')).data.filter((x) => x.requestId === r.id);
const rows = async (code) => (await api('GET', '/api/kho')).data.rows.filter((r) => r.code === code);
const left = async (code) => (await rows(code)).map((r) => [r.project, r.left, r.waiting]);
/** Nhập món của phiếu mua đúng như màn hình đang thấy. */
const take = async (r, i, qty, day = TODAY) => { const x = (await coming(r)).find((c) => c.uid === r.lines[i].uid); return api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC Mẫu', day, lines: [{ requestId: r.id, uid: x.uid, from: x.issued, stocked: x.stocked, qty }] }); };
const hand = async (project, code, qty, day = TODAY, more = {}) => { const r = await api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC Mẫu', day, lines: [{ project, name: `Món ${code}`, code, unit: 'Cái', qty, ...more }] }); assert.equal(r.status, 200, r.data.error); return r.data.id; };
const ASK = { by: 'Bình', role: 'request', taker: 'Tổ điện', needAt: `${TODAY}T14:30`, note: 'Giao trước 15 giờ' };
const issue = async (code, qty, more = {}) => { const [r] = await rows(code); return api('POST', '/api/kho/out', { ...ASK, project: r?.project ?? '', lines: [{ id: r?.id ?? 'x', qty }], ...more }); };
const done = (id) => api('POST', `/api/kho/out/${id}/done`, { by: 'Kho' });

test('nhập hàng của phiếu mua: phiếu tự ghi "Về", nhập thiếu thì phần còn lại vẫn chờ, hủy phiếu nhập thì trả lại như cũ', async () => {
  const r = await sent(api, 'Máy A', [line('Rơ le', 'NK-1', 10)]);
  assert.deepEqual((await coming(r)).map((x) => [x.left, x.ready]), [[10, 0]]);
  assert.equal((await take(r, 0, 4)).status, 200);
  let l = (await request(r.id)).lines[0];
  assert.deepEqual([l.issued, l.actualDate], [4, TODAY]);
  assert.deepEqual(await left('NK-1'), [['Máy A', 4, 0]]);
  const second = await take(r, 0, 6);
  assert.deepEqual(await coming(r), []);
  assert.equal((await request(r.id)).lines[0].issued, 10);
  assert.equal((await api('POST', `/api/kho/in/${second.data.id}/cancel`, { by: 'Kho' })).status, 200);
  l = (await request(r.id)).lines[0];
  assert.equal(l.issued, 4);
  assert.deepEqual(await left('NK-1'), [['Máy A', 4, 0]]);
  assert.equal((await api('POST', `/api/kho/in/${second.data.id}/cancel`, { by: 'Kho' })).status, 409, 'hủy hai lần');
});

test('người mua đã ghi "Về" rồi mới nhập kho thì phiếu không bị cộng hai lần; hai người cùng nhập một lần hàng về thì người sau bị dừng', async () => {
  const r = await sent(api, 'Máy A', [line('Van', 'NK-2', 5)]);
  await api('POST', '/api/to-buy/arrive', { lines: [{ requestId: r.id, uid: r.lines[0].uid, from: 0, add: 3, day: TODAY }] });
  const [seen] = await coming(r);
  assert.deepEqual([seen.left, seen.ready, seen.issued], [2, 3, 3]);
  const body = { by: 'Kho', supplier: 'NCC', day: TODAY, lines: [{ requestId: r.id, uid: seen.uid, from: seen.issued, stocked: seen.stocked, qty: 4 }] };
  const both = await Promise.all([api('POST', '/api/kho/in', body), api('POST', '/api/kho/in', body)]);
  assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await request(r.id)).lines[0].issued, 4, 'chỉ phần vượt số đã ghi về mới cộng thêm');
  const { id } = both.find((x) => x.status === 200).data;
  await api('POST', `/api/kho/in/${id}/cancel`, { by: 'Kho' });
  assert.equal((await request(r.id)).lines[0].issued, 3, 'hủy phiếu nhập giữ phần người mua tự ghi');
});

test('ghi tay món mà phiếu cùng dự án đang chờ: gắn vào phiếu để phiếu ghi "Về", phần dư vẫn vào kho', async () => {
  const r = await sent(api, 'Máy Gắn', [line('Nút ấn', 'GT-1', 6)]);
  const hands = [{ item: { name: 'Nút ấn đỏ', code: 'gt-1', unit: 'pcs' }, project: 'máy gắn', qty: 7 }];
  const plans = planHands(hands, (await api('GET', '/api/kho/coming')).data);
  assert.deepEqual(plans.map((p) => [p.offers.map((o) => [o.x.requestId, o.on, o.qty]), p.rest]), [[[[r.id, true, 6]], 1]]);
  const lines = [...linkedLines(plans), { project: 'Máy Gắn', name: 'Nút ấn', code: 'GT-1', unit: 'Cái', qty: plans[0].rest }];
  assert.equal((await api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC Mẫu', day: TODAY, lines })).status, 200);
  assert.equal((await request(r.id)).lines[0].issued, 6, 'phiếu không còn báo thiếu');
  assert.deepEqual(await coming(r), []);
  assert.equal((await rows('GT-1')).reduce((n, x) => n + x.left, 0), 7);
});

test('chia số món ghi tay cho các phiếu đang chờ, chỗ nào phải đoán thì để người dùng chọn', () => {
  const wait = (requestId, left, more = {}) => ({ requestId, uid: 'u', name: 'Nút', code: 'N-1', spec: '', unit: 'Cái', sid: '', project: 'Máy A', issued: 0, stocked: 0, ready: 0, left, ...more });
  const item = { name: 'Nút', code: 'N-1', unit: 'Cái', sid: '' };
  const see = (hands, list) => planHands(hands, list).map((p) => [p.offers.map((o) => [o.x.requestId, o.on, o.qty]), p.rest]);
  assert.deepEqual(see([{ item, project: 'Máy A', qty: 9 }], [wait(2, 5), wait(1, 3)]), [[[[1, true, 3], [2, true, 5]], 1]], 'phiếu lập trước nhận trước');
  assert.deepEqual(see([{ item, project: 'Máy A', qty: 9, picks: new Map([['1|u', false]]) }], [wait(1, 3), wait(2, 5)]), [[[[1, false, 0], [2, true, 5]], 4]], 'bỏ dấu thì không gắn');
  assert.deepEqual(see([{ item, project: null, qty: 2 }], [wait(1, 3)]), [[[[1, false, 0]], 2]], 'dò mọi dự án thì chỉ để nhắc');
  assert.deepEqual(see([{ item, project: '', qty: 2 }], [wait(1, 3), wait(2, 1, { project: '' })]), [[[[2, true, 1]], 1]], 'Kho chung chỉ khớp với phiếu không ghi dự án');
  assert.deepEqual(see([{ item, project: 'Máy B', qty: 2 }], [wait(1, 3)]), [[[], 2]], 'dự án khác');
  assert.deepEqual(see([{ item, project: 'Máy A', qty: 2 }], [wait(1, 3, { unit: 'Hộp' })]), [[[[1, false, 0]], 2]], 'khác đơn vị thì không cộng');
  assert.deepEqual(see([{ item, project: 'Máy A', qty: 2 }], [wait(1, 3, { sid: 'do' }), wait(2, 3, { sid: 'vang' })]), [[[[1, false, 0], [2, false, 0]], 2]], 'một mã, hai món khác nhau');
  assert.deepEqual(see([{ item: { ...item, sid: 'do' }, project: 'Máy A', qty: 2 }], [wait(1, 3, { sid: 'do' }), wait(2, 3, { sid: 'vang' })]), [[[[1, true, 2]], 0]]);
  assert.deepEqual(see([{ item, project: 'Máy A', qty: 4 }], [wait(1, 0, { issued: 4, ready: 4 })]), [[[[1, true, 4]], 0]], 'người mua đã ghi "Về", chưa nhập kho');
  const twice = planHands([{ item, project: 'Máy A', qty: 2 }, { item, project: 'Máy A', qty: 2 }], [wait(1, 3)]);
  assert.deepEqual([linkedLines(twice).map((l) => l.qty), twice.map((p) => p.rest)], [[3], [0, 1]], 'hai dòng cùng món gộp thành một lần ghi vào phiếu');
  assert.deepEqual(planHands([{ item: { name: 'Nút', code: '', unit: 'Cái' }, project: 'Máy A', qty: 1 }], [wait(1, 3)])[0].offers, [], 'không có mã thì không khớp với món có mã');
  // Thủ kho thấy món và số lượng, không thấy món đó nằm ở mấy phiếu.
  const things = (list, more) => waitingThings(planHands([{ item, project: 'Máy A', qty: 0 }], list)[0].offers, more).map((t) => [t.room, t.list.length]);
  assert.deepEqual(things([wait(1, 3), wait(2, 5)]), [[8, 2]], 'hai phiếu cùng chờ một món là một dòng');
  assert.deepEqual(things([wait(1, 3, { sid: 'do' }), wait(2, 5, { sid: 'vang' }), wait(3, 1, { sid: 'do' })]), [[4, 2], [5, 1]], 'một mã, hai món khác nhau thì để chọn');
  assert.deepEqual(things([wait(1, 3), wait(2, 5, { unit: 'Hộp' })]), [[3, 1], [5, 1]], 'khác đơn vị thì không cộng');
});

test('phiếu giao hàng: mỗi lần nhập ghi nhà cung cấp, số phiếu, ảnh; một dự án nhận từ nhiều nơi; nhập trùng phiếu thì bị dừng', async () => {
  const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from('ảnh phiếu')]);
  const photo = await (await fetch(`${app.base}/api/kho/photo`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Image-Size': '20x10' }, body: jpg })).json();
  const put = (supplier, slip, more = {}) => api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', day: TODAY, supplier, slip, lines: [{ project: 'Máy Phiếu', name: 'Dây', code: 'PG-1', unit: 'Mét', qty: 5 }], ...more });
  const first = await put('Công ty TNHH Minh Phát', 'PG 0012', { photos: [photo.image, photo.image] });
  assert.equal(first.status, 200);
  assert.equal((await put('Điện An', 'PG 0012')).status, 200, 'trùng số nhưng của nhà cung cấp khác');
  const dup = await put('minh phat', 'pg-0012');
  assert.equal(dup.status, 409);
  assert.match(dup.data.error, new RegExp(`đã nhập ngày .*phiếu nhập #${first.data.id}\\)`));
  assert.deepEqual((await left('PG-1')), [['Máy Phiếu', 10, 0]], 'lần bị dừng không ghi gì');
  assert.equal((await put('minh phat', 'pg0012', { again: true })).status, 200, 'đã được nhắc mà vẫn nhập');
  assert.equal((await put('Minh Phát', '')).status, 200, 'phiếu không có số thì không so được');
  assert.equal((await put('Minh Phát', '')).status, 200);
  const docs = (await api('GET', `/api/kho/in?project=${encodeURIComponent('máy phiếu')}`)).data;
  assert.deepEqual([docs.length, docs.at(-1).supplier, docs.at(-1).slip, docs.at(-1).photos], [5, 'Công ty TNHH Minh Phát', 'PG 0012', [photo.image]]);
  assert.equal((await fetch(`${app.base}/images/${photo.image}`)).status, 200);
  assert.deepEqual((await api('GET', '/api/kho/in?project=khong-co')).data, []);
  for (const d of docs) await api('POST', `/api/kho/in/${d.id}/cancel`, { by: 'Kho' });
  assert.equal((await put('Minh Phát', 'PG0012')).status, 200, 'phiếu đã hủy thì nhập lại được');
});

test('nhận ra cùng nhà cung cấp dù viết khác nhau', () => {
  const docs = [{ id: 1, supplier: 'Cty CP Thiết bị điện Sao Mai', slip: '55', cancelledAt: '' }];
  const see = (supplier, slip) => { const x = samePaper(docs, { supplier, slip }); return [x.same.length, x.other.length]; };
  assert.deepEqual([see('Công ty cổ phần thiết bị điện SAO MAI', '55'), see('Sao Việt', '55'), see('Sao Việt', ''), see('Thiết bị điện Sao Mai', '56')], [[1, 0], [0, 1], [0, 0], [0, 0]]);
});

test('đọc file phiếu giao Excel, CSV: chỉ lấy tên, mã, đơn vị, số lượng; bỏ giá và dòng tổng', async () => {
  const read = async (body) => { const r = await fetch(`${app.base}/api/kho/read`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body }); return { status: r.status, data: await r.json() }; };
  const csv = await read('STT,Tên hàng,Mã hàng,ĐVT,Số lượng,Đơn giá,Thành tiền\n1,Công tắc hành trình,CT-1,Chiếc,"4",7654321,30617284\n2,Dây điện,,Mét,"12,5",100,1250\n,Tổng cộng:,,,"16,5",,30618534');
  assert.deepEqual(csv.data.lines.map((l) => [l.name, l.code, l.unit, l.qty]), [['Công tắc hành trình', 'CT-1', 'Cái', 4], ['Dây điện', '', 'Mét', 12.5]]);
  assert.deepEqual(leaks(csv.data), []);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Phiếu');
  ws.addRows([['CÔNG TY MẪU'], ['PHIẾU GIAO HÀNG'], [], ['STT', 'Tên hàng hóa', 'Mã sản phẩm', 'Đơn vị tính', 'Số lượng', 'Đơn giá'], [1, 'Rơ le', 'RL-9', 'Cái', 3, 7654321], ['', 'Cộng', '', '', 3, '']]);
  const excel = await read(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepEqual(excel.data.lines.map((l) => [l.name, l.code, l.qty]), [['Rơ le', 'RL-9', 3]]);
  assert.deepEqual(leaks(excel.data), []);
  assert.equal((await read('a,b\n1,2')).status, 400);
});

test('sổ kho tạo từ bản trước chưa có nhà cung cấp vẫn mở được', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dnmh-kho-cu-'));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'app.db'));
  db.exec("CREATE TABLE stock_in (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT NOT NULL DEFAULT '', cancelled_by TEXT NOT NULL DEFAULT ''); INSERT INTO stock_in (kind, day, created_at) VALUES ('in', '2026-12-28', 'x')");
  db.close();
  const server = createApp({ dataDir: dir, fetchImpl });
  servers.push(server);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const docs = await (await fetch(`http://127.0.0.1:${server.address().port}/api/kho/in`)).json();
  assert.deepEqual(docs.map((d) => [d.supplier, d.slip, d.photos]), [['', '', []]]);
});

test('nhập sai thì không ghi gì cả', async () => {
  const before = (await api('GET', '/api/kho/in')).data.length;
  const base = { by: 'Kho', supplier: 'NCC', day: TODAY };
  const good = { name: 'Tốt', code: 'NS-1', unit: 'Cái', qty: 1 };
  for (const [input, status] of [
    [{ ...base, lines: [] }, 400], [{ ...base, lines: [good, { ...good, qty: 0 }] }, 400], [{ ...base, lines: [good, { ...good, name: '' }] }, 400], [{ ...base, lines: [{ ...good, qty: '5' }] }, 400],
    [{ ...base, day: '2999-01-01', lines: [good] }, 400], [{ ...base, day: 'hôm qua', lines: [good] }, 400], [{ ...base, by: '', lines: [good] }, 400], [{ ...base, supplier: ' ', lines: [good] }, 400], [{ ...base, photos: ['khong-co_10x10.jpg'], lines: [good] }, 400], [{ ...base, photos: ['../app.db'], lines: [good] }, 400], [{ ...base, lines: [good, { requestId: 9999, uid: 'x', from: 0, stocked: 0, qty: 1 }] }, 409],
  ]) assert.equal((await api('POST', '/api/kho/in', input)).status, status, JSON.stringify(input));
  assert.equal((await api('GET', '/api/kho/in')).data.length, before);
  assert.deepEqual(await rows('NS-1'), []);
});

test('yêu cầu xuất: chưa xác nhận thì số còn chưa trừ, thủ kho bấm đã xuất mới trừ, lô về trước ra trước', async () => {
  await hand('Máy B', 'X-1', 3, '2026-01-05');
  await hand('Máy B', 'X-1', 4, '2026-01-09');
  assert.deepEqual(await left('X-1'), [['Máy B', 7, 0]]);
  const { data: { id } } = await issue('X-1', 5);
  assert.deepEqual(await left('X-1'), [['Máy B', 7, 5]], 'chỉ ghi là đang chờ');
  const wait = (await api('GET', '/api/kho/out')).data.find((o) => o.id === id);
  assert.deepEqual([wait.state, wait.by, wait.taker, wait.needAt], ['wait', 'Bình', 'Tổ điện', ASK.needAt]);
  assert.equal((await done(id)).status, 200);
  assert.deepEqual(await left('X-1'), [['Máy B', 2, 0]]);
  const out = (await api('GET', '/api/kho/out')).data.find((o) => o.id === id);
  assert.deepEqual([out.state, out.doneDay, out.doneBy, out.lines[0].picks], ['done', TODAY, 'Kho', [{ day: '2026-01-05', lot: 3, qty: 3 }, { day: '2026-01-09', lot: 4, qty: 2 }]]);
  assert.equal((await done(id)).status, 409, 'xuất hai lần');
  // Hủy phiếu xuất thì trả đúng lô, và lịch sử vẫn còn.
  assert.equal((await api('POST', `/api/kho/out/${id}/cancel`, { by: 'Kho', reason: 'ghi nhầm' })).status, 200);
  assert.deepEqual(await left('X-1'), [['Máy B', 7, 0]]);
  const [row] = await rows('X-1');
  const { data: moves } = await api('GET', `/api/kho/moves?id=${encodeURIComponent(row.id)}`);
  assert.deepEqual(moves.map((m) => [m.kind, m.qty, m.off]).sort(), [['in', 3, false], ['in', 4, false], ['out', -5, true]]);
});

test('không xuất quá số còn, kể cả khi hai người cùng xuất món cuối', async () => {
  await hand('Máy B', 'X-2', 5);
  assert.equal((await issue('X-2', 6)).status, 409);
  const ids = (await Promise.all([issue('X-2', 5), issue('X-2', 5)])).map((x) => x.data.id);
  assert.deepEqual(await left('X-2'), [['Máy B', 5, 10]], 'hai yêu cầu cùng chờ thì được, app hiện rõ số đang chờ');
  assert.deepEqual((await Promise.all(ids.map(done))).map((x) => x.status).sort(), [200, 409]);
  assert.deepEqual(await rows('X-2'), []);
  assert.equal((await issue('X-2', 1)).status, 409);
  for (const more of [{ needAt: '' }, { needAt: '2026-13-40T10:00' }, { taker: '' }, { by: '' }, { lines: [] }]) { await hand('Máy B', 'X-3', 1); assert.equal((await issue('X-3', 1, more)).status, 400, JSON.stringify(more)); }
});

test('hàng đã xuất thì không hủy được phiếu nhập; xuất luôn không cần chờ', async () => {
  const id = await hand('Máy C', 'X-4', 2);
  const { data } = await issue('X-4', 1, { now: true, role: 'stock' });
  assert.deepEqual(await left('X-4'), [['Máy C', 1, 0]]);
  const stop = await api('POST', `/api/kho/in/${id}/cancel`, { by: 'Kho' });
  assert.deepEqual([stop.status, /đã xuất 1/.test(stop.data.error)], [409, true]);
  await api('POST', `/api/kho/out/${data.id}/cancel`, { by: 'Kho' });
  assert.equal((await api('POST', `/api/kho/in/${id}/cancel`, { by: 'Kho' })).status, 200);
});

const receipt = async (id) => (await api('GET', '/api/kho/in')).data.find((d) => d.id === id);
/** Sửa một món của phiếu nhập như màn hình: gộp mọi lô của món đó. */
const fix = async (id, code, qty, more = {}) => { const list = (await receipt(id)).lines.filter((l) => l.code === code); return api('POST', `/api/kho/in/${id}/edit`, { by: 'Kho Hai', role: 'stock', lines: [{ ids: list.map((l) => l.id), from: list.reduce((n, l) => n + l.qty, 0), qty, ...more }] }); };
const issuedOf = async (r) => (await request(r.id)).lines.map((l) => l.issued);

test('sửa phiếu nhập: số tồn và số "Về" đổi theo, lịch sử ghi ai sửa từ mấy thành mấy', async () => {
  const r = await sent(api, 'Máy S', [line('Rơ le', 'SU-1', 10)]);
  const { data: { id } } = await take(r, 0, 8);
  assert.equal((await fix(id, 'SU-1', 3)).status, 200);
  assert.deepEqual([await left('SU-1'), await issuedOf(r), (await coming(r)).map((x) => x.left)], [[['Máy S', 3, 0]], [3], [7]]);
  // Sửa lên quá số phiếu mua cần: phiếu chỉ ghi đủ 10, phần dư vẫn vào kho.
  assert.equal((await fix(id, 'SU-1', 12)).status, 200);
  assert.deepEqual([await left('SU-1'), await issuedOf(r), await coming(r)], [[['Máy S', 12, 0]], [10], []]);
  // Sửa xuống lại thì bớt phần dư trước.
  assert.equal((await fix(id, 'SU-1', 9)).status, 200);
  assert.deepEqual([await left('SU-1'), await issuedOf(r)], [[['Máy S', 9, 0]], [9]]);
  const d = await receipt(id);
  assert.deepEqual(d.edits.map((e) => [e.by, e.changes.map((c) => [c.name, c.from, c.to])]), [['Kho Hai', [['Rơ le', 8, 3]]], ['Kho Hai', [['Rơ le', 3, 12]]], ['Kho Hai', [['Rơ le', 12, 9]]]]);
  assert.ok(d.edits.every((e) => !Number.isNaN(Date.parse(e.at))));
  const [{ id: key }] = await rows('SU-1');
  const moves = (await api('GET', `/api/kho/moves?id=${encodeURIComponent(key)}`)).data;
  assert.deepEqual(moves.map((m) => [m.qty, m.edits.length]), [[9, 3]]);
  // Hủy phiếu sau khi sửa vẫn trả phiếu mua về đúng như trước lần nhập.
  assert.equal((await api('POST', `/api/kho/in/${id}/cancel`, { by: 'Kho' })).status, 200);
  assert.deepEqual([await left('SU-1'), await issuedOf(r)], [[], [0]]);
});
test('sửa phiếu nhập khi người mua đã tự ghi "Về": phần của họ giữ nguyên', async () => {
  const r = await sent(api, 'Máy S', [line('Rơ le', 'SU-2', 10)]);
  await api('POST', '/api/to-buy/arrive', { lines: [{ requestId: r.id, uid: r.lines[0].uid, from: 0, add: 4, day: TODAY }] });
  const { data: { id } } = await take(r, 0, 6);
  assert.deepEqual(await issuedOf(r), [6]);
  await fix(id, 'SU-2', 5);
  assert.deepEqual(await issuedOf(r), [5]);
  await fix(id, 'SU-2', 1);
  assert.deepEqual([await issuedOf(r), await left('SU-2')], [[4], [['Máy S', 1, 0]]]);
  await fix(id, 'SU-2', 7);
  assert.deepEqual([await issuedOf(r), await left('SU-2')], [[7], [['Máy S', 7, 0]]]);
});
test('sửa phiếu nhập xuống dưới số đã xuất thì bị chặn và nói rõ; đúng bằng số đã xuất thì được', async () => {
  const id = await hand('Máy S', 'SU-3', 10);
  const { data } = await issue('SU-3', 6, { now: true, role: 'stock' });
  const stop = await fix(id, 'SU-3', 5);
  assert.deepEqual([stop.status, /đã xuất 6 nên không sửa xuống 5 được, số tồn sẽ bị âm/.test(stop.data.error)], [409, true]);
  assert.equal((await fix(id, 'SU-3', 0)).status, 409, 'bỏ món đã xuất');
  assert.deepEqual([await left('SU-3'), (await receipt(id)).edits], [[['Máy S', 4, 0]], []], 'bị chặn thì không đổi gì');
  assert.equal((await fix(id, 'SU-3', 6)).status, 200);
  assert.deepEqual(await left('SU-3'), []);
  await api('POST', `/api/kho/out/${data.id}/cancel`, { by: 'Kho' });
  assert.deepEqual(await left('SU-3'), [['Máy S', 6, 0]]);
});
test('sửa phiếu nhập: bỏ một món, không bỏ hết; người khác vừa sửa, phiếu đã hủy, số sai thì dừng', async () => {
  const { data: { id } } = await api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC Mẫu', day: TODAY, lines: ['SU-4', 'SU-5'].map((code) => ({ project: 'Máy S', name: `Món ${code}`, code, unit: 'Cái', qty: 2 })) });
  assert.equal((await fix(id, 'SU-4', 0)).status, 200);
  assert.deepEqual([await left('SU-4'), (await receipt(id)).lines.map((l) => l.code)], [[], ['SU-5']]);
  assert.deepEqual((await receipt(id)).edits[0].changes.map((c) => [c.code, c.from, c.to]), [['SU-4', 2, 0]]);
  assert.match((await fix(id, 'SU-5', 0)).data.error, /Hủy phiếu/);
  assert.equal((await fix(id, 'SU-5', 3, { from: 9 })).status, 409);
  for (const bad of [-1, 'x', null, undefined]) assert.equal((await fix(id, 'SU-5', bad)).status, 400, String(bad));
  assert.equal((await fix(id, 'SU-5', 2)).status, 400, 'không đổi gì');
  assert.equal((await fix(id, 'SU-5', 3, { ids: [1, 999999] })).status, 409, 'lô của phiếu khác');
  assert.deepEqual(await left('SU-5'), [['Máy S', 2, 0]]);
  await api('POST', `/api/kho/in/${id}/cancel`, { by: 'Kho' });
  assert.match((await fix(id, 'SU-5', 3)).data.error, /đã hủy/);
});
test('sửa phiếu nhập của món về cho hai phiếu mua: phiếu lập trước được ghi trước, bớt thì bớt phiếu lập sau', async () => {
  const [a, b] = [await sent(api, 'Máy S', [line('Dây', 'SU-6', 5)]), await sent(api, 'Máy S', [line('Dây', 'SU-6', 5)])];
  const mine = await Promise.all([a, b].map(async (r) => (await coming(r))[0]));
  const { data: { id } } = await api('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC Mẫu', day: TODAY, lines: mine.map((x, i) => ({ requestId: x.requestId, uid: x.uid, from: 0, stocked: 0, qty: [5, 2][i] })) });
  await fix(id, 'SU-6', 9);
  assert.deepEqual([await issuedOf(a), await issuedOf(b)], [[5], [4]]);
  await fix(id, 'SU-6', 3);
  assert.deepEqual([await issuedOf(a), await issuedOf(b), await left('SU-6')], [[3], [0], [['Máy S', 3, 0]]]);
});

test('xuất cho dự án khác thì ghi rõ; đổi tên dự án thì hàng trong kho đi theo; cùng món khác dự án là hai dòng', async () => {
  await api('POST', '/api/projects', { name: 'Máy D' });
  await hand('Máy D', 'X-5', 2);
  await hand('Máy E', 'X-5', 1);
  await hand('', 'X-5', 1);
  assert.equal((await rows('X-5')).length, 3);
  const mine = (await rows('X-5')).find((r) => r.project === 'Máy D');
  const { data: { id } } = await api('POST', '/api/kho/out', { ...ASK, project: 'Máy E', lines: [{ id: mine.id, qty: 1 }] });
  await api('PUT', '/api/projects', { name: 'Máy D', newName: 'Máy D2' });
  const doc = (await api('GET', '/api/kho/out')).data.find((o) => o.id === id);
  assert.deepEqual([doc.project, doc.lines[0].project, doc.lines[0].cross, doc.lines[0].short], ['Máy E', 'Máy D2', true, 0]);
  assert.equal((await done(id)).status, 200);
  assert.ok((await left('X-5')).some(([p, n]) => p === 'Máy D2' && n === 1));
  const own = (await rows('X-5')).find((r) => !r.project);
  const free = await api('POST', '/api/kho/out', { ...ASK, project: 'Máy E', lines: [{ id: own.id, qty: 1 }] });
  assert.equal((await api('GET', '/api/kho/out')).data.find((o) => o.id === free.data.id).lines[0].cross, false, 'hàng không thuộc dự án nào thì không phải xuất chéo');
});

test('xóa dự án còn hàng: số tồn, lịch sử, yêu cầu đang chờ giữ nguyên; khôi phục thì có lại cả dự án và phiếu', async () => {
  const own = await open();
  const kho = own.call({ 'X-Vai-Tro': 'stock' });
  const book = async () => ({ kho: (await kho('GET', '/api/kho')).data.rows, in: (await kho('GET', '/api/kho/in?project=may%20xoa')).data, out: (await kho('GET', '/api/kho/out?project=may%20xoa')).data });
  const names = async () => (await kho('GET', '/api/kho')).data.projects;
  const r = await sent(own.api, 'Máy Xóa', [line('Van', 'XD-1', 5)]);
  const old = await sent(own.api, 'Máy Xóa', [line('Cũ', 'XD-9', 1)]);
  await own.api('DELETE', `/api/requests/${old.id}`);
  await own.api('PUT', '/api/projects', { name: 'Máy Xóa', closed: true });
  const [x] = (await kho('GET', '/api/kho/coming')).data;
  assert.equal(x, undefined, 'dự án đã xong thì không chờ hàng nữa');
  await own.api('PUT', '/api/projects', { name: 'Máy Xóa', closed: false });
  const [w] = (await kho('GET', '/api/kho/coming')).data;
  assert.equal((await kho('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC', day: TODAY, lines: [{ requestId: r.id, uid: w.uid, from: 0, stocked: 0, qty: 5 }] })).status, 200);
  const { rows: [row] } = (await kho('GET', '/api/kho')).data;
  await kho('POST', '/api/kho/out', { ...ASK, project: 'Máy Xóa', now: true, lines: [{ id: row.id, qty: 1 }] });
  await kho('POST', '/api/kho/out', { ...ASK, project: 'Máy Khác', lines: [{ id: row.id, qty: 2 }] });
  const before = await book();
  assert.deepEqual([before.kho[0].left, before.kho[0].waiting, before.in.length, before.out.length], [4, 2, 1, 2]);
  assert.deepEqual((await kho('GET', '/api/kho')).data.waits, [{ project: 'Máy Xóa', count: 1, needAt: ASK.needAt }], 'yêu cầu nằm ở dự án đang giữ hàng');
  assert.equal((await kho('GET', '/api/kho/out?project=may%20khac')).data.length, 1, 'dự án nhận cũng thấy phiếu này');
  assert.equal((await kho('DELETE', '/api/projects', { name: 'Máy Xóa' })).status, 409, 'còn phiếu thì phải xác nhận xóa cả phiếu');
  assert.equal((await kho('DELETE', '/api/projects', { name: 'Máy Xóa', withRequests: true })).status, 200);
  assert.deepEqual(await book(), before, 'sổ kho không đổi gì');
  assert.deepEqual([(await own.api('GET', '/api/projects')).data, (await own.api('GET', '/api/requests')).data], [[], []]);
  assert.deepEqual(await names(), [{ name: 'Máy Xóa', gone: true }]);
  const wait = before.out.find((o) => o.state === 'wait');
  assert.equal((await kho('POST', `/api/kho/out/${wait.id}/done`, { by: 'Kho' })).status, 200, 'yêu cầu đang chờ vẫn xuất được');
  const [p, ...more] = (await kho('GET', '/api/trash/projects')).data;
  assert.deepEqual([p.name, p.requests, more.length], ['Máy Xóa', 1, 0], 'phiếu đã xóa riêng từ trước không tính');
  assert.equal((await kho('POST', `/api/trash/projects/${p.id}/restore`, {})).status, 200);
  assert.deepEqual((await own.api('GET', '/api/requests')).data.map((q) => q.id), [r.id]);
  assert.deepEqual([await names(), (await kho('GET', '/api/trash/projects')).data], [[{ name: 'Máy Xóa', gone: false }], []]);
  assert.equal((await kho('GET', '/api/kho')).data.rows[0].left, 2);
  assert.equal((await kho('POST', `/api/trash/projects/${p.id}/restore`, {})).status, 404);
  // Dự án chưa có phiếu nào cũng vào thùng rác; tạo lại cùng tên thì hàng còn nối lại đúng dự án.
  await kho('POST', '/api/projects', { name: 'Trống' });
  await kho('DELETE', '/api/projects', { name: 'Trống' });
  assert.deepEqual((await kho('GET', '/api/trash/projects')).data.map((q) => [q.name, q.requests]), [['Trống', 0]]);
  await kho('POST', '/api/projects', { name: 'trống' });
  assert.deepEqual((await kho('GET', '/api/trash/projects')).data, [], 'đã có lại thì thôi không kể');
  await kho('DELETE', '/api/projects', { name: 'Không có' });
  assert.deepEqual((await kho('GET', '/api/trash/projects')).data, []);
});

test('dự án chỉ có hàng trong kho vẫn đổi tên, đánh dấu xong được; không đổi trùng tên dự án khác đang có hàng', async () => {
  const own = await open();
  const put = (project) => own.api('POST', '/api/kho/in', { by: 'Kho', supplier: 'NCC', day: TODAY, lines: [{ project, name: 'Món', code: 'DT-1', unit: 'Cái', qty: 1 }] });
  await put('Chỉ kho');
  await put('Kia');
  assert.equal((await own.api('PUT', '/api/projects', { name: 'Chỉ kho', newName: 'kia' })).status, 409);
  assert.equal((await own.api('PUT', '/api/projects', { name: 'Chỉ kho', newName: 'Mới' })).status, 200);
  assert.deepEqual((await own.api('GET', '/api/kho')).data.projects.map((p) => p.name).sort(), ['Kia', 'Mới']);
  assert.equal((await own.api('PUT', '/api/projects', { name: 'Không có', closed: true })).status, 404);
});

test('Thủ kho đổi tên dự án: phiếu mua, tồn, phiếu nhập, yêu cầu xuất đi theo; máy còn mở theo tên cũ vẫn ghi đúng dự án', async () => {
  const own = await open();
  const kho = own.call({ 'X-Vai-Tro': 'stock' });
  const rename = (name, newName) => kho('PUT', '/api/projects/name', { name, newName });
  const put = (project, code) => kho('POST', '/api/kho/in', { by: 'Kho', role: 'stock', supplier: 'NCC', day: TODAY, lines: [{ project, name: 'Món', code, unit: 'Cái', qty: 4 }] });
  const r = await sent(own.api, 'Máy Cũ', [line('Van', 'TN-1', 5)]);
  const binned = await sent(own.api, 'Máy Cũ', [line('Bỏ', 'TN-9', 1)]);
  await own.api('DELETE', `/api/requests/${binned.id}`);
  await put('Máy Cũ', 'TN-2');
  const { rows: [row] } = (await kho('GET', '/api/kho')).data;
  await kho('POST', '/api/kho/out', { ...ASK, project: 'Máy Cũ', lines: [{ id: row.id, qty: 1 }] });
  await kho('POST', '/api/projects', { name: 'Máy Kia' });
  assert.deepEqual([(await rename('Máy Cũ', 'may kia')).status, (await rename('Máy Cũ', ' ')).status, (await rename('Không có', 'X')).status], [409, 400, 404]);
  assert.equal((await rename('Máy Cũ', 'Máy Mới')).status, 200);
  assert.equal((await own.api('GET', `/api/requests/${r.id}`)).data.header.project, 'Máy Mới');
  let now = (await kho('GET', '/api/kho')).data;
  assert.deepEqual([now.rows.map((x) => [x.project, x.left, x.waiting]), now.waits.map((w) => w.project), now.renamed], [[['Máy Mới', 4, 1]], ['Máy Mới'], { 'may cu': 'Máy Mới' }]);
  const [doc] = (await kho('GET', '/api/kho/out?project=may%20moi')).data;
  assert.deepEqual([doc.project, doc.lines[0].project], ['Máy Mới', 'Máy Mới']);
  assert.deepEqual((await kho('GET', '/api/kho/in?project=may%20moi')).data.map((d) => d.lines[0].project), ['Máy Mới']);
  // Cửa sổ nhập, yêu cầu xuất đang mở theo tên cũ, rồi dự án đổi tên lần nữa.
  await rename('Máy Mới', 'Máy Mới 2');
  assert.equal((await put('Máy Cũ', 'TN-3')).status, 200);
  await kho('POST', '/api/kho/out', { ...ASK, project: 'Máy Mới', lines: [{ id: (await kho('GET', '/api/kho')).data.rows[0].id, qty: 1 }] });
  now = (await kho('GET', '/api/kho')).data;
  assert.deepEqual([[...new Set(now.rows.map((x) => x.project))], now.projects.map((p) => p.name)], [['Máy Mới 2'], ['Máy Mới 2']]);
  // Phiếu trong thùng rác khôi phục về đúng dự án, không sinh lại tên cũ.
  await own.api('POST', `/api/trash/${binned.id}/restore`, {});
  assert.equal((await own.api('GET', `/api/requests/${binned.id}`)).data.header.project, 'Máy Mới 2');
  // Có dự án mới mang lại tên cũ thì tên đó là của dự án mới, kể cả sau khi dự án ấy bị xóa.
  await kho('POST', '/api/projects', { name: 'Máy Cũ' });
  await put('Máy Cũ', 'TN-4');
  assert.equal((await kho('GET', '/api/kho')).data.rows.find((x) => x.code === 'TN-4').project, 'Máy Cũ');
  await kho('DELETE', '/api/projects', { name: 'Máy Cũ' });
  assert.deepEqual((await kho('GET', '/api/kho')).data.renamed, { 'may moi': 'Máy Mới 2' });
  // Đổi về tên cũ được; sửa dấu, hoa thường của chính tên đó cũng được.
  assert.equal((await rename('Máy Mới 2', 'Máy Mới')).status, 200);
  assert.equal((await rename('Máy Mới', 'MÁY MỚI')).status, 200);
  assert.deepEqual((await kho('GET', '/api/kho')).data.renamed, { 'may moi 2': 'MÁY MỚI' });
});

test('phiếu xuất kho đúng mẫu của công ty', async () => {
  await hand('Máy F', 'PX-1', 3, '2026-02-01');
  await hand('Máy F', 'PX-1', 3, '2026-02-08');
  const { data: { id } } = await issue('PX-1', 4);
  let ws = (await app.excel(`/api/kho/out/${id}/excel`)).worksheets[0];
  assert.equal(ws.getCell('E5').value, null, 'chưa xuất thì ngày xuất để trống');
  await done(id);
  ws = (await app.excel(`/api/kho/out/${id}/excel`)).worksheets[0];
  const [y, m, d] = TODAY.split('-');
  assert.deepEqual(['A1', 'A2', 'A3'].map((c) => ws.getCell(c).value), ['PHIẾU XUẤT KHO', `Ngày ${d} tháng ${m} năm ${y}`, 'Dự Án: Máy F']);
  assert.deepEqual(ws.getRow(4).values.slice(1), ['STT', 'Tên vật tư', 'Ngày về', 'SLN', 'Ngày xuất', 'SLX', 'Người oder', 'Ghi chú']);
  const at = (r) => ws.getRow(r).values.slice(1).map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v));
  assert.deepEqual(at(5), [1, 'Món PX-1', '2026-02-01', 3, TODAY, 3, 'Bình', 'Xuất cho Tổ điện. Giao trước 15 giờ']);
  assert.deepEqual(at(6).slice(0, 7), [2, 'Món PX-1', '2026-02-08', 3, TODAY, 1, 'Bình']);
  assert.equal(ws.getCell(`A${4 + ISSUE_ROWS}`).value, 17);
  assert.equal(ws.getCell(`A${5 + ISSUE_ROWS}`).value, null);
  const many = { by: 'A', taker: 'A', note: '', state: 'wait', doneDay: '', lines: Array.from({ length: 20 }, (_, i) => ({ name: `M${i}`, code: `C${i}`, qty: 1, project: '', cross: false, picks: [] })) };
  assert.deepEqual([issueRows(many).length, issueRows(many)[3].name, issueRows(many)[3].note], [20, 'M3 C3', '']);
});

test('tồn đầu lấy từ Google Sheet đúng một lần, sau đó mọi nơi dùng số của app', async () => {
  const own = await open();
  const kho = async () => (await own.api('GET', '/api/kho')).data;
  assert.equal((await own.api('GET', '/api/stock')).data.items.find((i) => i.code === 'TD-1').qty, 7);
  const look = (await own.api('POST', '/api/kho/open', { source: 'kho1' })).data;
  assert.deepEqual([look.count, look.empty, look.doubt.map((x) => x.code)], [2, 1, ['TD-2']]);
  assert.equal((await kho()).rows.length, 0, 'xem trước thì chưa ghi gì');
  assert.equal((await own.api('POST', '/api/kho/open', { source: 'kho1', go: true, by: 'Kho', skip: [look.doubt[0].id] })).data.count, 1);
  assert.equal((await own.api('POST', '/api/kho/open', { source: 'kho1', go: true, by: 'Kho' })).status, 409);
  const { rows: all, opened } = await kho();
  assert.deepEqual([all.map((r) => [r.code, r.left, r.places]), opened.length], [[['TD-1', 7, ['Thùng A1']]], 1]);
  await own.api('POST', '/api/kho/out', { ...ASK, project: 'Máy A', now: true, lines: [{ id: all[0].id, qty: 2 }] });
  const stock = (await own.api('GET', '/api/stock?now')).data;
  assert.deepEqual([stock.items.length, stock.items[0].qty, stock.connected], [1, 5, true]);
  assert.equal((await own.api('GET', '/api/stock?sheet')).data.stocks[0].count, 3, 'mục Cài đặt vẫn xem được Google Sheet');
  await own.api('POST', '/api/kho/out/1/cancel', { by: 'Kho' });
  await own.api('POST', `/api/kho/in/${opened[0].id}/cancel`, { by: 'Kho' });
  assert.equal((await own.api('GET', '/api/stock')).data.items.length, 3, 'hủy tồn đầu thì trở lại số của Google Sheet');
});

test('khôi phục bản sao lưu ra đúng số tồn; bản cũ chưa có phần kho thì kho trống', async () => {
  const own = await open();
  const put = (qty) => own.api('POST', '/api/kho/in', { by: 'Kho', supplier: 'NCC', day: TODAY, lines: [{ name: 'Món', code: 'SL-1', unit: 'Cái', qty, project: 'P' }] });
  await put(5);
  const [{ id }] = (await own.api('GET', '/api/kho')).data.rows;
  await own.api('POST', '/api/kho/out', { ...ASK, project: 'P', now: true, lines: [{ id, qty: 2 }] });
  own.server.backup.daily();
  const { items: [{ name }] } = own.server.backup.list();
  await put(100);
  own.server.backup.restore(name);
  const { rows: all } = (await own.api('GET', '/api/kho')).data;
  assert.deepEqual(all.map((r) => r.left), [3]);
  assert.equal((await own.api('GET', '/api/kho/out')).data[0].lines[0].picks[0].qty, 2);
  const { dir } = own.server.backup.list();
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(path.join(dir, name));
  for (const t of ['stock_in', 'stock_lots', 'stock_out', 'stock_out_lines', 'stock_picks']) old.exec(`DROP TABLE ${t}`);
  old.close();
  own.server.backup.restore(name);
  assert.deepEqual((await own.api('GET', '/api/kho')).data.rows, []);
  assert.ok(readdirSync(dir).some((f) => f.includes('truoc-khoi-phuc')), 'vẫn có bản an toàn để quay lại');
});

/** Tìm mọi dấu vết của giá trong dữ liệu trả về. Giá dùng để thử là số lạ, không trùng số nào khác. */
const PRICE = 7654321;
const leaks = (x) => { const s = JSON.stringify(x); return [/"(price|prices|cost|unpriced)"/, /7654321|7\.654\.321|15308642|15\.308\.642/, /đơn giá/i].filter((re) => re.test(s)).map(String); };
async function leaksIn(wb) {
  const found = [];
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => { const s = JSON.stringify([c.value, c.result]); if (/7654321|15308642|7\.654\.321|15\.308\.642|đơn giá|thành tiền|tổng tiền|chưa có giá/i.test(s)) found.push(`${ws.name}!${c.address} ${s}`); })));
  return found;
}
async function priced(call) {
  const r = await sent(call, 'Máy giá', [line('Biến tần', 'G-1', 2, { price: PRICE, supplier: 'NCC', note: 'đơn giá 7.654.321 đ. Gấp' }), line('Cáp', 'G-2', 1)]);
  const { data: o } = await call('POST', '/api/orders', { date: TODAY, supplier: 'NCC', lines: [{ requestId: r.id, uid: r.lines[0].uid, qty: 2, price: PRICE }] });
  await call('PUT', `/api/orders/${o.id}`, { number: o.number, date: o.date, supplier: o.supplier, due: '', note: '', version: o.version, items: [{ requestId: r.id, uid: r.lines[0].uid, qty: 1, price: PRICE + 1 }] });
  return { r, o };
}
/** Cần mua và Đơn hàng: Thủ kho không mở được. */
const BUYING = ({ o }) => ['/api/to-buy', '/api/orders', `/api/orders/${o.id}`, '/api/orders/next', `/api/orders/${o.id}/excel`, '/api/to-buy/excel'];
const PLACES = ({ r }) => ['/api/requests', `/api/requests/${r.id}`, `/api/projects/requests?name=${encodeURIComponent('Máy giá')}`, '/api/projects', '/api/history', '/api/kits', '/api/trash', '/api/trash/projects', '/api/data-check', '/api/catalog', '/api/stock?now', '/api/kho', '/api/kho/coming', '/api/kho/in', '/api/kho/out'];
const FILES = ({ r }) => [`/api/requests/${r.id}/excel?price`, `/api/requests/${r.id}/excel`, `/api/projects/excel?name=${encodeURIComponent('Máy giá')}`, '/api/kho/excel'];

test('bật đăng nhập: máy chủ không trả giá cho tài khoản Thủ kho ở bất cứ địa chỉ nào, người khác vẫn thấy như cũ', async () => {
  const own = await open();
  const admin = own.call({ Cookie: (await own.api('POST', '/api/auth/setup', { username: 'quantri', name: 'Quản Trị', password: 'mat-khau-9' })).cookie });
  const login = async (username, roles) => {
    assert.equal((await admin('POST', '/api/users', { username, name: username, roles, password: 'mat-khau-9' })).status, 200);
    return (await own.api('POST', '/api/auth/login', { username, password: 'mat-khau-9' })).cookie;
  };
  const [kho, mua, denghi, duyet] = [await login('thukho', ['stock']), await login('muahang', ['buy']), await login('denghi', ['request']), await login('duyet', ['approve'])];
  const at = await priced(admin);
  for (const url of PLACES(at)) {
    const { status, data } = await own.call({ Cookie: kho })('GET', url);
    assert.equal(status, 200, url);
    assert.deepEqual(leaks(data), [], `lộ giá ở ${url}`);
  }
  // Mọi địa chỉ GET trong server.js phải có mặt ở trên hoặc trong danh sách không liên quan tới giá, để địa chỉ thêm sau không bị quên.
  const known = [...PLACES(at), ...BUYING(at)].map((u) => u.split('?')[0].replace(/\d+/g, '1')).concat(['app', 'auth', 'network', 'users', 'requests/1/approval', 'config', 'pending-images', 'variants/lost-images', 'departments', 'brands', 'devices/arrange', 'orders/next', 'backups', 'sync', 'shared', 'updates', 'ai', 'ai/log', 'zalo', 'zalo-kho', 'kho/slips', 'kho/waiting', 'kho/moves'].map((x) => `/api/${x}`));
  const declared = [...readFileSync(new URL('../server.js', import.meta.url), 'utf8').matchAll(/\['GET', \/\^(\S+?)\$\/,/g)].map((m) => m[1].replaceAll('\\/', '/').replaceAll('(\\d+)', '1'));
  assert.ok(declared.length > 25);
  assert.deepEqual(declared.filter((u) => !known.includes(u)), [], 'địa chỉ mới chưa được xét có lộ giá không');
  for (const url of FILES(at)) assert.deepEqual(await leaksIn(await own.excel(url, { Cookie: kho })), [], `file lộ giá: ${url}`);
  for (const url of BUYING(at)) assert.deepEqual([(await fetch(own.base + url, { headers: { Cookie: kho } })).status, (await fetch(own.base + url, { headers: { Cookie: mua } })).status], [403, 200], url);
  assert.equal((await fetch(`${own.base}/api/projects/excel?merged&name=${encodeURIComponent('Máy giá')}`, { headers: { Cookie: kho } })).status, 403);
  for (const [who, cookie] of Object.entries({ mua, denghi, duyet })) assert.equal((await own.call({ Cookie: cookie })('GET', `/api/requests/${at.r.id}`)).data.lines[0].price, PRICE + 1, who);
  assert.ok((await leaksIn(await own.excel(FILES(at)[2], { Cookie: mua }))).length > 5, 'người mua vẫn có giá trong file');
  // Danh sách giữ sẵn: người mua đọc trước, thủ kho đọc sau với dấu của người mua, vẫn không nhận bản có giá.
  const first = await fetch(`${own.base}/api/requests`, { headers: { Cookie: mua } });
  const again = await fetch(`${own.base}/api/requests`, { headers: { Cookie: kho, 'If-None-Match': first.headers.get('etag') } });
  assert.equal(again.status, 200);
  assert.deepEqual(leaks(await again.json()), []);
  assert.equal((await own.call({ Cookie: kho })('POST', '/api/ai/chat', { messages: [] })).status, 403);

  // Ai làm được gì trong kho.
  const by = Object.fromEntries(Object.entries({ kho, mua, denghi, duyet }).map(([k, c]) => [k, own.call({ Cookie: c })]));
  const lineIn = { day: TODAY, role: 'stock', supplier: 'NCC', lines: [{ name: 'Món', code: 'Q-1', unit: 'Cái', qty: 9, project: 'P' }] };
  assert.deepEqual(await Promise.all(['kho', 'mua', 'denghi', 'duyet'].map(async (k) => (await by[k]('POST', '/api/kho/in', lineIn)).status)), [200, 403, 403, 403], 'chỉ thủ kho nhập hàng');
  const asRaw = (cookie, url) => fetch(own.base + url, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream' }, body: 'Tên hàng,Số lượng\nMón,1' });
  assert.deepEqual([(await asRaw(kho, '/api/kho/read')).status, (await asRaw(mua, '/api/kho/read')).status, (await asRaw(mua, '/api/kho/photo')).status], [200, 403, 403]);
  const docs = (await by.kho('GET', '/api/kho/in')).data;
  assert.deepEqual(docs.map((d) => [d.by, d.role]).sort(), [['thukho', 'stock']], 'vai trò ghi trong sổ là vai trò tài khoản thật có');
  const [row] = (await by.kho('GET', '/api/kho')).data.rows;
  const want = { ...ASK, project: 'P', lines: [{ id: row.id, qty: 1 }] };
  const asks = {};
  for (const k of ['denghi', 'mua', 'kho', 'duyet']) asks[k] = await by[k]('POST', '/api/kho/out', want);
  assert.deepEqual(Object.values(asks).map((x) => x.status), [200, 200, 200, 403]);
  assert.equal((await by.denghi('POST', '/api/kho/out', { ...want, now: true })).status, 403);
  assert.equal((await by.denghi('POST', `/api/kho/out/${asks.denghi.data.id}/done`, {})).status, 403);
  assert.equal((await by.denghi('POST', `/api/kho/out/${asks.mua.data.id}/cancel`, {})).status, 403, 'yêu cầu của người khác');
  assert.equal((await by.mua('POST', `/api/kho/out/${asks.mua.data.id}/cancel`, {})).status, 200);
  assert.equal((await by.kho('POST', `/api/kho/out/${asks.denghi.data.id}/done`, {})).status, 200);
  assert.equal((await by.denghi('POST', `/api/kho/out/${asks.denghi.data.id}/cancel`, {})).status, 403, 'đã xuất thì chỉ thủ kho hủy');
  assert.equal((await by.mua('POST', `/api/kho/in/${docs[0].id}/cancel`, {})).status, 403);
  assert.equal((await by.mua('POST', '/api/kho/open', { source: 'kho1' })).status, 403);
  // Dự án: Thủ kho tạo, đổi tên, xóa, khôi phục được như người lập phiếu; người chỉ duyệt thì không. Đánh dấu xong, nạp file, xóa hẳn vẫn như cũ.
  assert.deepEqual([(await by.kho('POST', '/api/projects', { name: 'Kho tạo' })).status, (await by.duyet('POST', '/api/projects', { name: 'Duyệt tạo' })).status], [200, 403]);
  assert.equal((await by.kho('PUT', '/api/projects', { name: 'Kho tạo', closed: true })).status, 403);
  assert.deepEqual([(await by.duyet('PUT', '/api/projects/name', { name: 'Kho tạo', newName: 'Khác' })).status, (await by.kho('PUT', '/api/projects/name', { name: 'Kho tạo', newName: 'Kho đổi', closed: true })).status], [403, 200]);
  assert.equal((await by.kho('PUT', '/api/projects/name', { name: 'Kho đổi', newName: 'Máy giá' })).status, 409, 'trùng tên dự án khác');
  assert.equal((await by.mua('GET', '/api/projects')).data.find((p) => p.name === 'Kho đổi').closed, false, 'đổi tên không đánh dấu xong được');
  assert.equal((await by.duyet('DELETE', '/api/projects', { name: 'Kho tạo' })).status, 403);
  const gone = await by.kho('DELETE', '/api/projects', { name: 'Máy giá', withRequests: true });
  assert.deepEqual([gone.status, leaks(gone.data)], [200, []]);
  const trashed = (await by.kho('GET', '/api/trash/projects')).data;
  assert.deepEqual(trashed.map((p) => [p.name, p.requests]), [['Máy giá', 1]]);
  assert.deepEqual([(await by.kho('POST', `/api/trash/${at.r.id}/restore`, {})).status, (await by.kho('DELETE', `/api/trash/${at.r.id}`)).status, (await by.duyet('POST', `/api/trash/projects/${trashed[0].id}/restore`, {})).status], [403, 403, 403]);
  const back = await by.kho('POST', `/api/trash/projects/${trashed[0].id}/restore`, {});
  assert.deepEqual([back.status, leaks(back.data)], [200, []]);
  assert.equal((await by.mua('GET', `/api/requests/${at.r.id}`)).data.lines[0].price, PRICE + 1, 'khôi phục xong giá vẫn còn');
  assert.equal((await by.kho('GET', '/api/kho/out')).data.find((o) => o.id === asks.denghi.data.id).by, 'denghi', 'người yêu cầu là tài khoản đang dùng, không theo tên gửi lên');
});

test('chưa bật đăng nhập: trang ở vai trò Thủ kho cũng không nhận giá, và không ghi đè mất giá đã có', async () => {
  const own = await open();
  const at = await priced(own.api);
  const kho = own.call({ 'X-Vai-Tro': 'stock' });
  for (const url of PLACES(at)) assert.deepEqual(leaks((await kho('GET', url)).data), [], `lộ giá ở ${url}`);
  for (const url of BUYING(at)) assert.equal((await kho('GET', url)).status, 403, url);
  for (const url of FILES(at)) assert.deepEqual(await leaksIn(await own.excel(`${url}${url.includes('?') ? '&' : '?'}vai-tro=stock`)), [], `file lộ giá: ${url}`);
  const { data: bare } = await kho('GET', `/api/requests/${at.r.id}`);
  assert.equal(bare.lines[0].note, 'Gấp', 'câu "đơn giá" app tự thêm vào ghi chú cũng bỏ');
  assert.equal((await kho('PUT', `/api/requests/${at.r.id}`, bare)).status, 403);
  assert.equal((await own.api('PUT', `/api/requests/${at.r.id}`, bare)).status, 200);
  assert.equal((await own.api('GET', `/api/requests/${at.r.id}`)).data.lines[0].price, PRICE + 1, 'bản không có giá được lưu lại thì giá cũ vẫn còn');
});
