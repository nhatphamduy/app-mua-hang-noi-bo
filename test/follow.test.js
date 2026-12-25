// Món trong phiếu đi theo mục Thiết bị, nối bằng mã ẩn của từng mã hàng.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../lib/db.js';
import { buildWorkbook } from '../lib/excel.js';
import { readTable } from '../lib/import.js';
import { factsOf, followLine, settleLine, unsureOf, wasOf } from '../public/follow.js';
import { matchLine, toLines } from '../public/match.js';
import { mergeFile } from '../public/merge-file.js';

const seedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed');
const logoPath = path.join(seedDir, '..', 'public', 'assets', 'logo.png');
const folder = (name) => mkdtempSync(path.join(tmpdir(), `dnmh-theo-${name}-`));
function machine(t, dataDir = folder('may'), backupDir = folder('sao-luu')) {
  const s = openStore({ dataDir, seedDir, backupDir });
  let open = true;
  const close = () => { if (open) s.close(); open = false; };
  t.after(close);
  return Object.assign(s, { dataDir, backupDir, stop: close });
}
const add = (s, name, code, o = {}) => s.saveDevice(null, { name, unit: 'pcs', variants: [{ brand: 'Hãng A', code, spec: '24V', link: 'https://example.com/a', ...o }] });
const find = (s, code) => s.catalog().find((d) => d.variants.some((v) => v.code === code));
const edit = (s, code, change = {}, own = {}) => { const d = find(s, code); return s.saveDevice(d.id, { ...d, ...change, variants: d.variants.map((v) => (v.code === code ? { ...v, ...own } : v)) }); };
const lineOf = (d, o = {}) => { const v = d.variants[0]; return { ...factsOf(d, v), base: factsOf(d, v), deviceId: d.id, variantId: v.id, sid: v.sid, qty: 2, sets: 1, ...o }; };
const draft = (s, lines, header = {}) => s.createRequest({ header: { project: 'Máy A', ...header }, lines });
const send = (s, r) => s.sendRequest(r.id, { on: true, version: r.version });
const put = (s, r, lines = r.lines) => s.updateRequest(r.id, { version: r.version, header: r.header, lines });
const first = (s, r) => s.getRequest(r.id).lines[0];

test('phiếu đang soạn đổi theo thiết bị, giữ số lượng, giá, ghi chú và chỗ tự sửa', (t) => {
  const s = machine(t);
  const r = draft(s, [lineOf(add(s, 'Rơ le', 'R1'), { qty: 5, price: 9000, supplier: 'X', note: 'gấp', deliveryDate: '2027-01-02' })]);
  put(s, r, [{ ...r.lines[0], spec: '24V, đế tròn' }]);
  edit(s, 'R1', { name: 'Rơ le trung gian', unit: 'Bộ' }, { code: 'R1-NEW', brand: 'Hãng B', spec: '220V', link: 'https://example.com/b' });
  const l = first(s, r);
  assert.deepEqual([l.name, l.code, l.brand, l.unit, l.link, l.spec], ['Rơ le trung gian', 'R1-NEW', 'Hãng B', 'Bộ', 'https://example.com/b', '24V, đế tròn']);
  assert.deepEqual([l.qty, l.price, l.supplier, l.note, l.deliveryDate, l.was], [5, 9000, 'X', 'gấp', '2027-01-02', undefined]);
  // Danh sách, lịch sử và phiếu mở lại đều thấy thông tin mới, version không đổi nên cửa sổ đang mở vẫn lưu được.
  assert.ok(s.listRequests()[0].items.includes('R1-NEW'));
  assert.equal(s.history()[0].code, 'R1-NEW');
  assert.equal(s.getRequest(r.id).version, 2);
});

test('"pcs" và "Cái" là một đơn vị nên không tính là đổi; xóa trống ở thẻ thì phiếu cũng trống', (t) => {
  const s = machine(t);
  const r = draft(s, [{ ...lineOf(add(s, 'Đèn', 'D1')), unit: 'pcs' }]);
  edit(s, 'D1', { unit: 'Cái' }, { spec: '' });
  assert.deepEqual([first(s, r).unit, first(s, r).spec], ['pcs', '']);
});

test('phiếu đã gửi, món đã đặt và đã về cũng đổi, để lại thông tin cũ; đơn đặt hàng báo khác và cập nhật được', (t) => {
  const s = machine(t);
  let r = send(s, draft(s, [lineOf(add(s, 'Aptomat', 'A1'))]));
  const o = s.orders.create({ date: '2026-12-25', supplier: 'X', lines: [{ requestId: r.id, uid: r.lines[0].uid, qty: 2, price: 1000 }] });
  s.arriveLines({ lines: [{ requestId: r.id, uid: r.lines[0].uid, from: 0, add: 2, day: '2026-12-25' }] });
  edit(s, 'A1', {}, { code: 'A2' });
  edit(s, 'A2', {}, { code: 'A3', spec: '32A' });
  const l = first(s, r);
  assert.deepEqual([l.code, l.spec, l.issued, l.price, l.note], ['A3', '32A', 2, 1000, s.getRequest(r.id).lines[0].note]);
  assert.match(l.note, /Đã đặt/);
  assert.deepEqual(wasOf(l).map((x) => [x.key, x.from, x.to]), [['code', 'A1', 'A3'], ['spec', '24V', '32A']]);
  assert.match(l.was.at, /^\d{4}-\d\d-\d\d$/);
  let order = s.orders.get(o.id);
  assert.equal(order.lines[0].code, 'A1');
  assert.ok(order.lines[0].stale);
  order = s.orders.update(o.id, { ...order, refresh: true });
  assert.deepEqual([order.lines[0].code, order.lines[0].qty, order.lines[0].price, order.lines[0].stale, order.edits.length], ['A3', 2, 1000, false, 1]);
  // Sửa thẻ trở lại như cũ thì hết dấu.
  edit(s, 'A3', {}, { code: 'A1', spec: '24V' });
  assert.equal(first(s, r).was, undefined);
  r = s.getRequest(r.id);
  assert.equal(r.lines[0].code, 'A1');
});

test('cửa sổ đang mở bản cũ lưu lại thì phiếu vẫn theo thiết bị', (t) => {
  const s = machine(t);
  const r = draft(s, [lineOf(add(s, 'Nguồn', 'N1'))]);
  edit(s, 'N1', {}, { code: 'N2' });
  assert.equal(put(s, r, [{ ...r.lines[0], qty: 7 }]).lines[0].code, 'N2');
  // Trang mở từ bản app trước còn không gửi mã ẩn.
  const { sid, base, ...old } = s.getRequest(r.id).lines[0];
  assert.ok(sid && base);
  const kept = put(s, s.getRequest(r.id), [old]).lines[0];
  assert.equal(kept.sid, sid);
  assert.deepEqual(kept.base, base);
});

test('gộp, tách, xóa thẻ: không đứt nối, không nối nhầm sang món khác', (t) => {
  const s = machine(t);
  const [a, b] = [add(s, 'Cảm biến X', 'CX'), add(s, 'Cảm biến Y', 'CY')];
  const r = draft(s, [lineOf(a), lineOf(b)]);
  const one = s.mergeDevices({ ids: [a.id, b.id], name: 'Cảm biến', labels: { [a.variants[0].id]: 'Cảm biến X' } });
  assert.deepEqual(s.getRequest(r.id).lines.map((l) => [l.name, l.deviceId]), [['Cảm biến X', one.id], ['Cảm biến', one.id]]);
  s.splitVariant(b.variants[0].id);
  edit(s, 'CY', { name: 'Cảm biến Y mới' });
  assert.equal(s.getRequest(r.id).lines[1].name, 'Cảm biến Y mới');
  // Số riêng của mã vừa xóa được cấp lại cho món thêm sau: phiếu không được biến thành món mới.
  const last = add(s, 'Món sắp xóa', 'XOA-1');
  const q = draft(s, [lineOf(last)]);
  s.deleteDevice(last.id);
  const next = add(s, 'Món khác hẳn', 'KHAC-1');
  assert.equal(next.variants[0].id, last.variants[0].id);
  assert.deepEqual([first(s, q).code, first(s, q).variantId], ['XOA-1', null]);
});

test('đổi tên hãng cho cả danh mục, khôi phục bản sao lưu: phiếu theo kịp', (t) => {
  const s = machine(t);
  const r = draft(s, [lineOf(add(s, 'Van', 'V1'))]);
  s.backup.daily();
  s.renameBrand({ from: 'Hãng A', to: 'Hãng Z' });
  assert.equal(first(s, r).brand, 'Hãng Z');
  s.backup.restore(s.backup.list().items.find((x) => !x.safety).name);
  assert.equal(first(s, r).brand, 'Hãng A');
  edit(s, 'V1', { name: 'Van khí' });
  assert.equal(first(s, r).name, 'Van khí');
});

test('hai máy chung danh sách: sửa ở máy này, phiếu ở máy kia đổi theo', (t) => {
  const shared = folder('chung');
  const [a, b] = [machine(t), machine(t)];
  a.sync.configure(shared);
  b.sync.configure(shared);
  add(a, 'Biến tần', 'BT-1');
  a.sync.run(); b.sync.run();
  const r = draft(b, [lineOf(find(b, 'BT-1'))]);
  assert.equal(r.lines[0].sid, find(a, 'BT-1').variants[0].sid);
  edit(a, 'BT-1', { name: 'Biến tần 1kW' }, { code: 'BT-1KW' });
  a.sync.run(); b.sync.run();
  assert.deepEqual([first(b, r).name, first(b, r).code], ['Biến tần 1kW', 'BT-1KW']);
});

const toFile = async (s, r) => {
  const table = await readTable(Buffer.from(await (await buildWorkbook(s.getRequest(r.id), { imageDir: s.imageDir, logoPath })).xlsx.writeBuffer()));
  return toLines(table.rows, table.map, table.extras).map((x) => x.line);
};
/** Mở file như trình duyệt làm: đổi mã ẩn về mã của máy này, khớp với danh mục. */
const openAt = (s, lines) => lines.map((l) => {
  const line = { ...l, sid: s.sidOf(l.sid) };
  const m = matchLine(line, s.catalog());
  const hit = m.state === 'ok' ? m.options[0] : null;
  return { ...line, deviceId: hit?.d.id ?? null, variantId: hit?.v.id ?? null };
});

for (const together of [true, false]) {
  test(`mã ẩn đi theo file Excel, máy ${together ? 'chung' : 'không chung'} danh sách vẫn nhận đúng món khi mã hàng đổi`, async (t) => {
    const [a, b] = [machine(t), machine(t)];
    if (together) { const dir = folder('chung'); a.sync.configure(dir); b.sync.configure(dir); add(a, 'Động cơ', 'DC-1'); a.sync.run(); b.sync.run(); } else { add(a, 'Động cơ', 'DC-1'); add(b, 'Động cơ', 'DC-1'); }
    const sent = send(a, draft(a, [lineOf(find(a, 'DC-1'))]));
    const got = b.createRequest({ header: sent.header, lines: openAt(b, await toFile(a, sent)) });
    assert.equal(got.lines[0].variantId, find(b, 'DC-1').variants[0].id);
    const mine = send(b, got);
    b.orders.create({ date: '2026-12-25', supplier: 'X', lines: [{ requestId: mine.id, uid: mine.lines[0].uid, qty: 2, price: 10 }] });
    // Máy A đổi hẳn mã hàng và tên rồi gửi lại file.
    edit(a, 'DC-1', { name: 'Động cơ servo' }, { code: 'SERVO-9' });
    const file = openAt(b, await toFile(a, sent));
    assert.equal(file[0].code, 'SERVO-9');
    const old = b.getRequest(mine.id);
    const changes = mergeFile(old, { header: old.header, lines: file }, { buying: true });
    assert.deepEqual(changes.map((x) => x.text), ['Động cơ servo SERVO-9: đổi tên, mã hàng']);
    const l = put(b, old, file).lines[0];
    assert.deepEqual([l.uid, l.code, l.variantId], [old.lines[0].uid, 'SERVO-9', find(b, 'DC-1').variants[0].id]);
    assert.ok(b.getRequest(mine.id).orders[l.uid], 'vẫn còn trong đơn đã đặt');
  });
}

test('file người dùng sửa sang mã khác thì không mang mã ẩn của món cũ', async (t) => {
  const s = machine(t);
  const r = draft(s, [lineOf(add(s, 'Công tắc', 'CT-1'))]);
  const wb = await buildWorkbook(s.getRequest(r.id), { imageDir: s.imageDir, logoPath });
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => { if (c.value === 'CT-1') c.value = 'CT-KHAC'; })));
  const table = await readTable(Buffer.from(await wb.xlsx.writeBuffer()));
  const [{ line }] = toLines(table.rows, table.map, table.extras);
  assert.deepEqual([line.code, line.sid || ''], ['CT-KHAC', '']);
});

test('dữ liệu từ bản app trước: sao lưu, thêm mã ẩn, chỗ không chắc thì để người dùng chọn', (t) => {
  let s = machine(t);
  add(s, 'Đế rơ le', 'DE-1');
  const same = draft(s, [lineOf(find(s, 'DE-1'))]);
  const other = send(s, draft(s, [lineOf(find(s, 'DE-1'), { spec: 'tự ghi' })]));
  const { dataDir, backupDir } = s;
  s.stop();
  const db = new DatabaseSync(path.join(dataDir, 'app.db'));
  for (const r of db.prepare('SELECT id, body FROM requests').all()) {
    const body = JSON.parse(r.body);
    body.lines = body.lines.map(({ sid: _, base: __, ...l }) => l);
    db.prepare('UPDATE requests SET body=? WHERE id=?').run(JSON.stringify(body), r.id);
  }
  db.exec('DROP TABLE sid_alias');
  db.close();
  s = machine(t, dataDir, backupDir);
  assert.ok(readdirSync(backupDir).some((f) => f.includes('nang-cap')));
  assert.ok(first(s, same).sid);
  edit(s, 'DE-1', { name: 'Đế cắm rơ le' });
  assert.equal(first(s, same).name, 'Đế cắm rơ le');
  const l = first(s, other);
  assert.deepEqual([l.name, l.spec], ['Đế cắm rơ le', 'tự ghi']);
  const d = find(s, 'DE-1');
  assert.deepEqual(unsureOf(l, factsOf(d, d.variants[0])).map((x) => x.key), ['spec']);
  settleLine(l, factsOf(d, d.variants[0]), false);
  put(s, s.getRequest(other.id), [l]);
  assert.deepEqual(unsureOf(first(s, other), factsOf(d, d.variants[0])), []);
  assert.equal(first(s, other).spec, 'tự ghi');
});

test('phiếu đã duyệt đổi theo thì báo "đã sửa sau khi duyệt"; đang chờ duyệt thì người duyệt phải xem bản mới', (t) => {
  const s = machine(t);
  s.auth.enabled = () => true;
  const user = { id: 1, name: 'An' };
  const [ok, wait] = [draft(s, [lineOf(add(s, 'Quạt', 'Q1'))]), draft(s, [lineOf(find(s, 'Q1'))])];
  s.approval.add(ok, { action: 'approved', version: ok.version }, user);
  s.approval.add(wait, { action: 'sent', version: wait.version }, user);
  edit(s, 'Q1', {}, { code: 'Q2' });
  assert.equal(s.approval.of(s.getRequest(ok.id)).state, 'changed');
  assert.equal(first(s, ok).was.code, 'Q1');
  assert.throws(() => s.approval.add(s.getRequest(wait.id), { action: 'approved', version: wait.version }, user), /vừa được sửa/);
});

test('một dòng: ảnh, link đang trống được điền thì không để dấu; bộ mẫu lấy đúng món', (t) => {
  const line = { name: 'A', brand: '', code: '1', spec: '', unit: 'Cái', emcCode: '', image: '', link: '' };
  line.base = { ...line };
  assert.deepEqual(followLine(line, { ...line.base, link: 'https://example.com' }, '2026-12-25').changed, ['link']);
  assert.equal(line.was, undefined);
  const s = machine(t);
  s.createKit({ name: 'Bộ 1', lines: [lineOf(add(s, 'Chuông', 'CH-1'))] });
  edit(s, 'CH-1', {}, { code: 'CH-2' });
  assert.equal(s.kits()[0].lines[0].variantId, find(s, 'CH-2').variants[0].id);
});
