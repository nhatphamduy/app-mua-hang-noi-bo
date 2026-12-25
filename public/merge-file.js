// Mở lại file Excel của một phiếu đã có trong app: nối từng dòng trong file với dòng cũ, để đơn đặt hàng, dấu đã đặt và sổ "Đã nhận" không mất.
import { isDuplicate } from './match.js';
import { membersOf, sameSlot, setName, tidySets } from './sets.js';
import { dueOf, fromStock, markOrdered, noteParts, statusOf, total, withoutOrdered, ORDERED, LINE_STATUS } from './status.js';

// Các ô khác của dòng: chỉ nói là đổi, không liệt kê từng chữ.
const REST = [['name', 'tên'], ['code', 'mã hàng'], ['spec', 'quy cách'], ['brand', 'hãng'], ['unit', 'đơn vị tính'], ['emcCode', 'EMC code'], ['reason', 'lý do'], ['link', 'link mua']];
const HEADER = [['project', 'Dự án'], ['date', 'Ngày lập'], ['number', 'Số'], ['requester', 'Người đề nghị'], ['position', 'Chức vụ'], ['department', 'Bộ phận'], ['checker', 'Người kiểm tra'], ['approver', 'Người duyệt'], ['note', 'Note chung']];
const plain = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const show = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v.split('-').reverse().join('/') : v || 'trống');
const isOrdered = (note) => noteParts(note).some((x) => x.toLowerCase() === ORDERED.toLowerCase());
const nameOf = (l) => [l.name, l.code].filter(Boolean).join(' ');
const ownNote = (note) => withoutOrdered(note).join('. ');

/** Mỗi dòng của file nối với tối đa một dòng cũ. Dòng giống hẳn được chọn trước dòng chỉ gần giống. */
function pair(old, lines) {
  const left = new Set(old);
  const found = new Map();
  // Cùng mã ẩn là cùng món, dù mã hàng hay tên vừa đổi ở máy kia.
  const sure = (a, b) => Boolean(a.sid) && a.sid === b.sid;
  // Một mã có thể vừa nằm trong bộ vừa mua lẻ: đúng bộ được chọn trước.
  const slot = (a, b) => sameSlot(a, b) && (sure(a, b) || isDuplicate(a, b, true));
  for (const same of [(a, b) => slot(a, b) && total(a) === total(b), slot, (a, b) => sure(a, b) && total(a) === total(b), sure, (a, b) => isDuplicate(a, b, true) && total(a) === total(b), (a, b) => isDuplicate(a, b, true), (a, b) => isDuplicate(a, b)]) {
    for (const l of lines) {
      if (found.has(l)) continue;
      const hit = [...left].find((o) => same(o, l));
      if (hit) { found.set(l, hit); left.delete(hit); }
    }
  }
  return { found, removed: [...left].filter((o) => o.name) };
}

/**
 * old: phiếu đang có; file: { header, lines } đọc từ file, các dòng được sửa thẳng tại chỗ; hasPrice: file có cột giá.
 * buying: người mua đang mở. Khi đó việc mua (đã đặt, đã về, ngày về) là của app, file chỉ cho biết cần mua gì.
 * Người đề nghị mở thì ngược lại: file người mua gửi về cho biết đã mua tới đâu.
 * Trả về các thay đổi để hỏi trước khi ghi: [{ text, bad }]. Trống là file không có gì mới.
 */
export function mergeFile(old, { header, lines }, { buying = false, hasPrice = false } = {}) {
  const { found, removed } = pair(old.lines, lines);
  const changes = [];
  const say = (text, bad = false) => changes.push({ text, bad });
  for (const l of lines) {
    const o = found.get(l);
    // File của bản app trước không biết bộ: giữ bộ đang có. File không kèm giá thì kiểu giá là của app.
    if (o && l.set === undefined) Object.assign(l, { set: o.set, lead: o.lead });
    if (l.bundled === undefined) l.bundled = Boolean(o?.bundled);
  }
  lines.splice(0, lines.length, ...tidySets(lines));
  for (const lead of old.lines.filter((l) => l.lead)) {
    const now = [...found].find(([, o]) => o === lead)?.[0];
    if (!now) continue;
    const [before, after] = [membersOf(old.lines, lead), membersOf(lines, now)];
    if (!now.set) say(`${setName(lead)}: không còn mua theo bộ`);
    else if (hasPrice && Boolean(lead.bundled) !== Boolean(now.bundled)) say(`${setName(lead)}: đổi sang ${now.bundled ? 'giá cả bộ' : 'giá từng món'}`);
    else if (before.length < after.length) say(`${setName(lead)}: thêm ${after.length - before.length} món đi cùng`);
  }
  for (const [key, label] of HEADER) if (plain(header[key]) !== plain(old.header[key])) say(`${label}: ${show(old.header[key])} thành ${show(header[key])}`);
  // Ngày cần, kiểu, hợp đồng nằm ở đầu phiếu hoặc ở từng dòng, nên so giá trị có hiệu lực. Cả phiếu cùng đổi một kiểu thì nói một câu.
  const moved = new Map();
  for (const l of lines) {
    const o = found.get(l);
    if (!o) { if (l.name) say(`Thêm: ${nameOf(l)}, ${total(l)} ${l.unit || ''}`.trim()); continue; }
    l.uid = o.uid;
    if (!hasPrice || !(l.price > 0)) l.price = o.price || 0;
    if (!hasPrice || !l.supplier) l.supplier = o.supplier || '';
    const bought = statusOf(o);
    // Ghi chú của người mua là của người mua: họ mở file thì giữ bản trong app, người đề nghị mở thì lấy theo file.
    if (l.buyNote === undefined || (buying && o.buyNote)) l.buyNote = o.buyNote || '';
    if (buying) {
      l.issued = o.issued || 0;
      l.actualDate = o.actualDate || '';
      if (!fromStock(l)) l.note = markOrdered(l.note, isOrdered(o.note));
    }
    // Món đánh dấu đặt bằng tay thì cả dòng là đã đặt; chỉ món nằm trong đơn mới tự tách phần tăng thêm sang Chưa mua.
    const extra = total(l) - total(o);
    const byHand = buying && bought === 'ordered' && !old.orders?.[o.uid] && extra > 0;
    if (extra) say(`${nameOf(l)}: số lượng ${total(o)} thành ${total(l)}${bought === 'todo' ? '' : ` (${LINE_STATUS[bought].toLowerCase()}${byHand ? `, nhớ đặt thêm ${Math.round(extra * 1e6) / 1e6}` : ''})`}`, buying && bought !== 'todo');
    else if (l.sets !== o.sets) say(`${nameOf(l)}: đổi số bộ`);
    const rest = REST.filter(([key]) => plain(l[key]) !== plain(o[key])).map(([, label]) => label);
    if (rest.length) say(`${nameOf(l)}: đổi ${rest.join(', ')}`);
    for (const [label, a, b] of [['ngày cần', dueOf(o, old.header), dueOf(l, header)], ['kiểu đề xuất', o.type || old.header.type, l.type || header.type], ['mã hợp đồng', o.contract || old.header.contract, l.contract || header.contract]]) {
      if (plain(a) === plain(b)) continue;
      const text = `${label} ${show(a)} thành ${show(b)}`;
      moved.set(text, [...(moved.get(text) || []), nameOf(l)]);
    }
    if (ownNote(l.note) !== ownNote(o.note)) say(`${nameOf(l)}: đổi ghi chú`);
    if (!buying) {
      if (plain(l.buyNote) !== plain(o.buyNote)) say(`${nameOf(l)}: người mua ghi ${l.buyNote ? `"${plain(l.buyNote)}"` : 'trống'}`);
      if ((l.issued || 0) !== (o.issued || 0)) say(`${nameOf(l)}: đã về ${o.issued || 0} thành ${l.issued || 0}`, (l.issued || 0) < (o.issued || 0));
      else if (isOrdered(l.note) !== isOrdered(o.note)) say(`${nameOf(l)}: ${isOrdered(l.note) ? 'đã đặt' : 'bỏ dấu đã đặt'}`, !isOrdered(l.note));
      if (hasPrice && (l.price || 0) !== (o.price || 0)) say(`${nameOf(l)}: đổi đơn giá`);
    }
  }
  for (const [text, names] of moved) say(`${names.length > 1 ? `${names.length} món` : names[0]}: ${text}`);
  for (const o of removed) {
    const bought = statusOf(o);
    const started = ['ordered', 'part', 'done'].includes(bought);
    say(`Bỏ: ${nameOf(o)}, ${total(o)} ${o.unit || ''}`.trim() + (started ? ` (${LINE_STATUS[bought].toLowerCase()}, nhớ báo nhà cung cấp nếu không cần nữa)` : ''), started);
  }
  return changes;
}
