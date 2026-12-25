import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../server.js';
import { splitText } from '../lib/zalo.js';
import { readPicks } from '../lib/zalo-chat.js';
import { readAsk } from '../lib/zalo-ask.js';

const TOKEN = '123456:khoa-bot-rat-bi-mat';
const ME = { id: 'zalo-cua-toi', display_name: 'Nhất' };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Máy chủ Zalo giả chạy thật qua HTTP, trả lời đúng dạng trong tài liệu: 408 khi hết giờ chờ, mỗi lần một sự kiện, file gửi bằng multipart. */
async function fakeZalo() {
  const z = { sent: [], files: [], calls: [], inbox: [], fail: {}, waiters: [], now: Date.now(), hook: '' };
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
  z.tell = async (text, { from = ME, chat = 'PRIVATE', event = 'message.text.received', date, count = 1, id } = {}) => {
    const before = z.sent.length + z.files.length;
    z.now += 10;
    push({ event_name: event, message: { message_id: id || `m${n += 1}`, date: date ?? z.now, message_type: 'CHAT_TEXT', from: { is_bot: false, ...from }, chat: { id: from.id, chat_type: chat }, ...(text !== null && { text }) } });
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
    if (!String(url).includes('generativelanguage')) return new Response('', { status: 404 });
    ai.inputs.push(JSON.parse(init.body).input);
    const next = ai.answers.length > 1 ? ai.answers.shift() : ai.answers[0];
    if (next instanceof Response) return next.clone();
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ reply: '', items: [], ask: [], plan: [], ...next }) }] }] });
  };
  const app = createApp({ dataDir, fetchImpl, zaloOptions: { delays: { again: 5, first: 20, most: 50, morning: 40 }, ...(clock && { clock }) } });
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
    const draft = await z.tell('Dự án Máy đóng gói PO 12345: 2 aptomat A9F74210, 5 nút nhấn đỏ XYZ, cần ngày 30/12');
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

test('Zalo: món có nhiều loại hoặc thiếu số lượng thì phải chọn xong mới đồng ý được; sửa và bỏ bản nháp', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await call('POST', '/api/devices', { name: 'Biến áp thử', unit: 'Cái', variants: [{ brand: 'Hãng A', code: 'BA-100', spec: '100VA' }, { brand: 'Hãng B', code: 'BA-200', spec: '200VA' }] });
    await join();
    const a = await byCode(call, 'BA-100');
    const b = await byCode(call, 'BA-200');
    say({ items: [item({ id: a.v.id, want: 'biến áp thử', name: 'Biến áp thử', code: 'BA-100', qty: 0 })] });
    const draft = await z.tell('đặt biến áp thử');
    assert.match(draft, /Dự án: chưa ghi/);
    assert.match(draft, /1a\).*BA-/);
    assert.match(draft, /1c\) Để nguyên/);
    assert.match(await z.tell('ok'), /Chưa ghi được.*Món 1 có nhiều loại.*Món 1 chưa có số lượng/s);
    assert.match(await z.tell('9a'), /không có món 9/);
    const at = draft.match(/1([ab])\).*BA-200/)[1];
    const fixed = await z.tell(`1${at} 1=3`);
    assert.match(fixed, /1\. 3 Cái × Biến áp thử · Hãng B · BA-200/);
    assert.equal(/1a\)/.test(fixed), false);
    assert.equal(ai.inputs.length, 1, 'chọn mã không tốn lượt AI');
    // Sửa đầu phiếu mà AI không trả món: giữ các món cũ. Mã đã chọn thì không hỏi lại.
    say({ plan: [{ type: 'request', project: 'Máy B', items: [] }] });
    assert.match(await z.tell('dự án Máy B'), /Dự án: Máy B.*3 Cái × Biến áp thử · Hãng B · BA-200/s);
    assert.match(ai.inputs[0], /BA-200/);
    say({ items: [item({ id: b.v.id, want: 'biến áp thử', name: 'Biến áp thử', code: 'BA-200', qty: 4 })] });
    const edited = await z.tell('đổi thành 4 cái');
    assert.match(edited, /Dự án: Máy B.*1\. 4 Cái × Biến áp thử · Hãng B · BA-200/s);
    assert.equal(/1a\)/.test(edited), false);
    // "đồng ý" gửi trước khi bản nháp mới tới nơi thì không tính.
    assert.match(await z.tell('đồng ý', { date: z.now - 5000 }), /xem lại rồi trả lời/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
    assert.match(await z.tell('bỏ'), /chưa ghi gì/);
    assert.match(await z.tell('đồng ý'), /Không có bản nháp/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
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
    assert.match(draft, /Bỏ ra 1 món/);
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
    assert.match(await z.tell('đặt 2 rơ le'), /Chưa có khóa AI.*dán khóa/s);
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    say(new Response('{}', { status: 429 }));
    assert.match(await z.tell('đặt 2 rơ le'), /hết lượt AI/);
    assert.match(await z.tell(null, { event: 'message.image.received' }), /chỉ đọc được tin chữ/);
    assert.match(await z.tell(null, { event: 'message.unsupported.received' }), /Zalo không chuyển nội dung/);
    assert.match(await z.tell('xin chào'), /Ví dụ/);
    say({ items: [item({ want: '2 rơ le lạ', name: 'Rơ le lạ', qty: 2 })] });
    await z.tell('đặt 2 rơ le lạ', { id: 'trung' });
    await z.tell('đặt 2 rơ le lạ', { id: 'trung', count: 0 });
    await wait(80);
    assert.equal(ai.inputs.length, 1);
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

test('Zalo: chia tin dài theo dòng, đọc lựa chọn', () => {
  const long = Array.from({ length: 200 }, (_, i) => `Dòng ${i} ${'x'.repeat(40)}`).join('\n');
  const parts = splitText(long);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1900));
  assert.equal(parts.join('\n'), long);
  assert.ok(splitText('y'.repeat(5000)).every((p) => p.length <= 1900));
  assert.deepEqual(readPicks('1a, 2=5'), [{ at: 0, option: 0 }, { at: 1, qty: 5 }]);
  assert.deepEqual(readPicks('1b,2c'), [{ at: 0, option: 1 }, { at: 1, option: 2 }]);
  assert.deepEqual(readPicks('2 = 1,5'), [{ at: 1, qty: 1.5 }]);
  assert.equal(readPicks('2 aptomat'), null);
  assert.equal(readPicks('đặt 1a'), null);
});
