// Các dòng của phiếu xuất kho theo mẫu, dùng chung cho file Excel và bản in. Không đụng tới trang.

/** Mẫu của công ty có sẵn ngần này dòng. */
export const ISSUE_ROWS = 17;
/** Tiêu đề viết đúng như mẫu. "Người oder" là người yêu cầu xuất. width: độ rộng cột trong Excel, theo tỉ lệ của mẫu. */
export const ISSUE_COLUMNS = [
  { key: 'index', title: 'STT', width: 7 },
  { key: 'name', title: 'Tên vật tư', width: 52, align: 'left' },
  { key: 'day', title: 'Ngày về', width: 14, date: true },
  { key: 'lot', title: 'SLN', width: 9 },
  { key: 'outDay', title: 'Ngày xuất', width: 14, date: true },
  { key: 'qty', title: 'SLX', width: 9 },
  { key: 'by', title: 'Người oder', width: 20 },
  { key: 'note', title: 'Ghi chú', width: 40, align: 'left' },
];

/** Dòng ngày của phiếu. Chưa xuất thì để trống như mẫu, ghi tay được. */
export function issueDay({ state, doneDay }) {
  const [y, m, d] = state !== 'wait' && doneDay ? doneDay.split('-') : ['.......', '....', '....'];
  return `Ngày ${d} tháng ${m} năm ${y}`;
}

/**
 * Mỗi lô hàng một dòng, vì ngày về và số nhập là của từng lô: 5 cái lấy từ hai lần về thì là hai dòng.
 * Mẫu không có cột mã hàng nên mã viết sau tên. Ghi chú của yêu cầu nằm ở dòng đầu; món lấy của dự án khác thì ghi rõ ở dòng đó.
 */
export function issueRows(doc) {
  const first = [doc.taker && doc.taker !== doc.by && `Xuất cho ${doc.taker}`, doc.note].filter(Boolean).join('. ');
  return doc.lines.flatMap((l) => (l.picks.length ? l.picks : [{ day: '', lot: null, qty: l.qty }]).map((p) => ({ l, p }))).map(({ l, p }, i) => ({
    name: l.code && !l.name.includes(l.code) ? `${l.name} ${l.code}` : l.name, day: p.day, lot: p.lot, outDay: doc.state === 'wait' ? '' : doc.doneDay, qty: p.qty, by: doc.by,
    note: [i === 0 && first, l.cross && `Lấy của dự án ${l.project}`].filter(Boolean).join('. '),
  }));
}
