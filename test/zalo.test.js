import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../server.js';
import { splitText } from '../lib/zalo.js';
import { readChange, readCode, readPick, readPlain, readQty, readRemove, readSwap } from '../lib/zalo-words.js';
import { readAsk } from '../lib/zalo-ask.js';

const TOKEN = '123456:khoa-bot-rat-bi-mat';
const ME = { id: 'zalo-cua-toi', display_name: 'Nhất' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Máy chủ Zalo giả chạy thật qua HTTP, trả lời đúng dạng trong tài liệu: 408 khi hết giờ chờ, mỗi lần một sự kiện, file gửi bằng multipart. */
async function fakeZalo() {
  const z = { sent: [], files: [], photos: [], calls: [], inbox: [], fail: {}, waiters: [], now: Date.now(), hook: '' };
  const push = (body) => { const w = z.waiters.shift(); if (w) w(body); else z.inbox.push(body); };
  const server = http.createServer(async (req, res) => {
    const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url) || [];
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const type = req.headers['content-type'] || '';
    const answer = (x) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    z.calls.push(method);
    if (token !== TOKEN) return answer({ ok: false, error_code: 401, description: `Unauthorized ${token}` });
    if (z.fail[method]) return answer({ ok: false, error_code: z.fail[method], description: 'lỗi giả' });
    const body = type.startsWith('multipart/') ? await new Response(raw, { headers: { 'content-type': type } }).formData() : JSON.parse(raw.toString() || '{}');
    z.now += 10;
    if (method === 'getMe') return answer({ ok: true, result: { id: '99', account_name: 'bot.abc', account_type: 'BASIC', display_name: 'Bot Mua Hàng' } });
    if (method === 'getWebhookInfo') return answer({ ok: true, result: { url: z.hook } });
    if (method === 'sendMessage') { assert.ok(body.text.length >= 1 && body.text.length <= 2000); z.sent.push({ to: body.chat_id, text: body.text }); return answer({ ok: true, result: { message_id: `s${z.sent.length}`, date: z.now } }); }
    if (method === 'sendChatAction') return answer({ ok: true });
    if (method === 'sendFile') { const f = body.get('file'); z.files.push({ to: body.get('chat_id'), name: body.get('file_name'), own: f.name, caption: body.get('caption'), data: Buffer.from(await f.arrayBuffer()) }); return answer({ ok: true, result: { message_id: 'f', date: z.now } }); }
    if (method === 'sendPhoto') { const f = body.get('photo'); const data = Buffer.from(await f.arrayBuffer()); assert.ok(data.length > 100 && /^image\/(jpeg|png)$/.test(f.type)); z.photos.push({ caption: body.get('caption'), name: f.name, before: z.sent.length }); return answer({ ok: true, result: { message_id: 'p', date: z.now } }); }
    if (method === 'getUpdates') {
      if (z.inbox.length) return answer({ ok: true, result: z.inbox.shift() });
      const got = await new Promise((r) => { z.waiters.push(r); res.on('close', () => { z.waiters = z.waiters.filter((x) => x !== r); }); setTimeout(() => { z.waiters = z.waiters.filter((x) => x !== r); r(null); }, 300).unref(); });
      return answer(got ? { ok: true, result: got } : { ok: false, error_code: 408, description: 'Request timeout' });
    }
    return answer({ ok: false, error_code: 404 });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  let n = 0;
  /** Nhắn cho bot và chờ bot trả lời xong (count tin hoặc file). count = 0: chỉ gửi. */
  z.tell = async (text, { from = ME, chat = 'PRIVATE', event = 'message.text.received', date, count = 1, id, photo } = {}) => {
    const before = z.sent.length + z.files.length;
    z.now += 10;
    push({ event_name: event, message: { message_id: id || `m${n += 1}`, date: date ?? z.now, message_type: 'CHAT_TEXT', from: { is_bot: false, ...from }, chat: { id: from.id, chat_type: chat }, ...(text !== null && { [photo ? 'caption' : 'text']: text }), ...(photo && { photo_url: photo }) } });
    for (let i = 0; i < 300 && z.sent.length + z.files.length < before + count; i += 1) await wait(10);
    assert.equal(z.sent.length + z.files.length >= before + count, true, `bot không trả lời: ${text}`);
    return z.sent.at(-1)?.text;
  };
  z.base = () => `http://127.0.0.1:${server.address().port}`;
  z.close = () => { server.closeAllConnections(); server.close(); };
  return z;
}

async function open({ clock, dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-zalo-')) } = {}) {
  const z = await fakeZalo();
  const ai = { inputs: [], answers: [] };
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://bot-api.zaloplatforms.com')) return fetch(String(url).replace('https://bot-api.zaloplatforms.com', z.base()), init);
    if (String(url).startsWith('https://anh-zalo.example/')) return new Response(PNG, { headers: { 'Content-Type': 'image/png' } });
    if (!String(url).includes('generativelanguage')) return new Response('', { status: 404 });
    ai.inputs.push(JSON.parse(init.body).input);
    const next = ai.answers.length > 1 ? ai.answers.shift() : ai.answers[0];
    if (next instanceof Response) return next.clone();
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ reply: '', items: [], ask: [], plan: [], ...next }) }] }] });
  };
  const app = createApp({ dataDir, fetchImpl, zaloOptions: { web: { resolve: async () => [{ address: '203.0.113.9' }] }, delays: { again: 5, first: 20, most: 50, morning: 40 }, ...(clock && { clock }) } });
  await new Promise((r) => { app.listen(0, '127.0.0.1', r); });
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(`http://127.0.0.1:${app.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    cookie = (r.headers.get('set-cookie') || cookie).split(';')[0];
    return { status: r.status, data: await r.json() };
  };
  const join = async (header = { requester: 'Anh Kỹ', department: 'Điện' }) => {
    await call('PUT', '/api/zalo', { key: TOKEN });
    const { data } = await call('POST', '/api/zalo/pair', { header });
    await z.tell(data.pairing.code);
  };
  return { z, ai, call, join, dataDir, say: (...list) => { ai.answers = list; ai.inputs.length = 0; }, close: async () => { app.closeAllConnections(); await new Promise((r) => { app.close(r); }); z.close(); } };
}
const item = (x) => ({ id: 0, want: '', name: '', brand: '', code: '', spec: '', unit: 'cái', qty: 1, why: '', ...x });
const byCode = async (call, code) => (await call('GET', '/api/catalog')).data.flatMap((d) => d.variants.map((v) => ({ d, v }))).find((x) => x.v.code === code);

test('Zalo: khóa sai thì không lưu, khóa đúng thì không bao giờ trả về trình duyệt', async () => {
  const { z, call, close } = await open();
  try {
    assert.equal((await call('GET', '/api/zalo')).data.ready, false);
    const bad = await call('PUT', '/api/zalo', { key: '999:khoa-sai-hoan-toan' });
    assert.equal(bad.status, 400);
    assert.equal(JSON.stringify(bad.data).includes('khoa-sai'), false);
    assert.equal((await call('PUT', '/api/zalo', { key: 'a b/../c' })).status, 400);
    z.hook = 'https://he-thong-khac.example';
    assert.equal((await call('PUT', '/api/zalo', { key: TOKEN })).status, 409);
    z.hook = '';
    const { data } = await call('PUT', '/api/zalo', { key: TOKEN });
    assert.deepEqual([data.ready, data.bot, data.owner], [true, 'Bot Mua Hàng', null]);
    assert.equal(JSON.stringify(data).includes('bi-mat'), false);
    assert.equal((await call('PUT', '/api/zalo', { key: '' })).data.ready, false);
  } finally { await close(); }
});

test('Zalo: chỉ ghép tài khoản nhắn đúng mã, người lạ và nhóm bị bỏ qua', async () => {
  const { z, call, say, ai, close } = await open();
  try {
    say({ reply: 'Chào.' });
    await call('PUT', '/api/zalo', { key: TOKEN });
    await z.tell('đặt 2 aptomat', { from: { id: 'la', display_name: 'Lạ' }, count: 0 });
    const { data } = await call('POST', '/api/zalo/pair', { header: { requester: 'Anh Kỹ', la: 'x' } });
    assert.match(data.pairing.code, /^\d{6}$/);
    const wrong = data.pairing.code === '111111' ? '222222' : '111111';
    await z.tell(wrong, { from: { id: 'la' }, count: 0 });
    await z.tell(data.pairing.code, { from: { id: 'nhom' }, chat: 'GROUP', count: 0 });
    await wait(80);
    assert.equal((await call('GET', '/api/zalo')).data.owner, null);
    assert.equal(z.sent.length, 0);
    assert.match(await z.tell(` ${data.pairing.code.slice(0, 3)} ${data.pairing.code.slice(3)}`), /Đã ghép/);
    const now = (await call('GET', '/api/zalo')).data;
    assert.deepEqual([now.owner.name, now.owner.header, now.pairing], ['Nhất', { requester: 'Anh Kỹ' }, null]);
    // Mã đã dùng thì người khác nhắn lại cũng vô ích.
    await z.tell(data.pairing.code, { from: { id: 'la' }, count: 0 });
    await z.tell('đồng ý', { from: { id: 'la' }, count: 0 });
    await wait(80);
    assert.equal(z.sent.length, 1);
    assert.equal(ai.inputs.length, 0);
    assert.equal((await call('GET', '/api/zalo')).data.owner.name, 'Nhất');
    // Đoán mã nhiều lần thì mã bị hủy.
    const again = (await call('POST', '/api/zalo/pair', {})).data.pairing.code;
    for (let i = 0; i < 10; i += 1) await z.tell(String((Number(again) + 1 + i) % 1e6).padStart(6, '0'), { from: { id: 'la' }, count: 0 });
    await wait(150);
    const voided = (await call('GET', '/api/zalo')).data;
    assert.equal(voided.pairing, null);
    assert.match(voided.error, /quá nhiều mã sai/);
  } finally { await close(); }
});

test('Zalo: nhắn món, xem nháp, đồng ý, nhận file Excel đúng form và đúng tên', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    const { v } = await byCode(call, 'A9F74210');
    say({ reply: 'Đây là bản nháp.', plan: [{ type: 'request', project: 'Máy đóng gói', due: '2026-12-30', contract: '12345', items: [item({ id: v.id, want: '2 aptomat A9F74210', name: 'Aptomat', code: 'A9F74210', qty: 2 }), item({ want: '5 nút nhấn đỏ XYZ', name: 'Nút nhấn đỏ XYZ', qty: 5 })] }] });
    assert.match(await z.tell('Dự án Máy đóng gói PO 12345: 2 aptomat A9F74210, 5 nút nhấn đỏ XYZ, cần ngày 30/12'), /^Món 2: app không có đúng "nút nhấn đỏ XYZ"\. Gần giống có:/);
    const draft = await z.tell('bỏ qua');
    assert.match(draft, /BẢN NHÁP, chưa ghi vào app/);
    assert.match(draft, /Dự án: Máy đóng gói \(dự án mới\)\nCần ngày: 30\/12\/2026\nMã PO: 12345\nNgười đề nghị: Anh Kỹ/);
    assert.match(draft, /1\. 2 Cái × .*A9F74210/);
    assert.match(draft, /2\. 5 Cái × Nút nhấn đỏ XYZ \(chưa có trong danh mục\)/);
    assert.match(ai.inputs[0], /HÔM NAY: \d{4}-\d\d-\d\d/);
    assert.match(ai.inputs[0], /đang nhắn qua Zalo/);
    assert.equal(ai.inputs[0].includes(TOKEN), false);
    assert.equal((await call('GET', '/api/requests')).data.length, 0, 'chưa đồng ý thì chưa ghi');
    await z.tell('Đồng ý!');
    const [f] = z.files;
    const { data: [r] } = await call('GET', '/api/requests');
    const { data: full } = await call('GET', `/api/requests/${r.id}`);
    const [y, m, d] = full.header.date.split('-');
    assert.deepEqual([f.to, f.name, f.own], [ME.id, `DNMH ${d}${m}${y.slice(2)} Máy đóng gói PO12345.xlsx`, f.name]);
    assert.match(f.caption, new RegExp(`Đã tạo phiếu #${r.id} với 2 món, đang soạn`));
    assert.deepEqual([full.header.project, full.header.requester, full.header.department, full.header.deliveryDate, full.header.type, Boolean(full.sentAt)], ['Máy đóng gói', 'Anh Kỹ', 'Điện', '2026-12-30', 'Mua theo dự án', false]);
    assert.deepEqual(full.lines.map((l) => [l.code, l.qty, l.variantId, Boolean(l.sid)]), [['A9F74210', 2, v.id, true], ['', 5, null, false]]);
    // File gửi qua Zalo phải đọc lại được bằng chính app và là form không có giá.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(f.data);
    const words = [];
    wb.worksheets[0].eachRow((row) => row.eachCell((c) => words.push(String(c.value ?? ''))));
    assert.ok(words.includes('A9F74210') && words.some((t) => t.includes('PHIẾU ĐỀ NGHỊ')));
    assert.equal(words.some((t) => /Đơn giá/.test(t)), false);
    const [log] = (await call('GET', '/api/ai/log')).data;
    assert.match(log.note, /Qua Zalo/);
    assert.equal(log.done.length, 1);
    // Đồng ý lần nữa không tạo thêm phiếu; xin lại file thì gửi lại.
    assert.match(await z.tell('đồng ý'), /Không có bản nháp nào/);
    await z.tell('gửi lại file');
    await z.tell(`gửi file phiếu ${r.id}`);
    assert.equal(z.files.length, 3);
    assert.match(await z.tell('gửi file phiếu 999'), /Không có phiếu #999/);
    assert.equal((await call('GET', '/api/requests')).data.length, 1);
  } finally { await close(); }
});

test('Zalo: món có nhiều loại thì đưa mã để chọn, hỏi từng câu một; sửa và bỏ bản nháp', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await call('POST', '/api/devices', { name: 'Biến áp thử', unit: 'Cái', variants: [{ brand: 'Hãng A', code: 'BA-100', spec: '100VA' }, { brand: 'Hãng B', code: 'BA-200', spec: '200VA' }] });
    await join();
    const a = await byCode(call, 'BA-100');
    const b = await byCode(call, 'BA-200');
    // AI tự chọn một loại trong khi có hai loại cùng khớp: vẫn phải hỏi.
    say({ items: [item({ id: a.v.id, want: 'biến áp thử', need: 'biến áp thử', name: 'Biến áp thử', code: 'BA-100', qty: 0 })] });
    const first = await z.tell('đặt biến áp thử');
    assert.match(first, /^"biến áp thử" có 2 loại, bạn lấy số nào\?\n\n1\. .*BA-100.*\n2\. .*BA-200.*\n0\. Không có loại đúng/s);
    assert.match(await z.tell('ok'), /Còn câu này nữa/);
    assert.match(await z.tell('9'), /Chỉ có số 1 đến 2/);
    assert.match(await z.tell('lấy cái thứ 2'), /^Đã chọn Biến áp thử BA-200\.\n\nCần mấy cái Biến áp thử BA-200\?$/);
    assert.match(await z.tell('3'), /^Phiếu này cho dự án nào\?/);
    const draft = await z.tell('Máy B');
    assert.match(draft, /BẢN NHÁP.*Dự án: Máy B \(dự án mới\).*1\. 3 Cái × Biến áp thử · Hãng B · BA-200/s);
    assert.equal(ai.inputs.length, 1, 'chọn mã, số lượng, dự án không tốn lượt AI');
    assert.match(await z.tell('thêm 3 cái nữa'), /1\. 6 Cái × .*BA-200/);
    assert.match(await z.tell('à lấy cái đầu tiên'), /BA-/);
    assert.match(await z.tell('lấy cái thứ 1'), /1\. 6 Cái × .*BA-100/);
    assert.match(await z.tell('lấy cái thứ 2'), /1\. 6 Cái × .*BA-200/);
    // Sửa đầu phiếu mà AI không trả món: giữ các món cũ. Mã đã chọn thì không hỏi lại.
    say({ plan: [{ type: 'request', project: 'Máy C', items: [] }] });
    assert.match(await z.tell('đổi sang dự án Máy C'), /Dự án: Máy C.*6 Cái × Biến áp thử/s);
    assert.equal(ai.inputs.length, 0);
    say({ plan: [{ type: 'request', due: '2027-01-05', items: [] }] });
    assert.match(await z.tell('cần hàng ngày 5/1 nha'), /Dự án: Máy C.*Cần ngày: 05\/01\/2027.*6 Cái × Biến áp thử · Hãng B · BA-200/s);
    assert.match(ai.inputs[0], /BA-200/);
    say({ items: [item({ id: b.v.id, want: 'biến áp thử', name: 'Biến áp thử', code: 'BA-200', qty: 4 })] });
    assert.match(await z.tell('tính lại còn 4 thôi nha bạn'), /Dự án: Máy C.*1\. 4 Cái × Biến áp thử · Hãng B · BA-200/s);
    // "đồng ý" gửi trước khi bản nháp mới tới nơi thì không tính.
    assert.match(await z.tell('đồng ý', { date: z.now - 5000 }), /xem lại rồi trả lời/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
    assert.match(await z.tell('bỏ'), /chưa ghi gì/);
    assert.match(await z.tell('đồng ý'), /Không có bản nháp/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
  } finally { await close(); }
});

/** Hai động cơ, hai driver và cáp MOONS để thử mua cả bộ. Mã trong bài thử là mã giả. */
async function addMoons(call, mated = true) {
  const { data: cards } = await call('POST', '/api/devices', { name: 'Bộ servo thử', category: 'Servo motor', unit: 'Cái', variants: [
    { label: 'Động cơ servo', brand: 'MOONS', code: 'THU-M400', spec: '400W có phanh' }, { label: 'Động cơ servo', brand: 'MOONS', code: 'THU-M750', spec: '750W có phanh' }, { label: 'Động cơ servo', brand: 'MOONS', code: 'THU-M751', spec: '750W không phanh' },
    { label: 'Driver servo', brand: 'MOONS', code: 'THU-D400', spec: '400W' }, { label: 'Driver servo', brand: 'MOONS', code: 'THU-D750', spec: '750W' }, { label: 'Cáp encoder servo', brand: 'MOONS', code: 'THU-C1', spec: '5m' }] });
  const card = (Array.isArray(cards) ? cards : (await call('GET', '/api/catalog')).data).find((d) => d.name === 'Bộ servo thử');
  if (!mated) return card;
  const sid = (code) => card.variants.find((v) => v.code === code).sid;
  const r = await call('PUT', `/api/devices/${card.id}`, { ...card, variants: card.variants.map((v) => (/THU-M/.test(v.code) ? { ...v, mates: { Driver: sid(v.code === 'THU-M400' ? 'THU-D400' : 'THU-D750'), 'Cáp encoder': sid('THU-C1') } } : v)) });
  assert.ok(r.status < 300, JSON.stringify(r.data));
  return card;
}

test('Zalo: "1 bộ driver và động cơ moon" là mua cả bộ, lọc theo công suất và phanh, thêm bộ nữa thì cộng dồn', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await addMoons(call);
    await call('POST', '/api/projects', { name: 'Máy A' });
    await join();
    say({ items: [item({ want: '1 bộ driver và động cơ moon', need: 'bộ động cơ servo và driver MOONS', set: true, name: 'Bộ servo MOONS', unit: 'bộ', qty: 1 })] });
    const ask = await z.tell('mua 1 bộ driver và động cơ moon');
    assert.match(ask, /có 3 loại, bạn lấy số nào\?/);
    assert.match(ask, /1\. Bộ servo 400W có phanh · MOONS THU-M400 \+ driver THU-D400 \+ cáp/);
    assert.match(ask, /lọc: 400W, 750W, có phanh, không phanh/);
    assert.match(await z.tell('loại 750w'), /có 2 loại.*THU-M750.*THU-M751/s);
    const chosen = await z.tell('ko phanh');
    assert.match(chosen, /^Đã chọn Bộ servo 750W không phanh THU-M751\.\n\nPhiếu này cho dự án nào\?\n1\. Máy A/);
    const draft = await z.tell('1');
    assert.match(draft, /1\. 1 Bộ × Bộ servo 750W không phanh\n   • .*THU-M751.*\n   • .*THU-D750.*\n   • .*THU-C1/);
    assert.match(await z.tell('đổi sang loại có phanh'), /Bộ servo 750W có phanh\n   • .*THU-M750/);
    assert.equal(/THU-C1/.test(await z.tell('bỏ cáp')), false);
    assert.match(await z.tell('thêm cáp'), /THU-C1/);
    assert.match(await z.tell('lấy 2 bộ'), /1\. 2 Bộ ×/);
    assert.equal(ai.inputs.length, 1);
    await z.tell('ok');
    const { data: [r] } = await call('GET', '/api/requests');
    const lines = async () => (await call('GET', `/api/requests/${r.id}`)).data.lines;
    const got = await lines();
    assert.deepEqual(got.map((l) => [l.code, l.qty, Boolean(l.lead), l.set === got[0].set && Boolean(l.set)]), [['THU-M750', 2, true, true], ['THU-D750', 2, false, true], ['THU-C1', 2, false, true]]);
    assert.match(z.files[0].caption, /với 1 món/);
    // Ngay sau đó "thêm 1 bộ nữa": AI được nhắc phiếu vừa ghi, app không hỏi lại mã.
    const lead = got[0].variantId;
    say({ reply: 'không được gọi' });
    assert.match(await z.tell('thêm 1 bộ nữa'), /Thêm vào phiếu #\d+ · Máy A\n.*1\. 1 Bộ × Bộ servo 750W có phanh/s);
    assert.equal(ai.inputs.length, 0);
    await z.tell('đồng ý');
    assert.deepEqual((await lines()).map((l) => [l.code, l.qty]), [['THU-M750', 3], ['THU-D750', 3], ['THU-C1', 3]]);
    say({ plan: [{ type: 'add', request: r.id, items: [item({ id: lead, want: 'thêm một bộ y vậy', need: 'bộ servo MOONS 750W có phanh', set: true, name: 'Bộ servo', code: 'THU-M750', qty: 1 })] }] });
    assert.match(await z.tell('phiếu đó thêm một bộ y vậy'), /Thêm vào phiếu .*1\. 1 Bộ × Bộ servo 750W có phanh/s);
    assert.match(ai.inputs[0], /App đã ghi xong phiếu/);
    await z.tell('đồng ý');
    assert.deepEqual((await lines()).map((l) => [l.code, l.qty]), [['THU-M750', 4], ['THU-D750', 4], ['THU-C1', 4]]);
  } finally { await close(); }
});

test('Zalo: hãng chưa có trong danh mục thì nói rõ, đưa loại của hãng khác, cho tự gõ mã; không bịa mã', async () => {
  const { z, call, say, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    // AI bịa mã không có trong lời người dùng: app bỏ mã đó.
    say({ items: [item({ want: '1 bo driver va dong co moon', need: 'bộ động cơ servo và driver MOONS', set: true, name: 'Bộ servo MOONS', brand: 'MOONS', code: 'MA-BIA-999', qty: 1 })] });
    const ask = await z.tell('dat 1 bo driver va dong co moon');
    assert.match(ask, /App chưa có mã MOONS nào\. Cùng loại có của hãng khác:/i);
    assert.match(ask, /0\. Không có loại đúng, tôi tự nhập mã MOONS/);
    assert.equal(ask.includes('MA-BIA'), false);
    assert.match(await z.tell('xem thêm'), /Hết rồi|1\. /);
    assert.match(await z.tell('0'), /mã động cơ và mã driver, cách nhau bằng dấu phẩy/);
    assert.match(await z.tell('SM-THU-01, SD-THU-02'), /dự án nào/);
    const draft = await z.tell('bỏ qua');
    assert.match(draft, /1 Bộ × Bộ servo MOONS \(có mã chưa có trong danh mục\)\n   • Động cơ servo · MOONS · SM-THU-01\n   • Driver servo · MOONS · SD-THU-02/);
    await z.tell('chốt');
    const { data: [r] } = await call('GET', '/api/requests');
    assert.deepEqual((await call('GET', `/api/requests/${r.id}`)).data.lines.map((l) => [l.code, l.brand, l.qty, l.variantId, Boolean(l.set)]), [['SM-THU-01', 'MOONS', 1, null, true], ['SD-THU-02', 'MOONS', 1, null, true]]);
  } finally { await close(); }
});

test('Zalo: động cơ và driver chưa ghi đi với nhau thì hỏi từng món', async () => {
  const { z, call, say, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    for (const [name, brand, codes] of [['Động cơ servo', 'MOONS', ['THU-MA', 'THU-MB']], ['Driver servo', 'MOONS', ['THU-DA', 'THU-DB']]]) await call('POST', '/api/devices', { name: `${name} thử`, unit: 'Cái', variants: codes.map((code) => ({ brand, code, spec: '' })) });
    await join();
    say({ items: [item({ want: '1 bộ driver và động cơ moon', need: 'bộ động cơ và driver MOONS', set: true, name: 'Bộ MOONS', qty: 1 })] });
    assert.match(await z.tell('1 bộ driver và động cơ moon'), /^Món 1: .*THU-MA.*THU-MB/s);
    assert.match(await z.tell('1'), /Món 2: .*THU-DA.*THU-DB/s);
    await z.tell('số 2');
    assert.match(await z.tell('bỏ qua'), /1\. 1 Cái × .*THU-MA\n2\. 1 Cái × .*THU-DB\n\nDanh mục chưa ghi driver nào đi với động cơ này/);
  } finally { await close(); }
});

test('Zalo: gửi kèm ảnh của từng mã, món hay mua và mã đã mua trong dự án đứng trước; tắt ảnh được', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    const { data } = await call('GET', '/api/catalog');
    const [one, two] = [...new Set(data.flatMap((d) => d.variants.map((v) => v.image)).filter(Boolean))];
    await call('POST', '/api/devices', { name: 'Biến áp thử', unit: 'Cái', variants: [{ brand: 'Hãng A', code: 'BA-100', image: one }, { brand: 'Hãng A', code: 'BA-150', image: one }, { brand: 'Hãng B', code: 'BA-200', image: two }] });
    const { d, v } = await byCode(call, 'BA-200');
    await call('POST', '/api/requests', { header: { project: 'Máy Bí Mật' }, lines: [{ name: d.name, code: v.code, brand: v.brand, variantId: v.id, deviceId: d.id, qty: 1 }] });
    await join();
    say({ plan: [{ type: 'request', project: 'Máy Bí Mật', items: [item({ want: '2 biến áp', need: 'biến áp', name: 'Biến áp thử', qty: 2 })] }] });
    const ask = await z.tell('dự án Máy Bí Mật 2 biến áp thử');
    assert.match(ask, /1\. .*BA-200.* \(đã mua trong dự án này\)/);
    assert.deepEqual(z.photos.map((p) => p.caption), ['1. Hãng B BA-200', '2, 3. Hãng A BA-100, BA-150'], 'món chung ảnh gửi một lần');
    assert.ok(z.photos.every((p) => p.before === z.sent.length - 1), 'ảnh tới trước câu hỏi');
    // Hỏi thêm khi đang chọn: AI trả lời, app nhắc lại câu hỏi mà không gửi lại ảnh.
    say({ reply: 'Khác nhau ở công suất.' });
    assert.match(await z.tell('khác nhau chỗ nào?'), /^Khác nhau ở công suất\.\n\n.*bạn lấy số nào/s);
    assert.equal(z.photos.length, 2);
    assert.equal(ai.inputs[0].includes('đã mua trong dự án này'), false, 'lịch sử mua không gửi sang AI');
    await z.tell('bỏ');
    assert.equal((await call('PUT', '/api/zalo/photos', { on: false })).data.photos, false);
    say({ items: [item({ want: 'biến áp', need: 'biến áp', name: 'Biến áp thử', qty: 1 })] });
    await z.tell('1 biến áp thử');
    assert.equal(z.photos.length, 2);
    // Gửi ảnh lỗi thì vẫn hỏi được bằng chữ.
    await z.tell('bỏ');
    await call('PUT', '/api/zalo/photos', { on: true });
    z.fail.sendPhoto = 424;
    assert.match(await z.tell('1 biến áp thử'), /bạn lấy số nào/);
  } finally { await close(); }
});

test('Zalo: đọc ảnh tem rồi luôn hỏi lại; mã lạ thì ghi đúng mã đọc được', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    say({ codes: ['A9F74210'], brand: 'Schneider', name: 'Aptomat' });
    const ask = await z.tell('lấy 3 cái này', { event: 'message.image.received', photo: 'https://anh-zalo.example/a.png' });
    assert.match(ask, /^Trên ảnh tôi đọc được: Schneider A9F74210\.\n\n"Mã A9F74210 trên ảnh" là món này phải không\?/);
    assert.equal(ai.inputs[0][1].type, 'image');
    assert.equal(Buffer.from(ai.inputs[0][1].data, 'base64').equals(PNG), true);
    assert.match(await z.tell('đúng rồi'), /dự án nào/);
    assert.match(await z.tell('bỏ qua'), /1\. 3 Cái × .*A9F74210/);
    say({ codes: ['LA-777-X'], brand: 'Hãng lạ', name: 'Cảm biến' });
    assert.match(await z.tell('', { event: 'message.image.received', photo: 'https://anh-zalo.example/b.png' }), /chưa có trong danh mục, đọc sai thì bạn nhắn lại.*Món 2: cần mấy/s);
    assert.match(await z.tell('2'), /2\. 2 .*Cảm biến · Hãng lạ · LA-777-X \(chưa có trong danh mục\)/);
    say({ codes: [], brand: '', name: '' });
    assert.match(await z.tell('', { event: 'message.image.received', photo: 'https://anh-zalo.example/c.png' }), /không đọc được mã nào/);
    const logs = (await call('GET', '/api/ai/log')).data;
    assert.ok(logs.some((l) => l.sent[0]?.what === 'photo'));
  } finally { await close(); }
});

test('Zalo: chưa có khóa AI hoặc hết lượt thì app tự đọc được danh sách đơn giản', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await join();
    const ask = await z.tell('Dự án Máy A: 2 aptomat 2 cuc 10a, 5 nut nhan do');
    assert.match(ask, /^Chưa có khóa AI\. Tôi tự đọc câu này/);
    assert.match(ask, /1\. 2 Cái × .*2P 10A.*\n2\. 5 Cái × .*Màu đỏ/);
    assert.match(await z.tell('thêm 1 bộ servo 750w'), /^Chưa có khóa AI.*Món 3: .*Bộ servo 750W có phanh.*driver/s);
    assert.match(await z.tell('ừm để xem'), /^Tôi chưa hiểu "ừm để xem"\. Chưa có khóa AI\.\n\nMón 3: /);
    await z.tell('bỏ');
    assert.match(await z.tell('nghĩ giúp tôi cần gì cho tủ điện'), /dán khóa.*2 aptomat 2 cực 10A/s);
    const [log] = (await call('GET', '/api/ai/log')).data;
    assert.deepEqual([log.sent, log.note], [[], 'Qua Zalo, app tự đọc']);
    // Google từ chối khuôn trả lời chi tiết thì app hỏi lại bằng khuôn thường.
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    say(new Response('{}', { status: 400 }), { items: [item({ want: '3 rơ le', name: 'Rơ le', qty: 3 })] });
    assert.match(await z.tell('cho tôi 3 rơ le'), /^"rơ le" có 2 loại/);
    assert.equal(ai.inputs.length, 2);
  } finally { await close(); }
});

test('Zalo: thêm vào phiếu đã có thì cộng dồn món trùng, bỏ món không nhắc, gửi lại file mới', async () => {
  const { z, call, say, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    const { d, v } = await byCode(call, 'A9F74210');
    const { data: r } = await call('POST', '/api/requests', { header: { project: 'Máy A', title: 'Tủ chính' }, lines: [{ name: d.name, code: v.code, brand: v.brand, spec: v.spec, variantId: v.id, deviceId: d.id, qty: 3, price: 5000 }] });
    await join();
    say({ plan: [{ type: 'add', request: r.id, items: [item({ id: v.id, want: '2 aptomat A9F74210', name: 'Aptomat', code: 'A9F74210', qty: 2 }), item({ name: 'Món AI tự thêm', qty: 9 })] }] });
    const draft = await z.tell(`thêm 2 aptomat A9F74210 vào phiếu ${r.id}`);
    assert.match(draft, /Thêm vào phiếu Tủ chính/);
    assert.match(draft, /bỏ ra 1 món/);
    await z.tell('đồng ý');
    const { data: full } = await call('GET', `/api/requests/${r.id}`);
    assert.deepEqual(full.lines.map((l) => [l.code, l.qty, l.price]), [['A9F74210', 5, 5000]]);
    assert.match(z.files[0].caption, /Đã thêm 1 món vào phiếu/);
  } finally { await close(); }
});

test('Zalo: lỗi AI, lỗi gửi file, tin không phải chữ, tin trùng đều có câu trả lời rõ', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await join();
    say({ reply: 'x' });
    assert.match(await z.tell('đặt rơ le giúp tôi'), /Chưa có khóa AI.*dán khóa/s);
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    say(new Response('{}', { status: 429 }));
    assert.match(await z.tell('đặt rơ le giúp tôi'), /hết lượt AI/);
    assert.match(await z.tell(null, { event: 'message.image.received' }), /chỉ đọc được tin chữ và ảnh/);
    assert.match(await z.tell(null, { event: 'message.unsupported.received' }), /Zalo không chuyển nội dung/);
    assert.match(await z.tell('xin chào'), /Ví dụ/);
    say({ items: [item({ want: '2 rơ le lạ', name: 'Rơ le lạ', qty: 2 })] });
    await z.tell('đặt 2 rơ le lạ', { id: 'trung' });
    await z.tell('đặt 2 rơ le lạ', { id: 'trung', count: 0 });
    await wait(80);
    assert.equal(ai.inputs.length, 1);
    await z.tell('bỏ qua');
    await z.tell('bỏ qua');
    z.fail.sendFile = 429;
    assert.match(await z.tell('đồng ý'), /Đã tạo phiếu.*Chưa gửi được file Excel: Bot đã hết hạn mức/s);
    z.fail = {};
    await z.tell('gửi lại file');
    assert.equal(z.files.length, 1);
    // Mất mạng rồi có lại thì tự nối tiếp.
    z.fail.getUpdates = 503;
    await wait(700);
    assert.match((await call('GET', '/api/zalo')).data.error, /bảo trì/);
    z.fail = {};
    assert.match(await z.tell('hi'), /Ví dụ/);
    assert.equal((await call('GET', '/api/zalo')).data.error, '');
  } finally { await close(); }
});

test('Zalo: khóa bot không vào bản sao lưu; bật đăng nhập thì bot theo quyền tài khoản đã ghép', async () => {
  const { z, call, say, join, dataDir, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    await call('POST', '/api/backups', {});
    const dir = path.join(dataDir, 'backups');
    for (const f of readdirSync(dir)) assert.equal(readFileSync(path.join(dir, f)).includes('khoa-bot-rat-bi-mat'), false);
    say({ reply: 'Chào bạn.' });
    assert.equal(await z.tell('có gì mới'), 'Chào bạn.');
    await call('POST', '/api/auth/setup', { name: 'Quản trị', username: 'admin', password: 'mat-khau-dai-1' });
    assert.match(await z.tell('có gì mới'), /ghép lại tài khoản/);
    await join();
    assert.equal(await z.tell('có gì mới'), 'Chào bạn.');
    const [log] = (await call('GET', '/api/ai/log')).data;
    assert.equal(log.by, 'Quản trị');
  } finally { await close(); }
});

test('Zalo: hỏi hàng đã về, trễ, chưa đặt thì app tự trả lời, không gửi gì sang AI; nhắc sáng mặc định tắt', async () => {
  let now = new Date();
  now.setHours(7, 0, 0, 0);
  const { z, call, say, ai, join, close } = await open({ clock: () => now.getTime() });
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    say({ reply: 'AI trả lời.' });
    await join();
    assert.match(await z.tell('món nào trễ?'), /Không món nào trễ/);
    const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
    const { data: r } = await call('POST', '/api/requests', { header: { project: 'Máy A', title: 'Tủ chính', deliveryDate: day(-4) }, lines: [
      { name: 'Aptomat', brand: 'Schneider', code: 'APT-1', unit: 'Cái', qty: 5 }, { name: 'Cảm biến', brand: 'Omron', code: 'CB-2', unit: 'Cái', qty: 2, note: 'Đã đặt', deliveryDate: day(2) }, { name: 'Van khí', code: 'VK-3', qty: 4, issued: 3, actualDate: day(-1), deliveryDate: day(30) }] });
    assert.match(await z.tell('phiếu nào chưa đặt'), /Có 1 phiếu đang soạn/);
    await call('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version });
    const late = await z.tell('Món nào trễ?');
    assert.match(late, /Đang trễ hẹn \(1\):\n• Aptomat · Schneider · APT-1: thiếu 5 Cái, hẹn .* \(trễ 4 ngày\), phiếu #\d+, chưa đặt/);
    assert.match(late, /Đến hẹn trong 3 ngày \(1\):\n• Cảm biến · Omron · CB-2/);
    assert.match(await z.tell('dự án Máy A trễ gì'), /Đang trễ hẹn \(1\)/);
    assert.match(await z.tell('dự án Máy B trễ gì'), /Không thấy món nào khớp "may b"/);
    assert.match(await z.tell('hàng nào đã về'), /Đã về trong 14 ngày qua \(1\):\n• Van khí · VK-3: về 3\/4 ngày/);
    assert.match(await z.tell('cảm biến omron về chưa'), /^Đang chờ về \(1\):\n• Cảm biến/);
    assert.match(await z.tell('aptomat về chưa'), /^Chưa đặt \(1\)/);
    assert.match(await z.tell('phiếu nào chưa đặt'), /Phiếu còn món chưa đặt \(1\):\n• Phiếu Tủ chính \(#\d+\), Máy A: 1 món/);
    assert.match(await z.tell('biến tần về chưa'), /Không thấy món nào khớp "bien tan"/);
    assert.equal(ai.inputs.length, 0);
    // Bật cho AI đọc dữ liệu thì câu app không tìm ra mới chuyển sang AI.
    await call('PUT', '/api/ai/data', { on: true });
    assert.equal(await z.tell('biến tần về chưa'), 'AI trả lời.');
    const count = z.sent.length;
    await wait(150);
    assert.equal(z.sent.length, count, 'chưa bật thì không tự nhắn');
    assert.equal((await call('PUT', '/api/zalo/morning', { on: true })).data.morning, true);
    await wait(150);
    assert.equal(z.sent.length, count, 'chưa tới 8 giờ');
    now = new Date(now.getTime() + 2 * 36e5);
    await wait(250);
    assert.equal(z.sent.length, count + 1, 'mỗi ngày một tin');
    assert.match(z.sent.at(-1).text, /Nhắc hàng hôm nay.*Aptomat/s);
  } finally { await close(); }
});

test('Zalo: phân biệt câu hỏi với câu đặt hàng', () => {
  for (const x of ['đặt 2 aptomat hàng chưa về', 'thêm 2 van vì chưa đặt', 'mua 5 rơ le', 'dự án Máy A: 2 aptomat']) assert.equal(readAsk(x), null, x);
  assert.deepEqual([readAsk('phiếu 12 về chưa').request, readAsk('phiếu 12 về chưa').words], [12, []]);
  assert.deepEqual(readAsk('Dự án Máy A trễ gì').words, ['may', 'a']);
  assert.deepEqual(readAsk('hàng nào trễ ạ').words, []);
  assert.deepEqual(readAsk('hàng Omron trễ không?').words, ['omron']);
});

test('Zalo: chia tin dài theo dòng, đọc câu trả lời ngắn', () => {
  const long = Array.from({ length: 200 }, (_, i) => `Dòng ${i} ${'x'.repeat(40)}`).join('\n');
  const parts = splitText(long);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1900));
  assert.equal(parts.join('\n'), long);
  assert.ok(splitText('y'.repeat(5000)).every((p) => p.length <= 1900));
  const at = (t) => readPick(t)?.at ?? null;
  for (const [t, n] of [['2', 1], ['lấy cái thứ 2', 1], ['cái đầu tiên', 0], ['cai cuoi', -1], ['không, lấy cái 3', 2], ['cái thứ hai', 1], ['2 cái', null], ['750W', null], ['bỏ món 2', null], ['bộ 2', 1]]) assert.equal(at(t), n, t);
  assert.equal(readPick('số 2, 3 cái').qty, 3);
  for (const [t, n] of [['5', 5], ['2 cái', 2], ['lấy 5 bộ thôi', 5], ['hai bộ', 2], ['1,5 mét', 1.5], ['750W', 0], ['5 nút nhấn', 0]]) assert.equal(readQty(t)?.qty || 0, n, t);
  assert.deepEqual([readChange('thêm 3 cái nữa'), readChange('bớt 1'), readChange('thêm 3 rơ le')], [3, -1, 0]);
  assert.deepEqual([readRemove('bỏ món 2'), readRemove('bỏ món này'), readRemove('bỏ qua')], [{ at: 1 }, { focus: true }, null]);
  assert.deepEqual([readSwap('đổi sang loại có phanh'), readSwap('lay loai 750w'), readSwap('có phanh')], ['có phanh', '750w', '']);
  for (const [t, code] of [['mã là A9F74210', 'A9F74210'], ['my2n dc24', 'my2n dc24'], ['loai 2 cuc 10a', ''], ['750W', ''], ['động cơ SM06', 'SM06'], ['không có loại nào', '']]) assert.equal(readCode(t), code, t);
  assert.equal(readCode('động cơ SM0602', { strict: true }), '');
  assert.deepEqual(readPlain('Dự án Máy A: 2 aptomat 2 cực, 5 nút nhấn đỏ').items.map((x) => [x.qty, x.name]), [[2, 'aptomat 2 cực'], [5, 'nút nhấn đỏ']]);
  assert.equal(readPlain('mua cho tôi vài cái'), null);
});
