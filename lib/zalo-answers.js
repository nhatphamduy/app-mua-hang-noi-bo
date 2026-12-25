import { nameOf } from '../public/match.js';
import { codeKey } from './stock.js';

/** Trả lời câu hỏi giá và tồn kho qua Zalo bằng dữ liệu trên máy, không hỏi AI. items: các món trong danh mục khớp lời người dùng. */
const MAX_ROWS = 8;
const dmy = (iso) => iso.split('-').reverse().join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const thing = ({ d, v }) => [nameOf(d, v), v.brand, v.code].filter(Boolean).join(' ');
const none = (words) => `Danh mục chưa có "${words}".`;
const more = (n) => (n > MAX_ROWS ? `\nCòn ${n - MAX_ROWS} mã nữa, nhắn rõ thông số để tôi lọc.` : '');

export function createAnswers({ history, getStock }) {
  return {
    /** Giá ghi ở phiếu gần nhất của từng món. */
    price(items, words) {
      if (!items.length) return none(words);
      const all = history().filter((r) => r.price > 0);
      const rows = items.flatMap((o) => {
        const hit = all.find((r) => (r.variantId ? r.variantId === o.v.id : o.v.code && codeKey(r.code) === codeKey(o.v.code)));
        return hit ? [`• ${thing(o)}: ${num(hit.price)} đ${hit.bundle ? ' một bộ' : ''}, phiếu #${hit.requestId} ngày ${dmy(hit.date)}${hit.supplier ? `, ${hit.supplier}` : ''}`] : [];
      });
      return rows.length ? `Giá lần mua gần nhất:\n${rows.slice(0, MAX_ROWS).join('\n')}${more(rows.length)}` : `Chưa phiếu nào ghi giá cho "${words}".`;
    },
    async stock(items, words) {
      if (!items.length) return none(words);
      const s = await getStock();
      if (!s.connected) return 'Tôi chưa đọc được tồn kho. Bạn kiểm tra link kho trong Cài đặt của app nhé.';
      const byCode = Map.groupBy(s.items.filter((i) => codeKey(i.code)), (i) => codeKey(i.code));
      const rows = items.flatMap((o) => {
        const list = byCode.get(codeKey(o.v.code)) || [];
        return list.length ? [`• ${thing(o)}: ${num(list.reduce((n, i) => n + (Number(i.qty) || 0), 0))}${list[0].unit ? ` ${list[0].unit}` : ''}`] : [];
      });
      return rows.length ? `Tồn kho:\n${rows.slice(0, MAX_ROWS).join('\n')}${more(rows.length)}` : `Trong kho không có "${words}".`;
    },
  };
}
