// Ô "ghi chú của người mua" ở từng món, dùng chung cho Cần mua và phiếu mở trong vai người mua.
import { h, icon } from './util.js';

/** label: chữ đứng trước ô khi một món có nhiều ô. oninput chạy khi gõ, onchange chạy khi rời ô. */
export const noteField = (name, value, oninput, { label = '', onchange } = {}) => h('label', { class: 'buy-note' }, icon('note'), label && h('span', {}, label),
  h('input', {
    class: 'in', value: value || '', maxlength: 2000, 'data-col': 'note', placeholder: 'Ghi chú của người mua', 'aria-label': `Ghi chú của người mua cho ${name}${label ? `, ${label}` : ''}`,
    title: 'Người đề nghị cũng đọc được, và có trong file Excel của phiếu',
    ...(oninput ? { oninput: (e) => oninput(e.target.value) } : {}), ...(onchange ? { onchange: (e) => onchange(e.target.value.trim()) } : {}),
  }));
