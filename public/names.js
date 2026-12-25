// Tên hay gọi ở xưởng. Dùng chung cho ô tìm trong danh mục và cho bot Zalo.

/** Để gõ "cb 2 cực" vẫn ra Aptomat 2P. Mỗi dòng: chữ có trong tên hoặc loại, các cách gọi khác. */
export const CALLED = [
  ['aptomat', 'cb mcb mccb at cau dao tu dong'], ['chong giat', 'rccb rcbo elcb'], ['contactor', 'khoi dong tu cong tac to'],
  ['ro le', 'relay role'], ['cam bien', 'sensor'], ['dong co', 'motor'], ['driver', 'bo dieu khien'], ['bien tan', 'inverter'],
  ['cau dau', 'domino terminal'], ['cau chi', 'fuse'], ['nguon', 'psu bo nguon to ong'], ['cong tac', 'switch'], ['dung khan', 'e-stop estop emergency'], ['con lan', 'roller'],
];

/**
 * Đưa các cách gọi, viết tắt và viết sai hay gặp về một cách viết. Áp dụng cho cả câu nhắn lẫn chữ trong danh mục, nên hai bên luôn gặp nhau.
 * Dòng đứng trước làm trước. Chữ đầu vào đã bỏ dấu, viết thường.
 */
const SAME = [
  [/\bcb (?=quang|tiem can|tu\b|ap suat|laser|mau|soi|vung|xy lanh|xi lanh)/g, 'cam bien '],
  [/\b(?:sensor|censor|cam ?bien)\b/g, 'cam bien'],
  [/\b(?:cau dao tu dong|a[pt] ?t?o ?mat|automat|mccb|mcb|cb|at)\b/g, 'aptomat'],
  [/\b(?:rccb|rcbo|elcb)\b/g, 'aptomat chong giat'],
  [/\b(?:khoi dong tu|cong ?tac ?to|contacto)\b/g, 'contactor'],
  [/\b(?:relay|ro ?le|re ?le)\b/g, 'ro le'],
  [/\b(?:motor|mo to|moto|dong ?co|dco|d co)\b/g, 'dong co'],
  [/\b(?:svo|sevo|secvo|xecvo|servor|servo)\b/g, 'servo'],
  [/\b(?:drive|driver|draiver|drai|dai vo)s?\b/g, 'driver'],
  [/\b(?:inverter|bien ?tan)\b/g, 'bien tan'],
  [/\b(?:xi ?lanh|xy ?lanh|cylinder)\b/g, 'xy lanh'],
  [/\b(?:e ?-?stop|emergency|khan cap|dung khan cap)\b/g, 'dung khan'],
  [/\bdung dung khan\b/g, 'dung khan'],
  [/\b(?:nut (?:nhan|bam|an)|push button|button)\b/g, 'nut an'],
  [/\b(?:domino|terminal)\b/g, 'cau dau'],
  [/\b(?:switch)\b/g, 'cong tac'],
  [/\b(?:bo nguon|nguon to ong|psu)\b/g, 'nguon'],
  [/\b(?:cables?|day cap|cap|day)\b/g, 'cap'],
  [/\b(?:brake|phanh|thang tu)\b/g, 'phanh'],
  [/\b(co|khong|ko|k) thang\b/g, '$1 phanh'],
  [/\b(?:ko|k|hong) (?=co phanh|phanh)/g, 'khong '],
];
/** Số và đơn vị viết liền, một kiểu: "0,75 kW" thành "750w", "24 VDC" thành "24v", "2 cực" thành "2p", "3 mét" thành "3m". */
const UNITS = (s) => s
  .replace(/(\d),(\d)/g, '$1.$2')
  .replace(/\b(\d+(?:\.\d+)?) ?kw\b/g, (all, n) => `${Math.round(Number(n) * 1000)}w`)
  .replace(/\b(\d+(?:\.\d+)?) ?(?:watt?|w)\b/g, '$1w')
  .replace(/\b(\d+(?:\.\d+)?) ?v(?:olt?)?(?: ?(?:dc|ac))?\b/g, '$1v').replace(/\b(\d+(?:\.\d+)?)(?:vdc|vac)\b/g, '$1v')
  .replace(/\b(\d+(?:\.\d+)?) ?(?:ampe?|a)\b/g, '$1a')
  .replace(/\b(\d) ?(?:cuc|pha|p)\b/g, '$1p')
  .replace(/\b(\d+(?:\.\d+)?) ?(?:met|m)\b/g, '$1m').replace(/\b(\d+(?:\.\d+)?) mm\b/g, '$1mm');

/** text đã bỏ dấu và viết thường. */
export function sameNames(text) {
  let s = UNITS(` ${text} `.replace(/[_/|()+,;:](?!\d)/g, ' ').replace(/\s+/g, ' '));
  for (const [re, to] of SAME) s = s.replace(re, to);
  return s.replace(/\s+/g, ' ').trim();
}
