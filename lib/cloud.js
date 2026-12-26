// Nối danh sách dùng chung với Google Drive bản web, qua một đoạn mã Google Apps Script chạy bằng tài khoản chủ thư mục.
// App giữ một bản chép của thư mục chung trên máy (data/chung): tải bản mới về, gộp như thư mục thường, rồi gửi phần của máy này lên.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LINK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec(\?key=[\w-]{16,})?$/;
const FILE = /^(thiet-bi\/[\w-]+\.json|anh\/[\w-]+_\d{1,5}x\d{1,5}\.(png|jpg))$/;

export const isLink = (s) => LINK.test(s);
/** Link có khóa trong link-chung.txt, dòng # là ghi chú. Trống hay sai dạng thì coi như chưa có. Dán thêm link mới ở dưới mà quên xóa link cũ thì lấy link dưới. */
export const sharedLinkIn = (text) => String(text).split(/\r?\n/).map((x) => x.replace(/^\uFEFF/, '').trim()).filter((x) => isLink(x) && x.includes('?key=')).at(-1) || '';
export const newKey = () => randomBytes(24).toString('base64url');
export const folderIdOf = (s) => /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{20,})/.exec(String(s).trim())?.[1] || '';

/** Mã để chủ thư mục dán vào Google Apps Script. */
export const scriptFor = (folderId, key) => `// Cầu nối danh sách thiết bị dùng chung. Đừng gửi đoạn mã này cho người khác vì trong đó có khóa.
const FOLDER_ID = '${folderId}';
const KEY = '${key}';
const FILE = /${FILE.source}/;

/** Bấm Chạy hàm này một lần để cấp quyền. */
function capQuyen() {
  Logger.log(DriveApp.getFolderById(FOLDER_ID).getName());
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.key !== KEY) throw new Error('Sai khóa');
    out = handle(q);
  } catch (err) {
    out = { error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle(q) {
  const root = DriveApp.getFolderById(FOLDER_ID);
  if (q.action === 'list') {
    const files = [];
    ['thiet-bi', 'anh'].forEach(function (dir) {
      const folders = root.getFoldersByName(dir);
      if (!folders.hasNext()) return;
      const it = folders.next().getFiles();
      while (it.hasNext()) {
        const f = it.next();
        files.push({ path: dir + '/' + f.getName(), t: f.getLastUpdated().getTime() });
      }
    });
    return { files: files };
  }
  if (!FILE.test(q.path)) throw new Error('Tên file không hợp lệ');
  const parts = q.path.split('/');
  if (q.action === 'get') {
    const found = root.getFoldersByName(parts[0]).next().getFilesByName(parts[1]).next();
    return { data: Utilities.base64Encode(found.getBlob().getBytes()) };
  }
  if (q.action === 'put') {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const folders = root.getFoldersByName(parts[0]);
      const dir = folders.hasNext() ? folders.next() : root.createFolder(parts[0]);
      const old = dir.getFilesByName(parts[1]);
      const blob = Utilities.newBlob(Utilities.base64Decode(q.data), parts[0] === 'anh' ? (/png$/.test(parts[1]) ? 'image/png' : 'image/jpeg') : 'application/json', parts[1]);
      // Ảnh đặt tên theo nội dung nên đã có thì thôi.
      if (!old.hasNext()) dir.createFile(blob);
      else if (parts[0] === 'thiet-bi') old.next().setContent(blob.getDataAsString('UTF-8'));
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }
  throw new Error('Lệnh không hỗ trợ');
}
`;

export function createCloud({ cacheDir, imageDir, fetchImpl = fetch }) {
  const indexFile = path.join(cacheDir, 'index.json');
  const readIndex = () => { try { return JSON.parse(readFileSync(indexFile, 'utf8')); } catch { return { got: {}, sent: {} }; } };
  const writeIndex = (x) => writeFileSync(indexFile, JSON.stringify(x));
  const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
  const save = (file, buffer) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, buffer); renameSync(`${file}.tmp`, file); };

  async function call(link, body) {
    const url = new URL(link);
    const key = url.searchParams.get('key');
    url.search = '';
    let data;
    try {
      const res = await fetchImpl(url.href, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, key }), signal: AbortSignal.timeout(90_000) });
      data = await res.json();
    } catch {
      throw new Error('Không nối được Google Drive. Kiểm tra mạng, và trong Apps Script phải triển khai dạng Web app, quyền truy cập "Bất kỳ ai".');
    }
    if (data.error) throw new Error(`Google Drive báo: ${data.error}`);
    return data;
  }

  /** Thử link: gọi được và đúng khóa thì thôi, không thì ném lỗi. */
  const check = async (link) => { await call(link, { action: 'list' }); };

  /** Tải về những file mới đổi. Lỗi giữa chừng thì ném ra, lượt này không gộp để khỏi gộp trên dữ liệu thiếu. */
  async function pull(link) {
    mkdirSync(cacheDir, { recursive: true });
    const index = readIndex();
    const files = (await call(link, { action: 'list' })).files.filter((f) => FILE.test(f.path));
    for (const f of files) {
      const [dir, name] = f.path.split('/');
      const to = path.join(cacheDir, dir, name);
      if (dir === 'anh' ? existsSync(to) || existsSync(path.join(imageDir, name)) : index.got[f.path] === f.t && existsSync(to)) continue;
      save(to, Buffer.from((await call(link, { action: 'get', path: f.path })).data, 'base64'));
      index.got[f.path] = f.t;
      writeIndex(index);
    }
    return new Set(files.map((f) => f.path));
  }

  /** Gửi phần của máy này: ảnh trước rồi mới tới danh sách, để máy khác không thấy món mà thiếu ảnh. */
  async function push(link, me, remote) {
    const index = readIndex();
    const own = path.join(cacheDir, 'thiet-bi', `${me}.json`);
    if (!existsSync(own)) return;
    const text = readFileSync(own);
    for (const { image } of JSON.parse(text).items) {
      const file = image && path.join(imageDir, image);
      if (!image || remote.has(`anh/${image}`) || !existsSync(file)) continue;
      await call(link, { action: 'put', path: `anh/${image}`, data: readFileSync(file).toString('base64') });
      remote.add(`anh/${image}`);
    }
    const name = `thiet-bi/${me}.json`;
    if (index.sent[name] === hash(text) && remote.has(name)) return;
    await call(link, { action: 'put', path: name, data: text.toString('base64') });
    index.sent[name] = hash(text);
    writeIndex(index);
  }

  return { check, pull, push };
}
