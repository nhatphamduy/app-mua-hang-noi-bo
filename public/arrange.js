// "Sắp xếp danh mục": bảng xem trước các thẻ nên gộp (cùng loại, cùng hãng) và các món nên ghi loại. App chỉ ghi khi người dùng bấm, và hoàn tác được.
import { h, icon, api, toast, openDialog, thumb, confirmBox } from './util.js';
import { arrangePlan, kindOfCard } from './kinds.js';
import { suggestGroups, labelsFor, cardLine } from './group.js';
import { brandName } from './brands.js';
import { catalog, loadCatalog } from './catalog.js';
import { ROLES, setPlan } from './sets.js';
import { matesTable } from './set-dialog.js';

const cache = new WeakMap();
/** Kế hoạch cho danh mục đang nạp. maybe: mã gần giống nhau nhưng tên chưa nói rõ kiểu, chỉ gợi ý chứ không tích sẵn. */
export function planOf(devices) {
  if (!cache.has(devices)) {
    // Động cơ, driver, cáp của một hãng lập thành thẻ mua theo bộ, không gộp riêng từng loại nữa.
    const sets = setPlan(devices, brandName);
    const paired = new Set(sets.flatMap((g) => g.devices));
    const plan = arrangePlan(devices.filter((d) => !paired.has(d)), brandName);
    const used = new Set([...paired, ...plan.groups.flatMap((g) => g.devices)]);
    // Hai kiểu đã biết là khác nhau thì mã có gần giống cũng không gợi ý.
    const maybe = suggestGroups(devices.filter((d) => !used.has(d))).filter((g) => new Set(g.devices.map((d) => kindOfCard(d).kind).filter(Boolean)).size < 2).map((g) => ({ ...g, brand: brandName(g.devices[0].variants[0].brand) }));
    cache.set(devices, { ...plan, sets, maybe, count: sets.length + plan.groups.length + plan.moves.length });
  }
  return cache.get(devices);
}

async function undo() {
  await api('POST', '/api/devices/arrange/undo', {});
  await loadCatalog();
  toast('Đã trả các thẻ về như trước');
}

/** changed: vẽ lại trang khi danh mục đổi. */
export async function arrangeDialog(changed) {
  const { moves, groups, sets, maybe, noBrand } = planOf(catalog.devices);
  const { last } = await api('GET', '/api/devices/arrange');
  const keep = h('input', { type: 'checkbox', checked: true });
  const err = h('span', { class: 'err', role: 'alert' });

  /** Một khối có ô tích chung và từng món bên trong. */
  const block = (items, on, label, head, title) => {
    const picked = new Set(on ? items.map((d) => d.id) : []);
    const all = h('input', { type: 'checkbox', 'aria-label': label, onchange: () => { picked.clear(); if (all.checked) for (const d of items) picked.add(d.id); draw(); } });
    const boxes = items.map((d) => {
      const box = h('input', { type: 'checkbox', 'aria-label': `Chọn ${d.name}`, onchange: () => { if (box.checked) picked.add(d.id); else picked.delete(d.id); draw(); } });
      return { d, box, node: h('label', { class: 'assign-item' }, box, thumb(d.variants.find((v) => v.image)?.image, '', d.name), h('span', { class: 'grow' }, d.name, h('small', {}, [cardLine(d), d.purpose].filter(Boolean).join(' · ')))) };
    });
    const count = h('small');
    const draw = () => {
      for (const x of boxes) x.box.checked = picked.has(x.d.id);
      all.checked = picked.size === items.length;
      all.indeterminate = picked.size > 0 && !all.checked;
      count.textContent = title(picked.size);
      drawFoot();
    };
    return { picked, draw, node: h('div', { class: 'assign-group' }, h('div', { class: 'assign-head' }, all, h('span', { class: 'grow' }, head, count)), h('details', {}, h('summary', {}, 'Xem từng món'), h('div', { class: 'assign-list' }, boxes.map((x) => x.node)))) };
  };
  const mergeBlock = (on) => (g) => {
    const name = h('input', { class: 'in arr-name', value: g.name, 'aria-label': `Tên chung của nhóm ${g.name}` });
    return { ...g, input: name, ...block(g.devices, on, `Gộp nhóm ${g.name} ${g.brand}`, name, (n) => `${g.brand} · ${n === g.devices.length ? n : `${n} / ${g.devices.length}`} thẻ thành một`) };
  };
  const merges = [...groups.map(mergeBlock(true)), ...maybe.map(mergeBlock(false))];
  /** Một hãng thành một thẻ mua theo bộ. Món đi cùng app đọc từ mã, tên nên cho xem và đổi từng món trước khi ghi. */
  const setBlocks = sets.map((g) => {
    const name = h('input', { class: 'in arr-name', value: g.name, 'aria-label': `Tên thẻ bộ của ${g.brand}` });
    const leads = g.leads.map((x) => ({ ...x, mates: { ...x.mates } }));
    const on = h('input', { type: 'checkbox', checked: true, 'aria-label': `Lập thẻ mua theo bộ ${g.brand}`, onchange: () => drawFoot() });
    const lack = leads.filter((x) => ROLES.some((r) => !x.mates[r])).length;
    return { ...g, input: name, leads, on, draw: () => drawFoot(), node: h('div', { class: 'assign-group' },
      h('div', { class: 'assign-head' }, on, h('span', { class: 'grow' }, name, h('small', {}, `${g.brand} · ${g.devices.length > 1 ? `${g.devices.length} thẻ thành một, ` : ''}${leads.length} động cơ, ${g.pool.length - leads.length} món đi cùng`))),
      h('details', { open: true }, h('summary', {}, lack ? `Xem món đi cùng (${lack} động cơ app chưa chắc)` : 'Xem món đi cùng'), matesTable(leads, g.pool))) };
  });
  const kinds = [...Map.groupBy(moves, (m) => m.to)].sort((a, b) => a[0].localeCompare(b[0], 'vi'))
    .map(([to, list]) => ({ to, ...block(list.map((m) => m.device), true, `Ghi loại ${to}`, h('b', {}, to), (n) => `${n} / ${list.length} món`) }));

  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    go.disabled = true;
    err.textContent = '';
    try {
      const chosen = merges.filter((g) => g.picked.size > 1).map((g) => {
        const list = g.devices.filter((d) => g.picked.has(d.id));
        const name = g.input.value.trim();
        if (!name) throw new Error('Có nhóm chưa có tên chung.');
        return { ids: list.map((d) => d.id), name, labels: labelsFor(list, name, keep.checked) };
      });
      for (const g of setBlocks.filter((x) => x.on.checked)) {
        const name = g.input.value.trim();
        if (!name) throw new Error('Thẻ mua theo bộ chưa có tên.');
        const idOf = new Map(g.pool.map((x) => [x.v.sid, x.v.id]));
        chosen.push({ ids: g.devices.map((d) => d.id), name, labels: labelsFor(g.devices, name, true), mates: Object.fromEntries(g.leads.map((x) => [x.v.id, Object.fromEntries(ROLES.map((r) => [r, idOf.get(x.mates[r]) || '']))])) });
      }
      await api('POST', '/api/devices/arrange', { groups: chosen, moves: kinds.flatMap((k) => [...k.picked].map((id) => ({ id, category: k.to }))) });
      await loadCatalog();
      dlg.close();
      changed();
      toast('Đã sắp xếp danh mục', { action: 'Hoàn tác', onAction: async () => { try { await undo(); changed(); } catch (e) { toast(e.message, { bad: true }); } } });
    } catch (e) { err.textContent = e.message; drawFoot(); }
  } });
  function drawFoot() {
    const a = merges.filter((g) => g.picked.size > 1).length;
    const b = kinds.reduce((n, k) => n + k.picked.size, 0);
    const c = setBlocks.filter((x) => x.on.checked).length;
    go.disabled = !(a + b + c);
    go.replaceChildren(icon('check'), [c && `lập ${c} thẻ bộ`, a && `gộp ${a} nhóm`, b && `ghi loại ${b} món`].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase()) || 'Chưa chọn gì');
  }
  const back = last && h('button', { type: 'button', class: 'btn', title: `Trả các thẻ về như trước lần sắp xếp ${new Date(last.at).toLocaleString('vi-VN')}`, onclick: async () => {
    if (!await confirmBox('Hoàn tác lần sắp xếp gần nhất?', `Lần đó gộp ${last.groups} nhóm và ghi loại ${last.moves} món. Phiếu và tồn kho không đổi.`, 'Hoàn tác', { danger: false })) return;
    try { await undo(); dlg.close(); changed(); } catch (e) { err.textContent = e.message; }
  } }, icon('back'), 'Hoàn tác lần trước');

  const section = (title, note, list) => list.length > 0 && h('section', {}, h('h3', {}, title), note && h('p', { class: 'muted' }, note), h('div', { class: 'assign' }, list.map((x) => x.node)));
  const sure = merges.slice(0, groups.length);
  const nothing = !merges.length && !kinds.length && !setBlocks.length;
  const dlg = openDialog('Sắp xếp danh mục', 'mid arr',
    nothing ? h('div', { class: 'empty' }, icon('check'), h('p', {}, 'Danh mục đã gọn, không còn gì để gộp hay xếp loại'))
      : h('p', { class: 'muted' }, 'Bỏ tích chỗ nào chưa đúng. Bấm nút ở dưới mới ghi, và hoàn tác được.'),
    section('Mua theo bộ', 'Khi lập phiếu chọn được cả bộ hoặc mua lẻ từng món. Mã hàng giữ nguyên, phiếu đã lập không đổi.', setBlocks),
    section('Cùng loại, cùng hãng', '', sure),
    section('Mã gần giống nhau', 'App chưa chắc cùng loại nên không tích sẵn.', merges.slice(groups.length)),
    section('Ghi ô Loại', '', kinds),
    noBrand.length > 0 && h('details', { class: 'arr-none' }, h('summary', {}, `${noBrand.reduce((n, x) => n + x.devices.length, 0)} món chưa gộp được vì chưa ghi hãng`),
      noBrand.map((x) => h('p', {}, h('b', {}, `${x.kind}: `), x.devices.map((d) => [d.name, d.variants.map((v) => v.code).filter(Boolean).join(', ')].filter(Boolean).join(' ')).join('; ')))),
    h('div', { class: 'ask-foot sticky' }, merges.length > 0 && h('label', { class: 'check', title: 'Tên cũ hiện cạnh mã và được ghi vào phiếu' }, keep, 'Giữ tên cũ của từng mã'), err, back, !nothing && go));
  for (const x of [...setBlocks, ...merges, ...kinds]) x.draw();
}
