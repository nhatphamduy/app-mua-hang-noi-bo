// Bản in phiếu xuất kho, vẽ đúng mẫu của công ty rồi mở hộp in của trình duyệt.
import { h, dmy } from './util.js';
import { ISSUE_COLUMNS, ISSUE_ROWS, issueDay, issueRows } from './issue-rows.js';

/** Trang giấy của một phiếu. doc: phiếu xuất máy chủ trả về. */
export function issueSheet(doc) {
  const rows = issueRows(doc);
  const all = ISSUE_COLUMNS.reduce((n, c) => n + c.width, 0);
  return h('div', { class: 'issue-sheet' }, h('h1', {}, 'PHIẾU XUẤT KHO'), h('p', { class: 'day' }, issueDay(doc)), h('p', {}, `Dự Án: ${doc.project || '........................................................................................'}`),
    h('table', {}, h('colgroup', {}, ISSUE_COLUMNS.map((c) => h('col', { style: `width:${(c.width / all) * 100}%` }))), h('thead', {}, h('tr', {}, ISSUE_COLUMNS.map((c) => h('th', {}, c.title)))),
      h('tbody', {}, Array.from({ length: Math.max(ISSUE_ROWS, rows.length) }, (_, i) => h('tr', {}, ISSUE_COLUMNS.map(({ key, date, align }) => { const v = key === 'index' ? i + 1 : rows[i]?.[key]; return h('td', { class: align || '' }, (date ? dmy(v) : v) ?? ''); }))))));
}
export function printIssue(doc) {
  document.querySelector('.print-root')?.remove();
  const box = h('div', { class: 'print-root' }, issueSheet(doc));
  document.body.append(box);
  addEventListener('afterprint', () => box.remove(), { once: true });
  print();
}
