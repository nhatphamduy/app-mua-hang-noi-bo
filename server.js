import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore, HttpError, IMAGE_NAME } from './lib/db.js';
import { buildWorkbook, fileName } from './lib/excel.js';
import { suggestList } from './lib/ai.js';
import { readTable } from './lib/import.js';
import { REQUEST_TYPES, RECENT_DAYS } from './lib/form.js';
import { webImage, ImageError } from './lib/web-image.js';
import { createStock, csvUrl } from './lib/stock.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Link tồn kho ban đầu; đổi link khác ngay trong app (nút hình mắt xích cạnh giờ đọc kho).
const DEFAULT_STOCK_LINK = 'https://docs.google.com/spreadsheets/d/1FC8vLaGWC6g6sP7XkhRG3KS-dnEvxvs7W3hNK6oqI-o/edit?gid=1352807009#gid=1352807009';
const PUBLIC = path.join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};
const MAX_BODY = 8 * 1024 * 1024;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn (tối đa 8 MB).');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  // Bắt buộc application/json để trang web lạ không gửi lệnh thay người dùng được.
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Cần gửi dữ liệu dạng JSON.');
  try {
    return JSON.parse((await readBody(req)).toString('utf8'));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Dữ liệu gửi lên không đọc được.');
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function sendFile(res, file) {
  if (!existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, 'Không tìm thấy.');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
  });
  createReadStream(file).pipe(res);
}

export function createApp({ dataDir = path.join(ROOT, 'data'), fetchImpl } = {}) {
  const store = openStore({ dataDir, seedDir: path.join(ROOT, 'seed') });
  const stockLink = () => store.getMeta('stockLink') ?? DEFAULT_STOCK_LINK;
  const stock = createStock({ getLink: stockLink, onItems: store.addStockItems, fetchImpl });

  const routes = [
    ['GET', /^\/api\/config$/, () => ({ requestTypes: REQUEST_TYPES, recentDays: RECENT_DAYS })],
    ['GET', /^\/api\/stock$/, async (req) => ({ link: stockLink(), ...await stock.get(req.url.endsWith('?refresh')) })],
    ['PUT', /^\/api\/stock$/, async (req) => {
      const link = String((await readJson(req)).link || '').trim();
      if (link && !csvUrl(link)) throw new HttpError(400, 'Đây không phải link Google Sheet.');
      store.setMeta('stockLink', link);
      return { link, ...await stock.get(true) };
    }],
    ['GET', /^\/api\/pending-images$/, () => store.pendingImages()],
    ['PUT', /^\/api\/variants\/(\d+)\/image$/, async (req, id) => { store.finishImage(Number(id), (await readJson(req)).image); return {}; }],
    ['GET', /^\/api\/catalog$/, () => store.catalog()],
    ['POST', /^\/api\/devices$/, async (req) => store.saveDevice(null, await readJson(req))],
    ['PUT', /^\/api\/devices\/(\d+)$/, async (req, id) => store.saveDevice(Number(id), await readJson(req))],
    ['GET', /^\/api\/brands$/, () => store.brandAliases()],
    ['PUT', /^\/api\/brands$/, async (req) => { store.renameBrand(await readJson(req)); return store.brandAliases(); }],
    ['POST', /^\/api\/devices\/merge$/, async (req) => store.mergeDevices(await readJson(req))],
    ['POST', /^\/api\/variants\/(\d+)\/split$/, (req, id) => store.splitVariant(Number(id))],
    ['DELETE', /^\/api\/devices\/(\d+)$/, (req, id) => { store.deleteDevice(Number(id)); return {}; }],
    ['GET', /^\/api\/projects$/, () => store.projects()],
    ['POST', /^\/api\/projects$/, async (req) => { store.createProject(await readJson(req)); return store.projects(); }],
    ['PUT', /^\/api\/projects$/, async (req) => { store.updateProject(await readJson(req)); return store.projects(); }],
    ['DELETE', /^\/api\/projects$/, async (req) => { store.deleteProject(await readJson(req)); return store.projects(); }],
    ['GET', /^\/api\/requests$/, () => store.listRequests()],
    ['POST', /^\/api\/requests$/, async (req) => store.createRequest(await readJson(req))],
    ['GET', /^\/api\/requests\/(\d+)$/, (req, id) => store.getRequest(Number(id))],
    ['PUT', /^\/api\/requests\/(\d+)$/, async (req, id) => store.updateRequest(Number(id), await readJson(req))],
    ['DELETE', /^\/api\/requests\/(\d+)$/, (req, id) => { store.deleteRequest(Number(id)); return {}; }],
    // Khóa AI chỉ nằm trên máy này, không bao giờ trả về trình duyệt.
    ['GET', /^\/api\/ai$/, () => ({ ready: Boolean(store.getMeta('aiKey')) })],
    ['PUT', /^\/api\/ai$/, async (req) => {
      const key = String((await readJson(req)).key || '').trim();
      if (!/^[\x21-\x7e]{10,300}$/.test(key)) throw new HttpError(400, 'Khóa này không đúng dạng.');
      store.setMeta('aiKey', key);
      return { ready: true };
    }],
    ['POST', /^\/api\/ai\/list$/, async (req) => suggestList({ key: store.getMeta('aiKey'), text: (await readJson(req)).text, devices: store.catalog(), fetchImpl })],
    ['GET', /^\/api\/history$/, () => store.history()],
    ['GET', /^\/api\/kits$/, () => store.kits()],
    ['POST', /^\/api\/kits$/, async (req) => { store.createKit(await readJson(req)); return store.kits(); }],
    ['DELETE', /^\/api\/kits\/(\d+)$/, (req, id) => { store.deleteKit(Number(id)); return store.kits(); }],
    ['POST', /^\/api\/import$/, async (req) => {
      if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, 'Cần gửi file.');
      return readTable(await readBody(req));
    }],
    ['POST', /^\/api\/images$/, async (req) => {
      const type = req.headers['content-type'];
      const [, w, h] = /^(\d{1,5})x(\d{1,5})$/.exec(req.headers['x-image-size'] || '') || [];
      if (!['image/png', 'image/jpeg'].includes(type) || !Number(w) || !Number(h)) throw new HttpError(415, 'Chỉ nhận ảnh PNG hoặc JPG.');
      const name = `${randomUUID()}_${w}x${h}.${type === 'image/png' ? 'png' : 'jpg'}`;
      writeFileSync(path.join(store.imageDir, name), await readBody(req));
      return { image: name };
    }],
  ];

  const server = http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method === 'POST' && pathname === '/api/web-image') {
        const { link } = await readJson(req);
        try {
          const image = await webImage(String(link || ''), { fetchImpl });
          res.writeHead(200, { 'Content-Type': image.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
          res.end(image.body);
        } catch (e) {
          if (!(e instanceof ImageError)) throw e;
          throw new HttpError(e.permanent ? 422 : 502, e.message);
        }
        return;
      }
      const excel = /^\/api\/requests\/(\d+)\/excel$/.exec(pathname);
      if (req.method === 'GET' && excel) {
        const request = store.getRequest(Number(excel[1]));
        const wb = await buildWorkbook(request, { imageDir: store.imageDir, logoPath: path.join(PUBLIC, 'assets/logo.png') });
        const buffer = Buffer.from(await wb.xlsx.writeBuffer());
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="DNMH.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName(request.header))}`,
          'Cache-Control': 'no-store',
        });
        res.end(buffer);
        return;
      }
      for (const [method, pattern, handler] of routes) {
        const match = method === req.method && pattern.exec(pathname);
        if (match) {
          sendJson(res, 200, await handler(req, ...match.slice(1)));
          return;
        }
      }
      if (req.method !== 'GET' || pathname.startsWith('/api/')) throw new HttpError(404, 'Không tìm thấy.');
      if (pathname.startsWith('/images/')) {
        const name = pathname.slice(8);
        if (!IMAGE_NAME.test(name)) throw new HttpError(404, 'Không tìm thấy ảnh.');
        sendFile(res, path.join(store.imageDir, name));
        return;
      }
      const file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
      if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'Không tìm thấy.');
      sendFile(res, file);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      sendJson(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'App gặp lỗi. Xem chi tiết ở cửa sổ đang chạy app.' });
    }
  });
  server.on('close', () => store.close());
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3210;
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp({ dataDir: process.env.DATA_DIR || undefined });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Cổng ${port} đang được dùng. Có thể app đã mở sẵn: http://localhost:${port}` : e);
    process.exit(1);
  });
  server.listen(port, host, () => console.log(`App đang chạy tại http://localhost:${port}  (đóng cửa sổ này để tắt app)`));
}
