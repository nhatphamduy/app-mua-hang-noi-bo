import { h, icon, thumb, openDialog } from './util.js';
import { decode } from './decode.js';

/** Popup của một món: ảnh lớn và ý nghĩa từng đoạn trong mã hàng, theo tài liệu của hãng. */
export function productDialog({ name, brand, code, spec, image, link }) {
  const found = decode(code, brand);
  let n = 0;
  const parts = found?.parts.map((p) => ({ ...p, tone: p.sep ? '' : `t${n++ % 6}` })) || [];
  const web = (url, label, ic) => h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon(ic), label);
  openDialog(name || 'Chưa có tên', 'mid product-dlg',
    h('div', { class: 'pd-top' }, thumb(image, 'big', name),
      h('div', {}, brand && h('b', {}, brand), spec && h('p', { class: 'sub' }, spec), /^https?:\/\//.test(link || '') && web(link, 'Trang mua hàng', 'open'))),
    code && h('p', { class: 'pd-code' }, found ? parts.map((p) => h('span', { class: p.sep ? 'sep' : p.tone }, p.text)) : code),
    found && h('dl', { class: 'pd-parts' }, parts.filter((p) => !p.sep).map((p) => h('div', {},
      h('dt', { class: p.tone }, p.text), h('dd', { class: p.mean ? '' : 'muted' }, p.mean || 'Tài liệu không ghi')))),
    found && h('div', { class: 'pd-src' }, web(found.source, `Tài liệu ${found.maker}`, 'open'), found.note && h('small', {}, found.note)),
    !found && h('p', { class: 'pd-none' }, code ? 'Chưa có tài liệu giải thích mã này.' : 'Món này chưa có mã hàng.'));
}

/** Bấm vào vùng thông tin thì mở popup; nút, ô chọn, link bên trong vẫn chạy như cũ, và vẫn bôi đen chép chữ được. */
export const opensProduct = (item) => (e) => {
  if (e.target.closest('button, a, select, input, label') || String(getSelection())) return;
  productDialog(item());
};
