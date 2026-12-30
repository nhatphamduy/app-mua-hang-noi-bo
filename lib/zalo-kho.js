// Cuộc chat của bot Zalo dành cho thủ kho: nhận ảnh phiếu nhà cung cấp, hỏi dự án, rồi để app mở cửa sổ Nhập hàng. Mỗi ảnh là một phiếu.
// Bot không ghi gì vào kho và không gửi ảnh đi đâu: đọc phiếu là việc của trang web ngay trên máy thủ kho.
import { fold } from './stock.js';
import { projectKey } from '../public/status.js';
import { ZaloError } from './zalo.js';
import { ImageError } from './web-image.js';
import { findProject } from './project-name.js';
import { lookAt } from './slip-inbox.js';

export const HELLO = 'Đã ghép với app. Từ giờ bạn chụp phiếu giao hàng gửi vào đây, mỗi ảnh là một phiếu. Tôi hỏi phiếu của dự án nào, bạn nhắn số hoặc tên dự án thì app tự mở cửa sổ Nhập hàng với ảnh đó.';
const HELP = 'Chụp phiếu giao hàng gửi vào đây, mỗi ảnh là một phiếu. Tôi hỏi dự án rồi app mở cửa sổ Nhập hàng.\n\nChọn nhầm dự án thì nhắn "đổi sang" kèm tên dự án đúng.';
const BASE = 'Kho chung';
const PAGE = 5;
/** Dưới mức này thì chữ trên phiếu A4 thường quá nhỏ để đọc: thử với phiếu thật, 1280 điểm còn đọc được, 960 thì không. */
export const SMALL = 1200;
const MAX_FILE = 25 * 1024 * 1024;
/** Zalo chỉ nhận ảnh bot gửi tới 10 MB. */
const MAX_ECHO = 9 * 1024 * 1024;
const REMIND_MS = 15 * 60_000;
const DROP = /^(?:bo|huy|xoa)(?: (?:di|anh|phieu|anh nay|phieu nay|anh nay di|qua))?$/;
const MORE = /^(?:them|xem them|nua|con nua|tiep)$/;
const MOVE = /^(?:(?:a|o|nham|sai|nham roi|sai roi|khong phai)[ ,.]+)*(?:doi|chuyen|sua)(?: lai)?(?: (?:sang|thanh|qua|du an))*\s+(.+)$/;

const time = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const label = (project) => (project ? `dự án ${project}` : BASE);

/**
 * slips: xem slip-inbox.js. projects(): tên các dự án nên đưa ra chọn, đáng chọn nhất đứng trước. known(): tên mọi dự án đang có, để dò tên người dùng nhắn.
 * download(link, tối đa): tải file người dùng gửi. readFile(phiếu): nội dung ảnh, để gửi lại kèm câu hỏi. reach(id): nơi nhắn cho một tài khoản khi app tự nhắn trước.
 */
export function createKeeperChat({ slips, projects, known, download, readFile, reach, gather = 2500, clock = () => Date.now() }) {
  const timers = new Map();
  const stop = (id) => { clearTimeout(timers.get(id)); timers.delete(id); };

  function listOf(names, from = 0) {
    const page = names.slice(from, from + PAGE);
    const lines = page.map((n, i) => `${from + i + 1}. ${n || BASE}`);
    return `${lines.join('\n')}${names.length > from + PAGE ? `\nCòn ${names.length - from - PAGE} dự án nữa, nhắn "thêm" để xem.` : ''}`;
  }
  const HOW = 'Nhắn số hoặc tên dự án.';

  /** Hỏi dự án của phiếu đang tới lượt. lead: câu nói trước câu hỏi. names: chỉ đưa các dự án này. */
  async function ask(senderId, to, { lead = '', names = null } = {}) {
    stop(senderId);
    const list = slips.unplaced(senderId);
    const [x] = list;
    if (!x) return;
    const options = names || [...projects(), ''];
    slips.asked(x.id, options);
    const rest = list.length > 1 ? ` (sau phiếu này còn ${list.length - 1} phiếu nữa)` : '';
    const text = `${lead && `${lead}\n\n`}${names ? 'Ý bạn là dự án nào?' : `Phiếu này của dự án nào?${rest}`}\n${listOf(options)}\n${HOW}`;
    // Có nhiều phiếu chờ thì gửi lại ảnh, để biết đang hỏi phiếu nào.
    if (list.length > 1 && !names && to.photo && !x.pdf) {
      try {
        const data = await readFile(x);
        if (data.length <= MAX_ECHO) { await to.photo({ name: x.file, data, type: x.file.endsWith('.png') ? 'image/png' : x.file.endsWith('.webp') ? 'image/webp' : 'image/jpeg', caption: text }); return; }
      } catch (e) { if (e instanceof ZaloError && [401, 422, 429].includes(e.code)) throw e; }
    }
    await to.say(list.length > 1 && !names ? text.replace('Phiếu này của', `Phiếu gửi lúc ${time(x.at)} của`) : text);
  }

  const opening = () => ({ free: 'App đang mở cửa sổ Nhập hàng.', busy: 'Màn hình Thủ kho đang làm việc khác, xong thì app mở phiếu này.', none: 'Chưa có màn hình Thủ kho nào đang mở, phiếu nằm chờ ở trang Dự án.' })[slips.ready()];
  /** Ghi dự án cho một phiếu, nói lại tên đã hiểu, rồi hỏi phiếu tiếp theo nếu còn. */
  async function put(slip, project, senderId, to, lead = '') {
    slips.place(slip.id, project);
    const said = `${lead}${project ? `Dự án ${project}` : BASE}. ${opening()}`;
    if (slips.unplaced(senderId).length) await ask(senderId, to, { lead: said }); else await to.say(said);
  }

  const nameIn = (text) => {
    if (/^(?:vao |cho |nhap )?(?:kho chung|khong (?:thuoc )?du an(?: nao)?)$/.test(fold(text).trim()) && !known().some((n) => projectKey(n) === projectKey(text))) return { sure: '', near: [] };
    return findProject(text, known());
  };

  /** Lưu một ảnh. Trả về true khi đã hỏi hay nói xong dự án của phiếu này, không cần hỏi nữa. */
  async function keep({ link, name, text, date }, to, owner) {
    let data;
    try { data = await download(link, MAX_FILE); } catch (e) {
      if (!(e instanceof ImageError)) throw e;
      await to.say('Tôi không tải được ảnh này từ Zalo nên app chưa có phiếu. Bạn gửi lại giúp tôi.');
      return;
    }
    const info = lookAt(data);
    if (!info.type) {
      await to.say(/\.hei[cf]$/i.test(name) || data.toString('latin1', 4, 8) === 'ftyp' ? 'Ảnh này ở dạng HEIC của iPhone, app không đọc được. Bạn gửi lại bằng nút gửi ảnh thường.' : 'App chỉ nhận ảnh chụp phiếu hoặc file PDF. File này chưa được nhận.');
      return;
    }
    const { slip, twin } = slips.add({ data, info, senderId: owner.id, sender: owner.name, at: date || clock() });
    if (twin) {
      await to.say(twin.state === 'done' ? `Ảnh này gửi lúc ${time(twin.at)} và đã nhập kho rồi (phiếu nhập #${twin.in_id}). Tôi không nhận lại.` : `Ảnh này đã gửi lúc ${time(twin.at)}, đang chờ ${twin.project === null ? 'chọn dự án' : `ở ${label(twin.project)}`}. Tôi không nhận lại.`);
      return;
    }
    const small = info.w && Math.max(info.w, info.h) < SMALL ? `Ảnh hơi nhỏ (${info.w} x ${info.h}), app có thể đọc sai. Nếu vậy, gửi lại ảnh đó dạng Tệp để giữ nguyên độ nét.` : '';
    if (text) {
      const { sure } = nameIn(text);
      if (sure !== null) { await put(slip, sure, owner.id, to, `Đã nhận. ${small && `${small} `}`); return true; }
    }
    if (small) smalls.set(owner.id, small);
  }
  const smalls = new Map();
  /** Gửi liền nhiều ảnh thì chờ nhận hết rồi hỏi một lần, đỡ tốn tin của bot. */
  async function receive(message, to, owner) {
    const { id } = owner;
    const had = timers.has(id);
    stop(id);
    const before = slips.unplaced(id).length;
    if (await keep(message, to, owner)) return;
    const n = slips.unplaced(id).length;
    if (!n || (n === before && !had)) return;
    timers.set(id, setTimeout(() => {
      timers.delete(id);
      const list = slips.unplaced(id);
      const lead = [`Đã nhận${list.length > 1 ? `, đang có ${list.length} phiếu, mỗi ảnh là một phiếu` : ''}.`, smalls.get(id)].filter(Boolean).join(' ');
      smalls.delete(id);
      ask(id, to, { lead }).catch((e) => console.error('Zalo kho:', e instanceof ZaloError ? `${e.code} ${e.message}` : e));
    }, gather).unref());
  }

  async function read(text, to, owner) {
    const flat = fold(text).replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
    const [x] = slips.unplaced(owner.id);
    const [, moved] = MOVE.exec(flat) || [];
    if (moved) {
      const last = slips.lastPlaced(owner.id);
      const { sure, near } = nameIn(moved);
      if (last && last.state === 'done') { await to.say(`Phiếu vừa rồi đã nhập vào ${label(last.project)} (phiếu nhập #${last.in_id}) nên không đổi ở đây được. Hãy hủy phiếu nhập đó trong app rồi gửi lại ảnh.`); return; }
      if (last && sure !== null) { slips.place(last.id, sure); await to.say(`Đã chuyển phiếu gửi lúc ${time(last.at)} sang ${label(sure)}. ${slips.holderOf(last.id) ? 'Cửa sổ Nhập hàng đang mở tự đổi theo.' : opening()}`); return; }
      if (last) { await to.say(near.length ? `Có mấy dự án gần giống:\n${near.map((n) => `• ${n}`).join('\n')}\nNhắn lại "đổi sang" kèm tên đầy đủ.` : `Không thấy dự án nào giống "${moved}". Nhắn lại "đổi sang" kèm tên dự án đang có trong app.`); return; }
    }
    if (!x) { await to.say(slips.lastPlaced(owner.id) && nameIn(text).sure !== null ? 'Không còn phiếu nào chờ dự án. Muốn đổi dự án của phiếu vừa gửi thì nhắn "đổi sang" kèm tên dự án.' : HELP); return; }
    stop(owner.id);
    smalls.delete(owner.id);
    // Nhắn tên dự án ngay khi bot chưa kịp hỏi thì vẫn phải báo là đã có ảnh.
    const got = x.asked_at ? '' : 'Đã nhận. ';
    const options = x.options.length ? x.options : [...projects(), ''];
    if (DROP.test(flat)) { slips.off(x.id); if (slips.unplaced(owner.id).length) await ask(owner.id, to, { lead: 'Đã bỏ phiếu này.' }); else await to.say('Đã bỏ phiếu này, app không giữ ảnh nữa.'); return; }
    if (MORE.test(flat)) {
      const from = (pages.get(x.id) || 0) + PAGE;
      if (from >= options.length) { await to.say(`Hết danh sách rồi. ${HOW}`); return; }
      pages.set(x.id, from);
      await to.say(`${listOf(options, from)}\n${HOW}`);
      return;
    }
    const [, digits] = /^(?:so |chon |chon so |cai so )?(\d{1,3})$/.exec(flat) || [];
    // Có dự án tên đúng là con số đó thì hiểu là tên, trừ khi con số nằm trong danh sách vừa đưa.
    if (digits && options[Number(digits) - 1] !== undefined) { await put(x, options[Number(digits) - 1], owner.id, to, got); return; }
    const { sure, near } = nameIn(text);
    if (sure !== null) { await put(x, sure, owner.id, to, got); return; }
    if (near.length) { await ask(owner.id, to, { names: near.slice(0, 10) }); return; }
    await ask(owner.id, to, { lead: digits ? `Danh sách không có số ${digits}.` : `App không có dự án nào giống "${text.slice(0, 60)}". Dự án mới thì tạo trong app trước.` });
  }
  const pages = new Map();

  return {
    async message({ text, photo, file, date, event }, to, owner) {
      if (photo || file) { await receive({ link: photo || file.url, name: file?.name || '', text, date }, to, owner); return; }
      if (text) { await read(text, to, owner); return; }
      await to.say(event === 'message.unsupported.received' ? 'Zalo không chuyển được tin này cho app. Bạn gửi lại phiếu bằng nút gửi ảnh.' : HELP);
    },
    /** Nhắc một lần khi phiếu chờ dự án quá lâu. Gọi định kỳ. */
    async remind() {
      const late = new Map();
      for (const x of slips.waiting()) if (x.project === null && !x.reminded && x.asked_at && clock() - x.asked_at > REMIND_MS) late.set(x.sender_id, (late.get(x.sender_id) || 0) + 1);
      // App tắt đúng lúc vừa nhận ảnh mà chưa kịp hỏi: mở lại thì hỏi tiếp.
      for (const x of slips.waiting()) {
        const to = x.project === null && !x.asked_at && clock() - x.at > 60_000 && !timers.has(x.sender_id) && slips.unplaced(x.sender_id)[0].id === x.id && reach(x.sender_id);
        if (to) await ask(x.sender_id, to, { lead: 'Đã nhận.' });
      }
      for (const id of late.keys()) {
        const to = reach(id);
        if (!to) continue;
        const n = slips.unplaced(id).length;
        slips.reminded(id);
        await to.say(`Còn ${n} phiếu chưa có dự án. ${HOW} Bạn cũng chọn được trong app, ở trang Dự án.`);
      }
    },
    stop() { for (const t of timers.values()) clearTimeout(t); timers.clear(); },
  };
}
