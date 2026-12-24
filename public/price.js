import { h, toast, money } from './util.js';
import { parseNumber } from './match.js';
import { lastPrice } from './history.js';

const show = (n) => (n > 0 ? Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '');

/** Ô đơn giá (đồng, cho một đơn vị tính). Có giá ở phiếu trước thì gợi ý, người dùng bấm mới lấy. */
export function priceField(l, exceptRequest, changed) {
  const box = h('div', { class: 'price' });
  const draw = () => {
    const old = !(l.price > 0) && lastPrice(l, exceptRequest);
    box.replaceChildren(h('input', {
      class: 'in', inputmode: 'decimal', 'data-col': 'price', value: show(l.price), placeholder: 'Đơn giá (đ)', 'aria-label': `Đơn giá của ${l.name}`,
      onchange: (e) => {
        const s = e.target.value.replace(/[\sđ₫]|vnd/gi, '');
        const n = s ? parseNumber(s) : 0;
        if (n === null || n < 0) { toast('Đơn giá phải là số, ví dụ 1.500.000', { bad: true }); e.target.value = show(l.price); return; }
        l.price = n;
        changed();
        draw();
      },
    }), old ? h('button', { type: 'button', class: 'pill act', title: `Phiếu #${old.requestId}${old.supplier ? `, ${old.supplier}` : ''}`, onclick: () => {
      l.price = old.price;
      if (!l.supplier) l.supplier = old.supplier;
      changed(true);
      draw();
    } }, `Lần trước ${money(old.price)}`) : '');
  };
  draw();
  return box;
}
export const costText = ({ cost, unpriced }) => (cost > 0 ? `${money(cost)}${unpriced ? ` (${unpriced} món chưa có giá)` : ''}` : '');
