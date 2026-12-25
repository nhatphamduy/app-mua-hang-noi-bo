import { flat } from './zalo-words.js';
import { readOrder, readProject } from './zalo-order.js';

/** Đọc các câu ngoài chuyện đặt món: mua lại phiếu cũ, xem phiếu, hàng về, cách gọi riêng. Chỉ đọc chữ, không tra dữ liệu. */
const clean = (s) => String(s).normalize('NFC').replace(/\s+/g, ' ').trim();
const LAST = '(?:truoc|vua roi|vua nay|gan nhat|gan day|cuoi|cuoi cung|hom truoc|lan truoc|cu|nay|do|roi)';

export const THANKS = /^(?:ok |oke |da |vang |u |duoc roi |tot |hay |chuan )*(?:cam on|thank|thanks|thank you|tks|ty|cmon)(?: (?:nhe|nha|em|anh|ban|bot|nhieu|a|you|lam|chi|qua))*$/;
/** "chưa vội, để mai tính": chưa quyết, cứ để phiếu nháp đó. */
export const LATER = /^(?:chua voi|tu tu|khoan da|de do|de day|cho ti|cho chut|cho xiu|doi ti|lat nua|de (?:mai|sau|toi|chieu|lat))(?: (?:da|di|nhe|nha|tinh|xem|coi|nua|roi|de|mai|sau|lat|toi|a))*$/;
export const UNDO = /^(?:hoan tac|undo|ghi nham roi|nham roi bo di|bo ghi)(?: (?:di|lai|nhe|giup))*$/;
/** Hỏi tổng tiền của phiếu đang nói tới, không nêu món nào. */
export const MONEY = /^(?:(?:phieu|don|cai|tong)(?: nay| do| vua roi)? )?(?:het )?bao nhieu tien(?: (?:vay|the|nhi|a|nhe|roi))*$|^(?:(?:vay|the|phieu nay|don nay|phieu vua roi|tat ca|ca phieu|cai nay) )*(?:tong(?: cong)?(?: tien)?|het|tam tinh|uoc tinh|khoang|tien|gia)(?: (?:tien|la|het|khoang|tam|chung|thi|phieu nay|phieu|ca phieu|don nay))*(?: bao nhieu)?(?: tien)?(?: (?:vay|the|nhi|a|em|nhe|roi))*$/;

/**
 * "mua lại như phiếu 12", "đặt lại đơn hôm qua", "giống phiếu của máy A, cho dự án máy B, gấp đôi".
 * { request, last, day: 0 hôm nay hay 1 hôm qua, source: dự án hoặc tên phiếu cũ, project: dự án mới, times } hoặc null.
 */
export function readRepeat(text) {
  // "làm thêm 1 phiếu y như vậy cho máy B"
  const said = clean(text).replace(/^((?:mua|đặt|lấy|làm)(?:\s+(?:lại|thêm))?)\s+(?:y\s+|giống\s+|như\s+|hệt\s+)+(?:vậy|thế|trên)(?=\s|,|$)/iu, '$1 lại như phiếu trước').replace(/^(\S+) lại lại/iu, '$1 lại').replace(/^(.{0,20}?)(?:thêm\s+)?(?:một|1)?\s*(?:phiếu|đơn)\s+(?:nữa\s+)?(?:y\s+|giống\s+|như\s+|tương tự|hệt\s+)+(?:vậy|thế|này|đó|trên|cũ|tương tự)?(?=\s|$)/iu, '$1như phiếu trước');
  const s = flat(said);
  if (/\b(?:them|vao)\b.*\bvao\b/.test(s) || !/^(?:(?:cho|em|anh|toi|minh|ban|giup|hay|nhe|oi|a) )*(?:(?:mua|dat|lam|lay|len|tao|lap|order)(?: cho (?:toi|em|anh|minh))? )?(?:(?:lai|giong|nhu|y nhu|copy|chep|sao|y het|y chang)(?: (?:lai|y|het|nhu|giong|het nhu|chang|nguyen))* )(?:(?:cai|mot|toan bo|ca|nguyen) )*(?:phieu|don|lan|du an|dot)\b/.test(s)) return null;
  const times = /\b(?:gap doi|x ?2|nhan doi)\b/.test(s) ? 2 : /\bgap ba\b/.test(s) ? 3 : Number(/\b(?:nhan|x|gap) ?(\d{1,2})(?: lan)?\b/.exec(s)?.[1]) || 1;
  const request = Number(/\b(?:phieu|don)(?: so)? (\d{1,7})\b/.exec(s)?.[1]) || 0;
  const day = /\bhom qua\b/.test(s) ? 1 : /\b(?:hom nay|sang nay|chieu nay)\b/.test(s) ? 0 : -1;
  const [, to] = /(?:,|\s)(?:nhưng\s+)?(?:cho|sang|vào|vô)\s+(?:dự án\s+)?([^,;]{2,60})$/iu.exec(said.replace(/[,\s]+(?:gấp đôi|gấp ba|x\s?\d+|nhân \d+|nhân đôi)\s*$/iu, '')) || [];
  const project = to && !/^(?:tôi|em|anh|mình|chị|nhé|nha)$/iu.test(to) ? to.replace(/\s+(?:nhé|nha|ạ|đi|luôn)$/iu, '').trim() : '';
  const head = to ? said.slice(0, said.lastIndexOf(to)).replace(/[,\s]*(?:nhưng\s+)?(?:cho|sang|vào|vô)\s+(?:dự án\s+)?$/iu, '') : said;
  const [, of] = /(?:phiếu|đơn|lần|đợt|phieu|don)\s+(?:hàng\s+)?(?:(?:của|cho|cua)\s+)?(?:dự án\s+)?([^,;]{2,60})/iu.exec(head) || /dự án\s+([^,;]{2,60})/iu.exec(head) || [];
  const source = of && !request && day < 0 && !new RegExp(`^${LAST}(?: ${LAST})*(?: (?:do|nhe|nha|di|a|luon))*$`).test(flat(of)) ? of.replace(/\s+(?:trước|vừa rồi|gần nhất|nhé|nha|đi|ạ)$/iu, '').trim() : '';
  return { request, day, source, project, times, last: !request && day < 0 && !source };
}

/** Xem phiếu, xem dự án: { kind: 'request'|'list'|'project'|'projects', request, name, day }. request -1 là phiếu vừa nói tới. */
export function readInfo(text) {
  const said = clean(text).replace(/[?.!]+$/, '');
  const s = flat(said);
  if (s.length > 90) return null;
  if (/^(?:co |xem |liet ke |cho (?:toi |em )?xem )?(?:nhung |cac |danh sach |bao nhieu )+du an\b(?: (?:nao|gi|dang co|dang lam))*$/.test(s)) return { kind: 'projects' };
  const sent = /^(?:phieu|don)(?: so)? (\d{1,7}|vua roi|vua nay|gan nhat|nay|do)? ?(?:da |duoc )?(?:gui|chuyen)\b.*\b(?:chua|khong)$/.exec(s);
  if (sent) return { kind: 'request', request: Number(sent[1]) || -1 };
  const about = /^(?:(?:cho (?:toi |em |minh )?)?xem |mo |chi tiet |noi dung |kiem tra )?(?:(?:chi tiet|noi dung) )?(?:phieu|don)(?: so)? (\d{1,7}|vua roi|vua nay|gan nhat|nay|do|truoc)(?: (?:co|gom|co nhung|gom nhung|dat))?(?: (?:gi|nhung gi|mon gi|nhung mon nao|mon nao|may mon|hang gi|the nao|sao roi|toi dau roi|den dau roi))*$/.exec(s);
  if (about) return { kind: 'request', request: Number(about[1]) || -1 };
  const day = /\bhom qua\b/.test(s) ? 1 : /\bhom nay\b|^nay\b/.test(s) ? 0 : -1;
  // "hôm nay mua gì chưa", "mình đã đặt gì cho máy A"
  const needs = /^(?:dự án\s+)?(.{2,60}?)\s+(?:còn\s+)?(?:cần|thiếu)\s+(?:mua\s+)?(?:(?:những|món)\s+)*gì(?:\s+(?:nữa|không|ko|vậy|thế))*$/iu.exec(said);
  if (needs && !/^(?:tôi|mình|em|anh|bạn|phiếu.*)$/iu.test(needs[1])) return { kind: 'project', name: needs[1] };
  if (/^(?:toi |minh |em |anh )?(?:hom nay |hom qua |nay )?(?:toi |minh |em |anh )?(?:da |co )?(?:mua|dat|lap)(?: nhung)?(?: mon)? gi(?: hom nay| hom qua)?(?: chua| roi| vay| the)*$/.test(s)) return { kind: 'list', name: '', day };
  const bought = /^(?:(?:tôi|mình|em|anh)\s+)?(?:(?:đã|có)\s+)?(?:mua|đặt)\s+(?:(?:những|các)\s+)?(?:món\s+)?gì\s+(?:rồi\s+)?(?:cho|ở)\s+(?:dự án\s+)?(.{2,60}?)(?:\s+(?:rồi|chưa|vậy))*$/iu.exec(said);
  if (bought) return { kind: 'project', name: bought[1] };
  if (/^(?:xem |liet ke |cho xem )?(?:(?:hom nay|hom qua) )?(?:co |da )?(?:nhung |cac |danh sach |may )*phieu(?: (?:nao|gi|gan day|gan nhat|moi nhat|hom nay|hom qua|dang soan|da lap|da tao|moi))*$/.test(s) && /\b(?:nao|cac|nhung|danh sach|liet ke|xem|gan day|may)\b/.test(s) && !/\bchua\b/.test(s)) return { kind: 'list', name: '', day };
  const list = /^(?:xem\s+|liệt kê\s+|cho xem\s+)?(?:(?:các|những|mấy|danh sách)\s+)*phiếu\s+(?:của|trong|thuộc|cho)\s+(?:dự án\s+)?(.{2,60})$/iu.exec(said) || /^(?:dự án\s+)?(.{2,60}?)\s+(?:đang\s+|đã\s+)?có\s+(?:(?:những|các|mấy|bao nhiêu)\s+)?phiếu(?:\s+(?:nào|gì|rồi))*$/iu.exec(said);
  if (list) return { kind: 'list', name: list[1].replace(/\s+(?:có những gì|có gì)$/iu, ''), day: -1 };
  const sum = /^(?:tóm tắt|tổng kết|tổng hợp|tình hình|báo cáo|xem)\s+(?:(?:lại|nhanh|cho tôi|giúp|về)\s+)*dự án\s+(.{2,60})$/iu.exec(said) || /^(?:tóm tắt|tổng kết|tình hình)\s+(?!phiếu)(.{2,60})$/iu.exec(said)
    || /^dự án\s+(.{2,60}?)\s+(?:thế nào|sao|tới đâu|đến đâu|ra sao|mua gì|mua những gì|có gì)(?:\s+rồi)?$/iu.exec(said) || /^(.{2,60}?)\s+(?:tới đâu|đến đâu|sao)\s+rồi$/iu.exec(said);
  return sum ? { kind: 'project', name: sum[1].replace(/^dự án\s+/iu, '').trim() } : null;
}

/**
 * Báo hàng tới: "đã nhận 2 contactor", "rơ le về đủ rồi", "phiếu 12 về hết". { kind: 'got' tới tay mình, 'came' về công ty; request; all; items }.
 * Câu hỏi ("về chưa", "món nào về") thì trả về null.
 */
export function readArrival(text) {
  const said = clean(text).replace(/(?:\s+(?:nhé|nha|ạ|em|anh|bạn|nhe|rồi đó|đó))+[.! ]*$/iu, '').replace(/^(?:mấy\s+)?(?:cái|con|món|bọn)\s+/iu, '');
  const s = flat(said);
  if (/\?\s*$/.test(text) || /\b(?:chua|nao|gi|may gio|bao gio|khi)\b/.test(s) || /(?<!\p{L})(?:nhấn|nhãn)(?!\p{L})/iu.test(said.split(' ').slice(0, 3).join(' ')) || s.length > 200) return null;
  const who = '(?:(?:anh|em|chị|tôi|mình|t|e|a)\\s+)?(?:(?:đã|mới|vừa|da|moi|vua|hôm nay|nay)\\s+)*';
  const got = new RegExp(`^${who}(?:nhận|nhan)(?:\\s+(?:được|đủ|hết|rồi|duoc|du|het|hàng|hang|của|cua|:))*(?:\\s+|$)`, 'iu').exec(said);
  const came = !got && (new RegExp(`^${who}(?:hàng\\s+|hang\\s+)?về(?:\\s+(?:được|đủ|hết|thêm|rồi|:))*\\s+(?=\\d|phiếu)`, 'iu').exec(said) || /\s(?:(?:đã|mới|vừa|hôm nay)\s+)*về(?:\s+(?:tới|đến))?(?:\s+(?:đủ|hết|rồi|xong|được|thêm|công ty|kho|\d+(?:\s*\p{L}{2,6})?))+[.! ]*$/iu.exec(said));
  if (!got && !came) return null;
  const all = /\b(?:du|het|tat ca|toan bo|xong)\b/.test(s);
  const request = Number(/\b(?:phieu|don)(?: so)? #?(\d{1,7})\b/.exec(s)?.[1]) || (/\bphieu (?:vua roi|nay|do)\b/.test(s) ? -1 : 0);
  const [, n] = came ? /\s(\d+)(?:\s*\p{L}{2,6})?(?:\s+rồi)?[.! ]*$/u.exec(came[0]) || [] : [];
  const rest = (came && came.index > 0 ? said.slice(0, came.index) : said.slice((got || came)[0].length))
    .replace(/(?:của\s+|ở\s+|trong\s+|theo\s+|hàng\s+)*(?:phiếu|đơn|phieu|don)\s+(?:số\s+)?(?:#?\d{1,7}|vừa rồi|này|đó)/iu, ' ').replace(/(?<!\p{L})(?:đủ|hết|rồi|tất cả|toàn bộ|hàng|xong|đã|mới|vừa|du|het|roi|nhé|nha)(?!\p{L})/giu, ' ').replace(/^[\s,:;.]+|[\s,:;.]+$/g, '').replace(/\s+/g, ' ');
  const items = rest ? (readOrder(`lấy ${rest}`, '2000-01-01')?.items || [{ name: rest, want: rest, qty: 0 }]).map((x) => ({ name: x.name, qty: x.qty || Number(n) || 0 })) : [];
  return items.length || request || (all && got) ? { kind: got ? 'got' : 'came', request, all, items } : null;
}

/** Cách gọi riêng: "nhớ rơ le là MY2N", "gọi MY2N là rơ le con" : { say, code }; "quên rơ le con": { drop }; "đang nhớ gì": { list }. */
export function readNick(text) {
  const said = clean(text).replace(/[.!?]+$/, '');
  if (/^(?:ban |bot |app |em )?(?:dang |da )?nho (?:nhung |duoc )*(?:gi|cach goi nao|ten nao)(?: roi| the| vay)?$|^(?:xem |danh sach )?cach goi(?: rieng)?$/.test(flat(said))) return { list: true };
  const drop = /^(?:quên|bỏ nhớ|xóa cách gọi|đừng nhớ)\s+(?:cách gọi\s+|tên\s+)?"?(.{2,60}?)"?(?:\s+(?:đi|nhé|nha))?$/iu.exec(said);
  if (drop) return { drop: drop[1] };
  const a = /^(?:nhớ|ghi nhớ|từ giờ|lần sau|sau này)\s*(?:là\s+|cứ\s+|:\s*)?(?:(?:nói|nhắn|gọi|bảo|mua)\s+)?"?(.{2,60}?)"?\s+(?:là|nghĩa là|tức là|thì lấy|=)\s+(?:mã\s+|con\s+)?(\S.{2,60})$/iu.exec(said);
  if (a) return { say: a[1], code: a[2] };
  const b = /^(?:gọi|đặt tên)\s+(?:mã\s+|con\s+)?(\S{3,40})\s+là\s+"?(.{2,60}?)"?$/iu.exec(said);
  return b ? { say: b[2], code: b[1] } : null;
}

/** "gửi mua hàng", "chuyển phiếu 12 cho mua hàng": { request }, -1 là phiếu vừa nói tới. */
export function readSend(text) {
  const s = flat(text);
  if (/\b(?:chua|khong|ko|roi)$/.test(s) || !/^(?:(?:phieu|don)(?: (?:so )?\d{1,7}| nay| do| vua roi)? )?(?:gui|chuyen|day)\b.*\b(?:mua hang|nguoi mua|bo phan mua)\b/.test(s) || /\bfile|excel\b/.test(s) || s.length > 60) return null;
  return { request: Number(/\b(?:phieu|don)(?: so)? (\d{1,7})\b/.exec(s)?.[1]) || -1 };
}

/** "không phải, ý là 2 aptomat 10A": món vừa ghi sai hẳn. */
export const readMeant = (text) => /^(?:(?:à|ơ|không|không phải|nhầm(?: rồi)?|sai(?: rồi)?)[ ,.!]+)+(?:ý (?:là|tôi là|em là|anh là|mình là)|phải là|đúng ra là)\s+(.{3,100})$/iu.exec(clean(text))?.[1] || '';
/** Thay món trong phiếu nháp: "3 aptomat thay cho contactor", "thay contactor bằng 3 aptomat". { out, into } */
export function readReplace(text) {
  const s = clean(text).replace(/\s+(?:nhé|nha|đi|ạ|luôn)[.!]*$/iu, '');
  const a = /^(?:lấy\s+|cho\s+|mua\s+)?(.{3,80}?)\s+(?:thay\s+(?:cho|vì|vào)?|thế\s+cho)\s*(?:cái\s+|con\s+|món\s+)?(.{2,50})$/iu.exec(s);
  if (a) return { into: a[1], out: a[2] };
  const b = /^(?:thay|đổi|đổi lại|bỏ)\s+(.{2,50}?)\s*(?:,\s*)?(?:bằng|lấy|thành|sang|thay bằng|,? ?mua)\s+(.{3,80})$/iu.exec(s);
  return b ? { out: b[1], into: b[2] } : null;
}

/** Một tin đặt cho nhiều dự án: "2 aptomat cho máy A, 3 contactor cho máy B". known(tên): dự án đang có. Trả về các câu riêng, null nếu chỉ có một. */
export function splitProjects(text, known) {
  // "2 contactor cho máy A và máy B", "... mỗi máy 2 cái": mỗi dự án một phiếu giống nhau.
  const [, what, a, b, , n] = /^(.+?)\s+cho\s+(?:cả\s+)?(?:dự án\s+)?([^,;]{2,40}?)\s+(?:và|với|,)\s*(?:dự án\s+)?([^,;]{2,40}?)(?:\s*,?\s*mỗi\s+(máy|dự án|bên|nơi|cái)(?:\s+(\d+)(?:\s+\p{L}{2,5})?)?)?$/iu.exec(clean(text)) || [];
  if (a && known(a) && known(b) && known(a) !== known(b)) { const item = n ? what.replace(/\d+/, n) : what; return [known(a), known(b)].map((p) => `${item}, dự án ${p}`); }
  // "máy A: 2 contactor, 3 cb; máy B: 1 nguồn"
  const heads = String(text).split(/\s*[;\n]+\s*/).filter(Boolean).reduce((list, seg) => {
    const [, name, items] = /^(?:cho\s+)?(?:dự án\s+)?([^:]{2,60}?)\s*:\s*(.*)$/iu.exec(seg) || [];
    if (name && known(name)) list.push({ project: known(name), items: [items].filter(Boolean) }); else if (list.length) list.at(-1).items.push(seg); else list.push({ project: '', items: [seg] });
    return list;
  }, []);
  if (heads.length > 1 && heads.every((h) => h.project && h.items.length)) return heads.map((h) => `${h.items.join(', ')}, dự án ${h.project}`);
  const parts = clean(String(text).replace(/\n+/g, ' , ')).split(/\s*[,;]\s*|\s+(?:và|còn)\s+(?=\d)/u).filter(Boolean);
  const out = [];
  let items = [];
  for (const part of parts) {
    const [, item, name] = /^(.*?)\s*(?:cho|của|dự án)\s+(?:dự án\s+)?([^,;]{2,60})$/iu.exec(part) || [];
    if (name && known(name)) { out.push({ project: known(name), items: [...items, item].filter(Boolean) }); items = []; } else items.push(part);
  }
  const seen = new Set(out.map((x) => x.project));
  return !items.length && seen.size > 1 && out.length === seen.size && out.every((x) => x.items.length) && !readProject(text).rest.startsWith('?') ? out.map((x) => `${x.items.join(', ')}, dự án ${x.project}`) : null;
}
const DOZENS = /(?<!\p{L})(?:(\d+|một|hai|ba|bốn|năm)\s*(chục|tá)|(?<!(?:vài|mấy|hơn|gần|cả)\s+)()(chục))(?=\s+(?:cái\s+|con\s+|chiếc\s+)?\p{L})/giu;
/** Viết lại tin cho dễ đọc, không đổi ý: "một chục" là 10, "nửa tá" là 6, "10 nút nhấn: 5 đỏ, 5 xanh" là "5 nút nhấn đỏ, 5 nút nhấn xanh". */
export function tidy(text) {
  let s = String(text).normalize('NFC').replace(/^\s*(?:ê|này|ơi|hey|bot|em|ad)(?:\s+(?:ê|này|ơi|bot|em))*\s*[,.!:]*\s+(?=(?:cho|mua|đặt|lấy|cần|có|thêm|tìm|xem|gửi)\s|\d)/iu, '');
  s = s.replace(/^\s*(?:cho\s+)?(?:(?:em|tôi|mình|anh)\s+)?hỏi\s+(?:là\s+|chút\s+|tí\s+)?[,:]?\s*(?=\S)/iu, '').replace(/(?<!\p{L})nửa\s+(chục|tá)(?=\s+\p{L})/giu, (all, kind) => (/^t/iu.test(kind) ? '6' : '5'));
  s = s.replace(/[\s,]*(?:loại|hãng|mã|màu)\s+(?:nào|gì)\s+cũng\s+(?:được|đc|dc|ok)(?:\s+(?:hết|nhé|nha))*/iu, ' ').replace(/^(\s*(?:đặt|mua|lấy))\s+lại\s+(?=\D{3,40}\s\d|\d+\s*(?:cái\s+|con\s+)?(?!cái|con)\p{L}{3,})(?!.*(?:phiếu|lần|hôm|như|giống))/iu, '$1 ');
  // "contactor lấy 2, nút đỏ lấy 5"
  const pairs = s.split(/\s*[,;\n]\s*/).map((x) => /^([^\d][^,]*?)\s+(?:thì\s+)?(?:lấy|mua|cần|đặt)\s+(\d+\s*(?:cái|con|chiếc|bộ|cuộn|sợi|mét)?)(?:\s+(?:nhé|nha|thôi))?$/iu.exec(x));
  if (pairs.length > 1 && pairs.every(Boolean)) s = pairs.map((m) => `${m[2]} ${m[1]}`).join(', ');
  s = s.replace(DOZENS, (all, n, kind) => (Number(n) || { một: 1, hai: 2, ba: 3, bốn: 4, năm: 5 }[n?.toLowerCase()] || 1) * (/^t/iu.test(kind || '') ? 12 : 10));
  const [, lead, total, thing, list] = /^([^\d:\n]{0,40}?)(\d+)\s*(?:cái\s+|con\s+|chiếc\s+)?(\p{L}[^:\d,;\n]{1,40}?)\s*(?::|,|gồm|trong đó(?:\s+có)?)\s*(?:gồm\s+|trong đó\s+(?:có\s+)?)?((?:\d+\s*(?:cái\s+|con\s+)?(?:màu\s+)?\p{L}+(?:\s*(?:,|và|với)\s*)?){2,})$/iu.exec(s) || [];
  const each = list ? [...list.matchAll(/(\d+)\s*(?:cái\s+|con\s+)?((?:màu\s+)?(?:đỏ|vàng|xanh|đen|trắng|cam|xám|tím))(?!\p{L})/giu)] : [];
  if (each.length > 1 && each.length === list.match(/\d+/g).length && each.reduce((n, m) => n + Number(m[1]), 0) === Number(total)) s = `${lead}${each.map((m) => `${m[1]} ${thing} ${m[2]}`).join(', ')}`;
  return s;
}
