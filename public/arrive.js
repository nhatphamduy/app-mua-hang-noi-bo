// Ghi hàng về cho nhiều món một lần, ngay ở đơn đặt hàng hoặc mục Cần mua, không phải mở từng phiếu.
import { h, icon, api, toast, thumb, today, openDialog, enterMovesDown } from './util.js';
import { fromOf } from './group-items.js';
import { unitOf } from './units.js';

/**
 * items: [{ requestId, uid, name, code, brand, image, unit, project, left, issued, arrivedOn, hint }]. left: số đang chờ về; issued: tổng đã về đang ghi trong phiếu.
 * Trả về true nếu đã ghi. changed: chạy lại sau khi ghi và sau khi hoàn tác.
 */
export function arriveDialog(title, items, changed) {
  return new Promise((resolve) => {
    let done = false;
    const err = h('span', { class: 'err', role: 'alert' });
    const day = h('input', { class: 'in', type: 'date', value: today(), required: true, 'aria-label': 'Ngày về' });
    const go = h('button', { class: 'btn primary' }, icon('check'), 'Ghi đã về');
    const rows = items.map((x) => ({ x, input: h('input', { class: 'in', type: 'number', min: 0, step: 'any', value: x.left, 'data-col': 'qty', 'aria-label': `Số về của ${x.name}, phiếu #${x.requestId}` }), more: h('small', { class: 'gap' }) }));
    const check = () => {
      for (const { x, input, more } of rows) more.textContent = Number(input.value) > x.left ? `Nhiều hơn số đang chờ (${x.left})` : '';
      go.disabled = !rows.some(({ input }) => Number(input.value) > 0);
    };
    const send = (lines) => api('POST', '/api/to-buy/arrive', { lines });
    const form = h('form', { class: 'arrive', oninput: check, onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      const lines = rows.filter(({ input }) => Number(input.value) > 0).map(({ x, input }) => ({ requestId: x.requestId, uid: x.uid, from: x.issued, add: Number(input.value), day: day.value }));
      try {
        await send(lines);
        done = true;
        dlg.close();
        toast(`Đã ghi hàng về ${lines.length} dòng`, { action: 'Hoàn tác', onAction: async () => {
          const back = lines.map((l) => ({ ...l, from: l.from + l.add, add: -l.add, day: items.find((x) => x.requestId === l.requestId && x.uid === l.uid).arrivedOn }));
          try { await send(back); toast('Đã bỏ phần vừa ghi'); } catch (x) { toast(x.message, { bad: true }); }
          await changed();
        } });
        await changed();
      } catch (x) { err.textContent = x.message; go.disabled = false; }
    } },
    h('label', { class: 'field' }, h('span', {}, 'Ngày về'), day),
    h('div', { class: 'order-items' }, rows.map(({ x, input, more }) => h('article', { class: 'order-item' }, thumb(x.image, '', x.name),
      h('div', { class: 'info' }, h('div', { class: 'nm' }, x.name), h('div', { class: 'ident' }, x.brand && h('b', {}, x.brand), x.code && h('span', { class: 'code' }, x.code)), x.hint && h('p', { class: 'gap' }, icon('alert'), x.hint)),
      h('div', { class: 'order-lines' }, h('div', {}, h('span', { class: 'grow' }, fromOf(x)), input, h('small', {}, `/ ${x.left} ${unitOf(x.unit)}`), more))))),
    h('p', { class: 'muted' }, 'Món về thiếu thì sửa số, món chưa về thì để 0. Phần còn thiếu vẫn nằm trong danh sách chờ.'),
    h('div', { class: 'ask-foot' }, err, go));
    enterMovesDown(form);
    const dlg = openDialog(title, 'wide', form);
    dlg.addEventListener('close', () => resolve(done));
    check();
    rows[0]?.input.focus();
    rows[0]?.input.select();
  });
}
