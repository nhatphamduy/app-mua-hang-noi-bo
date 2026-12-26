import { h, icon, iconBtn, api, toast, openDialog, held, whenFree } from './util.js';
import { nearCode } from './match.js';
import { combine, indexStock, matchIn, readLinks, unsure } from './stock-match.js';
import { can } from './session.js';

export { unsure };

/**
 * Tồn kho lần đọc gần nhất. all: mọi kho đã khai; stocks: các kho đang bật và đọc được, kèm hàng của từng kho;
 * missing: tên các kho đang bật mà không đọc được. Không đọc được kho nào thì app chạy như không có kho.
 * reading: số đang hiện là của lần đọc trước (hoặc chưa có), app còn phải đọc lại.
 */
export const stock = { connected: false, reading: false, all: [], stocks: [], missing: [] };

let print = '';
function take({ stocks = [], items = [], reading = false }) {
  const byStock = Map.groupBy(items, (i) => i.stock);
  const on = stocks.filter((s) => s.on);
  Object.assign(stock, {
    reading,
    all: stocks,
    stocks: on.filter((s) => s.connected).map((s) => ({ ...indexStock(s, byStock.get(s.id) || []), at: s.at })),
    missing: on.filter((s) => !s.connected).map((s) => s.name),
  });
  stock.connected = stock.stocks.length > 0;
  const old = print;
  print = JSON.stringify([stocks.map((s) => [s.id, s.name, s.on, s.connected]), items]);
  if (print !== old) held.turn += 1;
}
/** how: 'refresh' là đọc lại Google Sheet ngay; 'now' là lấy số máy chủ đang có, không chờ Google. */
export async function loadStock(how = '') {
  try { take(await api('GET', `/api/stock${how && `?${how}`}`)); } catch { take({ stocks: stock.all.map((s) => ({ ...s, connected: false })) }); }
}
/**
 * Vẽ trang với số tồn đang có rồi gọi hàm này: app đọc lại kho ở nền, có gì khác lúc vẽ mới vẽ lại phần box. load: tải lại danh mục, vì kho có thể có món mới.
 * after: chạy khi đọc xong, kể cả khi không có gì khác, để đổi dòng "đang đọc".
 */
export async function catchUpStock(box, load, draw, after = () => {}) {
  if (!stock.reading) return;
  // So với lúc vẽ, không so với lần đọc trước: trang vừa rời đi có thể đã nhận số mới trước trang này.
  const drawn = held.turn;
  await loadStock();
  await load().catch(() => {});
  if (box.isConnected) after();
  if (held.turn !== drawn) whenFree(box, draw);
}

/** Tồn của mã này ở mọi kho đọc được, null nếu không kho nào có. */
export const stockOf = (deviceName, v) => (stock.connected && v ? combine(stock.stocks.map((s) => matchIn(s, deviceName, v)).filter(Boolean), stock.missing) : null);

/** Hàng có mã gần giống. Chỉ để gợi ý, người dùng phải xác nhận mới tính là một món. */
export function similarStock(deviceName, v) {
  if (!stock.connected || !v || stockOf(deviceName, v)) return [];
  const links = readLinks(v.stockId);
  return stock.stocks.filter((s) => !links[s.id]).flatMap((s) => s.items.filter((i) => i.qty > 0 && nearCode(v.code, i.code))).slice(0, 4);
}

const stockName = (id) => stock.all.find((s) => s.id === id)?.name || 'Kho';
const several = () => stock.all.filter((s) => s.on).length > 1;
const lacking = (i) => (i.missing.length ? `chưa đọc được ${i.missing.join(', ')}` : '');
const stockTitle = (i) => [
  i.mixed ? 'Các kho ghi khác đơn vị' : i.qty === null ? 'Kho chưa ghi số lượng' : i.qty > 0 ? `Kho còn ${i.qty}` : 'Kho hết hàng',
  several() && i.parts.map((x) => `${stockName(x.stock)}: ${x.qty ?? '?'}`).join(', '), lacking(i), unsure(i) && 'cần kiểm tra',
].filter(Boolean).join('; ');
export function stockTag(i, onclick) {
  if (!i) return null;
  const doubt = unsure(i) || i.missing.length > 0;
  const props = { class: `pill ${doubt ? 'warn' : i.qty > 0 ? 'good' : ''}`, title: stockTitle(i), 'aria-label': stockTitle(i) };
  return h(onclick ? 'button' : 'span', onclick ? { ...props, type: 'button', onclick } : props, icon(doubt ? 'alert' : 'box'), `Tồn ${i.qty ?? '?'}${i.missing.length ? `, thiếu ${i.missing.length} kho` : ''}`);
}

/** Chi tiết một món trong một kho. */
export const stockCard = (i, action) => h('div', { class: `stock-card${unsure(i) ? ' warn' : ''}` },
  h('b', { class: 'big-number' }, i.qty ?? '?'),
  h('div', {},
    several() && h('small', { class: 'stock-name' }, stockName(i.stock)),
    h('h3', {}, i.name), h('p', { class: 'code' }, i.code),
    unsure(i) && h('p', { class: 'warn-text' }, icon('alert'), i.qty === null ? 'Sheet chưa ghi số lượng' : 'Đây là số nhập, Sheet chưa ghi số còn lại. Hãy kiểm tra kho.'),
    i.boxes.length > 0 && h('p', {}, `Thùng ${i.boxes.join(', ')}`),
    i.note && h('p', { class: 'knote' }, i.note)),
  action);
/** Số tồn của một món: tổng, rồi từng kho. */
export const stockDialog = (i) => openDialog('Tồn kho', 'small',
  i.parts.length > 1 && h('p', { class: 'stock-sum' }, i.mixed ? 'Các kho ghi khác đơn vị nên app không cộng.' : ['Tổng ', h('b', {}, i.qty ?? '?'), ` ở ${i.parts.length} kho`]),
  i.missing.length > 0 && h('p', { class: 'warn-text' }, icon('alert'), `Số này chưa đủ: ${lacking(i)}.`),
  i.parts.map((x) => stockCard(x)));

const clock = (iso) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
/** Dòng trạng thái kho: giờ đọc (của kho đọc cũ nhất), kho nào không đọc được, nút đọc lại và nút mở phần quản lý kho. */
export function stockStatus(onChange) {
  const box = h('div', { class: 'stock-status' });
  const reload = async (e) => {
    e.currentTarget.disabled = true;
    await loadStock('refresh');
    await onChange();
    draw();
    if (stock.missing.length) toast(`Chưa đọc được ${stock.missing.join(', ')}`, { bad: true });
  };
  const draw = () => {
    const { stocks, missing } = stock;
    const at = stocks.length > 0 && clock(stocks.map((s) => s.at).sort()[0]);
    let text = `${stocks.length > 1 ? `${stocks.length} kho` : 'Kho'} ${at}`;
    if (missing.length) text = `${stocks.length}/${stocks.length + missing.length} kho ${at}, thiếu ${missing.join(', ')}`;
    if (!stocks.length) text = stock.reading ? 'Đang đọc kho…' : missing.length ? 'Mất kết nối kho' : 'Chưa nối kho';
    else if (stock.reading) text += ', đang đọc lại';
    box.replaceChildren(...[
      h('span', { class: `dot${!stocks.length ? '' : missing.length ? ' part' : ' on'}` }), h('span', { class: 'grow', title: text }, text),
      iconBtn('refresh', 'Đọc lại kho', reload),
      can.admin && iconBtn('link', 'Quản lý kho Google Sheet', () => { location.hash = '#/settings/kho'; }),
    ].filter(Boolean));
  };
  draw();
  return { box, draw };
}
