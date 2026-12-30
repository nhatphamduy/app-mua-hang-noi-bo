import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { hostname } from 'node:os';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { openStore, HttpError, IMAGE_NAME } from './lib/db.js';
import { autoOn, createUpdater } from './lib/update.js';
import { sharedLinkIn } from './lib/cloud.js';
import { installerFor, makeSetup } from './lib/setup.js';
import { buildBuyList, buildOrder, buildWorkbook, fileName, safeName } from './lib/excel.js';
import { chat, parseMessage, readLabel } from './lib/ai.js';
import { createZalo } from './lib/zalo.js';
import { createZaloChat } from './lib/zalo-chat.js';
import { createAnswers } from './lib/zalo-answers.js';
import { createLedger } from './lib/zalo-ledger.js';
import { createAsk } from './lib/zalo-ask.js';
import { usageOf } from './lib/zalo-usage.js';
import { HELLO as KEEPER_HELLO, SMALL as SMALL_SLIP, createKeeperChat } from './lib/zalo-kho.js';
import { createLookup } from './lib/ai-data.js';
import { hidePrice } from './lib/price-view.js';
import { buildIssue, buildStockList } from './lib/issue-form.js';
import { checkData } from './lib/data-check.js';
import { projectKey, requestName } from './public/status.js';
import { readTable, slipLines } from './lib/import.js';
import { buildProject, readProject } from './lib/project-file.js';
import { buildReport } from './lib/report.js';
import { COMPANY, REQUEST_TYPES, RECENT_DAYS } from './lib/form.js';
import { webFile, webImage, ImageError } from './lib/web-image.js';
import { filterBuying, groupItems } from './public/group-items.js';
import { isDuplicate, matchLine, mergeLine } from './public/match.js';
import { membersOf, sameSlot, setKey } from './public/sets.js';
import { depKey, filterLabel, inDepartment } from './public/departments.js';
import { createStocks, csvUrl } from './lib/stock.js';
import { createStockList } from './lib/stock-list.js';
import { CONFIG_FILE, applyConfig, isOff, writeTemplate } from './lib/config.js';
import { reachOf } from './lib/reach.js';
import { logToFile } from './lib/log.js';
import { APP_ID, busyText, openBrowser, siteOf, whoIs } from './lib/running.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Link tồn kho ban đầu; đổi link khác ngay trong app (nút hình mắt xích cạnh giờ đọc kho).
const DEFAULT_STOCK_LINK = 'https://docs.google.com/spreadsheets/d/1FC8vLaGWC6g6sP7XkhRG3KS-dnEvxvs7W3hNK6oqI-o/edit?gid=1352807009#gid=1352807009';
const PUBLIC = path.join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webp': 'image/webp', '.pdf': 'application/pdf',
};
const MAX_BODY = 8 * 1024 * 1024;
// File cả dự án có kèm ảnh nên lớn hơn.
const MAX_PROJECT = 40 * 1024 * 1024;
const BACKUP_EVERY_MS = 60 * 60 * 1000;
const PUSH_DELAY_MS = 3000;
const UPDATE_CHECK_MS = 60 * 60 * 1000;
// Trang đang mở hỏi máy chủ mỗi phút, nên yên lâu hơn mức này là không có trang nào đang mở.
const QUIET_MS = 3 * 60 * 1000;
const SAFE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'" };

/**
 * Chỉ nhận yêu cầu gọi app bằng địa chỉ IP hoặc tên máy trong mạng. Trang web lạ có thể trỏ tên miền của họ về
 * máy này để đọc phiếu, khi đó Host là tên miền đó. Tên miền nội bộ của công ty thì khai báo ở ALLOWED_HOSTS.
 */
function trustedHost(value, allowed) {
  const name = String(value || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return Boolean(isIP(name)) || !name.includes('.') || name.endsWith('.local') || name === hostname().toLowerCase() || allowed.includes(name);
}

const SIGNATURES = { 'image/png': '89504e47', 'image/jpeg': 'ffd8ff' };

async function readBody(req, max = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, `Dữ liệu gửi lên quá lớn (tối đa ${max / 1024 / 1024} MB).`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  // Bắt buộc application/json để trang web lạ không gửi lệnh thay người dùng được.
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Cần gửi dữ liệu dạng JSON.');
  let data;
  try {
    data = JSON.parse((await readBody(req)).toString('utf8'));
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  if (!data || typeof data !== 'object') throw new HttpError(400, 'Dữ liệu gửi lên không đọc được.');
  return data;
}

const sendJson = (res, status, data) => sendText(res, status, JSON.stringify(data));
function sendText(res, status, text, headers = {}) {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SAFE_HEADERS, ...headers });
  res.end(text);
}

/** Danh sách mà trang nào cũng hỏi lại mỗi lần mở. Kết quả chỉ phụ thuộc vào dữ liệu trong máy, nên dữ liệu chưa đổi thì không phải tính lại. */
const KEPT = new Set(['/api/catalog', '/api/brands', '/api/history', '/api/requests', '/api/projects', '/api/to-buy', '/api/orders']);

function sendFile(req, res, file) {
  const info = statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) throw new HttpError(404, 'Không tìm thấy.');
  // Trình duyệt hỏi lại mỗi lần nhưng chỉ tải lại file đã đổi. Ảnh tải lên có tên theo nội dung nên không bao giờ đổi.
  const etag = `W/"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  const headers = { ETag: etag, 'Cache-Control': /^[0-9a-f-]{32,36}_/.test(path.basename(file)) ? 'private, max-age=31536000, immutable' : 'no-cache', ...SAFE_HEADERS };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': info.size });
  // Người xem đóng trang giữa chừng hoặc đọc file lỗi thì chỉ bỏ lượt tải này, app vẫn chạy.
  pipeline(createReadStream(file), res, (e) => { if (e && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(e); });
}

async function sendExcel(res, wb, name) {
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="DNMH.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store', ...SAFE_HEADERS,
  });
  res.end(buffer);
}
const soon = (work) => Promise.race([work, new Promise((r) => { setTimeout(r, 20_000).unref(); })]);
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Gọi được khi chưa đăng nhập.
const OPEN = new Set(['GET /api/app', 'POST /api/updates/auto', 'GET /api/auth', 'POST /api/auth/login', 'POST /api/auth/setup', 'POST /api/auth/logout']);
/** Việc với dự án mà Thủ kho cũng làm được: tạo, đổi tên, xóa, khôi phục. Đánh dấu xong thì phiếu mua ngừng chờ hàng nên không gồm. */
const KEEPER_PROJECTS = /^((POST|DELETE) \/api\/projects|PUT \/api\/projects\/name|POST \/api\/trash\/projects\/\d+\/restore)$/;
/** Quyền cần có: '' là ai đăng nhập cũng được, 'edit' là người đề nghị hoặc người mua. Quản trị làm được mọi việc trừ duyệt. */
function needOf(method, pathname) {
  if (/^\/api\/(backups|users|stocks|stop|network|ai\/log|sync|updates\/apply|zalo|zalo-kho)(\/|$)/.test(pathname)) return 'admin';
  // Ảnh phiếu gửi qua Zalo: có thể in giá của nhà cung cấp, và chỉ thủ kho mới cần.
  if (/^\/api\/kho\/slips(\/|$)/.test(pathname)) return 'stock';
  if (method === 'GET' || pathname === '/api/auth/password' || pathname === '/api/updates/seen' || /\/approval$/.test(pathname)) return '';
  if (['PUT /api/ai', 'PUT /api/ai/data'].includes(`${method} ${pathname}`) || (method === 'DELETE' && pathname.startsWith('/api/trash/')) || /^\/api\/departments(\/|$)/.test(pathname)) return 'admin';
  if (/\/receive$/.test(pathname)) return 'request';
  // Kho: ai lập phiếu, mua hàng hay giữ kho đều tạo được yêu cầu xuất; còn lại, gồm cả nhập hàng về, là việc của thủ kho.
  if (pathname === '/api/kho/out' || /^\/api\/kho\/out\/\d+\/cancel$/.test(pathname)) return 'ask';
  if (pathname.startsWith('/api/kho/')) return 'stock';
  if (KEEPER_PROJECTS.test(`${method} ${pathname}`)) return 'ask';
  return /^\/api\/to-buy\/(order|arrive|note)$/.test(pathname) || /^\/api\/orders(\/|$)/.test(pathname) ? 'buy' : 'edit';
}
function may({ roles }, need) {
  const has = (r) => roles.includes(r);
  if (!need || has(need)) return true;
  if (need === 'ask') return has('request') || has('buy') || has('stock') || has('admin');
  return need === 'edit' ? has('request') || has('buy') || has('admin') : ['buy', 'request', 'stock'].includes(need) && has('admin');
}

/** Tài khoản chỉ có quyền Thủ kho thì không được nhận giá, dù gọi bằng cách nào. */
const onlyKeeper = ({ roles }) => roles.includes('stock') && !['request', 'buy', 'approve', 'admin'].some((r) => roles.includes(r));
/** Những việc ghi vào phiếu, đơn, dự án. Trang đang ở vai trò Thủ kho không có giá nên không được ghi các thứ này. */
const PRICED_WRITES = /^\/api\/(requests|orders|to-buy|projects|kits|import|trash|ai)(\/|$)/;
/** Hai mục Cần mua, Đơn hàng không dành cho Thủ kho. */
const BUYING = /^\/api\/(orders|to-buy)(\/|$)/;

/** sharedLink: link danh sách chung có sẵn trong app (link-chung.txt), trống nếu chưa có. */
export function createApp({ dataDir = path.join(ROOT, 'data'), fetchImpl, sharedLink = () => '', allowedHosts = [], backupDir, onStop, onRestart, updater = createUpdater({ root: ROOT, dataDir }), quietMs = QUIET_MS, zaloOptions = {}, listening = () => ({ host: '127.0.0.1', port: 3210 }) } = {}) {
  const store = openStore({ dataDir, seedDir: path.join(ROOT, 'seed'), backupDir, fetchImpl });
  const stockList = createStockList({ getMeta: store.getMeta, setMeta: store.setMeta, defaultLink: DEFAULT_STOCK_LINK });
  const stock = createStocks({ list: stockList.list, onItems: store.addStockItems, fetchImpl });
  /** Link chỉ trả về cho người được sửa kho. force: xem createStocks, hoặc 'now' là lấy số đang có, không chờ Google. */
  const stockFor = async (req, force) => {
    const { stocks, ...data } = force === 'now' ? stock.peek() : await stock.get(force);
    const full = !auth.enabled() || may(req.user, 'admin');
    return { ...data, stocks: stocks.map(({ link, ...s }) => ({ ...s, ...(full && { link }) })) };
  };

  /** Nhận một ảnh gửi lên, trả về tên file đã lưu. */
  async function takeImage(req) {
    const type = req.headers['content-type'];
    const [, w, h] = /^(\d{1,5})x(\d{1,5})$/.exec(req.headers['x-image-size'] || '') || [];
    if (!['image/png', 'image/jpeg'].includes(type) || !Number(w) || !Number(h)) throw new HttpError(415, 'Chỉ nhận ảnh PNG hoặc JPG.');
    const body = await readBody(req);
    if (!body.toString('hex', 0, 4).startsWith(SIGNATURES[type])) throw new HttpError(415, 'File này không phải ảnh PNG hoặc JPG.');
    // Tên theo nội dung: cùng một ảnh gửi lên nhiều lần chỉ lưu một file.
    const name = `${createHash('sha256').update(body).digest('hex').slice(0, 32)}_${w}x${h}.${type === 'image/png' ? 'png' : 'jpg'}`;
    saveImage(name, body);
    return { image: name };
  }
  /** Ảnh phiếu giao hàng gửi kèm một lần nhập: phải là ảnh app đã lưu. */
  function photosOf(list) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > 10) throw new HttpError(400, 'Một phiếu nhập kèm tối đa 10 ảnh.');
    for (const name of list) if (!IMAGE_NAME.test(name) || !existsSync(path.join(store.imageDir, name))) throw new HttpError(400, 'Có ảnh phiếu chưa lưu được. Hãy bấm Xác nhận lại.');
    return [...new Set(list)];
  }
  async function tableIn(req) {
    if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, 'Cần gửi file.');
    const table = await readTable(await readBody(req));
    // Đổi mã ẩn trong file về mã ẩn của món tương ứng ở máy này, nếu đã biết là một món.
    for (const x of table.extras || []) if (x.line?.sid) x.line.sid = store.sidOf(x.line.sid);
    return table;
  }
  const { auth, approval } = store;
  const { warehouse } = store;
  /** Từ khi đã lấy tồn đầu, hay khi không nối Google Sheet nào mà có hàng trong kho, số tồn ở mọi nơi là số của app. */
  const usesOwnStock = () => warehouse.opened().length > 0 || (!stockList.list().some((s) => s.on) && warehouse.hasLots());
  const stockNow = async (force) => (usesOwnStock() ? warehouse.asStock(new Date().toISOString()) : stock.get(force));
  /** Người đang gọi không được thấy giá: tài khoản chỉ là thủ kho, hoặc trang đang ở vai trò Thủ kho. */
  const priceless = (req) => Boolean(auth.enabled() && req.user && onlyKeeper(req.user)) || req.headers['x-vai-tro'] === 'stock' || URL.parse(req.url, 'http://x')?.searchParams.get('vai-tro') === 'stock';
  /** Một lượt ghi vào sổ kho, gửi lại cũng chỉ ghi một lần. run(input): phần ghi, chạy liền một mạch. */
  const khoWrite = async (req, run) => {
    const { key, ...input } = await readJson(req);
    const body = createHash('sha256').update(JSON.stringify([req.url, req.user?.id ?? null, input])).digest('hex');
    return warehouse.once({ key, body }, () => run(input));
  };
  /** Ai đang ghi vào sổ kho. Vai trò lấy theo trang đang mở, nhưng chỉ nhận vai trò tài khoản có. */
  const keeperOf = (req, input) => {
    const role = ['request', 'buy', 'stock'].includes(input.role) ? input.role : '';
    return { user: req.user, role: !auth.enabled() || may(req.user, role) ? role : ['stock', 'buy', 'request'].find((r) => may(req.user, r)) || '' };
  };
  // Trạng thái duyệt chỉ có khi đã bật đăng nhập, vì khi đó mới biết ai là người duyệt.
  const withApproval = (request) => (auth.enabled() ? { ...request, approval: approval.of(request) } : request);
  const withApprovals = (list, idOf) => {
    if (!auth.enabled()) return list;
    const states = approval.states(store.allRequests());
    return list.map((x) => ({ ...x, approval: states.get(idOf(x)) }));
  };
  /** Tài khoản quản trị đầu tiên chỉ tạo được trên chính máy chạy app, để người khác trong mạng không giành trước. */
  const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  /** Tắt app chỉ làm được từ chính máy đang chạy app, và phải là quản trị khi đã bật đăng nhập. */
  const mayStop = (req) => { const user = auth.userOf(req); return Boolean(onStop) && isLocal(req) && (!auth.enabled() || Boolean(user && may(user, 'admin'))); };
  const requireDelete = (req) => {
    let password = '';
    try { password = decodeURIComponent(req.headers['x-delete-password'] || ''); } catch { /* sai dạng thì coi như sai mật khẩu */ }
    if (!store.sync.deletePass.check(password)) throw Object.assign(new HttpError(403, password ? 'Mật khẩu quyền xóa không đúng.' : 'Cần mật khẩu quyền xóa.'), { needPassword: true });
  };
  // Vừa thêm hay sửa thiết bị thì gửi lên danh sách chung luôn, gộp các lần sửa liền nhau.
  let pushTimer = null;
  const pushSoon = () => {
    if (!store.sync.status().folder) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => store.sync.cycle(), PUSH_DELAY_MS).unref();
  };
  const me = (req) => ({ enabled: auth.enabled(), user: auth.userOf(req), canSetup: !auth.enabled() && isLocal(req), canStop: mayStop(req) });
  // Trả lời theo phiên vừa mở, không theo cookie cũ của yêu cầu.
  const signedIn = (cookie, req) => ({ cookie, data: me({ headers: { cookie }, socket: req.socket }) });

  /** ready: app có sẵn link để nối lại mà không phải dán. */
  const syncView = () => ({ ...store.sync.view(), ready: Boolean(sharedLink()) });

  // Câu trả lời gần nhất của các danh sách trong KEPT. Dấu có thêm mã của lần chạy này, để trang mở từ trước khi app khởi động lại không nhận nhầm.
  const kept = new Map();
  const boot = randomUUID();
  const mark = () => `"${boot}.${store.turn()}.${localDay()}"`;
  function sendKept(req, res, pathname, handler, noPrice) {
    // Bản có giá và bản không có giá giữ riêng, dấu cũng khác nhau, để đổi vai trò không nhận nhầm bản kia.
    const key = `${noPrice ? 'kho ' : ''}${pathname}`;
    const markOf = () => (noPrice ? mark().replace(/"$/, '.kho"') : mark());
    let last = kept.get(key);
    if (last?.tag !== markOf()) {
      const data = handler(req);
      const text = JSON.stringify(noPrice ? hidePrice(data) : data);
      // Lấy dấu sau khi đọc, vì đọc phiếu có thể ghi lại phiếu theo thiết bị vừa đổi.
      last = { text, tag: markOf() };
      kept.set(key, last);
    }
    if (req.headers['if-none-match'] === last.tag) sendText(res, 304, undefined, { ETag: last.tag });
    else sendText(res, 200, last.text, { ETag: last.tag });
  }

  /** Lần cuối có trang nào đó gọi tới app. */
  let usedAt = Date.now();
  const saveImage = (name, data) => {
    const file = path.join(store.imageDir, name);
    if (!existsSync(file)) { writeFileSync(`${file}.tmp`, data); renameSync(`${file}.tmp`, file); }
  };

  /** AI có được đọc dự án, phiếu, giá, tồn kho không. Mặc định tắt, vì nội dung được gửi sang Google. */
  const aiReads = () => store.getMeta('aiData') === '1';
  /** Dự án, phiếu, bộ phận có thật trong app, để đối chiếu bản nháp của AI. */
  const known = {
    project(name) {
      const key = projectKey(name);
      return key ? [...store.projects().map((p) => p.name), ...store.allRequests().map((r) => r.header.project)].find((x) => projectKey(x) === key) || '' : '';
    },
    request(id) {
      const r = store.allRequests().find((x) => x.id === id);
      return r ? [requestName(id, r.header.title), r.header.title && `#${id}`, r.header.project, r.sentAt && 'đã gửi mua hàng'].filter(Boolean).join(' · ') : '';
    },
    /** Các phiếu có tên nằm trong một câu của người dùng. Tên quá ngắn thì dễ trùng chữ thường nên bỏ qua. */
    titled(text) {
      const flat = (s) => ` ${projectKey(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
      const said = flat(text);
      const hits = store.allRequests().map((r) => ({ id: r.id, title: flat(r.header.title) })).filter(({ title }) => title.trim().length >= 4 && said.includes(title));
      // Có cả "Tủ điện" và "Tủ điện chính" thì lấy tên dài hơn.
      return hits.filter((x) => !hits.some((y) => y.title.length > x.title.length && y.title.includes(x.title))).map((x) => x.id);
    },
    department: (name) => (depKey(name) ? store.departments.list().find((d) => !d.hidden && depKey(d.name) === depKey(name))?.name || '' : ''),
  };
  async function aiTurn({ user, messages, open }) {
    const lookup = aiReads() ? createLookup({
      store, requests: () => withApprovals(store.listRequests(), (r) => r.id), getStock: () => stockNow(), today: localDay,
      allowed: (path) => !auth.enabled() || may(user, needOf('GET', path)),
    }) : null;
    const sent = [];
    let out;
    try {
      out = await chat({
        key: store.getMeta('aiKey'), messages, devices: store.catalog(), lookup, known, sent, day: `${localDay()} (${new Date().toLocaleDateString('vi-VN', { weekday: 'long' })})`, fetchImpl, logOf: store.aiLog.get,
        open: { project: known.project(open?.project), request: known.request(Number(open?.request)) ? Number(open.request) : 0 },
      });
    } finally {
      // Đã gửi đi thì phải có trong nhật ký, kể cả khi AI trả lời lỗi.
      if (sent.length) out = { ...out, log: store.aiLog.ask({ user, sent, plan: out?.plan, note: out ? '' : 'AI không trả lời được' }) };
    }
    return { ...out, read: sent.slice(1).map((s) => s.label) };
  }
  const aiChat = async (req) => { const { messages, open } = await readJson(req); return aiTurn({ user: req.user, messages, open }); };
  /** Thêm các dòng vào phiếu đã có, món trùng thì cộng dồn như khi thêm trong màn hình phiếu. */
  function addLines(id, added) {
    const r = store.getRequest(id);
    const sets = new Set();
    for (const l of added) {
      // Phiếu đã có đúng bộ này thì tăng số bộ, khác thì thêm cả bộ.
      if (l.set) {
        if (sets.has(l.set)) continue;
        sets.add(l.set);
        const mine = membersOf(added, l);
        const twin = [...new Set(r.lines.filter((x) => x.set).map((x) => x.set))].map((s) => r.lines.filter((x) => x.set === s)).find((list) => setKey(list) === setKey(mine));
        if (twin) for (const x of mine) mergeLine(twin.find((y) => setKey([y]) === setKey([x])), x); else r.lines.push(...mine);
        continue;
      }
      const twin = r.lines.find((x) => sameSlot(x, l) && ((l.variantId && x.variantId === l.variantId) || isDuplicate(x, l, true)));
      if (twin) mergeLine(twin, l); else r.lines.push(l);
    }
    store.updateRequest(id, r);
  }
  /**
   * Người dùng đồng ý bản nháp: app làm theo bản đã lưu ở nhật ký, bằng quyền của người đồng ý.
   * lines: các món người dùng đã xem lại (qua Zalo). Không có thì màn hình phiếu ghi món sau khi người dùng xem lại, count là số món đó.
   */
  function agreePlan({ user, input, lines = null }) {
    const log = store.aiLog.get(input.log);
    if (!log?.plan.length) throw new HttpError(404, 'Không tìm thấy bản nháp này. Hãy nhờ AI soạn lại.');
    if (auth.enabled() && log.userId !== user.id) throw new HttpError(403, 'Bản nháp này của người khác.');
    if (log.done.length >= log.plan.length) throw new HttpError(409, 'Bản nháp này đã làm xong rồi.');
    const count = lines && !input.count ? lines.length : Math.max(0, Math.min(2000, Math.trunc(Number(input.count)) || 0));
    const { done } = log;
    let requestId = null;
    const step = {
      project({ project }) {
        try { store.createProject({ name: project }); } catch (e) { if (e.status !== 409) throw e; return { text: `Đã có sẵn dự án "${project}"`, project }; }
        return { text: `Đã tạo dự án "${project}"`, project };
      },
      device({ name, brand, code, spec, unit, category, department }) {
        // Đã có thiết bị cùng tên thì thêm mã vào đó, như khi lưu món từ phiếu.
        const same = store.catalog().find((d) => d.name.trim().toLowerCase() === name.toLowerCase());
        try {
          if (same) store.saveDevice(same.id, { ...same, variants: [...same.variants, { brand, code, spec }] });
          else store.saveDevice(null, { name, category, unit, departments: department ? [department] : [], variants: [{ brand, code, spec }] });
        } catch (e) { if (e.status !== 409) throw e; return { text: `Danh mục đã có ${[name, code].filter(Boolean).join(' ')}` }; }
        return { text: `Đã thêm vào danh mục: ${[name, brand, code].filter(Boolean).join(' · ')}` };
      },
      request({ project, title, department, due, contract }) {
        requestId = store.createRequest({ header: { ...(input.header && typeof input.header === 'object' ? input.header : {}), project, title, ...(department && { department }), ...(due && { deliveryDate: due }), ...(contract && { contract }) }, lines: lines || [] }).id;
        return { text: `Đã tạo phiếu #${requestId}${count ? ` với ${count} món` : ''}, đang soạn`, request: requestId };
      },
      add({ request }) {
        requestId = store.getRequest(request).id;
        if (lines) addLines(request, lines);
        return { text: `${lines ? 'Đã thêm' : 'Thêm'} ${count} món vào phiếu #${request}`, request };
      },
    };
    // Tạo dự án và thiết bị trước, phiếu sau cùng. Việc đã làm ở lần bấm trước thì bỏ qua.
    const order = log.plan.map((p, i) => ({ p, i })).sort((a, b) => ['project', 'device', 'request', 'add'].indexOf(a.p.type) - ['project', 'device', 'request', 'add'].indexOf(b.p.type));
    for (const { p, i } of order) {
      if (done.some((d) => d.i === i)) continue;
      done.push({ i, ...step[p.type](p) });
      store.aiLog.did(log.id, done, user);
    }
    return { done, requestId };
  }
  const aiAgree = async (req) => agreePlan({ user: req.user, input: await readJson(req) });

  /** File Excel của phiếu theo form chung. Ô "Người duyệt" còn trống thì ghi tên người đã duyệt đúng nội dung này. */
  async function requestExcel(id, withPrice = false, noPrice = false) {
    const request = noPrice ? hidePrice(store.getRequest(id)) : store.getRequest(id);
    const { state, by } = auth.enabled() ? approval.of(request) : {};
    const wb = await buildWorkbook(state === 'approved' && !request.header.approver ? { ...request, header: { ...request.header, approver: by } } : request, { imageDir: store.imageDir, logoPath: path.join(PUBLIC, 'assets/logo.png'), withPrice });
    return { wb, name: fileName(request) };
  }

  /** Người đang dùng app qua Zalo. Đã bật đăng nhập thì phải là tài khoản đã ghép, còn hoạt động và còn quyền sửa. */
  function zaloUser(owner) {
    if (!auth.enabled()) return null;
    const user = auth.users().find((u) => u.id === owner.userId && u.active);
    if (!user) throw new HttpError(403, 'App đã bật đăng nhập. Hãy mở Cài đặt > Zalo trong app và ghép lại tài khoản này.');
    if (!may(user, 'edit')) throw new HttpError(403, 'Tài khoản của bạn trong app không có quyền lập phiếu.');
    return user;
  }
  let zaloNow = null;
  // Người đề nghị và bộ phận ghi vào phiếu, chọn lúc ghép tài khoản.
  let zaloHeader = {};
  const zaloAsk = createAsk({ toBuy: store.toBuy, requests: store.allRequests, today: localDay });
  /** Cách gọi riêng người dùng bảo nhớ, và số lần đã chọn một mã cho một cách gọi. Khóa: chữ đã bỏ dấu; giá trị: mã định danh ẩn của mã hàng. */
  const nickBook = () => { try { return { names: {}, picks: {}, ...JSON.parse(store.getMeta('zaloNames') || '{}') }; } catch { return { names: {}, picks: {} }; } };
  const nickSave = (x) => store.setMeta('zaloNames', JSON.stringify(x));
  const nicks = {
    get: (key) => nickBook().names[key]?.sid || '',
    set(key, sid, say) { const x = nickBook(); x.names[key] = { sid, say: String(say).slice(0, 60) }; nickSave(x); },
    drop(key) { const x = nickBook(); delete x.names[key]; nickSave(x); },
    list: () => Object.values(nickBook().names),
    seen(key, sid) { const x = nickBook(); const had = x.picks[key]?.sid === sid ? x.picks[key].n : 0; delete x.picks[key]; x.picks[key] = { sid, n: had + 1 }; x.picks = Object.fromEntries(Object.entries(x.picks).slice(-200)); nickSave(x); return had + 1; },
  };
  const zaloMay = (need, what) => { if (zaloNow && !may(zaloNow, need)) throw new HttpError(403, `Tài khoản của bạn trong app không có quyền ${what}.`); };
  /** Ghi hàng về theo tin nhắn đã đồng ý. "Đã nhận" thì số đã về cũng phải đủ tới đó. Trả về hàm hoàn tác. */
  function arriveBy(kind, items) {
    const day = localDay();
    const user = zaloNow;
    const came = items.map(({ line: l, qty }) => ({ l, add: Math.round((kind === 'came' ? qty : Math.max(0, l.got + qty - l.issued)) * 1e6) / 1e6 })).filter((x) => x.add > 0);
    if (came.length) zaloMay('buy', 'ghi hàng về');
    if (kind === 'got') zaloMay('request', 'ghi đã nhận');
    if (came.length) store.arriveLines({ lines: came.map(({ l, add }) => ({ requestId: l.requestId, uid: l.uid, from: l.issued, add, day })) });
    const receive = (back) => { for (const [id, list] of Map.groupBy(items, (x) => x.line.requestId)) store.receive(id, list.map(({ line: l, qty }) => ({ uid: l.uid, qty: Math.round((l.got + (back ? 0 : qty)) * 1e6) / 1e6 })), { user, day }); };
    if (kind === 'got') receive(false);
    pushSoon();
    return () => {
      if (kind === 'got') receive(true);
      if (came.length) store.arriveLines({ lines: came.map(({ l, add }) => ({ requestId: l.requestId, uid: l.uid, from: Math.round((l.issued + add) * 1e6) / 1e6, add: -add, day: l.arrivedOn })) });
      pushSoon();
    };
  }
  /** Các dự án chưa xong, có phiếu mới nhất đứng trước. */
  function openProjects() {
    const closed = new Set(store.projects().filter((p) => p.closed).map((p) => projectKey(p.name)));
    const names = [...store.allRequests().toSorted((a, b) => b.id - a.id).map((r) => r.header.project), ...store.projects().map((p) => p.name)].filter(Boolean);
    return [...new Map(names.filter((n) => !closed.has(projectKey(n))).map((n) => [projectKey(n), n])).values()];
  }
  const zaloChat = createZaloChat({
    ledger: createLedger({ history: store.history, toBuy: store.toBuy, requests: store.allRequests, receipts: store.receipts, getStock: () => stockNow(), today: localDay }),
    nicks, arrive: arriveBy, titled: known.titled,
    keep: { load: () => store.getMeta('zaloDraft'), save: (text) => store.setMeta('zaloDraft', text) },
    sendBuy(id, on) { zaloMay('edit', 'gửi mua hàng'); store.sendRequest(id, { on, version: store.getRequest(id).version }); pushSoon(); },
    /** Sửa phiếu đang soạn. Các mục khác của phiếu giữ nguyên. */
    update(id, { project, title, due, contract, lines }) {
      const r = store.getRequest(id);
      if (r.sentAt) throw new HttpError(409, 'Phiếu này vừa được gửi mua hàng nên tôi không sửa nữa.');
      store.updateRequest(id, { ...r, header: { ...r.header, project, title, deliveryDate: due, contract }, lines });
      pushSoon();
    },
    status: zaloAsk.answer, today: localDay, ...createAnswers({ history: store.history, getStock: () => stockNow() }),
    async parse({ text, before, draft }) {
      const key = store.getMeta('aiKey');
      const log = (note) => key && store.aiLog.ask({ user: zaloNow, sent: [{ what: 'text', label: 'Câu nhắn Zalo', rows: 1 + before.length + draft.length }], note });
      try { const out = await parseMessage({ key, text, before, draft, day: localDay(), fetchImpl }); log('Qua Zalo'); return out; } catch (e) { log('Qua Zalo. AI không trả lời được'); throw e; }
    },
    /** Ghi một bộ vào danh mục khi người dùng bảo nhớ: động cơ này đi với driver và cáp nào. */
    remember({ d, v }, mates) {
      const card = store.catalog().find((x) => x.id === d.id);
      if (!card) throw new HttpError(404, 'Động cơ này không còn trong danh mục.');
      store.saveDevice(card.id, { ...card, variants: card.variants.map((x) => (x.id === v.id ? { ...x, mates: { ...x.mates, ...Object.fromEntries(mates.map((m) => [m.role, m.v.sid])) } } : x)) });
      pushSoon();
    },
    usage: (name) => usageOf({ history: store.history(), project: name, today: localDay() }),
    projects: openProjects,
    /** Ảnh món gửi vào Zalo. Zalo chỉ nhận JPEG, PNG, WebP tới 10 MB. */
    async imageOf(name) {
      const type = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(name).toLowerCase()];
      if (!type || !IMAGE_NAME.test(name)) return null;
      const data = await readFile(path.join(store.imageDir, name)).catch(() => null);
      return data && data.length < 10 * 1024 * 1024 ? { name, data, type } : null;
    },
    async readPhoto(link) {
      const key = store.getMeta('aiKey');
      if (!key) throw new HttpError(400, 'chưa có khóa AI. Mở app, bấm Chat AI để dán khóa.');
      let image;
      try { image = await webImage(link, { fetchImpl, ...zaloOptions.web }); } catch (e) { if (e instanceof ImageError) throw new HttpError(502, 'không tải được ảnh từ Zalo.'); throw e; }
      store.aiLog.ask({ user: zaloNow, sent: [{ what: 'photo', label: 'Ảnh gửi qua Zalo', rows: 1 }], note: 'Qua Zalo' });
      return readLabel({ key, image: image.body, mime: image.type, fetchImpl });
    },
    save({ plan, lines, count }) {
      const log = store.aiLog.ask({ user: zaloNow, sent: [], plan, note: 'Phiếu lập qua Zalo' });
      const { requestId } = agreePlan({ user: zaloNow, input: { log, count, header: { ...zaloHeader, date: localDay(), type: REQUEST_TYPES[0] } }, lines });
      pushSoon();
      return requestId;
    },
    async excelOf(id) { const { wb, name } = await requestExcel(id); return { name, data: Buffer.from(await wb.xlsx.writeBuffer()) }; },
    catalog: store.catalog, project: known.project, request: (id) => store.allRequests().find((r) => r.id === id) || null,
  });
  const zalo = createZalo({
    getMeta: store.getMeta, setMeta: store.setMeta, fetchImpl, ...zaloOptions,
    taken: (id) => (zaloKho.botId() === id ? 'Nhận phiếu cho Thủ kho' : ''),
    morning: zaloAsk.morning,
    async onMessage(message, to, owner) {
      // Đang nhắn qua Zalo cũng là đang dùng app: app không tự khởi động lại giữa chừng.
      usedAt = Date.now();
      try { zaloNow = zaloUser(owner); } catch (e) { await to.say(e.message); return; }
      zaloHeader = owner.header || {};
      try { await zaloChat(message, to); } finally { usedAt = Date.now(); }
    },
  });
  // ---- Bot thứ hai, dành cho thủ kho: ảnh phiếu gửi vào thì chờ trong app, trang của Thủ kho tự mở ra nhập.
  const { slips } = store;
  /** Dự án còn dùng, không kể dự án trong thùng rác. */
  const allProjects = () => [...new Map([...openProjects(), ...store.projects().map((p) => p.name)].map((n) => [projectKey(n), n])).values()];
  const keeperChat = createKeeperChat({
    slips, known: allProjects, clock: zaloOptions.clock, gather: zaloOptions.delays?.slips,
    /** Dự án đang chờ hàng về đứng trước. */
    projects() {
      const due = new Set(warehouse.coming().map((x) => projectKey(x.project)));
      return openProjects().sort((a, b) => due.has(projectKey(b)) - due.has(projectKey(a)));
    },
    download: (link, max) => webFile(link, { fetchImpl, ...zaloOptions.web, max }),
    readFile: (x) => readFile(slips.fileOf(x)),
    reach: (id) => zaloKho.reach(id),
  });
  const zaloKho = createZalo({
    getMeta: store.getMeta, setMeta: store.setMeta, fetchImpl, ...zaloOptions,
    meta: 'zaloKho', hello: KEEPER_HELLO, many: true, most: 200,
    taken: (id) => (zalo.botId() === id ? 'Đặt hàng qua Zalo' : ''),
    async onMessage(message, to, owner) {
      usedAt = Date.now();
      // Đã bật đăng nhập thì tài khoản lấy mã ghép phải còn dùng và còn quyền giữ kho.
      const user = auth.enabled() && auth.users().find((u) => u.id === owner.userId && u.active);
      if (auth.enabled() && !(user && may(user, 'stock'))) { await to.say('App đã bật đăng nhập. Hãy mở Cài đặt > Zalo thủ kho trong app và ghép lại tài khoản này.'); return; }
      await keeperChat.message(message, to, owner);
    },
  });
  const keeperTimer = setInterval(() => keeperChat.remind().catch((e) => console.error('Zalo kho:', e.message)), zaloOptions.delays?.remind || 60_000).unref();
  const zaloKhoView = (req) => {
    const { pairing, owner, morning, photos, ...x } = zaloKho.status();
    const last = slips.latest();
    return { ...x, pairing: auth.enabled() || isLocal(req) ? pairing : null, last: last && { at: last.at, w: last.w, h: last.h, pdf: last.pdf, small: Boolean(last.w) && Math.max(last.w, last.h) < SMALL_SLIP } };
  };
  const slipView = (screen) => (x) => ({ id: x.id, project: x.project, at: x.at, sender: x.sender, pdf: x.pdf, small: Boolean(x.w) && Math.max(x.w, x.h) < SMALL_SLIP, parked: x.parked, held: slips.holderOf(x.id) === screen ? 'here' : slips.holderOf(x.id) ? 'other' : '' });
  const screenOf = (v) => { if (!/^[0-9a-f]{16,64}$/.test(v || '')) throw new HttpError(400, 'Thiếu mã màn hình.'); return v; };
  const cleanMine = (x) => Object.fromEntries(['requester', 'position', 'department', 'checker', 'approver'].map((k) => [k, String(x?.[k] ?? '').trim().slice(0, 200)]).filter(([, v]) => v));
  /** Nối Zalo cho phép điều khiển app từ xa: chưa bật đăng nhập thì chỉ làm được trên chính máy đang chạy app. */
  const zaloSet = async (req, work, bot = zalo) => {
    const input = await readJson(req);
    if (!auth.enabled() && !isLocal(req)) throw new HttpError(403, 'Chỉ cài đặt được Zalo trên chính máy đang chạy app.');
    await work(input);
    return bot === zalo ? zalo.status() : zaloKhoView(req);
  };

  const routes = [
    // Để lần mở sau biết cổng này đang là app này hay phần mềm khác. Không trả về dữ liệu gì.
    ['GET', /^\/api\/app$/, () => ({ app: APP_ID })],
    ['POST', /^\/api\/stop$/, async (req) => {
      await readJson(req);
      if (!mayStop(req)) throw new HttpError(403, 'Chỉ tắt được từ chính máy đang chạy app.');
      onStop();
      return {};
    }],
    ['GET', /^\/api\/auth$/, me],
    ['POST', /^\/api\/auth\/setup$/, async (req) => {
      const input = await readJson(req);
      if (!isLocal(req)) throw new HttpError(403, 'Hãy bật đăng nhập trên máy đang chạy app.');
      return signedIn(await auth.setup(input), req);
    }],
    ['POST', /^\/api\/auth\/login$/, async (req) => signedIn(await auth.login(await readJson(req), req.socket.remoteAddress), req)],
    ['POST', /^\/api\/auth\/logout$/, async (req) => { await readJson(req); return signedIn(auth.logout(req), req); }],
    ['PUT', /^\/api\/auth\/password$/, async (req) => signedIn(await auth.changePassword(req.user.id, await readJson(req)), req)],
    ['GET', /^\/api\/users$/, () => auth.users()],
    ['POST', /^\/api\/users$/, async (req) => { const input = await readJson(req); if (!auth.enabled()) throw new HttpError(409, 'Hãy bật đăng nhập trước.'); await auth.create(input); return auth.users(); }],
    ['PUT', /^\/api\/users\/(\d+)$/, async (req, id) => { await auth.update(Number(id), await readJson(req)); return auth.users(); }],
    ['GET', /^\/api\/requests\/(\d+)\/approval$/, (req, id) => { store.getRequest(Number(id)); return approval.log(Number(id)); }],
    ['POST', /^\/api\/requests\/(\d+)\/approval$/, async (req, id) => {
      const input = await readJson(req);
      if (!req.user) throw new HttpError(409, 'Hãy bật đăng nhập trong mục Cài đặt để ghi nhận người duyệt.');
      if (!may(req.user, input.action === 'sent' ? 'edit' : 'approve')) throw new HttpError(403, 'Tài khoản của bạn không có quyền này.');
      const request = store.getRequest(Number(id));
      approval.add(request, input, req.user);
      return approval.of(request);
    }],
    ['GET', /^\/api\/config$/, () => ({ requestTypes: REQUEST_TYPES, recentDays: RECENT_DAYS, company: COMPANY.name })],
    // Trang cài đặt kho Google Sheet hỏi thẳng Sheet (?sheet), các trang khác lấy số đang dùng.
    ['GET', /^\/api\/stock$/, (req) => (usesOwnStock() && !req.url.includes('?sheet') ? stockNow() : stockFor(req, req.url.endsWith('now') ? 'now' : req.url.endsWith('refresh')))],
    ['POST', /^\/api\/stocks$/, async (req) => stockFor(req, stockList.add(await readJson(req)))],
    ['POST', /^\/api\/stocks\/check$/, async (req) => {
      const { link } = await readJson(req);
      if (!csvUrl(link)) throw new HttpError(400, 'Đây không phải link Google Sheet.');
      return stock.check(link);
    }],
    ['PUT', /^\/api\/stocks\/(kho\d+)$/, async (req, id) => { stockList.update(id, await readJson(req)); return stockFor(req, id); }],
    ['POST', /^\/api\/stocks\/(kho\d+)\/refresh$/, async (req, id) => { await readJson(req); return stockFor(req, id); }],
    ['DELETE', /^\/api\/stocks\/(kho\d+)$/, (req, id) => { stockList.remove(id); return stockFor(req, false); }],
    ['GET', /^\/api\/pending-images$/, () => store.pendingImages()],
    ['GET', /^\/api\/variants\/lost-images$/, () => store.lostImages.list()],
    ['POST', /^\/api\/variants\/lost-images$/, async (req) => {
      const { take, skip } = await readJson(req);
      if (![take, skip].every((x) => Array.isArray(x) && x.every(Number.isInteger))) throw new HttpError(400, 'Danh sách món không hợp lệ.');
      return { ...store.lostImages.apply({ take, skip }), requests: store.followed().length };
    }],
    // File bổ sung hãng, quy cách, link. Không có take thì chỉ xem trước, không ghi gì.
    ['POST', /^\/api\/variants\/supplement$/, async (req) => {
      const { file, take } = await readJson(req);
      if (take === undefined) return store.supplement.list(file);
      if (!Array.isArray(take) || !take.every(Number.isInteger)) throw new HttpError(400, 'Danh sách món không hợp lệ.');
      return { ...store.supplement.apply(file, take), requests: store.followed().length };
    }],
    ['PUT', /^\/api\/variants\/(\d+)\/image$/, async (req, id) => { store.finishImage(Number(id), (await readJson(req)).image); return {}; }],
    ['PUT', /^\/api\/variants\/(\d+)\/pin$/, async (req, id) => { store.pinVariant(Number(id), (await readJson(req)).pin); return {}; }],
    ['GET', /^\/api\/catalog$/, () => store.catalog()],
    ['POST', /^\/api\/devices$/, async (req) => store.saveDevice(null, await readJson(req))],
    ['PUT', /^\/api\/devices\/departments$/, async (req) => ({ count: store.departments.assign((await readJson(req)).assign) })],
    ['GET', /^\/api\/departments$/, () => store.departments.list()],
    ['POST', /^\/api\/departments$/, async (req) => store.departments.add(await readJson(req))],
    ['PUT', /^\/api\/departments\/([\w-]+)$/, async (req, id) => store.departments.update(id, await readJson(req))],
    ['PUT', /^\/api\/devices\/(\d+)$/, async (req, id) => {
      const input = await readJson(req);
      // Bỏ một mã khỏi thiết bị cũng là xóa.
      const kept = new Set((Array.isArray(input.variants) ? input.variants : []).map((v) => v?.id));
      const device = store.catalog().find((d) => d.id === Number(id));
      const gone = device?.variants.filter((v) => !kept.has(v.id)).map((v) => v.id) || [];
      if (!gone.length) { const saved = store.saveDevice(Number(id), input); return { ...saved, requests: store.followed() }; }
      requireDelete(req);
      const confirmDeleted = store.sync.markDeleted(gone);
      const saved = store.saveDevice(Number(id), input);
      confirmDeleted();
      return { ...saved, requests: store.followed() };
    }],
    ['GET', /^\/api\/brands$/, () => store.brandAliases()],
    ['PUT', /^\/api\/brands$/, async (req) => { store.renameBrand(await readJson(req)); return store.brandAliases(); }],
    ['GET', /^\/api\/devices\/arrange$/, () => ({ last: store.arrange.last() })],
    ['POST', /^\/api\/devices\/arrange$/, async (req) => store.arrange.apply(await readJson(req))],
    ['POST', /^\/api\/devices\/arrange\/undo$/, async (req) => { await readJson(req); store.arrange.undo(); return { ok: true }; }],
    ['POST', /^\/api\/devices\/merge$/, async (req) => store.mergeDevices(await readJson(req))],
    ['POST', /^\/api\/variants\/(\d+)\/split$/, (req, id) => store.splitVariant(Number(id))],
    ['DELETE', /^\/api\/variants\/(\d+)$/, (req, id) => {
      requireDelete(req);
      const confirmDeleted = store.sync.markDeleted([Number(id)]);
      store.deleteVariant(Number(id));
      confirmDeleted();
      return {};
    }],
    ['DELETE', /^\/api\/devices\/(\d+)$/, (req, id) => {
      requireDelete(req);
      const confirmDeleted = store.sync.markDeleted(store.catalog().find((d) => d.id === Number(id))?.variants.map((v) => v.id) || []);
      store.deleteDevice(Number(id));
      confirmDeleted();
      return {};
    }],
    ['PUT', /^\/api\/delete-password$/, async (req) => {
      const { password, current } = await readJson(req);
      if (!isLocal(req)) throw new HttpError(403, 'Chỉ đặt được trên chính máy đang chạy app.');
      try { store.sync.deletePass.set(password, current); } catch (e) { throw new HttpError(e.status || 500, e.message); }
      return {};
    }],
    ['GET', /^\/api\/projects$/, () => store.projects()],
    ['POST', /^\/api\/projects$/, async (req) => { store.createProject(await readJson(req)); return store.projects(); }],
    ['PUT', /^\/api\/projects$/, async (req) => { store.updateProject(await readJson(req)); return store.projects(); }],
    ['PUT', /^\/api\/projects\/name$/, async (req) => { const { name, newName } = await readJson(req); store.updateProject({ name, newName: String(newName ?? '') }); return store.projects(); }],
    ['DELETE', /^\/api\/projects$/, async (req) => { store.deleteProject(await readJson(req)); return store.projects(); }],
    ['GET', /^\/api\/projects\/requests$/, (req) => store.projectRequests(URL.parse(req.url, 'http://x').searchParams.get('name') || '')],
    // Nạp dự án từ file "Xuất dữ liệu". Không có mode thì chỉ xem trước, không ghi gì.
    ['POST', /^\/api\/projects\/import$/, async (req) => {
      if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, 'Cần gửi file.');
      const file = await readProject(await readBody(req, MAX_PROJECT));
      const lines = file.requests.flatMap((r) => r.lines);
      const lost = (l) => l.image && !file.images.has(l.image) && !existsSync(path.join(store.imageDir, l.image));
      const query = URL.parse(req.url, 'http://x').searchParams;
      const mode = query.get('mode');
      if (!mode) {
        const { nameTaken, requests } = store.compareProject(file);
        return {
          name: file.name, closed: file.closed, errors: file.errors, nameTaken, missingImages: lines.filter(lost).length,
          requests: requests.map((r) => ({ ref: r.ref, title: r.header.title, requester: r.header.requester, count: r.lines.length, exists: r.exists })),
        };
      }
      if (!['new', 'add'].includes(mode)) throw new HttpError(400, 'Hãy chọn cách nạp.');
      if (file.errors.length) throw new HttpError(400, `File có ${file.errors.length} chỗ cần sửa nên app chưa ghi gì. ${file.errors[0]}`);
      const devices = store.catalog();
      const known = new Map();
      for (const l of lines) {
        if (lost(l)) l.image = '';
        // Chỉ nối với danh mục khi chắc chắn; nội dung luôn lấy đúng như trong file, không thêm gì vào danh mục.
        l.sid = store.sidOf(l.sid);
        const key = JSON.stringify([l.name, l.code, l.brand, l.spec, l.sid]);
        if (!known.has(key)) { const m = matchLine(l, devices); known.set(key, m.state === 'ok' ? { deviceId: m.options[0].d.id, variantId: m.options[0].v.id } : {}); }
        Object.assign(l, known.get(key));
      }
      const out = store.importProject(file, mode, query.get('name'));
      for (const [name, data] of file.images) saveImage(name, data);
      return out;
    }],
    ['GET', /^\/api\/requests$/, () => withApprovals(store.listRequests(), (r) => r.id)],
    ['POST', /^\/api\/requests$/, async (req) => store.createRequest(await readJson(req))],
    ['GET', /^\/api\/requests\/(\d+)$/, (req, id) => withApproval(store.getRequest(Number(id)))],
    ['PUT', /^\/api\/requests\/(\d+)$/, async (req, id) => withApproval(store.updateRequest(Number(id), await readJson(req)))],
    ['POST', /^\/api\/requests\/(\d+)\/send$/, async (req, id) => withApproval(store.sendRequest(Number(id), await readJson(req)))],
    // Sổ "Đã nhận" của người đề nghị, tách với "Về" của người mua.
    ['POST', /^\/api\/requests\/(\d+)\/receive$/, async (req, id) => store.receive(Number(id), (await readJson(req)).lines, { user: req.user, day: localDay() })],
    ['DELETE', /^\/api\/requests\/(\d+)$/, (req, id) => { store.deleteRequest(Number(id)); return {}; }],
    ['GET', /^\/api\/to-buy$/, () => withApprovals(store.toBuy(), (l) => l.requestId)],
    ['POST', /^\/api\/to-buy\/arrive$/, async (req) => { store.arriveLines(await readJson(req)); return { ok: true }; }],
    ['POST', /^\/api\/to-buy\/note$/, async (req) => { store.noteLines(await readJson(req)); return { ok: true }; }],
    ['POST', /^\/api\/to-buy\/order$/, async (req) => { store.orderLines(await readJson(req)); return withApprovals(store.toBuy(), (l) => l.requestId); }],
    // Đơn đặt hàng. App chỉ tạo file, không gửi gì cho nhà cung cấp.
    ['GET', /^\/api\/orders$/, () => store.orders.list()],
    ['GET', /^\/api\/orders\/next$/, () => ({ number: store.orders.nextNumber(localDay()) })],
    ['GET', /^\/api\/orders\/(\d+)$/, (req, id) => store.orders.get(Number(id))],
    ['POST', /^\/api\/orders$/, async (req) => store.orders.create(await readJson(req), req.user)],
    ['PUT', /^\/api\/orders\/(\d+)$/, async (req, id) => store.orders.update(Number(id), await readJson(req), req.user)],
    ['POST', /^\/api\/orders\/(\d+)\/cancel$/, async (req, id) => store.orders.cancel(Number(id), await readJson(req))],
    // Máy khác mở app bằng địa chỉ nào. Chỗ của file cài đặt chỉ cho xem trên chính máy đang chạy app.
    ['GET', /^\/api\/network$/, (req) => ({ ...reachOf(listening()), login: auth.enabled(), here: isLocal(req), ...(isLocal(req) && { file: path.join(dataDir, CONFIG_FILE) }) })],
    // Kho: hàng về, yêu cầu xuất, hàng còn. Không có giá.
    ['GET', /^\/api\/kho$/, () => ({ rows: warehouse.rows(), projects: store.stockProjects(), renamed: store.renamedProjects(), waits: warehouse.waits(), opened: warehouse.opened(), sheets: stockList.list().map(({ id, name, on }) => ({ id, name, on })) })],
    ['GET', /^\/api\/kho\/waiting$/, () => ({ waiting: warehouse.waiting(), mark: `${boot}.${store.turn()}` })],
    ['GET', /^\/api\/kho\/coming$/, () => warehouse.coming()],
    ['GET', /^\/api\/kho\/moves$/, (req) => warehouse.moves(URL.parse(req.url, 'http://x').searchParams.get('id') || '')],
    ['GET', /^\/api\/kho\/in$/, (req) => warehouse.inDocs(URL.parse(req.url, 'http://x').searchParams.get('project'))],
    // zalo: nhập từ phiếu gửi qua Zalo nào. Phiếu đó đã nhập ở máy khác thì dừng, để khỏi nhập hai lần.
    ['POST', /^\/api\/kho\/in$/, async (req) => ({ id: await khoWrite(req, (input) => {
      if (input.zalo) slips.need(Number(input.zalo));
      const id = warehouse.receive({ ...input, photos: photosOf(input.photos) }, keeperOf(req, input), localDay());
      if (input.zalo) slips.done(Number(input.zalo), id);
      return id;
    }) })],
    // Trang của Thủ kho hỏi vài giây một lần: có phiếu nào đang chờ, và màn hình này có nên mở phiếu nào không.
    ['GET', /^\/api\/kho\/slips$/, (req) => {
      const q = URL.parse(req.url, 'http://x').searchParams;
      const screen = screenOf(q.get('screen'));
      const open = slips.screen(screen, { idle: Math.max(0, Number(q.get('idle')) || 0), busy: q.has('busy'), hidden: q.has('hidden'), hold: Number(q.get('hold')) || null });
      return { on: zaloKho.on(), open, list: slips.waiting().map(slipView(screen)) };
    }],
    ['POST', /^\/api\/kho\/slips\/(\d+)\/take$/, async (req, id) => { const { screen } = await readJson(req); return slipView(screen)(slips.take(Number(id), screenOf(screen))); }],
    ['POST', /^\/api\/kho\/slips\/(\d+)\/leave$/, async (req, id) => { const { screen } = await readJson(req); slips.leave(Number(id), screenOf(screen)); return { ok: true }; }],
    ['POST', /^\/api\/kho\/slips\/bye$/, async (req) => { slips.bye(screenOf((await readJson(req)).screen)); return { ok: true }; }],
    ['POST', /^\/api\/kho\/slips\/(\d+)\/project$/, async (req, id) => {
      const { project } = await readJson(req);
      const key = projectKey(String(project ?? ''));
      const name = key ? allProjects().find((n) => projectKey(n) === key) : '';
      if (name === undefined) throw new HttpError(404, 'Không tìm thấy dự án này.');
      slips.place(Number(id), name);
      return { project: name };
    }],
    ['DELETE', /^\/api\/kho\/slips\/(\d+)$/, (req, id) => { slips.off(Number(id)); return { ok: true }; }],
    ['POST', /^\/api\/kho\/photo$/, takeImage],
    // Đọc file Excel, CSV của nhà cung cấp để điền sẵn cửa sổ nhập hàng. Chỉ trả tên, mã, hãng, quy cách, đơn vị, số lượng; không trả giá.
    ['POST', /^\/api\/kho\/read$/, async (req) => { const table = await tableIn(req); return slipLines(table); }],
    ['POST', /^\/api\/kho\/in\/(\d+)\/edit$/, async (req, id) => { await khoWrite(req, (input) => warehouse.editIn(Number(id), keeperOf(req, input), input)); return { ok: true }; }],
    ['POST', /^\/api\/kho\/in\/(\d+)\/cancel$/, async (req, id) => { await khoWrite(req, (input) => warehouse.cancelIn(Number(id), keeperOf(req, input), input)); return { ok: true }; }],
    ['GET', /^\/api\/kho\/out$/, (req) => warehouse.outDocs(URL.parse(req.url, 'http://x').searchParams.get('project'))],
    ['POST', /^\/api\/kho\/out$/, async (req) => ({ id: await khoWrite(req, (input) => {
      if (input.now === true && auth.enabled() && !may(req.user, 'stock')) throw new HttpError(403, 'Chỉ thủ kho xuất hàng ngay được.');
      return warehouse.ask(input, keeperOf(req, input), localDay());
    }) })],
    ['POST', /^\/api\/kho\/out\/(\d+)\/done$/, async (req, id) => { await khoWrite(req, (input) => warehouse.confirm(Number(id), keeperOf(req, input), localDay(), input)); return { ok: true }; }],
    ['POST', /^\/api\/kho\/out\/(\d+)\/cancel$/, async (req, id) => {
      await khoWrite(req, (input) => {
        const { state, userId } = warehouse.ownerOf(Number(id));
        // Người yêu cầu tự hủy được yêu cầu của mình khi chưa xuất. Phiếu đã xuất thì chỉ thủ kho hủy.
        if (auth.enabled() && !may(req.user, 'stock') && (state !== 'wait' || userId !== req.user.id)) throw new HttpError(403, state === 'wait' ? 'Yêu cầu này của người khác.' : 'Chỉ thủ kho hủy được phiếu đã xuất.');
        warehouse.cancelOut(Number(id), keeperOf(req, input), input);
      });
      return { ok: true };
    }],
    // Lấy tồn đầu từ một kho Google Sheet, một lần. Không có go thì chỉ xem trước.
    ['POST', /^\/api\/kho\/open$/, async (req) => {
      const input = await readJson(req);
      const sheet = stockList.list().find((s) => s.id === input.source);
      if (!sheet) throw new HttpError(404, 'Không tìm thấy kho Google Sheet này. Hãy thêm ở Cài đặt > Kho Google Sheet.');
      const { connected, error, items = [] } = await stock.read(sheet.link);
      if (!connected) throw new HttpError(502, `Chưa đọc được "${sheet.name}". ${error}`);
      if (input.go !== true) return { name: sheet.name, count: items.filter((i) => i.qty > 0).length, empty: items.filter((i) => !(i.qty > 0)).length, doubt: items.filter((i) => i.qty > 0 && i.fromReceived).map(({ id, name, code, unit, qty, note }) => ({ id, name, code, unit, qty, note })) };
      return warehouse.open({ source: sheet.id, name: sheet.name, items, skip: Array.isArray(input.skip) ? input.skip : [] }, keeperOf(req, input), input, localDay());
    }],
    ['GET', /^\/api\/trash$/, () => store.trash()],
    ['GET', /^\/api\/trash\/projects$/, () => store.trashedProjects()],
    ['POST', /^\/api\/trash\/projects\/(\d+)\/restore$/, (req, id) => store.restoreProject(Number(id))],
    ['POST', /^\/api\/trash\/(\d+)\/restore$/, (req, id) => store.restoreRequest(Number(id))],
    ['DELETE', /^\/api\/trash\/(\d+)$/, (req, id) => { store.purgeRequest(Number(id)); return store.trash(); }],
    ['GET', /^\/api\/backups$/, () => store.backup.list()],
    ['POST', /^\/api\/backups$/, async (req) => { await readJson(req); store.backup.daily(); return store.backup.list(); }],
    ['POST', /^\/api\/backups\/restore$/, async (req) => { store.backup.restore((await readJson(req)).name); return store.backup.list(); }],
    // Danh sách thiết bị dùng chung qua một thư mục đã đồng bộ lên mạng (Google Drive).
    ['GET', /^\/api\/sync$/, () => syncView()],
    // Ai cũng xem được máy này đã nối hay chưa, để biết thiết bị vừa sửa có tới máy khác không.
    ['GET', /^\/api\/shared$/, () => ({ connected: store.sync.view().connected })],
    // Lượt đầu nối qua web có thể lâu vì gửi nhiều ảnh, nên chờ tối đa vài giây rồi để chạy tiếp ở nền.
    ['PUT', /^\/api\/sync$/, async (req) => { await soon(store.sync.connect((await readJson(req)).folder)); return syncView(); }],
    ['DELETE', /^\/api\/sync$/, () => { store.sync.configure(''); return syncView(); }],
    ['POST', /^\/api\/sync$/, async (req) => { await readJson(req); await soon(store.sync.cycle()); return syncView(); }],
    ['POST', /^\/api\/sync\/default$/, async (req) => {
      await readJson(req);
      const link = sharedLink();
      if (!link) throw new HttpError(409, 'App chưa có sẵn link danh sách chung. Hãy dán link kết nối.');
      if (store.sync.view().connected) throw new HttpError(409, 'Máy này đã nối danh sách chung.');
      store.sync.configure(link, true);
      await soon(store.sync.cycle());
      return syncView();
    }],
    ['POST', /^\/api\/sync\/script$/, async (req) => {
      const { folder } = await readJson(req);
      // Mã này có khóa, chỉ cần lúc chưa nối.
      if (store.sync.view().web) throw new HttpError(409, 'Máy này đã nối danh sách chung. Muốn làm lại từ đầu thì ngắt trước.');
      return { code: store.sync.script(folder) };
    }],
    ['GET', /^\/api\/updates$/, (req) => ({ news: store.sync.news(), app: updater.status(), recent: updater.recent?.() || null, canUpdate: Boolean(onRestart) && mayStop(req) })],
    ['POST', /^\/api\/updates\/seen$/, async (req) => { const { until, app } = await readJson(req); if (app) updater.seen(); else store.sync.seen(until); return {}; }],
    // launch.js gọi khi người dùng bấm mở app mà app đang chạy ẩn. Có trang đang mở thì không cập nhật, để không cắt ngang việc đang làm.
    ['POST', /^\/api\/updates\/auto$/, async (req) => {
      await readJson(req);
      if (!onRestart || !isLocal(req)) throw new HttpError(403, 'Chỉ cập nhật được trên chính máy đang chạy app.');
      const quiet = () => Date.now() - usedAt > quietMs;
      try {
        if (!autoOn() || !quiet() || !await updater.wanted() || !quiet()) return { updated: false };
        store.backup.beforeUpgrade();
        const updated = await updater.apply();
        if (updated) onRestart();
        return { updated };
      } catch (e) {
        console.error('Tự cập nhật:', e.message);
        return { updated: false };
      }
    }],
    ['POST', /^\/api\/updates\/apply$/, async (req) => {
      await readJson(req);
      if (!onRestart || !mayStop(req)) throw new HttpError(403, 'Chỉ cập nhật được trên chính máy đang chạy app.');
      store.backup.beforeUpgrade();
      const updated = await updater.apply().catch((e) => { throw new HttpError(e.status || 500, e.message); });
      if (updated) onRestart();
      return { updated };
    }],
    // Khóa AI chỉ nằm trên máy này, không bao giờ trả về trình duyệt.
    ['GET', /^\/api\/ai$/, () => ({ ready: Boolean(store.getMeta('aiKey')), data: aiReads() })],
    ['PUT', /^\/api\/ai\/data$/, async (req) => {
      const on = (await readJson(req)).on === true;
      if (on !== aiReads()) { store.setMeta('aiData', on ? '1' : '0'); store.aiLog.switched(req.user, on); }
      return { data: on };
    }],
    ['GET', /^\/api\/ai\/log$/, () => store.aiLog.list().map(({ userId, ...x }) => x)],
    ['GET', /^\/api\/data-check$/, () => checkData({ devices: store.catalog(), requests: store.listRequests(), orders: store.orders.list() })],
    ['PUT', /^\/api\/ai$/, async (req) => {
      const key = String((await readJson(req)).key || '').trim();
      if (!/^[\x21-\x7e]{10,300}$/.test(key)) throw new HttpError(400, 'Khóa này không đúng dạng.');
      store.setMeta('aiKey', key);
      return { ready: true };
    }],
    ['POST', /^\/api\/ai\/chat$/, aiChat],
    ['POST', /^\/api\/ai\/agree$/, aiAgree],
    ['GET', /^\/api\/zalo$/, (req) => { const { pairing, ...x } = zalo.status(); return { ...x, pairing: auth.enabled() || isLocal(req) ? pairing : null }; }],
    ['PUT', /^\/api\/zalo$/, (req) => zaloSet(req, ({ key }) => { zaloChat.clear(); return key ? zalo.connect(key) : zalo.forget(); })],
    ['POST', /^\/api\/zalo\/pair$/, (req) => zaloSet(req, ({ header }) => { zaloChat.clear(); return zalo.pair({ userId: req.user?.id ?? null, header: cleanMine(header) }); })],
    ['PUT', /^\/api\/zalo\/header$/, (req) => zaloSet(req, ({ header }) => zalo.setHeader(cleanMine(header)))],
    ['PUT', /^\/api\/zalo\/morning$/, (req) => zaloSet(req, ({ on }) => zalo.setMorning(on === true))],
    ['PUT', /^\/api\/zalo\/photos$/, (req) => zaloSet(req, ({ on }) => zalo.setPhotos(on === true))],
    ['DELETE', /^\/api\/zalo\/pair$/, (req) => { if (!auth.enabled() && !isLocal(req)) throw new HttpError(403, 'Chỉ cài đặt được Zalo trên chính máy đang chạy app.'); zaloChat.clear(); zalo.unpair(); return zalo.status(); }],
    ['GET', /^\/api\/zalo-kho$/, (req) => zaloKhoView(req)],
    ['PUT', /^\/api\/zalo-kho$/, (req) => zaloSet(req, ({ key }) => (key ? zaloKho.connect(key) : zaloKho.forget()), zaloKho)],
    ['POST', /^\/api\/zalo-kho\/pair$/, (req) => zaloSet(req, () => zaloKho.pair({ userId: req.user?.id ?? null }), zaloKho)],
    ['POST', /^\/api\/zalo-kho\/unpair$/, (req) => zaloSet(req, ({ at }) => zaloKho.unpair(String(at || '')), zaloKho)],
    ['GET', /^\/api\/history$/, () => store.history()],
    ['GET', /^\/api\/kits$/, () => store.kits()],
    ['POST', /^\/api\/kits$/, async (req) => { store.createKit(await readJson(req)); return store.kits(); }],
    ['DELETE', /^\/api\/kits\/(\d+)$/, (req, id) => { store.deleteKit(Number(id)); return store.kits(); }],
    ['POST', /^\/api\/import$/, tableIn],
    ['POST', /^\/api\/images$/, takeImage],
  ];

  const server = http.createServer(async (req, res) => {
    try {
      if (!trustedHost(req.headers.host, allowedHosts)) throw new HttpError(403, 'Tên miền này chưa được phép mở app. Xem mục "Cho máy khác dùng chung" trong README.');
      // Trang web khác không được gửi lệnh thay người dùng, kể cả lệnh không kèm dữ liệu.
      const { origin } = req.headers;
      if (req.method !== 'GET' && origin && URL.parse(origin)?.host !== req.headers.host) throw new HttpError(403, 'Yêu cầu này đến từ trang khác.');
      const pathname = URL.parse(req.url, 'http://x')?.pathname;
      if (!['/api/app', '/api/updates/auto'].includes(pathname)) usedAt = Date.now();
      if (!pathname) throw new HttpError(400, 'Địa chỉ không hợp lệ.');
      if (auth.enabled() && (pathname.startsWith('/api/') || pathname.startsWith('/images/')) && !OPEN.has(`${req.method} ${pathname}`)) {
        req.user = auth.userOf(req);
        if (!req.user) throw new HttpError(401, 'Hãy đăng nhập.');
        if (!may(req.user, needOf(req.method, pathname))) throw new HttpError(403, 'Tài khoản của bạn không có quyền này.');
      }
      const noPrice = priceless(req);
      if (noPrice && BUYING.test(pathname)) throw new HttpError(403, 'Vai trò Thủ kho không dùng Cần mua và Đơn hàng. Muốn xem thì đổi vai trò ở Cài đặt.');
      if (noPrice && req.method !== 'GET' && PRICED_WRITES.test(pathname) && !KEEPER_PROJECTS.test(`${req.method} ${pathname}`)) throw new HttpError(403, 'Vai trò Thủ kho không sửa phiếu mua. Muốn sửa thì đổi vai trò ở Cài đặt.');
      if (req.method === 'PUT' && pathname === '/api/auth/password' && !req.user) throw new HttpError(409, 'App chưa bật đăng nhập.');
      if (req.method === 'POST' && pathname === '/api/web-image') {
        const { link } = await readJson(req);
        try {
          const image = await webImage(String(link || ''), { fetchImpl });
          res.writeHead(200, { 'Content-Type': image.type, 'Cache-Control': 'no-store', ...SAFE_HEADERS });
          res.end(image.body);
        } catch (e) {
          if (!(e instanceof ImageError)) throw e;
          throw new HttpError(e.permanent ? 422 : 502, e.message);
        }
        return;
      }
      if (req.method === 'GET' && pathname === '/api/to-buy/excel') {
        const query = URL.parse(req.url, 'http://x').searchParams;
        const lines = filterBuying(store.toBuy(), { status: query.get('status') || '', department: query.get('department') || '', late: query.has('late'), query: query.get('q') || '' }, localDay());
        await sendExcel(res, await buildBuyList(groupItems(lines, ['supplier', 'due', 'project'].includes(query.get('by')) ? query.get('by') : 'brand')), `Danh sách cần mua ${localDay()}.xlsx`);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/projects/excel') {
        const query = URL.parse(req.url, 'http://x').searchParams;
        const name = query.get('name') || '';
        const merged = query.has('merged');
        // Chỉ bảng tổng hợp lọc được theo bộ phận; file "Xuất dữ liệu" luôn đủ phiếu để nạp lại.
        const department = (merged && query.get('department')) || '';
        if (noPrice && merged) throw new HttpError(403, 'Báo cáo chi phí có đơn giá nên vai trò Thủ kho không xuất được.');
        const all = noPrice ? hidePrice(store.projectRequests(name)) : store.projectRequests(name);
        const requests = all.filter((r) => inDepartment(r.header.department, department));
        if (!requests.length) throw new HttpError(404, 'Dự án chưa có phiếu nào để xuất.');
        const saved = store.projects().find((p) => projectKey(p.name) === projectKey(name));
        const project = { name: saved?.name || requests[0].header.project, closed: Boolean(saved?.closed), requests, only: department && filterLabel(department, all.map((r) => r.header.department)) };
        await sendExcel(res, merged ? buildReport(project, { today: localDay(), imageDir: store.imageDir, logoPath: path.join(PUBLIC, 'assets/logo.png') }) : await buildProject(project, { today: localDay(), imageDir: store.imageDir, withPrice: !noPrice }), `${merged ? 'Báo cáo chi phí' : 'Dữ liệu'} ${safeName([project.name || 'Chưa ghi dự án', project.only].filter(Boolean).join(' '))} ${localDay()}.xlsx`);
        return;
      }
      const os = /^\/api\/sync\/installer\/(windows|mac-linux)$/.exec(pathname)?.[1];
      if (req.method === 'GET' && os) {
        const { folder, web } = store.sync.status();
        let file;
        try { file = installerFor(os, { root: ROOT, link: web ? folder : '' }); } catch (e) { throw new HttpError(409, e.message); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${file.name}"`, 'Cache-Control': 'no-store', ...SAFE_HEADERS });
        res.end(file.text);
        return;
      }
      const order = /^\/api\/orders\/(\d+)\/excel$/.exec(pathname);
      if (req.method === 'GET' && order) {
        const data = store.orders.get(Number(order[1]));
        await sendExcel(res, buildOrder(noPrice ? hidePrice(data) : data, { logoPath: path.join(PUBLIC, 'assets/logo.png'), withPrice: !noPrice }), `Đơn đặt hàng ${safeName(`${data.number} ${data.supplier}`)}.xlsx`);
        return;
      }
      const excel = /^\/api\/requests\/(\d+)\/excel$/.exec(pathname);
      if (req.method === 'GET' && excel) {
        const { wb, name } = await requestExcel(Number(excel[1]), !noPrice && URL.parse(req.url, 'http://x').searchParams.has('price'), noPrice);
        await sendExcel(res, wb, name);
        return;
      }
      const slip = /^\/api\/kho\/slips\/(\d+)\/file$/.exec(pathname);
      if (req.method === 'GET' && slip) { sendFile(req, res, slips.fileOf(slips.need(Number(slip[1])))); return; }
      const issue = /^\/api\/kho\/out\/(\d+)\/excel$/.exec(pathname);
      if (req.method === 'GET' && issue) {
        const doc = warehouse.outDoc(Number(issue[1]));
        await sendExcel(res, buildIssue(doc), `Phiếu xuất kho ${doc.id} ${safeName(doc.project || 'Chưa ghi dự án')} ${doc.doneDay || localDay()}.xlsx`);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/kho/excel') {
        const project = URL.parse(req.url, 'http://x').searchParams.get('project');
        const rows = warehouse.rows().filter((r) => project === null || projectKey(r.project) === projectKey(project));
        await sendExcel(res, buildStockList(rows, { today: localDay() }), `Hàng còn trong kho ${project === null ? '' : `${safeName(project || 'Kho chung')} `}${localDay()}.xlsx`);
        return;
      }
      for (const [method, pattern, handler] of routes) {
        const match = method === req.method && pattern.exec(pathname);
        if (match) {
          if (method === 'GET' && KEPT.has(pathname)) { sendKept(req, res, pathname, handler, noPrice); return; }
          const out = await handler(req, ...match.slice(1));
          if (out?.cookie) res.setHeader('Set-Cookie', out.cookie);
          const data = out?.cookie ? out.data : out;
          sendJson(res, 200, noPrice ? hidePrice(data) : data);
          if (req.method !== 'GET' && /^\/api\/(devices|variants|brands|departments|ai\/)/.test(pathname)) pushSoon();
          return;
        }
      }
      if (req.method !== 'GET' || pathname.startsWith('/api/')) throw new HttpError(404, 'Không tìm thấy.');
      if (pathname.startsWith('/images/')) {
        const name = pathname.slice(8);
        if (!IMAGE_NAME.test(name)) throw new HttpError(404, 'Không tìm thấy ảnh.');
        sendFile(req, res, path.join(store.imageDir, name));
        return;
      }
      let name;
      try { name = decodeURIComponent(pathname); } catch { throw new HttpError(404, 'Không tìm thấy.'); }
      const file = path.normalize(path.join(PUBLIC, name === '/' ? 'index.html' : name));
      if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'Không tìm thấy.');
      // Danh sách chung chỉ đồng bộ lúc mở app: khi khởi động và mỗi lần mở lại trang.
      if (name === '/') store.sync.cycle();
      sendFile(req, res, file);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      sendJson(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'App gặp lỗi. Xem chi tiết ở cửa sổ đang chạy app.', ...(e.needPassword && { needPassword: true }) });
    }
  });
  server.on('listening', () => { zalo.start(); zaloKho.start(); });
  server.on('close', () => { clearTimeout(pushTimer); clearInterval(keeperTimer); zalo.stop(); zaloKho.stop(); keeperChat.stop(); store.close(); });
  server.backup = store.backup;
  server.sync = store.sync;
  /**
   * Bộ cài kèm sẵn link kết nối trong ket-noi.txt: máy chưa nối thì nối một lần cho mỗi lần chạy file cài.
   * Người dùng tự ngắt thì lần mở sau không nối lại, trừ khi chạy lại file cài (file được ghi mới). Đang nối thì không đổi link.
   */
  server.defaultLink = (file) => {
    const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    // File cài không có link vẫn tạo file này, nhưng trống.
    const text = at ? readFileSync(file, 'utf8').trim() : '';
    const used = store.getMeta('syncDefaultUsed');
    if (!text || used === String(at)) return;
    // Bản app trước chỉ ghi '1', không biết là lần cài nào: file vừa ghi xong thì là lần cài này.
    if (store.sync.status().folder || (used === '1' && Date.now() - at > 600_000)) { store.setMeta('syncDefaultUsed', String(at)); return; }
    try { store.sync.configure(text); store.setMeta('syncDefaultUsed', String(at)); } catch (e) { console.error('Link kết nối kèm theo app:', e.message); }
  };
  /** Link có sẵn của app đứng sau link riêng của máy và ket-noi.txt. */
  server.sharedLink = () => store.sync.followDefault(sharedLink());
  server.hasLogin = () => auth.enabled();
  server.updater = updater;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'reset-password') {
    const store = openStore({ dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'), seedDir: path.join(ROOT, 'seed') });
    try { console.log(`Mật khẩu tạm của "${process.argv[3]}": ${await store.auth.reset(process.argv[3])}\nĐăng nhập rồi đổi ngay trong mục Cài đặt.`); } catch (e) { console.error(e.message); process.exitCode = 1; }
    store.close();
    process.exit();
  }
  if (process.argv[2] === 'make-setup') {
    const dataDir = applyConfig(ROOT);
    const store = openStore({ dataDir, seedDir: path.join(ROOT, 'seed') });
    const status = store.sync.status();
    store.close();
    try {
      console.log(`Đã tạo bộ cài: ${await makeSetup({ root: ROOT, link: status.web ? status.folder : '' })}`);
    } catch (e) { console.error(e.message); process.exitCode = 1; }
    process.exit();
  }
  const dataDir = applyConfig(ROOT);
  if (process.env.APP_LOG) logToFile(path.join(dataDir, 'app.log'));
  const port = Number(process.env.PORT) || 3210;
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp({
    dataDir,
    listening: () => ({ host, port }),
    sharedLink: () => { try { return isOff(process.env.LINK_CHUNG) ? '' : sharedLinkIn(readFileSync(path.join(ROOT, 'link-chung.txt'), 'utf8')); } catch { return ''; } },
    onStop: () => stop(),
    onRestart: () => stop(() => {
      const { APP_LOG, OPEN_BROWSER, ...env } = process.env;
      spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'launch.js'], { cwd: ROOT, detached: true, windowsHide: true, stdio: 'ignore', env }).unref();
    }),
    backupDir: process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : undefined,
    allowedHosts: (process.env.ALLOWED_HOSTS || '').toLowerCase().split(/[\s,]+/).filter(Boolean),
  });
  // Đóng cửa sổ thì ghi nốt và đóng file dữ liệu tử tế trước khi thoát.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
  // Tắt từ nút trong Cài đặt: trả lời xong, chờ các yêu cầu đang lưu dở rồi mới đóng dữ liệu.
  let stopping = false;
  function stop(then) {
    if (stopping) return;
    stopping = true;
    console.log(then ? 'Khởi động lại sau khi cập nhật.' : 'Tắt app theo yêu cầu trong Cài đặt.');
    setTimeout(() => {
      server.close(() => { then?.(); process.exit(0); });
      server.closeIdleConnections();
      setTimeout(() => server.closeAllConnections(), 3000).unref();
    }, 200);
  }
  const site = siteOf();
  server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') { console.error(e); process.exit(1); }
    // App đã mở sẵn thì chỉ mở trang, không chạy bản thứ hai. Phần mềm khác chiếm cổng thì báo, không mở nhầm trang của nó.
    if (await whoIs(site) !== 'app') { console.error(busyText(site)); process.exit(1); }
    console.log('App đang chạy sẵn.');
    if (process.env.OPEN_BROWSER) openBrowser(site);
    setTimeout(() => process.exit(0), 500);
  });
  server.listen(port, host, () => {
    console.log(`App đang chạy tại ${site}${process.env.APP_LOG ? '' : '  (đóng cửa sổ này để tắt app)'}`);
    writeTemplate(dataDir);
    if (reachOf({ host, port }).open && !server.hasLogin()) console.log('Máy khác trong mạng đang mở được app mà app chưa bật đăng nhập: ai cũng xem được giá và sửa được số tồn. Hãy bật ở Cài đặt > Tài khoản.');
    if (process.env.OPEN_BROWSER) openBrowser(site);
    server.updater.settled();
    server.backup.daily();
    server.defaultLink(path.join(ROOT, 'ket-noi.txt'));
    server.sharedLink().catch((e) => console.error('Link danh sách chung có sẵn:', e.message)).then(() => server.sync.cycle());
    server.updater.check();
    setInterval(() => server.updater.check(), UPDATE_CHECK_MS).unref();
    setInterval(() => server.backup.daily(), BACKUP_EVERY_MS).unref();
  });
}
