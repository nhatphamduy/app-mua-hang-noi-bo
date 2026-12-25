import { h, toast, money } from './util.js';
import { parseNumber } from './match.js';
import { lastPrice } from './history.js';

const show = (n) => (n > 0 ? Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '');

/** Đọc giá người dùng gõ: "1.250.000", "1250000 đ", "890k", "1,2tr". Trống là 0, không đọc được là null. */
export function readPrice(text) {
  const s = String(text).toLowerCase().replace(/vnd|vnđ|đồng|[\sđ₫]/g, '');
  const [, number, unit] = /^(.*?)(k|nghìn|ngàn|tr|triệu)?$/.exec(s);
  if (!s) return 0;
  // "1.250tr" có thể là 1,25 triệu hay 1.250 triệu: hỏi lại, không đoán.
  if (unit?.startsWith('tr') && /[.,]\d{3}$/.test(number)) return null;
  const n = number ? parseNumber(number) : null;
  return n === null ? null : Math.round(n * (!unit ? 1 : unit.startsWith('tr') ? 1e6 : 1e3) * 100) / 100;
}

/** Nút lấy lại giá và nhà cung cấp của phiếu gần nhất, false nếu đã có giá hoặc chưa mua lần nào. Bấm mới lấy. */
export function oldPrice(l, exceptRequest, taken, bundle = l.bundle) {
  const old = !(l.price > 0) && lastPrice({ ...l, bundle }, exceptRequest);
  return old ? h('button', { type: 'button', class: 'pill act', title: `Phiếu #${old.requestId}${old.supplier ? `, ${old.supplier}` : ''}`, onclick: () => {
    l.price = old.price;
    if (!l.supplier) l.supplier = old.supplier;
    taken();
  } }, `Lần trước ${money(old.price)}`) : false;
}

/** Ô đơn giá (đồng, cho một đơn vị tính). Có giá ở phiếu trước thì gợi ý, người dùng bấm mới lấy. bundle: khóa của bộ khi ô này là giá cả bộ. */
export function priceField(l, exceptRequest, changed, bundle = l.bundle) {
  const label = bundle ? 'Giá cả bộ' : 'Đơn giá';
  const box = h('div', { class: 'price' });
  const draw = () => {
    box.replaceChildren(h('input', {
      class: 'in', inputmode: 'decimal', 'data-col': 'price', value: show(l.price), placeholder: `${label} (đ)`, 'aria-label': `${label} của ${l.name}`,
      onchange: (e) => {
        const n = readPrice(e.target.value);
        if (n === null || n < 0) { toast('Đơn giá phải là số, ví dụ 1.500.000', { bad: true }); e.target.value = show(l.price); return; }
        l.price = n;
        changed();
        draw();
      },
    }), oldPrice(l, exceptRequest, () => { changed(true); draw(); }, bundle) || '');
  };
  draw();
  return box;
}
export const costText = ({ cost, unpriced }) => (cost > 0 ? `${money(cost)}${unpriced ? ` (${unpriced} món chưa có giá)` : ''}` : '');
