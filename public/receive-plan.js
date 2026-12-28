// Phiếu giao hàng của nhà cung cấp: món nào thuộc phiếu mua nào, phiếu này đã nhập chưa. Không đụng tới trang nên kiểm thử được bằng Node.
import { fold } from './util.js';
import { codeKey, loose } from './match.js';
import { projectKey } from './status.js';
import { unitKey } from './units.js';

const round = (n) => Math.round(n * 1e6) / 1e6;
export const waitKey = (x) => `${x.requestId}|${x.uid}`;
/** Cùng mã ẩn hoặc cùng mã hàng là một món; không có mã thì phải cùng tên. Hai món khác nhau trong danh mục mang chung một mã thì không phải. */
export function sameThing(a, b) {
  if (a.sid && b.sid) return a.sid === b.sid;
  const [x, y] = [codeKey(a.code), codeKey(b.code)];
  return x || y ? x === y : Boolean(fold(a.name)) && fold(a.name) === fold(b.name);
}

const thingKey = (x) => x.sid || `${fold(x.name)}|${fold(x.spec)}`;

/**
 * hands: các món ghi tay [{ item, project, qty, picks }], project: trống là Kho chung, null là xét mọi dự án; picks: Map khóa -> có gắn hay không, chỉ gồm chỗ người dùng tự bấm.
 * coming: hàng đang chờ của các phiếu mua.
 * Trả về cho mỗi món { offers: [{ x, room, on, qty, unit }], rest }: rest là phần vào kho mà không thuộc phiếu nào; unit: phiếu ghi đơn vị khác nên không gắn được.
 * Tự đánh dấu sẵn khi cùng dự án và không có gì phải đoán; một mã khớp nhiều món khác nhau thì để người dùng chọn.
 */
export function planHands(hands, coming) {
  const used = new Map();
  return hands.map(({ item, project, qty, picks }) => {
    const any = project === null;
    const list = coming.filter((x) => sameThing(item, x) && (any || projectKey(x.project) === projectKey(project))).sort((a, b) => a.requestId - b.requestId);
    const sure = !any && new Set(list.map(thingKey)).size === 1;
    let rest = Number(qty) > 0 ? round(Number(qty)) : 0;
    const offers = list.map((x) => {
      const key = waitKey(x);
      const unit = unitKey(x.unit) !== unitKey(item.unit);
      const room = round(x.left + x.ready - (used.get(key) || 0));
      const on = !unit && (picks?.get(key) ?? sure);
      const give = on ? Math.min(rest, Math.max(0, room)) : 0;
      rest = round(rest - give);
      used.set(key, (used.get(key) || 0) + give);
      return { x, room, on, qty: give, unit };
    }).filter((o) => o.room > 0);
    return { offers, rest };
  });
}

/** Gộp các chỗ đang chờ cùng một món thành một dòng, vì thủ kho không cần biết món đó nằm ở mấy phiếu mua. more: gộp riêng thêm theo gì, ví dụ theo dự án. */
export const waitingThings = (offers, more = () => '') => [...Map.groupBy(offers, (o) => `${thingKey(o.x)}|${unitKey(o.x.unit)}|${more(o)}`).values()].map((list) => ({ list, room: round(list.reduce((n, o) => n + o.room, 0)) }));

/** Phần gắn vào phiếu mua của mọi món ghi tay, mỗi dòng của phiếu một lần. */
export function linkedLines(plans) {
  const out = new Map();
  for (const { x, qty } of plans.flatMap((p) => p.offers)) {
    if (!(qty > 0)) continue;
    const old = out.get(waitKey(x));
    if (old) old.qty = round(old.qty + qty); else out.set(waitKey(x), { requestId: x.requestId, uid: x.uid, from: x.issued, stocked: x.stocked, qty });
  }
  return [...out.values()];
}

/** Chữ chỉ loại công ty, viết hay bỏ đều được: "Công ty TNHH Minh Phát" và "Minh Phát" là một. */
const FIRM = new Set('cong ty cty ctcp tnhh co phan cp mtv mot thanh vien thuong mai tm dich vu dv san xuat sx va'.split(' '));
export function supplierKey(name) {
  const words = fold(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const own = words.filter((w) => !FIRM.has(w));
  return (own.length ? own : words).join('');
}
/**
 * Các phiếu nhập còn hiệu lực mang cùng số phiếu giao hàng. same: cùng nhà cung cấp, rất có thể là nhập trùng; other: của nhà cung cấp khác.
 * docs: [{ supplier, slip, cancelledAt }].
 */
export function samePaper(docs, { supplier, slip }) {
  const key = loose(slip);
  const list = key ? docs.filter((d) => !d.cancelledAt && loose(d.slip) === key) : [];
  const mine = (d) => supplierKey(d.supplier) === supplierKey(supplier);
  return { same: list.filter(mine), other: list.filter((d) => !mine(d)) };
}

const poKey = (s) => fold(s).replace(/\b(po|no|so)\b/g, ' ').replace(/[^a-z0-9]/g, '');
/**
 * Số PO ghi trên phiếu giao thuộc dự án nào. projects: tên các dự án đã có. list: tên các dự án khớp, không có thì [].
 * sure: PO trùng với PO của phiếu mua; không thì mới chỉ thấy tên dự án nằm trong PO.
 */
export function projectsOfPo(po, coming, projects) {
  const key = poKey(po);
  if (key.length < 4) return { list: [], sure: false };
  const once = (names) => [...new Map(names.filter(Boolean).map((p) => [projectKey(p), p])).values()];
  const like = (c) => c.length >= 4 && (c === key || (Math.min(c.length, key.length) >= 6 && (key.includes(c) || c.includes(key))));
  const exact = once(coming.filter((x) => like(poKey(x.contract))).map((x) => x.project));
  if (exact.length) return { list: exact, sure: exact.length === 1 };
  return { list: once(projects.filter((p) => { const k = poKey(p); return k.length >= 5 && key.includes(k); })), sure: false };
}
