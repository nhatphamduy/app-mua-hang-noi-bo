// Xếp thiết bị vào "Loại" (ô Loại, để lọc) và "kiểu" (để gộp thẻ). Kiểu hẹp hơn loại: rơ le và đế rơ le cùng loại "Rơ le"
// nhưng khác kiểu nên không gộp. Dùng ở cả máy chủ (món mới từ kho) và trình duyệt ("Sắp xếp danh mục").
import { fold } from './util.js';
import { familyOf } from './decode.js';
import { codeKey } from './match.js';
import { brandKey, canonBrand } from './brands.js';

/**
 * [chữ có trong tên, loại, kiểu]. Dòng đứng trước được xét trước, nên dòng hẹp đứng trên dòng rộng.
 * Kiểu để trống là tên chưa đủ rõ để nói hai món cùng kiểu, ví dụ chỉ ghi "Cảm biến".
 */
const KINDS = [
  // Dây và cáp xét trước, vì tên cáp thường nhắc tới món mà nó nối vào.
  [/(cap|day) nguon camera/, 'Dây & cáp', 'Cáp nguồn camera'],
  [/cap mang camera/, 'Dây & cáp', 'Cáp mạng camera'],
  [/cap usb.* camera/, 'Dây & cáp', 'Cáp USB camera'],
  [/(cap|day) encoder|^encoder cable/, 'Dây & cáp', 'Cáp encoder servo'],
  [/cap phanh/, 'Dây & cáp', 'Cáp phanh servo'],
  [/cap nguon.*servo|^power cables?\b/, 'Dây & cáp', 'Cáp nguồn servo'],
  [/^(cap|day) cam bien/, 'Dây & cáp', 'Cáp cảm biến'],
  [/^(day|cap) mang/, 'Dây & cáp', 'Dây mạng LAN'],
  [/^day tin hieu/, 'Dây & cáp', 'Dây tín hiệu'],
  [/^cap servo/, 'Dây & cáp', ''],
  [/^(day|cap)\b|\bcables?\b/, 'Dây & cáp', ''],

  [/aptomat.*chong giat|\brccb\b|\brcbo\b|\belcb\b/, 'Aptomat', 'Aptomat chống giật'],
  [/^aptomat|\bmccb\b|\bmcb\b/, 'Aptomat', 'Aptomat'],
  [/^contactor|^khoi dong tu/, 'Contactor', 'Contactor'],
  [/^ro ?le nhiet/, 'Rơ le', 'Rơ le nhiệt'],
  [/^de ro ?le/, 'Rơ le', 'Đế rơ le'],
  [/^ro ?le khoi/, 'Rơ le', 'Rơ le khối'],
  [/^ro ?le (don|trung gian)/, 'Rơ le', 'Rơ le trung gian'],
  [/^ro ?le/, 'Rơ le', ''],
  [/^nut dung khan|e-?stop/, 'Nút ấn & công tắc', 'Nút dừng khẩn cấp'],
  [/^nut (an|nhan)/, 'Nút ấn & công tắc', 'Nút ấn'],
  [/^cong tac hanh trinh/, 'Nút ấn & công tắc', 'Công tắc hành trình'],
  [/^cong tac/, 'Nút ấn & công tắc', 'Công tắc'],
  [/^den bao/, 'Nút ấn & công tắc', 'Đèn báo'],
  [/^o cam/, 'Ổ cắm', 'Ổ cắm'],
  [/^cau dau|^nap che cau dau|^thanh ngan mach|^chot chan thanh ray/, 'Cầu đấu & phụ kiện', ''],
  [/^(de )?cau chi/, 'Phụ kiện tủ điện', ''],
  [/^loc nhieu/, 'Lọc nhiễu', 'Lọc nhiễu'],

  [/^cam bien vung|rem quang/, 'Cảm biến', 'Cảm biến vùng an toàn'],
  [/^cam bien mau/, 'Cảm biến', 'Cảm biến màu'],
  [/^cam bien (xy|xi) ?lanh/, 'Cảm biến', 'Cảm biến xy lanh'],
  [/^cam bien soi quang/, 'Cảm biến', 'Cảm biến sợi quang'],
  [/^bo khuech dai soi quang/, 'Cảm biến', 'Bộ khuếch đại sợi quang'],
  [/^soi quang/, 'Cảm biến', 'Sợi quang cảm biến'],
  [/^cam bien quang/, 'Cảm biến', 'Cảm biến quang'],
  [/^cam bien tiem can|^cam bien tu\b/, 'Cảm biến', 'Cảm biến tiệm cận'],
  [/^cam bien laser/, 'Cảm biến', 'Cảm biến laser'],
  [/^cam bien luu luong/, 'Cảm biến', 'Cảm biến lưu lượng'],
  [/^cam bien ap suat/, 'Cảm biến', 'Cảm biến áp suất'],
  [/^cam bien cua/, 'Cảm biến', 'Cảm biến cửa'],
  [/^(cam bien|cb )|^model cam bien/, 'Cảm biến', ''],

  [/^card motion|^card xpci?e/, 'Card motion', 'Card motion'],
  [/^(driver servo|servo driver)|^driver \d+ ?k?w\b/, 'Driver', 'Driver servo'],
  [/^driver/, 'Driver', ''],
  [/^bien tan/, 'Biến tần', 'Biến tần'],
  [/^dong co servo|^servo motor/, 'Servo motor', 'Động cơ servo'],
  [/^dong co buoc|^step(per)? motor/, 'Động cơ', 'Động cơ bước'],
  [/^dong co|\bmotor\b/, 'Động cơ', ''],
  [/servo/, 'Servo motor', ''],
  [/^hop so/, 'Hộp số', ''],
  [/^plc\b|^mo-?dun mo rong plc/, 'PLC', ''],
  [/^nguon din/, 'Nguồn', 'Nguồn gắn thanh ray DIN'],
  [/^nguon\b/, 'Nguồn', ''],

  [/^den (vision|led|chieu)/, 'Đèn', ''],
  [/^den\b/, 'Đèn', ''],
  [/^ong kinh telecentric/, 'Len', 'Ống kính telecentric'],
  [/^ong kinh/, 'Len', 'Ống kính'],
  [/^len\b/, 'Len', ''],
  [/^cam$|\bcamera\b/, 'Camera', ''],

  [/^truc truot vit me/, 'Trục', 'Trục trượt vít me bi'],
  [/^truc truot phong sach/, 'Trục', 'Trục trượt phòng sạch'],
  [/^mo-?dun truot/, 'Trục', 'Mô-đun trượt'],
  [/^truc (dan huong|truot|x|y|z)\b/, 'Trục', ''],
  [/^(xy|xi) ?lanh/, 'Xylanh', 'Xy lanh'],

  [/^(bo|bang) dieu khien den/, 'Đèn', ''],
  [/^bo dieu khien chuyen dong/, 'Bộ điều khiển chuyển động', ''],
  [/^bo dem/, 'Bộ đếm', ''],
  [/^mo-?dun i\/?o/, 'Mô-đun I/O', ''],
  [/^tay (cam|day|dk|dieu khien)|^bo lap trinh cam tay/, 'Tay điều khiển', ''],
  [/^ong (khi|hoi)|^van\b/, 'Khí nén', ''],
  [/^quat/, 'Quạt', ''],
];

const words = (s) => fold(s).replace(/\s+/g, ' ').trim();
const match = (name) => KINDS.find(([re]) => re.test(name));

/** { category, kind } của một món. Tên chưa nói lên gì thì thử đọc mã theo tài liệu của hãng. Không chắc thì để trống. */
export function kindOf({ name, code = '', brand = '' }) {
  if (/^XPCI?E1032H/.test(codeKey(code))) return { category: 'Card motion', kind: 'Card motion' };
  const family = familyOf(code, brand);
  const byCode = family && match(words(family));
  const hit = match(words(name));
  // Mã nguồn DIN đọc được từ mã, tên thường chỉ ghi "Nguồn 24V".
  if (!hit || (byCode && byCode[1] === hit[1] && !hit[2])) return { category: byCode?.[1] || hit?.[1] || '', kind: byCode?.[2] || '' };
  return { category: hit[1], kind: hit[2] };
}

// Cách viết khác của cùng một loại. Chỉ đề nghị đổi khi danh mục đang có cả hai cách viết, để bộ lọc không có hai dòng cho một thứ.
const SAME = {
  'Dây & cáp': ['day', 'cap', 'day cap', 'cap day', 'day va cap', 'day dien'], 'Cảm biến': ['sensor', 'cam bien'], 'Servo motor': ['dong co servo', 'servo'],
  Xylanh: ['xi lanh', 'xy lanh', 'xilanh'], Aptomat: ['cb', 'mcb', 'aptomat'], 'Rơ le': ['role', 'relay', 'ro le'], Len: ['ong kinh', 'lens'], Nguồn: ['bo nguon', 'nguon'],
  'Nút ấn & công tắc': ['nut an cong tac', 'nut an va cong tac'], Driver: ['driver servo'], PLC: ['plc'], Camera: ['camera'], Đèn: ['den'],
};
const SPELL = new Map(Object.entries(SAME).flatMap(([name, list]) => [name, ...list].map((x) => [words(x), name])));

const one = (list) => { const s = new Set(list); return s.size === 1 ? [...s][0] : null; };
/** Kiểu của cả thẻ: chỉ khi mọi mã trong thẻ cùng một kiểu. */
const kindOfDevice = (d) => one(d.variants.map((v) => JSON.stringify(kindOf({ name: v.label || d.name, code: v.code, brand: v.brand }))));
const cache = new WeakMap();
export function kindOfCard(d) {
  if (!cache.has(d)) cache.set(d, JSON.parse(kindOfDevice(d) || '{"category":"","kind":""}'));
  return cache.get(d);
}

const isMeter = (unit) => ['m', 'met'].includes(words(unit));

/**
 * Kế hoạch sắp xếp, chỉ tính chứ không ghi gì:
 * moves: món chưa có loại, hoặc loại viết khác cách. groups: các thẻ cùng kiểu và cùng hãng.
 * noBrand: các món cùng kiểu nhưng có món chưa ghi hãng nên không gộp.
 */
export function arrangePlan(devices, brandName = (b) => canonBrand(b)) {
  const moves = [];
  const cards = new Map();
  const blank = new Map();
  const used = new Set(devices.map((d) => d.category.trim()));
  for (const d of devices) {
    const { category, kind } = kindOfCard(d);
    const now = d.category.trim();
    const wrong = category === 'Driver' && ['Servo motor', 'Động cơ'].includes(now);
    const spelt = SPELL.get(words(now));
    const to = !now || wrong ? category : used.has(spelt) ? spelt : now;
    if (to && to !== d.category) moves.push({ device: d, to });

    // Tên giống hệt nhau cũng là cùng kiểu, trừ khi tên chỉ là tên loại, như "Cảm biến".
    const name = words(d.name);
    const same = kind || (name && name !== words(to || category) && !SPELL.has(name) ? d.name.trim() : '');
    if (!same) continue;
    const brand = one(d.variants.map((v) => brandKey(brandName(v.brand))));
    if (brand === null) continue;
    if (!brand) {
      if (kind) blank.set(kind, [...(blank.get(kind) || []), d]);
      continue;
    }
    // Món tính theo mét không nằm chung thẻ với món tính theo cái.
    const key = JSON.stringify([brand, kind || name, isMeter(d.unit)]);
    if (!cards.has(key)) cards.set(key, { name: same, brand: brandName(d.variants[0].brand), devices: [] });
    cards.get(key).devices.push(d);
  }
  const all = new Map();
  for (const g of cards.values()) all.set(words(g.name), (all.get(words(g.name)) || 0) + g.devices.length);
  return {
    moves,
    // Các thẻ đã trùng tên thì giữ tên đó, ví dụ "Mô-đun trượt KK60".
    groups: [...cards.values()].filter((g) => g.devices.length > 1).map((g) => ({ ...g, name: one(g.devices.map((d) => words(d.name))) === null ? g.name : g.devices[0].name })).sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.brand.localeCompare(b.brand, 'vi')),
    noBrand: [...blank].filter(([kind, list]) => list.length + (all.get(words(kind)) || 0) > 1).map(([kind, list]) => ({ kind, devices: list })).sort((a, b) => a.kind.localeCompare(b.kind, 'vi')),
  };
}
