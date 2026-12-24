// "Phân bộ phận": bảng gợi ý bộ phận cho các thiết bị chưa phân, theo ô "Loại". App không tự ghi, người dùng xem rồi bấm nhận.
import { h, icon, api, toast, openDialog, thumb } from './util.js';
import { departments, suggestDepartment } from './departments.js';

export const unassigned = (devices) => devices.filter((d) => !d.departments.length);

/** Trả về true nếu có món vừa được phân. */
export function assignDialog(devices) {
  return new Promise((resolve) => {
    let done = false;
    const names = departments().filter((d) => !d.hidden).map((d) => d.name);
    // Mỗi loại một nhóm: loại nào app đoán được thì chọn sẵn bộ phận và tích sẵn, loại nào không thì để trống cho người dùng chọn.
    const groups = [...Map.groupBy(unassigned(devices), (d) => d.category)].map(([category, items]) => {
      const to = suggestDepartment(category);
      return { category, items, to, guessed: Boolean(to), picked: new Set(to ? items.map((d) => d.id) : []) };
    }).sort((a, b) => b.guessed - a.guessed || (a.category === '') - (b.category === '') || a.category.localeCompare(b.category, 'vi'));
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      go.disabled = true;
      err.textContent = '';
      try {
        const { count } = await api('PUT', '/api/devices/departments', { assign: groups.filter((g) => g.to && g.picked.size).map((g) => ({ department: g.to, ids: [...g.picked] })) });
        done = count > 0;
        dlg.close();
        toast(`Đã phân bộ phận cho ${count} thiết bị`);
      } catch (e) { err.textContent = e.message; drawTop(); }
    } });
    const drawTop = () => {
      const n = groups.reduce((sum, g) => sum + (g.to ? g.picked.size : 0), 0);
      go.disabled = !n;
      go.replaceChildren(icon('check'), n ? `Nhận ${n} thiết bị` : 'Chưa chọn thiết bị nào');
    };
    const row = (g) => {
      const label = g.category || 'Chưa phân loại';
      const all = h('input', { type: 'checkbox', 'aria-label': `Chọn cả loại ${label}`, onchange: () => { g.picked = new Set(all.checked ? g.items.map((d) => d.id) : []); draw(); } });
      const items = g.items.map((d) => {
        const box = h('input', { type: 'checkbox', checked: g.picked.has(d.id), 'aria-label': `Chọn ${d.name}`, onchange: () => { if (box.checked) g.picked.add(d.id); else g.picked.delete(d.id); draw(); } });
        return { box, id: d.id, node: h('label', { class: 'assign-item' }, box, thumb(d.variants.find((v) => v.image)?.image, '', d.name), h('span', { class: 'grow' }, d.name, h('small', {}, [...new Set(d.variants.flatMap((v) => [v.brand, v.code]))].filter(Boolean).slice(0, 4).join(' · ')))) };
      });
      const count = h('small');
      const select = h('select', { class: 'in', 'aria-label': `Bộ phận cho loại ${label}`, onchange: () => {
        // Chọn bộ phận cho một nhóm chưa tích món nào thì hiểu là cả nhóm.
        if (select.value && !g.picked.size) g.picked = new Set(g.items.map((d) => d.id));
        g.to = select.value;
        draw();
      } }, h('option', { value: '' }, 'Chọn bộ phận'), names.map((name) => h('option', { value: name, selected: name === g.to }, name)));
      const draw = () => {
        for (const x of items) x.box.checked = g.picked.has(x.id);
        all.checked = g.picked.size === g.items.length;
        all.indeterminate = g.picked.size > 0 && !all.checked;
        count.textContent = `${g.picked.size} / ${g.items.length} thiết bị${g.guessed ? ' · app gợi ý' : ''}`;
        drawTop();
      };
      draw();
      return h('div', { class: 'assign-group' }, h('div', { class: 'assign-head' }, all, h('span', { class: 'grow' }, h('b', {}, label), count), select),
        h('details', {}, h('summary', {}, 'Xem từng món'), h('div', { class: 'assign-list' }, items.map((x) => x.node))));
    };
    const dlg = openDialog('Phân bộ phận cho thiết bị', 'mid',
      h('p', { class: 'muted' }, 'App gợi ý theo ô Loại, bấm nhận mới ghi. Món thuộc nhiều bộ phận thì sửa riêng ở nút Sửa trên thẻ.'),
      h('div', { class: 'assign' }, groups.map(row)), h('div', { class: 'ask-foot sticky' }, err, go));
    dlg.addEventListener('close', () => resolve(done));
    drawTop();
  });
}
