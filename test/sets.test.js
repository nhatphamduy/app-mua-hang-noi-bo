// Mua theo bộ: thẻ bộ servo, bộ trong phiếu, giá cả bộ, đơn, hàng về thiếu, Excel, báo cáo, danh sách chung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { openStore } from '../lib/db.js';
import { buildOrder, buildWorkbook } from '../lib/excel.js';
import { readTable } from '../lib/import.js';
import { buildProject, readProject } from '../lib/project-file.js';
import { buildReport } from '../lib/report.js';
import { LEAD, bySid, fullSets, isSetCard, matesOf, membersOf, roleOf, setBundled, setKey, setPlan, tidySets } from '../public/sets.js';
import { matchLine, toLines } from '../public/match.js';
import { mergeFile } from '../public/merge-file.js';
import { projectItems } from '../public/group-items.js';
import { factsOf } from '../public/follow.js';
import { costOf, requestStatus } from '../public/status.js';

const seedDir = path.resolve('seed');
const logoPath = path.resolve('public/assets/logo.png');
const tmp = () => mkdtempSync(path.join(tmpdir(), 'bo-'));
const open = (dataDir = tmp()) => openStore({ dataDir, seedDir });
const M4 = 'ELM0H-0400FA60F'; const M4B = 'ELM0H-0400FA60E'; const M7B = 'ELM0H-0750FA80E';
const find = (s, code) => { for (const d of s.catalog()) for (const v of d.variants) if (v.code === code) return { d, v }; return null; };
const lineOf = (s, code, more = {}) => { const { d, v } = find(s, code); return { ...factsOf(d, v), sid: v.sid, variantId: v.id, deviceId: d.id, qty: 1, sets: 1, ...more }; };
/** Một bộ đủ món như màn chọn mã thêm vào phiếu. */
const kit = (s, code, qty, id, more = {}) => { const { v } = find(s, code); return [lineOf(s, code, { qty, set: id, lead: true, ...more }), ...matesOf(v, bySid(s.catalog())).map((x) => lineOf(s, x.v.code, { qty, set: id, bundled: more.bundled }))]; };
const header = { project: 'Dự án thử', requester: 'An', date: '2026-12-25', deliveryDate: '2027-01-10' };
const make = (s, lines, more = {}) => { const r = s.createRequest({ header: { ...header, ...more }, lines }); return s.sendRequest(r.id, { on: true, version: r.version }); };
const codes = (list) => list.map((l) => l.code);
const load = async (wb) => { const x = new ExcelJS.Workbook(); await x.xlsx.load(await wb.xlsx.writeBuffer()); return x; };

test('máy mới: động cơ, driver, cáp servo nằm chung một thẻ, mỗi động cơ biết món đi cùng, không thêm mã nào', () => {
  const s = open();
  const cards = s.catalog();
  assert.equal(cards.reduce((n, d) => n + d.variants.length, 0), 54);
  const [card, ...more] = cards.filter(isSetCard);
  assert.equal(more.length, 0); assert.equal(card.variants.length, 9); assert.equal(card.name, 'Bộ servo');
  const index = bySid(cards);
  const of = (code) => matesOf(find(s, code).v, index).map((x) => x.v.code);
  assert.deepEqual(of(M4), ['L5N-400', 'CABLE-BMH5M0-114-TS', 'CABLE-RZH5M0-114-TS']);
  assert.deepEqual(of(M7B), ['L5N-750', 'CABLE-BMH5M0-114-TS', 'CABLE-RZSH5M0-114-TS'], 'động cơ có phanh thì cáp nguồn loại có phanh');
  // Món đi cùng không lẫn vào thông số của mã, và còn nguyên khi sửa thẻ từ nơi không biết tới nó.
  assert.deepEqual(find(s, M4).v.attrs, {});
  const { mates, ...plain } = find(s, M4).v;
  s.saveDevice(card.id, { ...card, variants: card.variants.map((v) => (v.code === M4 ? plain : v)) });
  assert.equal(of(M4).length, 3);
  assert.equal(setPlan(s.catalog()).length, 0, 'đã lập rồi thì không đề nghị nữa');
  s.close();
});

test('máy đang dùng: chỉ đề nghị, bấm mới ghi, hoàn tác về như cũ; không chắc thì để trống', () => {
  const s = open();
  const one = (name, code, brand = 'Hãng Q', spec = '') => s.saveDevice(null, { name, unit: 'Cái', variants: [{ brand, code, spec }] });
  one('Động cơ servo 1,5kW', 'QM-15'); one('Driver servo 1500W', 'QD-15'); one('Driver servo 200W', 'QD-02'); one('Động cơ servo 200W có phanh', 'QM-02B'); one('Cáp encoder servo', 'QE-1');
  const [g, ...rest] = setPlan(s.catalog());
  assert.equal(rest.length, 0); assert.equal(g.brand, 'Hãng Q'); assert.equal(g.devices.length, 5);
  const sid = (code) => find(s, code).v.sid;
  assert.deepEqual(g.leads.map((x) => [x.v.code, x.mates]), [['QM-15', { Driver: sid('QD-15'), 'Cáp encoder': sid('QE-1'), 'Cáp nguồn': '' }], ['QM-02B', { Driver: sid('QD-02'), 'Cáp encoder': sid('QE-1'), 'Cáp nguồn': '' }]]);
  assert.ok(!isSetCard(find(s, 'QM-15').d), 'tính kế hoạch thì chưa ghi gì');
  const before = JSON.stringify(s.catalog().map((d) => [d.name, d.category, codes(d.variants)]));
  const idOf = new Map(g.pool.map((x) => [x.v.sid, x.v.id]));
  const group = { ids: g.devices.map((d) => d.id), name: g.name, labels: Object.fromEntries(g.pool.map((x) => [x.v.id, x.d.name])), mates: Object.fromEntries(g.leads.map((x) => [x.v.id, Object.fromEntries(Object.entries(x.mates).map(([k, y]) => [k, idOf.get(y) || '']))])) };
  assert.throws(() => s.arrange.apply({ groups: [{ ...group, mates: { [g.leads[0].v.id]: { Driver: find(s, 'L5N-400').v.id } } }] }), /không nằm trong thẻ/);
  assert.ok(!isSetCard(find(s, 'QM-15').d), 'sai một chỗ thì không ghi gì');
  s.arrange.apply({ groups: [group] });
  assert.equal(find(s, 'QM-15').d.variants.length, 5); assert.equal(find(s, 'QM-15').v.label, 'Động cơ servo 1,5kW'); assert.equal(roleOf(find(s, 'QM-15').d, find(s, 'QM-15').v), LEAD);
  assert.equal(matesOf(find(s, 'QM-15').v, bySid(s.catalog())).length, 2);
  s.arrange.undo();
  assert.equal(JSON.stringify(s.catalog().map((d) => [d.name, d.category, codes(d.variants)])), before); assert.deepEqual(find(s, 'QM-15').v.mates, {});
  s.close();
});

test('bộ trong phiếu: đứng liền nhau, bỏ động cơ thì thành mua lẻ, giá cả bộ chỉ nằm ở động cơ', () => {
  const x = (code, more) => ({ code, name: code, qty: 1, sets: 1, price: 0, set: '', lead: false, bundled: false, ...more });
  const lines = tidySets([x('D', { set: 'a', price: 5 }), x('lẻ'), x('M', { set: 'a', lead: true, bundled: true, price: 100 }), x('một mình', { set: 'b', lead: true })]);
  assert.deepEqual(codes(lines), ['M', 'D', 'lẻ', 'một mình']);
  assert.deepEqual(lines.map((l) => [l.set, l.lead, l.bundled, l.price]), [['a', true, true, 100], ['a', false, true, 0], ['', false, false, 0], ['', false, false, 0]]);
  assert.deepEqual(tidySets([{ ...lines[1] }]).map((l) => [l.set, l.bundled]), [['', false]]);
  const priced = [x('M', { set: 'a', lead: true, price: 3 }), x('D', { set: 'a', price: 4 })];
  setBundled(priced, true); assert.deepEqual(priced.map((l) => l.price), [7, 0]);
  setBundled(priced, false); assert.deepEqual(priced.map((l) => l.price), [0, 0], 'không tự chia giá bộ ra từng món');
});

test('giá cả bộ: tổng đúng, chỉ tính đã về khi đủ món, báo cáo và bảng gộp không cộng hai lần', async () => {
  const s = open();
  let r = make(s, [...kit(s, M4, 2, 'bo1', { bundled: true, price: 4_300_000 }), lineOf(s, 'L5N-400', { price: 2_100_000 })]);
  assert.equal(r.lines.length, 5, 'driver mua lẻ không bị nhập vào driver của bộ');
  const st = () => requestStatus(s.getRequest(r.id).lines, header);
  assert.equal(st().cost, 10_700_000); assert.equal(st().unpriced, 0);
  const come = (code, n) => { const now = s.getRequest(r.id); const l = now.lines.find((y) => y.code === code && y.set); s.arriveLines({ lines: [{ requestId: r.id, uid: l.uid, from: l.issued, add: n, day: '2026-12-26' }] }); };
  come(M4, 1); come('L5N-400', 2); come('CABLE-BMH5M0-114-TS', 2);
  assert.equal(fullSets(membersOf(s.getRequest(r.id).lines, s.getRequest(r.id).lines[0])), 0);
  come('CABLE-RZH5M0-114-TS', 1);
  r = s.getRequest(r.id);
  assert.equal(fullSets(membersOf(r.lines, r.lines[0])), 1);
  const [{ items }] = projectItems([r]);
  const row = (code, inSet) => items.find((y) => y.code === code && Boolean(y.inSet) === inSet);
  assert.equal(items.reduce((n, y) => n + y.cost, 0), 10_700_000);
  assert.equal(row(M4, true).cost, 8_600_000); assert.equal(row('L5N-400', true).inSet, 'trong giá bộ'); assert.deepEqual(row('L5N-400', false).prices, [2_100_000]);
  const wb = buildReport({ name: 'Dự án thử', closed: false, requests: s.projectRequests('Dự án thử') }, { today: '2026-12-27', imageDir: s.imageDir, logoPath });
  const box = (c) => wb.getWorksheet('Báo cáo').getCell(c).value.result;
  assert.deepEqual(['A10', 'C10', 'E10', 'G10'].map(box), [10_700_000, 4_300_000, 4_300_000, 2_100_000], 'đã về một bộ, chờ một bộ, driver lẻ chưa đặt');
  for (const [code, n] of [[M4, 1], ['CABLE-RZH5M0-114-TS', 1]]) come(code, n);
  const later = buildReport({ name: 'x', closed: false, requests: s.projectRequests('Dự án thử') }, { today: '2026-12-27', imageDir: s.imageDir, logoPath });
  assert.equal(later.getWorksheet('Báo cáo').getCell('C10').value.result, 8_600_000);
  // Động cơ lấy kho thì tiền phần còn lại của bộ không biến mất.
  assert.equal(costOf({ ...r.lines[0], note: 'Tồn kho' }), 8_600_000);
  s.close();
});

test('đơn đặt hàng: bộ giá chung phải nằm trọn trong một đơn, đổi kiểu giá ở đơn thì phiếu theo, giá lẻ và giá bộ nhớ riêng', async () => {
  const s = open();
  const r = make(s, kit(s, M4, 2, 'bo1'));
  const all = (more = () => ({})) => s.getRequest(r.id).lines.map((l) => ({ requestId: r.id, uid: l.uid, qty: 2, price: 0, ...more(l) }));
  const head = { date: '2026-12-25', supplier: 'NCC A' };
  const whole = (l) => ({ bundled: true, price: l.lead ? 4_300_000 : 99 });
  assert.throws(() => s.orders.create({ ...head, lines: all(whole).slice(0, 3) }), /giá cả bộ mà đơn thiếu CABLE-RZH5M0/);
  assert.throws(() => s.orders.create({ ...head, lines: all(whole).slice(1) }), /không có động cơ/);
  assert.throws(() => s.orders.create({ ...head, lines: all((l) => ({ ...whole(l), qty: l.lead ? 2 : 1 })) }), /cùng số lượng/);
  assert.equal(s.getRequest(r.id).lines[0].bundled, false, 'đơn lỗi thì phiếu không đổi');
  const order = s.orders.create({ ...head, lines: all(whole) });
  assert.equal(order.cost, 8_600_000); assert.equal(order.unpriced, 0);
  let now = s.getRequest(r.id);
  assert.deepEqual(now.lines.map((l) => [l.bundled, l.price, l.supplier]), [[true, 4_300_000, 'NCC A'], [true, 0, 'NCC A'], [true, 0, 'NCC A'], [true, 0, 'NCC A']]);
  const ws = (await load(buildOrder(order, { logoPath }))).getWorksheet('Đơn đặt hàng');
  const rows = []; for (let i = 12; i <= 16; i += 1) rows.push([1, 2, 3, 6, 7, 8].map((c) => ws.getCell(i, c).value));
  assert.deepEqual(rows[0], [1, 'Bộ servo 400W', '', 'Bộ', 2, 4_300_000]);
  assert.deepEqual(rows.slice(1).map((x) => [x[2], x[4], x[5]]), [[M4, 2, 'trong giá bộ'], ['CABLE-BMH5M0-114-TS', 2, 'trong giá bộ'], ['CABLE-RZH5M0-114-TS', 2, 'trong giá bộ'], ['L5N-400', 2, 'trong giá bộ']]);
  assert.equal(ws.getCell('I17').value.result, 8_600_000);
  assert.throws(() => s.orders.update(order.id, { ...order, items: all(whole).slice(0, 3) }), /đơn thiếu/);
  const each = { [M4]: 2_000_000, 'L5N-400': 2_100_000, 'CABLE-BMH5M0-114-TS': 250_000, 'CABLE-RZH5M0-114-TS': 300_000 };
  const edited = s.orders.update(order.id, { ...order, items: all((l) => ({ bundled: false, price: each[l.code] })) });
  assert.equal(edited.cost, 9_300_000); assert.match(edited.edits.at(-1).changes[0], /Bộ servo 400W .*giá từng món/);
  now = s.getRequest(r.id);
  assert.deepEqual(now.lines.map((l) => [l.bundled, l.price]), [[false, 2_000_000], [false, 2_100_000], [false, 250_000], [false, 300_000]]);
  assert.equal(s.history().every((x) => x.bundle === ''), true);
  s.orders.update(order.id, { ...s.orders.get(order.id), items: all(whole) });
  const bought = s.history();
  assert.equal(bought.find((x) => x.code === M4).bundle, setKey(s.getRequest(r.id).lines)); assert.equal(bought.find((x) => x.code === 'L5N-400').price, 0);
  // Từng món vẫn chia được cho hai đơn khi ghi giá từng món.
  const r2 = make(s, kit(s, M4B, 1, 'bo2'));
  const one = (i, supplier) => s.orders.create({ date: '2026-12-25', supplier, lines: [r2.lines[i]].map((l) => ({ requestId: r2.id, uid: l.uid, qty: 1, price: 10 })) });
  one(0, 'NCC A'); one(1, 'NCC B');
  assert.throws(() => s.orders.create({ date: '2026-12-25', supplier: 'NCC A', lines: s.getRequest(r2.id).lines.slice(2).map((l) => ({ requestId: r2.id, uid: l.uid, qty: 1, bundled: true })) }), /không có động cơ/);
  s.close();
});

/** Đọc file phiếu như lúc bấm "Mở phiếu Excel". */
async function reopen(s, wb, edit = () => {}) {
  const book = await load(wb); edit(book.getWorksheet('Đề nghị mua hàng'));
  const data = await readTable(Buffer.from(await book.xlsx.writeBuffer()));
  const lines = toLines(data.rows, data.map, data.extras).map(({ line, row }) => { const m = matchLine(line, s.catalog()); const hit = m.state === 'ok' ? m.options[0] : null; return { ...line, link: data.extras[row].link, image: '', marked: data.extras[row].marked, variantId: hit?.v.id ?? null, deviceId: hit?.d.id ?? null }; });
  return { data, lines };
}
const shape = (lines) => lines.map((l) => [l.code, l.name, l.unit, l.qty * l.sets, Boolean(l.set), Boolean(l.lead), l.issued || 0, l.note]);

for (const setRows of ['', 'one']) {
  test(`file Excel phiếu, ${setRows ? 'một dòng cả bộ' : 'mỗi món một dòng'}: mở lại ở máy khác vẫn đủ bộ, không lộ giá khi không chọn kèm giá`, async () => {
    const [s, other] = [open(), open()];
    const r = make(s, [...kit(s, M4, 2, 'bo1', { bundled: true, price: 4_300_000, note: 'gấp' }), lineOf(s, 'L5N-750', { qty: 3, price: 2_500_000 })], { setRows });
    const build = (withPrice) => buildWorkbook(s.getRequest(r.id), { imageDir: s.imageDir, logoPath, withPrice });
    const ws = (await load(await build(false))).getWorksheet('Đề nghị mua hàng');
    assert.doesNotMatch(JSON.stringify(ws.getSheetValues()), /4300000|2500000|bundled/);
    if (setRows) assert.deepEqual([ws.getCell('B16').value, ws.getCell('C16').value, ws.getCell('E16').value, ws.getCell('F16').value], ['Bộ servo 400W\nGồm: động cơ, driver, cáp encoder, cáp nguồn', `${M4}\nL5N-400\nCABLE-BMH5M0-114-TS\nCABLE-RZH5M0-114-TS`, 'Bộ', 2]);
    else assert.deepEqual([ws.getCell('B17').value, ws.getCell('C17').value], [`Driver servo 400W\nĐi cùng ${M4}`, 'L5N-400']);
    const { data, lines } = await reopen(other, await build(false));
    assert.equal(data.own, true);
    const made = other.createRequest({ uid: data.uid, header: { ...header, ...data.header }, lines });
    assert.deepEqual(shape(made.lines), shape(s.getRequest(r.id).lines)); assert.ok(made.lines.every((l) => l.sid && l.variantId));
    assert.equal(made.lines[0].bundled, false); assert.equal(made.lines[0].price, 0);

    // File kèm giá thì kiểu giá và giá cũng theo sang.
    const priced = await reopen(other, await build(true));
    const old = other.getRequest(made.id);
    mergeFile(old, { header: { ...old.header }, lines: priced.lines }, { hasPrice: true });
    const saved = other.updateRequest(made.id, { version: old.version, header: old.header, lines: priced.lines });
    assert.equal(requestStatus(saved.lines).cost, 2 * 4_300_000 + 3 * 2_500_000); assert.equal(saved.lines[0].bundled, true);

    // Mở lại đúng file đó: không có gì mới. File không giá thì giá, kiểu giá trong app giữ nguyên.
    for (const withPrice of [true, false]) {
      const again = await reopen(other, await build(withPrice));
      const cur = other.getRequest(made.id);
      assert.deepEqual(mergeFile(cur, { header: { ...cur.header }, lines: again.lines }, { hasPrice: withPrice }), []);
      assert.equal(again.lines[0].bundled, true); assert.equal(again.lines[0].price, 4_300_000);
      assert.deepEqual(again.lines.map((l) => l.uid), cur.lines.map((l) => l.uid));
    }
    // Sửa số lượng trong Excel.
    const changed = await reopen(other, await build(false), (x) => { for (const i of setRows ? [16] : [16, 17, 18, 19]) x.getCell(`F${i}`).value = 5; });
    assert.deepEqual(changed.lines.slice(0, 4).map((l) => l.qty * l.sets), [5, 5, 5, 5]);
    s.close(); other.close();
  });
}

test('một dòng cả bộ chỉ dùng khi nói đúng được: món lấy kho hay lệch số lượng thì in từng món', async () => {
  const s = open();
  const r = make(s, kit(s, M4, 1, 'bo1'), { setRows: 'one' });
  const count = async (lines) => { const ws = (await buildWorkbook({ ...r, lines }, { imageDir: s.imageDir, logoPath })).getWorksheet('Đề nghị mua hàng'); let n = 0; while (ws.getCell(16 + n, 1).value) n += 1; return n; };
  assert.equal(await count(r.lines), 1);
  assert.equal(await count(r.lines.map((l, i) => (i === 1 ? { ...l, note: 'Tồn kho' } : l))), 4);
  assert.equal(await count(r.lines.map((l, i) => (i === 2 ? { ...l, qty: 3 } : l))), 4);
  s.close();
});

test('file cũ chưa có bộ và phiếu cũ: vẫn đọc như trước; "Xuất dữ liệu" mang bộ theo', async () => {
  const [s, other] = [open(), open()];
  const r = make(s, [...kit(s, M4, 1, 'bo1', { bundled: true, price: 7 }), lineOf(s, 'L5N-750')]);
  const wb = await load(await buildProject({ name: 'Dự án thử', closed: false, requests: s.projectRequests('Dự án thử') }, { today: '2026-12-25', imageDir: s.imageDir }));
  const file = await readProject(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepEqual(file.errors, []);
  other.importProject(file, 'new', 'Dự án nạp');
  const [got] = other.projectRequests('Dự án nạp');
  assert.deepEqual(got.lines.map((l) => [l.code, l.set, l.lead, l.bundled, l.price]), s.getRequest(r.id).lines.map((l) => [l.code, l.set, l.lead, l.bundled, l.price]));
  // File phiếu do bản app trước xuất không có thông tin bộ: bộ đang có trong app được giữ.
  const cur = s.getRequest(r.id);
  const lines = cur.lines.map(({ set, lead, bundled, uid, ...l }) => ({ ...l }));
  assert.deepEqual(mergeFile(cur, { header: { ...cur.header }, lines }, {}), []);
  assert.deepEqual(lines.map((l) => l.set), cur.lines.map((l) => l.set));
  s.close(); other.close();
});

test('bộ mẫu, sửa thiết bị: bộ còn nguyên và đi theo thiết bị', () => {
  const s = open();
  const r = make(s, kit(s, M4, 1, 'bo1', { bundled: true, price: 5 }));
  s.createKit({ name: 'Trục X', lines: r.lines });
  assert.deepEqual(s.kits()[0].lines.map((l) => [l.set, l.lead, l.price]), [['bo1', true, 0], ['bo1', false, 0], ['bo1', false, 0], ['bo1', false, 0]]);
  const { d } = find(s, M4);
  s.saveDevice(d.id, { ...d, variants: d.variants.map((v) => (v.code === 'L5N-400' ? { ...v, code: 'L5N-400-B' } : v)) });
  const now = s.getRequest(r.id);
  assert.equal(now.lines[1].code, 'L5N-400-B'); assert.equal(now.lines[1].set, 'bo1'); assert.equal(now.lines[0].price, 5);
  assert.deepEqual(matesOf(find(s, M4).v, bySid(s.catalog())).map((x) => x.v.code)[0], 'L5N-400-B');
  // Xóa driver khỏi danh mục: phiếu giữ nguyên, động cơ chỉ còn hai món đi cùng.
  s.deleteVariant(find(s, 'L5N-400-B').v.id);
  assert.equal(s.getRequest(r.id).lines.length, 4); assert.equal(matesOf(find(s, M4).v, bySid(s.catalog())).length, 2);
  s.close();
});

test('danh sách chung: máy khác nhận đủ món đi cùng, kể cả khi hai máy nhập hai mã làm một', () => {
  const dir = tmp();
  const [a, b, c] = [open(), open(), open()];
  for (const s of [a, b]) { s.sync.configure(dir); s.sync.run(); }
  a.sync.run();
  const mates = (s, code = M4) => matesOf(find(s, code).v, bySid(s.catalog())).map((x) => x.v.code);
  assert.deepEqual(mates(b), ['L5N-400', 'CABLE-BMH5M0-114-TS', 'CABLE-RZH5M0-114-TS']); assert.deepEqual(mates(a), mates(b));
  // Hai máy cùng thêm một driver mới; máy A nối nó với động cơ rồi hai mã nhập làm một.
  for (const s of [a, b]) { const { d } = find(s, M4); s.saveDevice(d.id, { ...d, variants: [...d.variants, { brand: 'Leadshine', code: 'L6N-400', label: 'Driver servo 400W L6N' }] }); }
  { const { d } = find(a, M4); const sid = find(a, 'L6N-400').v.sid; a.saveDevice(d.id, { ...d, variants: d.variants.map((v) => (v.code === M4 ? { ...v, mates: { ...v.mates, Driver: sid } } : v)) }); }
  for (let i = 0; i < 3; i += 1) for (const s of [a, b]) s.sync.run();
  assert.equal(mates(a)[0], 'L6N-400'); assert.equal(mates(b)[0], 'L6N-400');
  c.sync.configure(dir); c.sync.run(); c.sync.run();
  assert.equal(mates(c)[0], 'L6N-400', 'máy vào sau cũng nối đúng');
  for (const s of [a, b, c]) assert.equal(s.catalog().flatMap((d) => d.variants).filter((v) => v.code === 'L6N-400').length, 1);
  for (const s of [a, b, c]) s.close();
});

test('một dòng cả bộ mà giá ghi từng món: file ghi tổng của bộ, mở lại vẫn đủ giá từng món', async () => {
  const [s, other] = [open(), open()];
  const lines = kit(s, M4, 2, 'bo1').map((l, i) => ({ ...l, price: [2_000_000, 2_100_000, 250_000, 300_000][i], supplier: 'NCC A' }));
  const r = make(s, lines, { setRows: 'one' });
  const wb = await buildWorkbook(r, { imageDir: s.imageDir, logoPath, withPrice: true });
  const { data, lines: got } = await reopen(other, wb);
  assert.deepEqual(got.map((l) => [l.code, l.price, Boolean(l.bundled), l.supplier]), r.lines.map((l) => [l.code, l.price, false, 'NCC A']));
  const col = data.map.price;
  assert.equal(data.rows[0][col], 4_650_000);
  // Về thiếu: số và ngày về của từng món đi theo file, dù trên form chỉ có một dòng cho cả bộ.
  const come = [[2, '2026-12-26'], [1, '2026-12-28'], [2, '2026-12-26'], [0, '']];
  r.lines.forEach((l, i) => Object.assign(l, { issued: come[i][0], actualDate: come[i][1] }));
  const again = await reopen(other, await buildWorkbook(r, { imageDir: s.imageDir, logoPath }));
  assert.deepEqual(again.lines.map((l) => [l.issued, l.actualDate]), come);
  const allIn = await reopen(other, await buildWorkbook(r, { imageDir: s.imageDir, logoPath }), (ws) => { ws.getCell('G16').value = 2; ws.getCell('I16').value = new Date('2026-12-30T00:00:00Z'); });
  assert.deepEqual(allIn.lines.map((l) => [l.issued, l.actualDate]), [0, 1, 2, 3].map(() => [2, '2026-12-30']));
  s.close(); other.close();
});
