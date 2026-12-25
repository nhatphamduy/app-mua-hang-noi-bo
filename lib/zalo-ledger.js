import { codeKey, nameOf } from '../public/match.js';
import { SOON_DAYS, fromStock, projectKey, statusOf, total } from '../public/status.js';

/**
 * Phần tra và ghi sổ cho bot Zalo, chỉ dùng dữ liệu trên máy: lời nhắc cạnh món đang đặt (còn kho, đang chờ về, vừa mua),
 * xem phiếu và dự án, ước tính tiền, ghi hàng về. Không có gì ở đây được gửi sang AI.
 */
const SAME_DAYS = 14;
const MAX_ROWS = 15;
/** Không bắt người nhắn chờ khi Google Sheet của kho trả lời chậm. */
const STOCK_MS = 2500;
const dm = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const num = (n) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const round = (n) => Math.round(n * 1e6) / 1e6;
const shift = (day, n) => new Date(new Date(day).getTime() + n * 864e5).toISOString().slice(0, 10);
const thing = (l) => [l.name, l.code || l.brand].filter(Boolean).join(' ');
const list = (rows) => `${rows.slice(0, MAX_ROWS).map((x) => `• ${x}`).join('\n')}${rows.length > MAX_ROWS ? `\nCòn ${rows.length - MAX_ROWS} mục nữa, xem trong app.` : ''}`;
const STATUS = { todo: 'chưa đặt', ordered: 'đang chờ về', part: 'về thiếu', done: 'đã về', stock: 'lấy kho' };

export function createLedger({ history, toBuy, requests, receipts, getStock, today }) {
  const isSame = (o, l) => (l.variantId ? l.variantId === o.v.id : Boolean(codeKey(o.v.code)) && codeKey(l.code) === codeKey(o.v.code));
  const priceOf = (o, all) => all.find((r) => r.price > 0 && !r.bundle && isSame(o, r))?.price || 0;
  const nameOfRequest = (r) => `#${r.id}${r.header.title ? ` ${r.header.title}` : ''}`;

  /** Dòng của các phiếu đã gửi mua hàng, để ghi hàng về và đã nhận. */
  function lines() {
    const got = receipts();
    return requests().filter((r) => r.sentAt).sort((a, b) => a.id - b.id).flatMap((r) => r.lines.flatMap((l) => (l.name && !fromStock(l)
      ? [{ requestId: r.id, uid: l.uid, name: l.name, brand: l.brand, code: l.code, spec: l.spec, unit: l.unit, variantId: l.variantId, set: l.set || '', project: r.header.project, total: total(l), issued: Number(l.issued) || 0, arrivedOn: l.actualDate || '', got: got.get(r.id)?.[l.uid]?.qty || 0 }] : [])));
  }

  return {
    lines, requests,
    /** Hôm nay cộng thêm n ngày; ngày lập của một phiếu. */
    day: (n) => shift(today(), n), dayOf: (r) => r.header.date || String(r.createdAt || '').slice(0, 10),
    /**
     * Lời nhắc ngắn cho từng món sắp đặt, cùng thứ tự với items, trống là không có gì đáng nói. items: [{ d, v }] hoặc null.
     * skip: phiếu đang sửa hay đang thêm vào, không tự nhắc về chính nó.
     */
    async notes(items, { project = '', skip = 0 } = {}) {
      if (!items.some(Boolean)) return items.map(() => '');
      const stock = await Promise.race([Promise.resolve().then(getStock).catch(() => null), new Promise((r) => { setTimeout(r, STOCK_MS, null).unref(); })]);
      const inStock = Map.groupBy((stock?.connected && stock.items || []).filter((i) => codeKey(i.code)), (i) => codeKey(i.code));
      const [open, past] = [toBuy(), history()];
      const since = shift(today(), -SAME_DAYS);
      return items.map((o) => {
        if (!o) return '';
        const left = round((inStock.get(codeKey(o.v.code)) || []).reduce((n, i) => n + (Number(i.qty) || 0), 0));
        const wait = open.filter((l) => l.requestId !== skip && isSame(o, l) && l.left > 0);
        const same = wait.length ? null : past.find((r) => r.requestId !== skip && r.date >= since && isSame(o, r) && projectKey(r.project) === projectKey(project) && project);
        return [
          left > 0 && `Kho còn ${num(left)}, lấy kho thì nhắn "lấy kho".`,
          wait.length > 0 && `Phiếu ${[...new Set(wait.map((l) => `#${l.requestId}${l.project ? ` (${l.project})` : ''}`))].slice(0, 2).join(', ')} còn chờ ${num(round(wait.reduce((n, l) => n + l.left, 0)))}.`,
          same && `Dự án này đã có ${num(same.total)} ở phiếu #${same.requestId} ngày ${dm(same.date)}.`,
        ].filter(Boolean).join(' ');
      });
    },
    /** Mã mua gần nhất trong các lựa chọn: { o, request }, null nếu chưa mua mã nào. */
    recent(options) {
      for (const r of history()) { const o = options.find((x) => isSame(x, r)); if (o) return { o, request: r.requestId }; }
      return null;
    },
    /** Ước tính tiền theo giá lần mua gần nhất. rows: [{ name, qty, items: [{ d, v }] }]. Món nào chưa có giá thì nói rõ, không đoán. */
    cost(rows) {
      const all = history();
      let sum = 0;
      const lack = [];
      for (const r of rows) {
        const prices = r.items.map((o) => priceOf(o, all));
        if (!prices.length || prices.some((p) => !p)) lack.push(r.name); else sum = round(sum + prices.reduce((a, b) => a + b, 0) * r.qty);
      }
      if (!sum) return 'Chưa món nào trong phiếu có giá ở lần mua trước, nên tôi chưa tính được.';
      return `Khoảng ${num(Math.round(sum))} đ, tính theo giá lần mua gần nhất.${lack.length ? `\nChưa tính ${lack.length} món chưa có giá: ${lack.slice(0, 5).join(', ')}${lack.length > 5 ? '…' : ''}.` : ''}`;
    },
    /** Một phiếu có gì, tới đâu. */
    request(r) {
      const head = `Phiếu ${nameOfRequest(r)}${r.header.project ? `, dự án ${r.header.project}` : ''}, ${r.sentAt ? 'đã gửi mua hàng' : 'đang soạn'}${r.header.deliveryDate ? `, cần ngày ${dm(r.header.deliveryDate)}` : ''}:`;
      const rows = r.lines.filter((l) => l.name).map((l) => `${num(total(l))} ${(l.unit || 'cái').toLowerCase()} ${thing(l)}${r.sentAt ? `: ${STATUS[statusOf(l)]}${statusOf(l) === 'part' ? ` ${num(l.issued)}/${num(total(l))}` : ''}` : ''}`);
      return rows.length ? `${head}\n${list(rows)}` : `${head.slice(0, -1)}, chưa có món nào.`;
    },
    list(all, title, withProject = true) {
      const rows = all.toSorted((a, b) => b.id - a.id).map((r) => {
        const own = r.lines.filter((l) => l.name);
        const done = own.filter((l) => ['done', 'stock'].includes(statusOf(l))).length;
        return `${nameOfRequest(r)}${withProject && r.header.project ? `, ${r.header.project}` : ''}: ${own.length} món, ${r.sentAt ? (done === own.length && done ? 'đã về đủ' : `đã về ${done}/${own.length}`) : 'đang soạn'}`;
      });
      return rows.length ? `${title}:\n${list(rows)}` : '';
    },
    /** Tình hình một dự án: mấy phiếu, còn chờ gì, món nào trễ. */
    project(name, all) {
      const own = all.filter((r) => projectKey(r.header.project) === projectKey(name));
      if (!own.length) return `Dự án ${name} chưa có phiếu nào.`;
      const drafts = own.filter((r) => !r.sentAt);
      const rows = own.filter((r) => r.sentAt).flatMap((r) => r.lines.filter((l) => l.name));
      const count = (...keys) => rows.filter((l) => keys.includes(statusOf(l))).length;
      const open = toBuy().filter((l) => projectKey(l.project) === projectKey(name));
      const due = (l) => [l.due, l.promised].filter(Boolean).sort()[0] || '';
      const late = open.filter((l) => due(l) && due(l) < today());
      const soon = open.filter((l) => due(l) >= today() && due(l) && due(l) <= shift(today(), SOON_DAYS));
      return [
        `Dự án ${name}: ${own.length} phiếu${drafts.length ? `, ${drafts.length} phiếu đang soạn (${drafts.map((r) => `#${r.id}`).slice(0, 5).join(', ')})` : ''}.`,
        rows.length > 0 && `Đã gửi mua ${rows.length} món: ${[['đã về', count('done', 'stock')], ['về thiếu', count('part')], ['đang chờ', count('ordered')], ['chưa đặt', count('todo')]].filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(', ')}.`,
        late.length > 0 && `Đang trễ:\n${list(late.map((l) => `${thing(l)}: thiếu ${num(l.left)}, hẹn ${dm(due(l))}, phiếu #${l.requestId}`))}`,
        soon.length > 0 && `Sắp đến hẹn:\n${list(soon.map((l) => `${thing(l)}: ${num(l.left)}, hẹn ${dm(due(l))}, phiếu #${l.requestId}`))}`,
        rows.length > 0 && !late.length && !soon.length && open.length > 0 && 'Không món nào trễ.',
      ].filter(Boolean).join('\n');
    },
    nameOf: (o) => [nameOf(o.d, o.v), o.v.code].filter(Boolean).join(' '),
  };
}

/**
 * Chia hàng tới cho các dòng đang chờ, phiếu cũ nhận trước. kind: 'got' đã tới tay, 'came' đã về. Trả về [{ line, qty }] và phần thừa.
 * Món nằm trong một bộ thì các món khác của bộ cũng về theo, khi người dùng nói tới cả bộ.
 */
export function shareOut(found, kind, qty) {
  const left = (l) => round(l.total - (kind === 'got' ? l.got : l.issued));
  let rest = qty || Infinity;
  const out = [];
  for (const line of found) {
    const n = Math.min(rest, left(line));
    if (n > 0) { out.push({ line, qty: n }); rest = round(rest - n); }
  }
  return { out, over: qty ? rest : 0 };
}
