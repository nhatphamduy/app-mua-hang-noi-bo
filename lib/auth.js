import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './db.js';

const derive = promisify(scrypt);
const SESSION_DAYS = 30;
const COOKIE = 'dnmh_phien';
const MIN_PASSWORD = 8;
// Sai quá số lần này thì phải chờ, lần sau chờ lâu gấp đôi.
const FREE_TRIES = 5;
const WAIT_MS = 30_000;

/** Quyền: đề nghị, mua hàng, thủ kho, duyệt, quản trị. Một người có thể có nhiều quyền. */
export const ROLES = ['request', 'buy', 'stock', 'approve', 'admin'];
const digest = (token) => createHash('sha256').update(token).digest('hex');
const userKey = (s) => String(s ?? '').trim().toLowerCase();
const cookieOf = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1] || '';

/** Tài khoản và phiên đăng nhập. Chưa có tài khoản nào thì app chạy không cần đăng nhập, như trước. */
export function createAuth({ db, tx, clock = Date.now }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, roles TEXT NOT NULL,
      hash TEXT NOT NULL, salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
  `);
  const failures = new Map();
  let settingUp = false;
  const publicUser = (u) => u && { id: u.id, username: u.username, name: u.name, roles: JSON.parse(u.roles), active: Boolean(u.active) };
  const enabled = () => Boolean(db.prepare('SELECT 1 FROM users LIMIT 1').get());
  const byId = (id) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (!u) throw new HttpError(404, 'Không tìm thấy tài khoản.');
    return u;
  };

  function checkPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new HttpError(400, `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự.`);
    if (password.length > 200) throw new HttpError(400, 'Mật khẩu quá dài.');
  }
  async function seal(password) {
    checkPassword(password);
    const salt = randomBytes(16).toString('hex');
    return { salt, hash: (await derive(password, salt, 64)).toString('hex') };
  }
  const cleanRoles = (roles) => ROLES.filter((r) => Array.isArray(roles) && roles.includes(r));
  function fields(input) {
    const username = userKey(input.username);
    const name = String(input.name ?? '').trim().slice(0, 100);
    if (!/^[\p{L}\p{N}._@-]{2,60}$/u.test(username)) throw new HttpError(400, 'Tên đăng nhập gồm 2 đến 60 chữ, số, không có khoảng trắng.');
    if (!name) throw new HttpError(400, 'Hãy nhập họ tên.');
    const roles = cleanRoles(input.roles);
    if (!roles.length) throw new HttpError(400, 'Hãy chọn ít nhất một quyền.');
    return { username, name, roles };
  }
  async function create(input) {
    const f = fields(input);
    const { hash, salt } = await seal(input.password);
    if (db.prepare('SELECT 1 FROM users WHERE username=?').get(f.username)) throw new HttpError(409, `Đã có tài khoản "${f.username}".`);
    db.prepare('INSERT INTO users (username, name, roles, hash, salt, created_at) VALUES (?,?,?,?,?,?)').run(f.username, f.name, JSON.stringify(f.roles), hash, salt, new Date(clock()).toISOString());
  }

  function open(userId) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(clock());
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), userId, clock() + SESSION_DAYS * 864e5);
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
  }

  /** Chặn dò mật khẩu: đếm theo tên đăng nhập và theo máy gửi tới. */
  function guard(keys) {
    const until = Math.max(...keys.map((k) => failures.get(k)?.until || 0));
    if (until > clock()) throw new HttpError(429, `Sai mật khẩu nhiều lần. Hãy thử lại sau ${Math.ceil((until - clock()) / 1000)} giây.`);
  }
  function fail(keys) {
    if (failures.size > 5000) failures.clear();
    for (const k of keys) {
      const n = (failures.get(k)?.n || 0) + 1;
      failures.set(k, { n, until: n < FREE_TRIES ? 0 : clock() + Math.min(WAIT_MS * 2 ** (n - FREE_TRIES), 3600_000) });
    }
  }
  async function matches(u, password) {
    // Tên không tồn tại vẫn tính như thường, để thời gian trả lời không lộ tên nào có thật.
    const got = await derive(String(password ?? '').slice(0, 200), u?.salt || 'khong-co', 64);
    return Boolean(u) && timingSafeEqual(got, Buffer.from(u.hash, 'hex'));
  }

  const admins = () => db.prepare('SELECT * FROM users WHERE active=1').all().filter((u) => JSON.parse(u.roles).includes('admin'));
  function keepAdmin(id) {
    if (!admins().some((u) => u.id !== id)) throw new HttpError(409, 'Phải còn ít nhất một tài khoản quản trị đang dùng.');
  }

  return {
    enabled,
    /** Người đang gửi yêu cầu, hoặc null. */
    userOf(req) {
      const token = cookieOf(req);
      const s = token && db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>? AND u.active=1').get(digest(token), clock());
      return publicUser(s) || null;
    },
    /** Tạo tài khoản quản trị đầu tiên, tức là bật đăng nhập. */
    async setup(input) {
      if (enabled() || settingUp) throw new HttpError(409, 'Đăng nhập đã được bật.');
      settingUp = true;
      try { await create({ ...input, roles: ROLES }); } finally { settingUp = false; }
      return open(db.prepare('SELECT id FROM users').get().id);
    },
    async login({ username, password }, address) {
      const keys = [`tên ${userKey(username)}`, `máy ${address}`];
      guard(keys);
      const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(userKey(username));
      // Tính là sai trước rồi mới so, để gửi nhiều lần cùng lúc cũng không lọt qua giới hạn.
      fail(keys);
      if (!await matches(u, password)) throw new HttpError(401, 'Sai tên đăng nhập hoặc mật khẩu.');
      for (const k of keys) failures.delete(k);
      return open(u.id);
    },
    logout(req) {
      db.prepare('DELETE FROM sessions WHERE token=?').run(digest(cookieOf(req)));
      return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
    },
    users: () => db.prepare('SELECT * FROM users ORDER BY active DESC, name').all().map(publicUser),
    create,
    /** Đổi tên, quyền, khóa hoặc đặt lại mật khẩu. Khóa hay đặt lại mật khẩu thì người đó bị đăng xuất ở mọi máy. */
    async update(id, input) {
      const u = byId(id);
      const now = publicUser(u);
      const f = fields({ username: u.username, name: input.name ?? u.name, roles: input.roles ?? now.roles });
      const active = input.active === undefined ? now.active : Boolean(input.active);
      if (now.roles.includes('admin') && now.active && (!active || !f.roles.includes('admin'))) keepAdmin(id);
      const secret = input.password ? await seal(input.password) : u;
      tx(() => {
        db.prepare('UPDATE users SET name=?, roles=?, active=?, hash=?, salt=? WHERE id=?').run(f.name, JSON.stringify(f.roles), active ? 1 : 0, secret.hash, secret.salt, id);
        if (!active || input.password) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      });
    },
    /** Tự đổi mật khẩu. Các máy khác phải đăng nhập lại. */
    async changePassword(id, { old, password }) {
      const keys = [`đổi ${id}`];
      guard(keys);
      fail(keys);
      if (!await matches(byId(id), old)) throw new HttpError(400, 'Mật khẩu hiện tại không đúng.');
      failures.delete(keys[0]);
      const { hash, salt } = await seal(password);
      tx(() => {
        db.prepare('UPDATE users SET hash=?, salt=? WHERE id=?').run(hash, salt, id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      });
      return open(id);
    },
    /** Dùng ở dòng lệnh trên máy chạy app khi quên mật khẩu quản trị. Trả về mật khẩu tạm. */
    async reset(username) {
      const u = db.prepare('SELECT * FROM users WHERE username=?').get(userKey(username));
      if (!u) throw new HttpError(404, `Không có tài khoản "${username}".`);
      const password = randomBytes(9).toString('base64url');
      const { hash, salt } = await seal(password);
      db.prepare('UPDATE users SET hash=?, salt=?, active=1 WHERE id=?').run(hash, salt, u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      return password;
    },
  };
}
