// Những phần giao diện của bộ dùng chung cho phiếu, người mua, đơn và theo dõi.
import { h, icon } from './util.js';
import { inSetPrice, membersOf, setName } from './sets.js';

/** Nhãn cho biết món này đi cùng bộ nào. name: tên bộ khi không có đủ các dòng của phiếu ở đây. */
export function withTag(l, lines, name = '') {
  if (!l.set) return false;
  const lead = lines ? membersOf(lines, l)[0] : l;
  return h('span', { class: 'pill set-pill', title: `Mua theo bộ${lead.code && !l.lead ? `, đi cùng ${lead.code}` : ''}` }, icon('kit'), l.lead ? name || setName(l) : `Đi cùng ${name || setName(lead)}`);
}

/** Nút đổi giữa giá từng món và giá cả bộ. */
export const priceMode = (bundled, name, change) => h('div', { class: 'seg', role: 'group', 'aria-label': `Cách ghi giá của ${name}` },
  [[false, 'Giá từng món'], [true, 'Giá cả bộ']].map(([on, label]) => h('button', { type: 'button', 'aria-pressed': String(Boolean(bundled) === on), onclick: () => { if (Boolean(bundled) !== on) change(on); } }, label)));

export const inSetNote = (l) => inSetPrice(l) && h('p', { class: 'in-set' }, 'Trong giá cả bộ, ghi ở động cơ');
