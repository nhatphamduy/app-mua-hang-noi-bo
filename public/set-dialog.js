// Hộp chọn mã của thẻ mua theo bộ: lấy cả bộ, bỏ bớt món đi cùng, hoặc chỉ mua lẻ một món.
import { h, icon, stepper, thumb, openDialog, toast } from './util.js';
import { nameOf } from './match.js';
import { stockOf, stockTag } from './stock.js';
import { frequentTag, isFrequent } from './history.js';
import { productDialog } from './product.js';
import { saveDevice } from './catalog.js';
import { LEAD, ROLES, brakeOf, matesOf, roleOf, wattOf } from './sets.js';

const TABS = [['set', 'Cả bộ'], [LEAD, 'Chỉ động cơ'], ['Driver', 'Chỉ driver'], ['cable', 'Chỉ cáp'], ['', 'Món khác']];
const tabOf = (role) => (/^Cáp/.test(role) ? 'cable' : role);

/**
 * device: thẻ có động cơ đã ghi món đi cùng. index: sid → { d, v } của cả danh mục. shown: các mã đang khớp ô tìm. inList: số đã có trong phiếu theo mã.
 * onAdd nhận { sets: [{ lead, mates, qty }], loose: [{ v, qty }] }; lead và mates là { d, v }.
 */
export function setDialog(device, { index, shown = device.variants, inList = new Map(), qty = 1, onAdd }) {
  const items = device.variants.map((v) => { const role = roleOf(device, v); return { v, role, tab: tabOf(role), watt: wattOf(device, v), brake: brakeOf(device, v), mates: matesOf(v, index) }; })
    .sort((a, b) => a.watt - b.watt || Boolean(a.brake) - Boolean(b.brake) || a.v.code.localeCompare(b.v.code));
  const inTab = (x, tab) => (tab === 'set' ? x.role === LEAD && x.mates.length > 0 : x.tab === tab);
  let only = shown.length < device.variants.length ? new Set(shown.map((v) => v.id)) : null;
  const found = items.filter((x) => !only || only.has(x.v.id));
  // Đang tìm riêng driver hay cáp thì mở đúng thẻ của món đó.
  let mode = found.some((x) => inTab(x, 'set')) ? 'set' : found[0]?.tab ?? 'set';
  let [watt, brake] = ['', ''];
  // Số đã chọn, giữ nguyên khi đổi thẻ và bộ lọc. off: món bỏ ra khỏi bộ, "mã động cơ|vai".
  const picks = { set: new Map(), one: new Map() };
  const off = new Set();
  const top = h('div', { class: 'g-top' });
  const box = h('div', { class: 'g-table g-multi g-sets' });
  const count = h('span', { class: 'g-count', role: 'status' });
  const clear = h('button', { type: 'button', class: 'link', onclick: () => { picks.set.clear(); picks.one.clear(); draw(); } }, 'Bỏ chọn');
  const addBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => {
    const [sets, loose] = [[], []];
    for (const x of items) {
      const n = picks.set.get(x.v.id);
      if (n > 0) {
        const mates = x.mates.filter((m) => !off.has(`${x.v.id}|${m.role}`)).map(({ d, v }) => ({ d, v }));
        if (mates.length) sets.push({ lead: { d: device, v: x.v }, mates, qty: n }); else loose.push({ v: x.v, qty: n });
      }
      if (picks.one.get(x.v.id) > 0) loose.push({ v: x.v, qty: picks.one.get(x.v.id) });
    }
    if (!sets.length && !loose.length) return;
    dlg.close();
    onAdd({ sets, loose });
  } });
  const sum = (map) => Math.round([...map.values()].reduce((a, b) => a + b, 0) * 1e6) / 1e6;
  const drawFoot = () => {
    const [a, b] = [sum(picks.set), sum(picks.one)];
    const text = [a > 0 && `${a} bộ`, b > 0 && `${b} món lẻ`].filter(Boolean).join(', ');
    count.textContent = text ? '' : 'Tích các mã cần đặt';
    clear.hidden = addBtn.disabled = !text;
    clear.hidden = !text;
    addBtn.replaceChildren(icon('plus'), text ? `Thêm vào phiếu (${text})` : 'Thêm vào phiếu');
  };
  const row = (x) => {
    const { v } = x;
    const set = mode === 'set';
    const map = set ? picks.set : picks.one;
    const name = v.code || nameOf(device, v);
    const put = (n) => { if (n > 0) map.set(v.id, n); else map.delete(v.id); check.checked = map.has(v.id); tr.classList.toggle('cur', check.checked); drawFoot(); };
    const amount = () => stepper(() => map.get(v.id) || 0, put, `${set ? 'số bộ' : 'số lượng'} ${name}`, 0);
    const check = h('input', { type: 'checkbox', checked: map.has(v.id), 'aria-label': `Chọn ${set ? 'bộ ' : ''}${name}`, onchange: () => { put(check.checked ? qty || 1 : 0); cell.firstChild.replaceWith(amount()); } });
    const cell = h('div', { class: 'g-qty' }, amount(), inList.has(v.id) && h('small', {}, `Phiếu có ${inList.get(v.id)}`));
    const chip = (m) => {
      const key = `${v.id}|${m.role}`;
      return h('label', { class: 'mate', title: `${nameOf(m.d, m.v)}. Bỏ tích nếu không mua kèm` }, h('input', { type: 'checkbox', checked: !off.has(key), 'aria-label': `Mua kèm ${m.role} ${m.v.code} với ${name}`, onchange: (e) => { if (e.target.checked) off.delete(key); else off.add(key); } }),
        h('span', {}, h('b', {}, m.role), ` ${m.v.code}`), stockTag(stockOf(nameOf(m.d, m.v), m.v)));
    };
    const fits = () => { const list = items.filter((y) => y.mates.some((m) => m.v.id === v.id)).map((y) => y.v.code); return list.length ? `Đi cùng ${list.join(', ')}` : ''; };
    const tr = h('tr', { class: map.has(v.id) ? 'cur' : '', onclick: (e) => { if (!e.target.closest('button, label, .g-qty') && !String(getSelection())) check.click(); } },
      h('td', {}, h('label', { class: 'g-check' }, check)), h('td', {}, thumb(v.image, '', nameOf(device, v))),
      h('td', {}, h('button', { type: 'button', class: 'g-code', title: 'Giải thích mã hàng', onclick: () => productDialog({ ...v, name: nameOf(device, v) }) }, h('b', {}, v.code || v.spec || 'Chưa có mã'), h('small', {}, nameOf(device, v))), frequentTag(isFrequent(v)), stockTag(stockOf(nameOf(device, v), v))),
      h('td', { class: 'mates' }, set ? x.mates.map(chip) : h('small', {}, x.role === LEAD ? x.mates.map((m) => m.v.code).join(', ') : fits())),
      h('td', {}, cell));
    return tr;
  };
  const select = (label, value, options, set) => (options.length > 1 || value) && h('select', { class: `in${value ? ' active' : ''}`, 'aria-label': label, onchange: (e) => { set(e.target.value); draw(); } },
    h('option', { value: '' }, label), options.map(([x, text]) => h('option', { value: x, selected: x === value }, `${label}: ${text}`)));
  function draw() {
    const all = items.filter((x) => inTab(x, mode));
    // Cáp encoder dùng cho mọi công suất: món không có thông số đó thì không bị lọc mất.
    const list = all.filter((x) => (!only || only.has(x.v.id)) && (!watt || !x.watt || String(x.watt) === watt) && (!brake || x.brake === null || String(x.brake) === brake));
    const watts = [...new Set(all.map((x) => x.watt).filter(Boolean))].sort((a, b) => a - b).map((n) => [String(n), `${n} W`]);
    const brakes = [...new Set(all.map((x) => x.brake).filter((x) => x !== null))].map((x) => [String(x), x ? 'Có' : 'Không']);
    top.replaceChildren(...[
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Mua gì' }, TABS.filter(([t]) => items.some((x) => inTab(x, t))).map(([t, label]) => h('button', { type: 'button', 'aria-pressed': String(t === mode), onclick: () => { mode = t; draw(); } }, label))),
      select('Công suất', watt, watts, (x) => { watt = x; }), select('Phanh', brake, brakes, (x) => { brake = x; }),
      only && h('button', { type: 'button', class: 'link', onclick: () => { only = null; draw(); } }, `Xem cả ${items.length} mã`)].filter(Boolean));
    box.replaceChildren(list.length ? h('table', {}, h('thead', {}, h('tr', {}, ['', '', 'Mã hàng', mode === 'set' ? 'Mua kèm' : 'Đi cùng', mode === 'set' ? 'Số bộ' : 'Số lượng'].map((x) => h('th', {}, x)))), h('tbody', {}, list.map(row)))
      : h('div', { class: 'empty' }, icon('search'), h('p', {}, 'Không có mã nào khớp')));
    drawFoot();
  }
  draw();
  const dlg = openDialog(device.name, 'wide', top, box);
  dlg.querySelector('.dlg-col').append(h('div', { class: 'dlg-foot g-add' }, count, clear, addBtn));
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input') && !e.isComposing) { e.preventDefault(); addBtn.click(); } });
  box.querySelector('input')?.focus();
}

/** Bảng chọn món đi cùng cho từng động cơ. leads: [{ d, v, mates: { vai: sid } }], pool: [{ d, v, role }]. Sửa thẳng vào mates. */
export const matesTable = (leads, pool, changed = () => {}) => h('div', { class: 'mates-table' }, leads.map((x) => h('fieldset', {}, h('legend', {}, h('b', {}, x.v.code || nameOf(x.d, x.v)), ` ${x.v.code ? nameOf(x.d, x.v) : ''}`),
  ROLES.map((role) => {
    // Món chưa đọc được là loại gì cũng chọn được, đứng sau.
    const list = [...pool.filter((y) => y.role === role), ...pool.filter((y) => !y.role)];
    return h('label', { class: 'field' }, h('span', {}, role), h('select', { class: 'in', 'aria-label': `${role} của ${x.v.code || nameOf(x.d, x.v)}`, onchange: (e) => { x.mates[role] = e.target.value; changed(); } },
      h('option', { value: '' }, 'Không có'), list.map((y) => h('option', { value: y.v.sid, selected: x.mates[role] === y.v.sid }, [y.v.code, nameOf(y.d, y.v)].filter(Boolean).join(' · ')))));
  }))));

/** Thẻ này có động cơ và có món để đi cùng, nên lập được bộ. */
export const canPair = (d) => d.variants.some((v) => roleOf(d, v) === LEAD) && d.variants.some((v) => ROLES.includes(roleOf(d, v)));

/** Sửa món đi cùng của các động cơ trong một thẻ. done: chạy sau khi lưu. */
export function matesDialog(device, done) {
  const pool = device.variants.map((v) => ({ d: device, v, role: roleOf(device, v) }));
  const leads = pool.filter((x) => x.role === LEAD).map((x) => ({ ...x, mates: { ...x.v.mates } }));
  const err = h('span', { class: 'err', role: 'alert' });
  const save = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    try {
      const now = new Map(leads.map((x) => [x.v.id, Object.fromEntries(Object.entries(x.mates).filter(([, sid]) => sid))]));
      await saveDevice(device.id, { ...device, variants: device.variants.map((v) => (now.has(v.id) ? { ...v, mates: now.get(v.id) } : v)) });
      dlg.close();
      toast('Đã lưu món đi cùng');
      done();
    } catch (e) { err.textContent = e.message; }
  } }, icon('check'), 'Lưu');
  const dlg = openDialog('Món đi cùng', 'mid', h('p', { class: 'muted' }, 'Khi mua cả bộ, app đưa các món này vào phiếu cùng động cơ. Phiếu đã lập không đổi.'), matesTable(leads, pool), h('div', { class: 'ask-foot sticky' }, err, save));
}
