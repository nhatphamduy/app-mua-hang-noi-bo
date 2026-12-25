// Một cách ghi cho mỗi đơn vị tính: "pcs" và "Cái" là một, "Set" và "Bộ" là một.
// Phiếu đã lập và file của phiếu giữ đúng chữ đã ghi. Chỉ các nơi gộp nhiều phiếu và món vừa thêm từ danh mục mới dùng cách ghi chung.
import { fold } from './util.js';

const SAME = {
  Cái: ['cái', 'cai', 'pcs', 'pc', 'pce', 'piece', 'pieces', 'ea', 'each'],
  Bộ: ['bộ', 'bo', 'set', 'sets'],
  Mét: ['mét', 'met', 'm', 'meter', 'meters', 'metre'],
};
const NAME = new Map(Object.entries(SAME).flatMap(([name, list]) => list.map((x) => [x, name])));
// So cả dấu, vì "bó" và "bộ" là hai đơn vị khác nhau.
const plain = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const known = (s) => NAME.get(plain(s).toLowerCase().replace(/\.$/, ''));

/** Chữ để hiện. Đơn vị lạ thì giữ nguyên. */
export const unitOf = (s) => known(s) || plain(s);
/** Khóa để so hai đơn vị có phải là một. */
export const unitKey = (s) => known(s) || fold(plain(s));
