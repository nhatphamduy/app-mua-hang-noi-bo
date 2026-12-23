import { h, icon, iconBtn, api, toast, openDialog } from './util.js';
import { matchLine, nameOf } from './match.js';
import { catalog } from './catalog.js';
import { reviewList } from './import.js';

const KEY_PAGE = 'https://aistudio.google.com/apikey';

/** Nhờ AI lên danh sách. Người dùng luôn xem lại trước khi thêm. onDone({ rows }) */
export async function aiDialog(onDone) {
  const { ready } = await api('GET', '/api/ai');
  const body = h('div', { class: 'ai' });
  const dlg = openDialog('AI lên danh sách', '', body);
  let asked = '';

  function keyForm() {
    const input = h('input', { class: 'in', type: 'password', autocomplete: 'off', placeholder: 'Dán khóa vào đây', 'aria-label': 'Khóa Gemini' });
    body.replaceChildren(h('form', { class: 'ai-key', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('PUT', '/api/ai', { key: input.value }); askForm(); } catch (x) { toast(x.message, { bad: true }); }
    } },
    h('ol', {}, h('li', {}, h('a', { class: 'btn', href: KEY_PAGE, target: '_blank', rel: 'noopener noreferrer' }, icon('key'), 'Lấy khóa miễn phí')), h('li', {}, input), h('li', {}, h('button', { class: 'btn primary' }, icon('check'), 'Lưu'))),
    warning()));
  }
  const warning = () => h('p', { class: 'warn-text' }, icon('alert'), 'Gói miễn phí: Google có thể đọc và dùng nội dung bạn gửi. Đừng ghi tên khách hàng, dự án hay thông tin mật. App gửi kèm tên, hãng, mã, quy cách trong danh mục.');

  function askForm() {
    const input = h('textarea', { class: 'in', rows: 6, placeholder: 'Ví dụ: tủ điện 1 PLC, 2 trục servo 750W, 8 cảm biến, nguồn 24V', 'aria-label': 'Bạn cần gì?' });
    input.value = asked;
    const go = h('button', { class: 'btn primary big' }, icon('spark'), 'Lên danh sách');
    body.replaceChildren(h('form', { onsubmit: async (e) => {
      e.preventDefault();
      asked = input.value;
      go.disabled = true;
      go.lastChild.textContent = 'Đang nghĩ…';
      try { show(await api('POST', '/api/ai/list', { text: asked })); } catch (x) {
        toast(x.message, { bad: true });
        go.disabled = false;
        go.lastChild.textContent = 'Lên danh sách';
      }
    } }, input, warning(), h('div', { class: 'ai-foot' }, iconBtn('key', 'Đổi khóa AI', keyForm), go)));
    input.focus();
  }

  function show({ items, ask }) {
    const rows = items.map((x) => {
      const device = catalog.devices.find((d) => d.variants.some((v) => v.id === x.variantId));
      const v = device?.variants.find((y) => y.id === x.variantId);
      const line = { name: device ? nameOf(device, v) : x.name, brand: v ? v.brand : x.brand, code: v ? v.code : x.code, spec: v ? v.spec : x.spec, unit: device?.unit || x.unit, qty: x.qty, sets: 1 };
      if (v) return { line, why: x.why, state: 'ok', label: 'AI chọn', options: [], pick: { d: device, v } };
      const m = matchLine(line, catalog.devices);
      // Kể cả khi trùng mã, món AI tự viết ra vẫn để người dùng xác nhận.
      return { line, why: x.why, state: m.options.length ? 'ask' : 'new', options: m.options, pick: m.options.length ? undefined : null };
    });
    const top = h('div', { class: 'ai-ask' }, h('button', { type: 'button', class: 'btn', onclick: askForm }, icon('pen'), 'Sửa mô tả'), ask.length > 0 && h('ul', {}, ask.map((q) => h('li', {}, q))));
    reviewList(dlg, body, top, (chosen) => onDone({ rows: chosen })).set(rows, 'AI không tìm được món nào');
  }
  if (ready) askForm(); else keyForm();
}
