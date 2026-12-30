// Bot Zalo của thủ kho: nhận ảnh phiếu, hỏi dự án, dò tên dự án, phiếu chờ và màn hình nào mở phiếu nào. Zalo ở đây là máy chủ giả.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { KEEPER_TOKEN, ME, TOKEN, open, wait } from './fixtures/zalo-app.js';
import { findProject } from '../lib/project-name.js';
import { createSlipInbox, lookAt } from '../lib/slip-inbox.js';

/** Ảnh PNG đúng cỡ, nội dung khác nhau theo n. */
function png(w, h, n = 0) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (type, data) => { const head = Buffer.alloc(4); head.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const end = Buffer.alloc(4); end.writeUInt32BE(crc(body)); return Buffer.concat([head, body, end]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', ihdr), part('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 0))), part('tEXt', Buffer.from(`n\0${n}`)), part('IEND', Buffer.alloc(0))]);
}
const S1 = 'a'.repeat(32);
const S2 = 'b'.repeat(32);
const keeper = { id: 'thu-kho', display_name: 'Chị Hà' };
async function start(options) {
  const app = await open({ delays: { slips: 40, remind: 30 }, ...options });
  const { call, k } = app;
  for (const name of ['Máy đóng gói', 'Máy đóng gói 2', 'Băng tải kiểm tra', 'Robot Mitsubishi']) await call('POST', '/api/projects', { name });
  const join = async (from = keeper) => { const { data } = await call('POST', '/api/zalo-kho/pair', {}); await k.tell(data.pairing.code, { from }); };
  assert.equal((await call('PUT', '/api/zalo-kho', { key: KEEPER_TOKEN })).status, 200);
  await join();
  let n = 0;
  /** Gửi một ảnh, chờ bot trả lời count tin. */
  const send = (text = null, { count = 1, from = keeper, data = png(1200, 1600, n += 1), ...x } = {}) => { const link = `https://anh-zalo.example/${n += 1}`; app.files.set(link, data); return k.tell(text, { from, event: 'message.image.received', photo: link, count, ...x }); };
  const say = (text, x) => k.tell(text, { from: keeper, ...x });
  const ask = (screen, q = '') => call('GET', `/api/kho/slips?screen=${screen}${q}`).then((r) => r.data);
  return { ...app, join, send, say, ask };
}

test('dò tên dự án: thiếu dấu, thiếu chữ, sai chữ, viết tắt; con số phải đúng; không rõ thì để chọn', () => {
  const names = ['Máy đóng gói', 'Máy đóng gói 2', 'Máy A', 'Máy B', 'Máy 1', 'Băng tải kiểm tra ngoại quan', 'Robot Mitsubishi'];
  const sure = { 'may dong goi': 0, 'MÁY  ĐÓNG GÓI': 0, 'máy đống gói': 0, maydonggoi: 0, mdg: 0, mdg2: 1, 'đóng gói 2': 1, 'máy a': 2, 'dự án máy B nhé': 3, 'phiếu này của máy 1 ạ': 4, 'bang tai': 5, btktnq: 5, 'băng tải kiểm tra ngoai quang': 5, 'robot mitsu': 6, 'robot misubishi': 6 };
  for (const [text, i] of Object.entries(sure)) assert.deepEqual(findProject(text, names), { sure: names[i], near: [] }, text);
  for (const text of ['máy c', 'máy 3', 'máy đóng gói 3', 'xyz', '', '???', 'a', 'máy a2']) assert.deepEqual(findProject(text, names), { sure: null, near: [] }, text);
  assert.deepEqual(findProject('máy', names).near, names.slice(0, 5));
  assert.deepEqual(findProject('máy đóng gói mới', names), { sure: null, near: ['Máy đóng gói'] }, 'dư chữ thì phải hỏi lại');
});

test('đọc cỡ ảnh, nhận ra PDF, từ chối thứ khác', () => {
  assert.deepEqual(lookAt(png(640, 480)), { type: 'png', w: 640, h: 480 });
  assert.deepEqual(lookAt(Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108040003000301220002110103110100', 'hex')), { type: 'jpg', w: 768, h: 1024 });
  assert.equal(lookAt(Buffer.from('%PDF-1.7 abc')).type, 'pdf');
  for (const b of [Buffer.from('<html>'), Buffer.alloc(0), Buffer.from('000000186674797068656963', 'hex')]) assert.equal(lookAt(b).type, '');
});

test('gửi ảnh, chọn dự án bằng tên gần giống, màn hình Thủ kho tự mở, xác nhận xong thì hết chờ', async () => {
  const { k, call, send, say, ask, dataDir, ai, close } = await start();
  try {
    const q = await send();
    assert.match(q, /^Đã nhận\.\n\nPhiếu này của dự án nào\?\n1\. .+\n2\. .+\n3\. .+\n4\. .+\n5\. Kho chung\nNhắn số hoặc tên dự án\.$/);
    assert.deepEqual((await ask(S1)).open, null, 'chưa có dự án thì chưa mở');
    assert.equal(await say('robot mitsu'), 'Dự án Robot Mitsubishi. App đang mở cửa sổ Nhập hàng.');
    const got = await ask(S1);
    assert.deepEqual([got.open, got.list.map((x) => [x.project, x.sender, x.held, x.small])], [1, [['Robot Mitsubishi', 'Chị Hà', 'here', false]]]);
    const done = await call('POST', '/api/kho/in', { day: new Date().toLocaleDateString('sv-SE'), by: 'Hà', role: 'stock', supplier: 'NCC', zalo: 1, lines: [{ name: 'Rơ le', code: 'R1', unit: 'Cái', qty: 2, project: 'Robot Mitsubishi' }] });
    assert.equal(done.status, 200);
    assert.deepEqual((await ask(S1)).list, []);
    assert.deepEqual(readdirSync(path.join(dataDir, 'phieu-zalo')), [], 'nhập xong thì xóa ảnh chờ');
    // Máy khác còn giữ cửa sổ của phiếu này cũng không nhập được lần hai.
    const again = await call('POST', '/api/kho/in', { day: new Date().toLocaleDateString('sv-SE'), by: 'Hà', role: 'stock', supplier: 'NCC khác', zalo: 1, lines: [{ name: 'Rơ le', code: 'R1', unit: 'Cái', qty: 2 }] });
    assert.deepEqual([again.status, /đã nhập kho rồi \(phiếu nhập #1\)/.test(again.data.error)], [409, true]);
    assert.equal((await call('GET', '/api/kho/in')).data.length, 1);
    assert.match(await say('đổi sang máy đóng gói 2'), /đã nhập vào dự án Robot Mitsubishi \(phiếu nhập #1\) nên không đổi ở đây được/);
    assert.equal(ai.inputs.length, 0, 'không gửi gì sang AI');
    assert.equal(k.sent.length, 4);
  } finally { await close(); }
});

test('nhiều ảnh gửi liền: hỏi từng ảnh, gửi kèm lại ảnh; số, "thêm", "bỏ", "đổi sang", Kho chung', async () => {
  const { k, call, send, say, ask, close } = await start();
  try {
    for (const name of ['Dự án E', 'Dự án F', 'Dự án G']) await call('POST', '/api/projects', { name });
    await send(null, { count: 0 }); await send(null, { count: 0 }); await send(null, { count: 0 });
    for (let i = 0; i < 100 && !k.photos.length; i += 1) await wait(10);
    await wait(80);
    assert.equal(k.photos.length, 1, 'ba ảnh chỉ hỏi một lần');
    assert.match(k.photos[0].caption, /^Đã nhận, đang có 3 phiếu, mỗi ảnh là một phiếu\.\n\nPhiếu này của dự án nào\? \(sau phiếu này còn 2 phiếu nữa\)\n1\. /);
    assert.match(k.photos[0].caption, /Còn 3 dự án nữa, nhắn "thêm" để xem\./);
    assert.match(await say('thêm'), /^6\. .+\n7\. .+\n8\. Kho chung\n/);
    /** Còn nhiều phiếu chờ thì câu trả lời nằm ở ảnh gửi lại. */
    const sayPhoto = async (text) => { const n = k.photos.length; await say(text, { count: 0 }); for (let i = 0; i < 200 && k.photos.length === n; i += 1) await wait(10); return k.photos.at(-1).caption; };
    assert.match(await sayPhoto('8'), /^Kho chung\. Chưa có màn hình Thủ kho nào đang mở, phiếu nằm chờ ở trang Dự án\.\n\nPhiếu này của dự án nào\? \(sau phiếu này còn 1 phiếu nữa\)/);
    // Giống nhiều dự án thì không tự đoán.
    assert.match(await say('máy'), /^Ý bạn là dự án nào\?\n1\. Máy đóng gói( 2)?\n2\. Máy đóng gói( 2)?\nNhắn số/);
    assert.match(await sayPhoto('99'), /không có số 99/);
    assert.match(await sayPhoto('máy cắt'), /App không có dự án nào giống "máy cắt"\. Dự án mới thì tạo trong app trước/);
    assert.equal(await say('mdg2'), 'Dự án Máy đóng gói 2. Chưa có màn hình Thủ kho nào đang mở, phiếu nằm chờ ở trang Dự án.\n\nPhiếu này của dự án nào?'.concat(k.sent.at(-1).text.slice(k.sent.at(-1).text.indexOf('\n1.'))));
    assert.match(await say('đổi sang băng tải'), /^Đã chuyển phiếu gửi lúc .+ sang dự án Băng tải kiểm tra\./);
    assert.equal(await say('bỏ'), 'Đã bỏ phiếu này, app không giữ ảnh nữa.');
    assert.deepEqual((await ask(S1)).list.map((x) => x.project), ['', 'Băng tải kiểm tra']);
    assert.match(await say('chào'), /^Chụp phiếu giao hàng gửi vào đây/);
  } finally { await close(); }
});

test('tên dự án viết kèm ảnh, ảnh gửi trùng, ảnh nhỏ, PDF, HEIC, ảnh tải không được', async () => {
  const { k, files, call, send, ask, say, close } = await start();
  try {
    const data = png(1200, 1600, 'trùng');
    assert.equal(await send('máy đóng gói', { data }), 'Đã nhận. Dự án Máy đóng gói. Chưa có màn hình Thủ kho nào đang mở, phiếu nằm chờ ở trang Dự án.');
    assert.match(await send('máy đóng gói 2', { data }), /^Ảnh này đã gửi lúc .+, đang chờ ở dự án Máy đóng gói\. Tôi không nhận lại\.$/);
    assert.match(await send(null, { data: png(720, 960) }), /^Đã nhận\. Ảnh hơi nhỏ \(720 x 960\), app có thể đọc sai\./);
    assert.equal((await call('GET', '/api/zalo-kho')).data.last.small, true);
    await say('kho chung');
    files.set('https://anh-zalo.example/p.pdf', Buffer.from('%PDF-1.7 thử'));
    const file = (url, name) => k.tell('', { from: keeper, event: 'message.file.received', file: { url, name } });
    assert.match(await file('https://anh-zalo.example/p.pdf', 'phieu.pdf'), /^Đã nhận\./);
    await say('robot');
    files.set('https://anh-zalo.example/h', Buffer.from('000000186674797068656963', 'hex'));
    assert.match(await file('https://anh-zalo.example/h', 'IMG_1.HEIC'), /HEIC/);
    files.set('https://anh-zalo.example/x', Buffer.from('chữ'));
    assert.match(await file('https://anh-zalo.example/x', 'a.txt'), /chỉ nhận ảnh chụp phiếu hoặc file PDF/);
    assert.match(await k.tell('', { from: keeper, event: 'message.image.received', photo: 'https://khong-co.example/1' }), /không tải được ảnh này từ Zalo nên app chưa có phiếu/);
    assert.deepEqual((await ask(S1)).list.map((x) => [x.project, x.pdf, x.small]), [['Máy đóng gói', false, false], ['', false, true], ['Robot Mitsubishi', true, false]]);
    // Bỏ phiếu rồi thì gửi lại đúng ảnh đó được nhận.
    await call('DELETE', '/api/kho/slips/1');
    assert.match(await send('máy đóng gói', { data }), /^Đã nhận\./);
  } finally { await close(); }
});

test('chỉ tài khoản đã ghép gửi được, ghép nhiều thủ kho, mỗi người một hàng chờ; hai bot không dùng chung khóa', async () => {
  const { z, k, call, send, say, join, close } = await start();
  try {
    const other = { id: 'anh-ba', display_name: 'Anh Ba' };
    await send(null, { from: other, count: 0 });
    await wait(120);
    assert.equal(k.sent.length, 1, 'người lạ: không trả lời, không lưu');
    await join(other);
    assert.deepEqual((await call('GET', '/api/zalo-kho')).data.owners.map((o) => o.name), ['Chị Hà', 'Anh Ba']);
    await send(); await send(null, { from: other });
    assert.match(await say('mdg', { from: other }), /^Dự án Máy đóng gói\./);
    assert.match(await say('robot'), /^Dự án Robot Mitsubishi\./);
    const [first] = (await call('GET', '/api/zalo-kho')).data.owners;
    const left = (await call('POST', '/api/zalo-kho/unpair', { at: first.at })).data;
    assert.deepEqual(left.owners.map((o) => o.name), ['Anh Ba']);
    assert.equal(JSON.stringify(left).includes('khoa-bot'), false);
    // Khóa của bot này không dùng cho bot kia, và bot đặt hàng vẫn chạy riêng.
    assert.match((await call('PUT', '/api/zalo', { key: KEEPER_TOKEN })).data.error, /đang dùng cho Nhận phiếu cho Thủ kho/);
    assert.equal((await call('PUT', '/api/zalo', { key: TOKEN })).data.ready, true);
    assert.match((await call('PUT', '/api/zalo-kho', { key: TOKEN })).data.error, /đang dùng cho Đặt hàng qua Zalo/);
    const { data } = await call('POST', '/api/zalo/pair', { header: {} });
    assert.match(await z.tell(data.pairing.code), /Đã ghép với app mua hàng/);
    assert.match(await z.tell('2 aptomat A9F74210, dự án Máy đóng gói', { from: ME }), /Phiếu nháp/);
  } finally { await close(); }
});

test('nhiều màn hình: chỉ một máy mở; đang bận thì chờ; đóng mà chưa nhập thì không tự mở lại; máy tắt thì nhả phiếu', () => {
  let now = 1e12;
  const db = new DatabaseSync(':memory:');
  const slips = createSlipInbox({ db, dir: mkdtempSync(path.join(tmpdir(), 'dnmh-phieu-')), clock: () => now });
  const add = (n) => slips.add({ data: Buffer.from(`${n}`), info: { type: 'png', w: 1, h: 1 }, senderId: 'x', sender: 'X', at: now }).slip.id;
  const [a, b] = [add(1), add(2)];
  assert.equal(slips.ready(), 'none');
  slips.place(a, 'P');
  slips.screen(S2, { idle: 100, busy: true });
  assert.equal(slips.ready(), 'busy');
  assert.equal(slips.screen(S1, { idle: 5000, hidden: true }), a, 'máy kia đang bận nên máy này mở');
  slips.place(b, 'P');
  assert.equal(slips.screen(S1, { hold: a, busy: true }), null, 'đang nhập phiếu a thì không mở thêm');
  assert.equal(slips.screen(S2, { idle: 100 }), b);
  assert.throws(() => slips.take(a, S2), /đang mở ở máy khác/);
  slips.leave(a, S1);
  assert.equal(slips.screen(S1), null, 'đã để lại sau thì không tự mở');
  slips.leave(b, S2);
  const c = add(3);
  slips.screen(S2, { idle: 9000 });
  slips.place(c, '');
  assert.equal(slips.screen(S2, { idle: 9000 }), null, 'S1 vừa dùng gần hơn');
  assert.equal(slips.screen(S1, { idle: 10 }), c);
  // S1 mất hẳn (sập máy) thì máy khác mở được.
  now += 60_000; assert.equal(slips.screen(S2), null);
  now += 40_000; assert.equal(slips.screen(S2), c);
  // Bot đã đưa danh sách theo số: đổi tên thì số đó vẫn chỉ đúng dự án.
  const [asked] = slips.waiting();
  slips.asked(asked.id, ['P', 'Khác', '']);
  slips.moveProject('khac', 'Khác 2');
  assert.deepEqual(slips.waiting().find((x) => x.id === asked.id).options, ['P', 'Khác 2', '']);
  slips.moveProject('p', null);
  assert.deepEqual(slips.waiting().map((x) => x.project), [null, null, '']);
});

test('tắt app mở lại vẫn còn phiếu và câu hỏi; không trả lời thì nhắc đúng một lần; đổi tên, xóa dự án thì phiếu đi theo', async () => {
  let now = Date.now();
  const first = await start({ clock: () => now });
  const { dataDir } = first;
  await first.send(null, { date: now });
  await first.close();
  const { k, call, close } = await open({ dataDir, clock: () => now, delays: { slips: 40, remind: 30 } });
  try {
    await wait(100);
    assert.equal(k.sent.length, 0);
    now += 16 * 60_000;
    await wait(150);
    assert.deepEqual(k.sent.map((x) => x.text), ['Còn 1 phiếu chưa có dự án. Nhắn số hoặc tên dự án. Bạn cũng chọn được trong app, ở trang Dự án.']);
    assert.match(await k.tell('robot', { from: keeper }), /^Dự án Robot Mitsubishi/);
    await call('PUT', '/api/projects', { name: 'Robot Mitsubishi', newName: 'Robot hàn' });
    const list = async () => (await call('GET', `/api/kho/slips?screen=${S1}&busy`)).data.list.map((x) => x.project);
    assert.deepEqual(await list(), ['Robot hàn']);
    await call('DELETE', '/api/projects', { name: 'Robot hàn' });
    assert.deepEqual(await list(), [null]);
    assert.equal((await call('POST', '/api/kho/slips/1/project', { project: 'Không có' })).status, 404);
    assert.equal((await call('POST', '/api/kho/slips/1/project', { project: 'may dong goi' })).data.project, 'Máy đóng gói');
    // Bản sao lưu không mang theo khóa bot.
    await call('POST', '/api/backups', {});
    const { data: { dir, items } } = await call('GET', '/api/backups');
    const copy = new DatabaseSync(path.join(dir, items[0].name), { readOnly: true });
    assert.equal(copy.prepare("SELECT COUNT(*) AS n FROM meta WHERE key='zaloKho'").get().n, 0);
    copy.close();
    // Khôi phục bản sao lưu thì phiếu đang chờ và bot giữ như hiện tại.
    await call('POST', '/api/backups/restore', { name: items[0].name });
    assert.deepEqual([await list(), (await call('GET', '/api/zalo-kho')).data.ready], [['Máy đóng gói'], true]);
    assert.ok(existsSync(path.join(dataDir, 'phieu-zalo')));
  } finally { await close(); }
});

test('đã bật đăng nhập: chỉ thủ kho xem được phiếu chờ, chỉ quản trị cài bot', async () => {
  const { call, close, send, say } = await start();
  try {
    await call('POST', '/api/auth/setup', { username: 'sep', name: 'Sếp', password: 'mat-khau-1' });
    assert.match(await send(), /Zalo thủ kho trong app và ghép lại/, 'mã ghép lấy từ lúc chưa có đăng nhập thì không dùng nữa');
    await call('POST', '/api/users', { username: 'mua', name: 'Mua', roles: ['buy'], password: 'mat-khau-2' });
    await call('POST', '/api/users', { username: 'kho', name: 'Kho', roles: ['stock'], password: 'mat-khau-3' });
    await call('POST', '/api/auth/login', { username: 'mua', password: 'mat-khau-2' });
    assert.deepEqual([(await call('GET', `/api/kho/slips?screen=${S1}`)).status, (await call('GET', '/api/zalo-kho')).status], [403, 403]);
    await call('POST', '/api/auth/login', { username: 'kho', password: 'mat-khau-3' });
    assert.deepEqual([(await call('GET', `/api/kho/slips?screen=${S1}`)).status, (await call('GET', '/api/zalo-kho')).status, (await call('GET', '/api/kho/slips')).status], [200, 403, 400]);
    assert.ok(say);
  } finally { await close(); }
});
