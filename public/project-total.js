// Thẻ "Tổng hợp" của một dự án: mọi phiếu gộp thành một bảng theo món, kèm chi phí. Chỉ để xem.
import { h, icon, download, fold, money, thumb } from './util.js';
import { projectItems } from './group-items.js';
import { lacksPrice, requestName, LINE_STATUS } from './status.js';
import { inSetPrice } from './sets.js';
import { costText } from './price.js';
import { filterLabel } from './departments.js';
import { unitOf } from './units.js';
import { can } from './session.js';

const qty = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const priceRange = ({ prices }) => (prices.length ? [...new Set([prices[0], prices.at(-1)])].map((p) => money(p)).join(' – ') : '');

/** by: 'all', 'brand', 'supplier'. setBy đổi cách chia rồi vẽ lại. department: bộ phận đang lọc, requests đã lọc theo đó; values: chữ bộ phận của mọi phiếu. opened: các món đang mở, giữ qua lần vẽ lại. */
export function projectTotal({ name, requests, department, values, query, by, setBy, opened }) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const groups = projectItems(requests, by);
  const every = groups.flatMap((g) => g.items);
  const cost = groups.reduce((n, g) => n + g.cost, 0);
  const unpriced = groups.reduce((n, g) => n + g.unpriced, 0);
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((x) => words.every((w) => fold([x.name, x.code, x.brand, x.spec, ...x.suppliers].join(' ')).includes(w))) })).filter((g) => g.items.length);

  const row = (x) => {
    const key = JSON.stringify([x.name, x.code, x.spec, x.unit, x.lines[0].bundle, by === 'supplier' && x.suppliers]);
    const more = h('tr', { class: 'sum-more', hidden: !opened.has(key) }, h('td', { colspan: 7 }, h('ul', {}, x.lines.map((l) => h('li', {},
      h('a', { href: `#/request/${l.requestId}` }, l.title ? `${requestName(l.requestId, l.title)} (#${l.requestId})` : requestName(l.requestId)),
      h('span', {}, [`${qty(l.left)} ${unitOf(l.unit)}`.trim(), LINE_STATUS[l.status], can.price && (!lacksPrice(l) && l.price > 0 ? `${money(l.price)}${l.bundled ? ' một bộ' : ''}, thành ${money(l.cost)}` : inSetPrice(l) ? 'trong giá bộ' : !l.stock && 'chưa có giá'), l.supplier].filter(Boolean).join(' · ')))))));
    const toggle = h('button', { type: 'button', class: 'icon', title: 'Xem món này ở phiếu nào', 'aria-label': `Xem ${x.name} ở phiếu nào`, 'aria-expanded': String(opened.has(key)) }, icon('down'));
    const flip = () => { if (opened.has(key)) opened.delete(key); else opened.add(key); more.hidden = !opened.has(key); toggle.setAttribute('aria-expanded', String(opened.has(key))); };
    return [h('tr', { class: 'sum-row', onclick: () => { if (!String(getSelection())) flip(); } },
      h('td', {}, thumb(x.image, '', x.name)),
      h('td', { class: 'sum-name' }, h('b', {}, x.name), can.price && x.inSet && h('span', { class: 'pill' }, x.inSet), h('small', {}, [x.brand, x.code, x.spec].filter(Boolean).join(' · '))),
      h('td', { class: 'num', 'data-label': 'Tổng' }, h('b', {}, qty(x.total)), ` ${x.unit}`, x.stock > 0 && h('small', {}, `lấy kho ${qty(x.stock)}`)),
      h('td', { class: 'num', 'data-label': 'Đã về' }, qty(x.issued), x.short > 0 && h('small', {}, `thiếu ${qty(x.short)}`)),
      can.price && h('td', { class: 'num', 'data-label': 'Đơn giá' }, priceRange(x) || (x.unpriced ? h('span', { class: 'muted' }, 'chưa có giá') : inSetPrice(x.lines[0]) ? h('span', { class: 'muted' }, 'trong giá bộ') : 'lấy kho'), x.prices.length > 0 && x.unpriced > 0 && h('small', {}, `${x.unpriced} dòng chưa có giá`)),
      can.price && h('td', { class: 'num', 'data-label': 'Thành tiền' }, x.cost ? h('b', {}, money(x.cost)) : ''),
      h('td', {}, toggle)), more];
  };
  const headless = by === 'all';
  return [
    h('div', { class: 'sum-head' },
      h('div', {}, h('small', {}, !can.price ? 'Mọi món của dự án' : department ? `Chi phí của riêng bộ phận ${filterLabel(department, values)}, không phải cả dự án` : 'Chi phí mua hàng của dự án'), can.price && h('b', { class: 'sum-cost' }, cost > 0 || !unpriced ? money(cost) : 'Chưa có đơn giá'), h('small', {}, `${every.length} món gộp từ ${requests.length} phiếu${can.price && unpriced ? ` · ${unpriced} món chưa có giá, chưa tính vào tổng` : ''}`),
        can.price && !(cost > 0) && unpriced > 0 && h('small', {}, 'Giá do người mua ghi. Họ gửi file "Excel kèm giá" của phiếu về thì mở file đó ở đây là có tiền.')),
      h('div', { class: 'right' },
        h('select', { class: 'in', style: 'width:auto', 'aria-label': 'Chia nhóm', onchange: (e) => setBy(e.target.value) }, [['all', 'Không chia nhóm'], ['brand', 'Theo hãng'], ['supplier', 'Theo nhà cung cấp']].map(([value, label]) => h('option', { value, selected: value === by }, label))),
        can.price && h('button', { type: 'button', class: 'btn excel', title: 'File Excel báo cáo chi phí: tổng hợp, theo món, chi tiết. Có đơn giá, chỉ dùng nội bộ', onclick: () => download(`/api/projects/excel?merged&name=${encodeURIComponent(name)}&department=${encodeURIComponent(department)}`, 'Đang tải file Excel. File có đơn giá, chỉ dùng nội bộ') }, icon('file'), 'Xuất báo cáo Excel'))),
    shown.length ? h('div', { class: 'g-table sum-table' }, h('table', {},
      h('thead', {}, h('tr', {}, ['', 'Thiết bị', 'Tổng', 'Đã về', ...(can.price ? ['Đơn giá', 'Thành tiền'] : []), ''].map((x, i) => h('th', { class: i > 1 && i < 6 ? 'num' : '' }, x)))),
      h('tbody', {}, shown.flatMap((g) => [!headless && h('tr', { class: 'sum-group' }, h('td', { colspan: 7 }, h('b', {}, g.title || (by === 'brand' ? 'Chưa ghi hãng' : 'Chưa ghi nhà cung cấp')), can.price && h('span', {}, costText(g) || 'chưa có giá'))), ...g.items.flatMap(row)])))) : h('div', { class: 'empty' }, icon('search'), h('p', {}, every.length ? 'Không tìm thấy' : 'Các phiếu chưa có món nào')),
  ];
}
