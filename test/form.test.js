// Form "Phiếu đề nghị mua hàng" theo mẫu của công ty: xuất ra rồi đọc lại không mất gì, kể cả khi người nhận đã sửa trong Excel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildWorkbook, contractCell, fileName } from '../lib/excel.js';
import { readTable } from '../lib/import.js';
import { toLines } from '../public/match.js';
import { mergeFile } from '../public/merge-file.js';

const root = new URL('..', import.meta.url).pathname;
const paths = { imageDir: `${root}seed/images`, logoPath: `${root}public/assets/logo.png` };
const UID = '11111111-2222-3333-4444-555555555555';
const header = { title: 'Đợt 1', project: 'Dự án: mẫu', date: '2026-12-25', number: 'S-7', requester: 'Người A', position: 'Kỹ sư', department: 'Điện', checker: 'Người B', approver: 'Người C', note: 'Giao kho 1\nGọi trước khi tới' };
const link = 'https://www.example.com/a?x=1&b=2';
const LINES = [
  { name: 'Aptomat', brand: 'Schneider', code: 'A9F74210', emcCode: 'E1', spec: '2P\n10A', unit: 'Cái', qty: 3, sets: 2, issued: 4, actualDate: '2026-12-30', deliveryDate: '2026-12-31', type: 'Phát sinh', reason: 'Thay', note: 'Gấp. Đã đặt', buyNote: 'Chờ báo giá\nhẹn 30/12', contract: 'HD-1', marked: true, link, image: 'seed-usb-typec_593x323.png' },
  { name: 'Dây', brand: '', code: '', spec: 'đỏ, 1.5 mm²', unit: 'm', qty: 10, sets: 1, note: 'Người A cần sớm', buyNote: '', contract: 'PO: 9', link },
  { name: 'Ốc', brand: 'H', code: 'M4', spec: '', unit: 'Cái', qty: 0.5, sets: 3, note: '', buyNote: 'mua chợ', contract: '' },
];
const file = async (lines = LINES, edit, options = {}, head = header) => {
  const wb = await buildWorkbook({ uid: UID, header: head, lines }, { ...paths, ...options });
  if (edit) {
    // Lưu rồi mở lại trước khi sửa, như người dùng làm trong Excel.
    const again = new ExcelJS.Workbook();
    await again.xlsx.load(Buffer.from(await wb.xlsx.writeBuffer()));
    edit(again.getWorksheet('Đề nghị mua hàng'));
    return Buffer.from(await again.xlsx.writeBuffer());
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const read = async (buffer) => {
  const data = await readTable(buffer);
  return { data, lines: toLines(data.rows, data.map, data.extras).map((x) => ({ ...x.line, ...data.extras?.[x.row], line: undefined })) };
};
const KEYS = ['name', 'brand', 'code', 'emcCode', 'spec', 'unit', 'qty', 'sets', 'issued', 'actualDate', 'deliveryDate', 'type', 'reason', 'note', 'buyNote', 'contract', 'marked', 'link'];
const picked = (l) => Object.fromEntries(KEYS.map((k) => [k, l[k] || (k === 'marked' ? false : ['qty', 'sets', 'issued'].includes(k) ? 0 : '')]));

test('form mẫu: xuất rồi đọc lại đủ mọi ô, kể cả những gì form không hiện', async () => {
  const { data, lines } = await read(await file());
  assert.deepEqual([data.own, data.uid, data.title], [true, UID, 'Đợt 1']);
  const { title, ...rest } = header;
  assert.deepEqual(data.header, rest);
  assert.deepEqual(lines.map(picked), LINES.map(picked));
  assert.deepEqual(lines.map((l) => l.image.slice(0, 22)), ['data:image/png;base64,', '', '']);
});

test('form mẫu: file gửi đi không có giá và nhà cung cấp, kể cả ở cột ẩn', async () => {
  const priced = LINES.map((l) => ({ ...l, price: 7654321, supplier: 'NCC kín' }));
  const all = async (options) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file(priced, null, options)); return JSON.stringify(wb.worksheets.map((ws) => ws.getSheetValues())); };
  assert.doesNotMatch(await all({}), /7654321|NCC kín/);
  assert.match(await all({ withPrice: true }), /7654321.*NCC kín/s);
});

test('form mẫu: sửa trong Excel thì theo Excel, không kéo quy cách và ảnh cũ sang món khác', async () => {
  const { lines } = await read(await file(LINES, (ws) => {
    ws.getCell('F16').value = 8; // số lượng
    ws.getCell('M16').value = 'Không gấp nữa\nNgười mua: có hàng sẵn'; // ghi chú
    ws.getCell('B17').value = 'Dây khác\nxanh'; // món không có mã, đổi tên
    ws.getCell('C18').value = 'M5'; // đổi mã
    ws.getCell('B19').value = 'Tự thêm\nkèm quy cách'; ws.getCell('F19').value = 2; ws.getCell('M19').value = 'thêm tay';
  }));
  assert.deepEqual([lines[0].spec, lines[0].qty, lines[0].sets, lines[0].note, lines[0].buyNote], ['2P\n10A', 8, 1, 'Không gấp nữa', 'có hàng sẵn']);
  assert.deepEqual([lines[1].name, lines[1].spec], ['Dây khác', 'xanh']);
  assert.deepEqual([lines[2].name, lines[2].code, lines[2].buyNote], ['Ốc', 'M5', 'mua chợ']);
  assert.deepEqual([lines[3].name, lines[3].spec, lines[3].qty, lines[3].note, lines[3].image], ['Tự thêm', 'kèm quy cách', 2, 'thêm tay', '']);
});

test('form mẫu: chèn, xóa, đổi chỗ dòng trong Excel thì dữ liệu ẩn vẫn đi theo món', async () => {
  const plain = LINES.map((l) => ({ ...l, contract: '' }));
  const { lines } = await read(await file(plain, (ws) => {
    const values = (r) => Array.from({ length: 20 }, (_, i) => ws.getCell(r, i + 1).value);
    const [a, , c] = [16, 17, 18].map(values);
    // Xóa món 2, đảo món 3 lên đầu, chừa một hàng trống ở giữa.
    [[16, c], [17, []], [18, a]].forEach(([r, v]) => Array.from({ length: 20 }, (_, i) => i).filter((i) => ![13, 14].includes(i)).forEach((i) => { ws.getCell(r, i + 1).value = v[i] ?? null; }));
  }));
  assert.deepEqual(lines.map((l) => [l.name, l.spec, l.sets, l.buyNote, Boolean(l.image)]), [['Ốc', '', 3, 'mua chợ', false], ['Aptomat', '2P\n10A', 2, 'Chờ báo giá\nhẹn 30/12', true]]);
});

test('mẫu tự điền tay: Note gộp là ghi chú chung, chữ ở Quản lý xác nhận là ghi chú của món', async () => {
  const buffer = await file([{ name: 'Vòng bi', code: 'VB1', brand: 'H', unit: 'pcs', qty: 4, sets: 1, note: 'cho máy 2' }, { name: 'Bạc', code: 'B1', unit: 'pcs', qty: 2, sets: 1 }], (ws) => {
    ws.getColumn(20).values = [];
    ws.workbook.getWorksheet('Sheet1').getCell('D3').value = null;
    ws.getCell('E7').value = 'Ngày  .04 Tháng…12  Năm …2026..';
  });
  const { data, lines } = await read(buffer);
  assert.equal(data.own, undefined);
  assert.deepEqual([data.header.date, data.header.note], ['2026-12-04', header.note]);
  assert.deepEqual(lines.map((l) => [l.name, l.code, l.qty, l.note, l.contract]), [['Vòng bi', 'VB1', 4, 'cho máy 2', ''], ['Bạc', 'B1', 2, '', '']]);
});

test('file có hình vẽ ghi kiểu lạ (đã qua phần mềm khác) vẫn đọc được bảng', async () => {
  const zip = await JSZip.loadAsync(await file());
  const at = 'xl/drawings/drawing1.xml';
  zip.file(at, (await zip.file(at).async('string')).replaceAll('xdr:', '').replace('xmlns:xdr', 'xmlns'));
  const { lines } = await read(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.deepEqual(lines.map((l) => l.name), ['Aptomat', 'Dây', 'Ốc']);
});

test('file app xuất theo form cũ vẫn mở được đủ, và không xóa ghi chú mới có trong app', async () => {
  const { data, lines: [a, b] } = await read(readFileSync(new URL('./fixtures/phieu-form-cu.xlsx', import.meta.url)));
  assert.deepEqual([data.own, data.uid, data.title, data.header.approver, 'note' in data.header], [true, UID, 'Tủ điện', 'Người C', false]);
  assert.deepEqual([a.name, a.brand, a.code, a.emcCode, a.spec, a.qty, a.sets, a.issued, a.actualDate, a.reason, a.marked, a.link], ['Aptomat', 'Schneider', 'A9F74210', 'E1', '2P\n10A', 3, 2, 4, '2026-12-30', 'Thay', true, 'https://www.example.com/a?x=1']);
  assert.deepEqual([b.name, b.spec, b.qty, b.unit, b.image.slice(0, 22)], ['Dây', 'đỏ', 10, 'm', 'data:image/png;base64,']);
  assert.match(a.note, /^Gấp\. Đã đặt/);
  assert.equal(a.buyNote, undefined);
});

test('mở lại file: ghi chú của người mua là của người mua, không ai đè mất', () => {
  const line = (o) => ({ name: 'Van', code: 'V1', brand: '', spec: '', unit: 'Cái', qty: 2, sets: 1, issued: 0, note: '', ...o });
  const old = { header: {}, lines: [line({ uid: 'a', buyNote: 'giữ' })] };
  const open = (o, buying) => { const f = { header: {}, lines: [line(o)] }; const changes = mergeFile(old, f, { buying }); return [f.lines[0].buyNote, changes.map((c) => c.text)]; };
  assert.deepEqual(open({ buyNote: '' }, true), ['giữ', []], 'người mua mở file người đề nghị gửi lại');
  assert.deepEqual(open({ buyNote: 'mới' }, false), ['mới', ['Van V1: người mua ghi "mới"']], 'người đề nghị mở file người mua gửi về');
  assert.deepEqual(open({}, false), ['giữ', []], 'file form cũ không có ghi chú này');
});

test('mã hợp đồng: ghi "PO : " như mẫu, không lặp chữ PO', () => {
  assert.deepEqual(['', '123', 'PO-9', 'PO1', 'PO: 9', 'Polymer'].map(contractCell), ['PO : ', 'PO : 123', 'PO-9', 'PO1', 'PO: 9', 'PO : Polymer']);
});

test('tên file: DNMH, ngày viết liền, tên dự án, mã PO', () => {
  const name = (h, contracts = ['']) => fileName({ header: { project: 'DỰ ÁN MẪU', date: '2026-12-25', ...h }, lines: contracts.map((contract, i) => ({ name: `Món ${i}`, qty: 1, contract })) });
  assert.equal(name({ contract: 'PO12345' }), 'DNMH 251226 DỰ ÁN MẪU PO12345.xlsx');
  assert.equal(name({}), 'DNMH 251226 DỰ ÁN MẪU.xlsx');
  assert.equal(name({ date: '2027-01-05', contract: '12345' }), 'DNMH 050127 DỰ ÁN MẪU PO12345.xlsx');
  assert.deepEqual(['PO : 77', 'po 77', 'PO-77', 'HD-9'].map((contract) => name({ contract })), ['PO77', 'PO77', 'PO-77', 'HD-9'].map((x) => `DNMH 251226 DỰ ÁN MẪU ${x}.xlsx`));
  assert.equal(name({ contract: 'PO1' }, ['', 'PO2', 'PO2']), 'DNMH 251226 DỰ ÁN MẪU PO1 PO2.xlsx');
  assert.equal(name({ contract: 'PO1' }, ['', 'PO2', 'PO3', 'PO4']), 'DNMH 251226 DỰ ÁN MẪU PO1 và 3 mã khác.xlsx');
  assert.equal(name({ project: 'Máy A/B: "thử"\n?', contract: 'PO 1/2' }), 'DNMH 251226 Máy A-B- -thử- - PO1-2.xlsx');
  assert.equal(name({ project: '', date: '' }), 'DNMH Chưa đặt tên.xlsx');
});
