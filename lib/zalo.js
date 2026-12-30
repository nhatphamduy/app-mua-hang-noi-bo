import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { HttpError } from './db.js';

/**
 * Nối app với một Zalo Bot (https://bot.zaloplatforms.com/docs/). App tự hỏi Zalo có tin mới không, nên không cần máy chủ hay tên miền;
 * tắt app là bot ngừng trả lời. Khóa bot và tài khoản đã ghép nằm trong một ô riêng của dữ liệu, không vào bản sao lưu, không trả về trình duyệt.
 */
const BASE = 'https://bot-api.zaloplatforms.com';
const POLL_S = 30;
const CALL_MS = 20_000;
const FILE_MS = 60_000;
/** Zalo nhận tối đa 2000 ký tự một tin. */
const MAX_TEXT = 1900;
const MAX_CAPTION = 1900;
const CODE_MS = 10 * 60_000;
const MAX_WRONG = 10;
const MAX_WAITING = 20;
const MAX_OWNERS = 20;
const LONG_TEXT = 12;
const KEEP_IDS = 300;
const MORNING_HOUR = 8;
const MORNING_MS = 10 * 60_000;
export const META = 'zalo';

export class ZaloError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const TEXTS = {
  401: 'Khóa bot không dùng được. Hãy kiểm tra lại khóa.',
  422: 'Zalo không cho bot nhắn tới tài khoản này. Hãy mở đoạn chat với bot rồi nhắn lại.',
  423: 'Zalo không cho gửi tin này vì có từ bị chặn.',
  429: 'Bot đã hết hạn mức tin nhắn của tháng này.',
  432: 'Zalo không nhận loại file này.',
  433: 'File quá lớn, Zalo không nhận.',
  503: 'Zalo đang bảo trì, app sẽ tự thử lại.',
};

/** Gọi API của bot. Lỗi không bao giờ kèm địa chỉ đã gọi, vì khóa bot nằm trong địa chỉ đó. */
function createClient({ token, fetchImpl }) {
  async function call(method, body, { ms = CALL_MS, signal } = {}) {
    let res;
    let data;
    try {
      const form = body instanceof FormData;
      res = await fetchImpl(`${BASE}/bot${token}/${method}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(ms), signal].filter(Boolean)),
        ...(form ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }),
      });
      data = await res.json().catch(() => null);
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new ZaloError(e.name === 'TimeoutError' ? 'timeout' : 'network', 'Không kết nối được tới Zalo. Hãy kiểm tra mạng.');
    }
    if (data?.ok) return data.result ?? null;
    const code = Number(data?.error_code) || res.status;
    throw new ZaloError(code, TEXTS[code] || `Zalo báo lỗi ${code}.`);
  }
  return {
    me: () => call('getMe'),
    webhook: () => call('getWebhookInfo'),
    /** Chờ tin mới. Không có tin thì Zalo báo 408, đó không phải lỗi. Zalo trả về một sự kiện mỗi lần; nhận cả dạng danh sách cho chắc. */
    async updates(signal) {
      try {
        const out = await call('getUpdates', { timeout: String(POLL_S) }, { ms: (POLL_S + 15) * 1000, signal });
        return [out].flat().filter(Boolean);
      } catch (e) {
        if (e.code === 408 || e.code === 'timeout') return [];
        throw e;
      }
    },
    text: (to, text) => call('sendMessage', { chat_id: to, text }),
    typing: (to) => call('sendChatAction', { chat_id: to, action: 'typing' }),
    file(to, { name, data, caption }) {
      const form = new FormData();
      form.append('chat_id', to);
      form.append('file_name', name);
      if (caption) form.append('caption', caption.slice(0, MAX_CAPTION));
      form.append('file', new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
      return call('sendFile', form, { ms: FILE_MS });
    },
    photo(to, { name, data, type, caption }) {
      const form = new FormData();
      form.append('chat_id', to);
      if (caption) form.append('caption', caption.slice(0, MAX_CAPTION));
      form.append('photo', new Blob([data], { type }), name);
      return call('sendPhoto', form, { ms: FILE_MS });
    },
  };
}

/** Tin dài thì chia theo dòng thành nhiều tin. */
export function splitText(text, max = MAX_TEXT) {
  const out = [''];
  for (const line of String(text).split('\n').flatMap((l) => l.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) || [''])) {
    const last = out.at(-1);
    if (last && last.length + line.length + 1 > max) out.push(line); else out[out.length - 1] = last ? `${last}\n${line}` : line;
  }
  return out.filter((x) => x.trim());
}

const HELLO = 'Đã ghép với app mua hàng. Từ giờ bot chỉ nghe tài khoản này.\n\nHãy nhắn các món cần đặt, ví dụ:\n"Dự án Máy đóng gói: 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, cần ngày 30/12"\n\nTôi tìm mã trong app, có nhiều loại thì đưa ảnh cho bạn chọn, rồi soạn bản nháp, bạn trả lời "đồng ý" thì app ghi phiếu và gửi file Excel vào đây.';

/**
 * onMessage({ text, event, date, photo: link ảnh người dùng gửi, file: { url, name } }, { say, file, photo, typing }, owner): chỉ được gọi với tin của tài khoản đã ghép, lần lượt từng tin.
 * morning(): tin nhắc hằng ngày, trống thì không nhắn. delays: chỉ để kiểm thử chạy nhanh.
 * meta: ô dữ liệu riêng của bot này, để app chạy được nhiều bot. hello: câu chào khi ghép xong. many: ghép được nhiều tài khoản. taken(id bot): bot này đã dùng cho việc khác chưa. most: số tin tối đa chờ xử lý.
 */
export function createZalo({ getMeta, setMeta, fetchImpl = fetch, onMessage, morning = () => '', clock = () => Date.now(), delays = { again: 1000, first: 3000, most: 60_000, gather: 1200 }, meta = META, hello = HELLO, many = false, taken = () => '', most = MAX_WAITING }) {
  const load = () => { try { return JSON.parse(getMeta(meta) || '{}'); } catch { return {}; } };
  const save = (change) => setMeta(meta, JSON.stringify({ ...load(), ...change }));
  /** Các tài khoản đã ghép. Bot chỉ nghe một người thì ghép lại là thay người cũ. */
  const owners = () => { const { owner, owners: list } = load(); return many ? list || [] : [owner].filter(Boolean); };
  const ownerOf = (id) => owners().find((o) => o.id === id);
  let running = null;
  let started = false;
  let error = '';
  let lastAt = '';
  let pairing = null;
  let queue = Promise.resolve();
  let waiting = 0;
  let texts = 0;
  const seen = new Set();

  const clientOf = (token) => createClient({ token, fetchImpl });
  /** Nơi trả lời của một tài khoản. say trả về giờ gửi theo đồng hồ của Zalo, để so với giờ của tin người dùng nhắn sau đó. */
  const replyTo = (client, to) => ({
    async say(text) {
      let date = 0;
      for (const part of splitText(text)) {
        const sent = await client.text(to, part).catch((e) => {
          if (e.code !== 423) throw e;
          return client.text(to, 'Zalo không cho gửi câu trả lời này vì có từ bị chặn. Hãy xem trong app.');
        });
        date = Number(sent?.date) || 0;
      }
      return date;
    },
    file: (x) => client.file(to, x),
    ...(load().photos !== false && { photo: (x) => client.photo(to, x) }),
    typing: () => { client.typing(to).catch(() => {}); },
    /** Còn tin chữ khác của người này đang chờ đọc. */
    more: () => texts > 0,
  });

  /** Mã ghép chỉ hiện trên màn hình app, dùng một lần, hết hạn sau 10 phút hoặc sau vài lần sai. */
  function tryPair(client, from, text) {
    if (!pairing || clock() > pairing.until) { pairing = null; return false; }
    const said = String(text || '').replace(/\D/g, '');
    if (said !== pairing.code) {
      if (said.length === pairing.code.length && (pairing.wrong += 1) >= MAX_WRONG) { pairing = null; error = 'Có quá nhiều mã sai nên mã ghép đã bị hủy. Hãy lấy mã mới.'; }
      return false;
    }
    const owner = { id: from.id, name: String(from.display_name || '').slice(0, 100), at: new Date(clock()).toISOString(), userId: pairing.userId, header: pairing.header };
    save(many ? { owners: [...owners().filter((o) => o.id !== from.id), owner].slice(-MAX_OWNERS) } : { owner });
    pairing = null;
    error = '';
    replyTo(client, from.id).say(hello)
      .catch((e) => { error = e.message; });
    return true;
  }

  function take(client, update) {
    const m = update?.message;
    const from = m?.from;
    // Chỉ nhận chat riêng, không nhận nhóm.
    if (!from?.id || from.is_bot || (m.chat?.chat_type && m.chat.chat_type !== 'PRIVATE')) return;
    if (m.message_id) {
      if (seen.has(m.message_id)) return;
      seen.add(m.message_id);
      if (seen.size > KEEP_IDS) seen.delete(seen.values().next().value);
    }
    if (pairing && tryPair(client, from, m.text)) return;
    // Người lạ: bỏ qua, không trả lời để khỏi tốn hạn mức và không lộ bot là gì.
    if (!ownerOf(from.id)) return;
    lastAt = new Date(clock()).toISOString();
    if (waiting >= most) return;
    waiting += 1;
    const words = String(m.text || '').trim();
    if (words) texts += 1;
    const mine = running;
    queue = queue.then(async () => {
      // Câu dài thường có câu sau nhắn liền theo (Zalo cũng tự cắt tin dài thành nhiều tin), nên chờ một chút rồi mới trả lời.
      if (words.length > LONG_TEXT && delays.gather) await sleep(delays.gather, undefined, { ref: false });
      if (words) texts -= 1;
      // Trong lúc chờ mà app tắt, đổi khóa hay ghép tài khoản khác thì bỏ tin này.
      const owner = mine === running && ownerOf(from.id);
      if (owner) await onMessage({ text: String(m.text || m.caption || '').trim(), photo: String(m.photo_url || ''), ...(m.file_url && { file: { url: String(m.file_url), name: String(m.file_name || '') } }), event: String(update.event_name || ''), date: Number(m.date) || 0 }, replyTo(client, from.id), owner);
    }).catch((e) => {
      if (mine !== running) return;
      if (e instanceof ZaloError) error = e.message;
      console.error('Zalo:', e instanceof ZaloError ? `${e.code} ${e.message}` : e);
    }).finally(() => { waiting -= 1; });
  }

  async function loop(client, control) {
    const { signal } = control;
    const pause = (ms) => sleep(ms, undefined, { signal, ref: false });
    let slow = 0;
    try {
      while (!signal.aborted) {
        const at = clock();
        try {
          const got = await client.updates(signal);
          if (slow) { slow = 0; error = ''; }
          for (const update of got) take(client, update);
          // Zalo trả lời ngay mà không có tin thì chờ một chút, tránh hỏi dồn dập.
          if (!got.length && clock() - at < 1000) await pause(delays.again);
        } catch (e) {
          if (signal.aborted) return;
          error = e instanceof ZaloError ? e.message : 'Không đọc được tin từ Zalo.';
          if (e.code === 401) { if (running === control) running = null; return; }
          slow = Math.min(delays.most, slow ? slow * 2 : delays.first);
          await pause(slow);
        }
      }
    } catch (e) { if (!signal.aborted) console.error('Zalo:', e); }
  }
  /** Mỗi ngày nhắn một lần, sau 8 giờ sáng, lúc app đang mở. Gửi được mới tính là đã nhắn. */
  let reminding = false;
  async function remind() {
    const { token, owner, morning: on, morningDay } = load();
    const now = new Date(clock());
    const day = now.toLocaleDateString('sv-SE');
    if (!running || !token || !owner || !on || reminding || morningDay === day || now.getHours() < MORNING_HOUR) return;
    reminding = true;
    try {
      const text = morning();
      if (text) await replyTo(clientOf(token), owner.id).say(text);
      save({ morningDay: day });
    } catch (e) { if (running) error = e instanceof ZaloError ? e.message : 'Không gửi được tin nhắc.'; } finally { reminding = false; }
  }
  let timer = null;
  function start() {
    started = true;
    timer ||= setInterval(remind, delays.morning || MORNING_MS).unref();
    const { token } = load();
    if (!token || running) return;
    running = new AbortController();
    error = '';
    loop(clientOf(token), running);
  }
  function halt() { running?.abort(); running = null; }

  return {
    start,
    stop() { started = false; clearInterval(timer); timer = null; halt(); },
    /** Kèm ảnh khi đưa mã để chọn. Mỗi ảnh tính là một tin trong hạn mức của bot. */
    setPhotos(on) { save({ photos: Boolean(on) }); },
    setMorning(on) { save({ morning: Boolean(on) }); },
    /** Đổi khóa. Hỏi Zalo trước, đúng khóa mới lưu. Bot khác thì phải ghép lại tài khoản. */
    async connect(token) {
      const key = String(token || '').trim();
      if (!/^[^\s/?#%\\]{10,300}$/.test(key) || !/^[\x21-\x7e]+$/.test(key)) throw new HttpError(400, 'Khóa bot không đúng dạng. Hãy chép nguyên khóa Zalo gửi, dạng số:chữ.');
      const client = clientOf(key);
      let bot;
      try {
        bot = await client.me();
        const hook = await client.webhook().catch((e) => { if (e.code === 401 || e.code === 'network') throw e; return null; });
        if (hook?.url) throw new HttpError(409, 'Bot này đang nối với một hệ thống khác. Hãy tạo bot riêng cho app.');
      } catch (e) {
        if (e instanceof ZaloError) throw new HttpError(e.code === 401 || e.code === 404 ? 400 : 502, e.code === 404 ? TEXTS[401] : e.message);
        throw e;
      }
      const id = String(bot?.id || '');
      const other = id && taken(id);
      if (other) throw new HttpError(409, `Bot này đang dùng cho ${other}. Hãy tạo một bot khác.`);
      const old = load();
      const same = old.bot?.id && old.bot.id === id;
      halt();
      pairing = null;
      save({ token: key, bot: { id, name: String(bot?.display_name || bot?.account_name || 'Bot').slice(0, 100) }, ...(many ? { owners: same ? old.owners || [] : [] } : { owner: same ? old.owner : null }) });
      if (started) start();
    },
    forget() { halt(); pairing = null; error = ''; setMeta(meta, '{}'); },
    /** Lấy mã ghép mới. header: người đề nghị và bộ phận ghi vào phiếu tạo qua Zalo. */
    pair({ userId = null, header = {} } = {}) {
      if (!load().token) throw new HttpError(409, 'Hãy dán khóa bot trước.');
      pairing = { code: String(randomInt(1e6)).padStart(6, '0'), until: clock() + CODE_MS, wrong: 0, userId, header };
      error = '';
      if (started) start();
    },
    /** at: giờ ghép, để biết bỏ tài khoản nào khi có nhiều tài khoản. */
    unpair(at) { pairing = null; save(many ? { owners: owners().filter((o) => o.at !== at) } : { owner: null }); },
    on: () => Boolean(load().token),
    botId: () => load().bot?.id || '',
    /** Nơi nhắn cho một tài khoản đã ghép, dùng khi app tự nhắn trước. Trả về null khi bot đang dừng hoặc tài khoản đã bỏ ghép. */
    reach: (id) => { const { token } = load(); return running && token && ownerOf(id) ? replyTo(clientOf(token), id) : null; },
    setHeader(header) { const { owner } = load(); if (owner) save({ owner: { ...owner, header } }); },
    status() {
      const { token, bot, owner, morning: on, photos } = load();
      if (pairing && clock() > pairing.until) pairing = null;
      return {
        ready: Boolean(token), bot: bot?.name || '', running: Boolean(running), error, lastAt, morning: Boolean(on), photos: photos !== false,
        owner: owner ? { name: owner.name, at: owner.at, header: owner.header || {} } : null,
        ...(many && { owners: owners().map(({ name, at }) => ({ name, at })) }),
        pairing: pairing ? { code: pairing.code, until: new Date(pairing.until).toISOString() } : null,
      };
    },
  };
}
