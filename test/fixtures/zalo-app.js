// App chạy thật, nối với máy chủ Zalo giả và Gemini giả. Dùng cho các bài thử về Zalo.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../../server.js';

export const TOKEN = '123456:khoa-bot-rat-bi-mat';
export const KEEPER_TOKEN = '654321:khoa-bot-thu-kho';
export const ME = { id: 'zalo-cua-toi', display_name: 'Nhất' };
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Máy chủ Zalo giả chạy thật qua HTTP, trả lời đúng dạng trong tài liệu: 408 khi hết giờ chờ, mỗi lần một sự kiện, file gửi bằng multipart. */
async function fakeZalo(key = TOKEN, bot = { id: '99', name: 'Bot Mua Hàng' }) {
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
    if (token !== key) return answer({ ok: false, error_code: 401, description: `Unauthorized ${token}` });
    if (z.fail[method]) return answer({ ok: false, error_code: z.fail[method], description: 'lỗi giả' });
    const body = type.startsWith('multipart/') ? await new Response(raw, { headers: { 'content-type': type } }).formData() : JSON.parse(raw.toString() || '{}');
    z.now += 10;
    if (method === 'getMe') return answer({ ok: true, result: { id: bot.id, account_name: 'bot.abc', account_type: 'BASIC', display_name: bot.name } });
    if (method === 'getWebhookInfo') return answer({ ok: true, result: { url: z.hook } });
    if (method === 'sendMessage') { assert.ok(body.text.length >= 1 && body.text.length <= 2000); z.sent.push({ to: body.chat_id, text: body.text }); return answer({ ok: true, result: { message_id: `s${z.sent.length}`, date: z.now } }); }
    if (method === 'sendChatAction') return answer({ ok: true });
    if (method === 'sendFile') { const f = body.get('file'); z.files.push({ to: body.get('chat_id'), name: body.get('file_name'), own: f.name, caption: body.get('caption'), data: Buffer.from(await f.arrayBuffer()) }); return answer({ ok: true, result: { message_id: 'f', date: z.now } }); }
    if (method === 'sendPhoto') { const f = body.get('photo'); const data = Buffer.from(await f.arrayBuffer()); assert.ok(data.length > 100 && /^image\/(jpeg|png)$/.test(f.type)); z.photos.push({ caption: body.get('caption')?.replaceAll('\r\n', '\n') ?? null, name: f.name, before: z.sent.length }); return answer({ ok: true, result: { message_id: 'p', date: z.now } }); }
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
  z.tell = async (text, { from = ME, chat = 'PRIVATE', event = 'message.text.received', date, count = 1, id, photo, file } = {}) => {
    const before = z.sent.length + z.files.length;
    z.now += 10;
    push({ event_name: event, message: { message_id: id || `m${n += 1}`, date: date ?? z.now, message_type: 'CHAT_TEXT', from: { is_bot: false, ...from }, chat: { id: from.id, chat_type: chat }, ...(text !== null && { [photo ? 'caption' : 'text']: text }), ...(photo && { photo_url: photo }), ...(file && { file_url: file.url, file_name: file.name }) } });
    for (let i = 0; i < 300 && z.sent.length + z.files.length < before + count; i += 1) await wait(10);
    assert.equal(z.sent.length + z.files.length >= before + count, true, `bot không trả lời: ${text}`);
    return z.sent.at(-1)?.text;
  };
  z.base = () => `http://127.0.0.1:${server.address().port}`;
  z.close = () => { server.closeAllConnections(); server.close(); };
  return z;
}

export async function open({ clock, sheet = '', delays = {}, dataDir = mkdtempSync(path.join(tmpdir(), 'dnmh-zalo-')) } = {}) {
  const z = await fakeZalo();
  /** Bot thứ hai, của thủ kho. files: link -> nội dung file người dùng gửi. */
  const k = await fakeZalo(KEEPER_TOKEN, { id: '98', name: 'Bot Kho' });
  const files = new Map();
  const ai = { inputs: [], answers: [] };
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://bot-api.zaloplatforms.com')) return fetch(String(url).replace('https://bot-api.zaloplatforms.com', (String(url).includes(KEEPER_TOKEN) ? k : z).base()), init);
    if (files.has(String(url))) return new Response(files.get(String(url)), { headers: { 'Content-Type': 'application/octet-stream' } });
    if (String(url).startsWith('https://anh-zalo.example/')) return new Response(PNG, { headers: { 'Content-Type': 'image/png' } });
    if (sheet && String(url).includes('docs.google.com')) return new Response(sheet, { headers: { 'content-type': 'text/csv' } });
    if (!String(url).includes('generativelanguage')) return new Response('', { status: 404 });
    ai.inputs.push(JSON.parse(init.body).input);
    const next = ai.answers.length > 1 ? ai.answers.shift() : ai.answers[0];
    if (next instanceof Response) return next.clone();
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ reply: '', items: [], ask: [], plan: [], ...next }) }] }] });
  };
  const app = createApp({ dataDir, fetchImpl, zaloOptions: { web: { resolve: async () => [{ address: '203.0.113.9' }] }, delays: { again: 5, first: 20, most: 50, morning: 40, ...delays }, ...(clock && { clock }) } });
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
  return { z, k, files, ai, call, url: `http://127.0.0.1:${app.address().port}`, join, dataDir, say: (...list) => { ai.answers = list; ai.inputs.length = 0; }, close: async () => { app.closeAllConnections(); await new Promise((r) => { app.close(r); }); z.close(); k.close(); } };
}
export const item = (x) => ({ id: 0, want: '', name: '', brand: '', code: '', spec: '', unit: 'cái', qty: 1, why: '', ...x });
export const byCode = async (call, code) => (await call('GET', '/api/catalog')).data.flatMap((d) => d.variants.map((v) => ({ d, v }))).find((x) => x.v.code === code);

/** Hai động cơ, hai driver và cáp MOONS để thử mua cả bộ. Mã trong bài thử là mã giả. */
export async function addMoons(call, mated = true) {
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
