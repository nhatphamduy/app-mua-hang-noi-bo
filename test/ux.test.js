import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= { createElement: () => ({ append() {}, setAttribute() {}, addEventListener() {} }) };
globalThis.location ??= { hash: '#/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { readPrice } = await import('../public/price.js');
const { filterBuying, inStatus } = await import('../public/group-items.js');
const { catalog, filterCatalog } = await import('../public/catalog.js');

test('giá gõ kiểu thường ngày: 890k, 1,2tr; chữ mập mờ thì không đoán', () => {
  for (const [text, want] of [['1.250.000', 1250000], ['1250000 đ', 1250000], ['890k', 890000], ['890 nghìn', 890000], ['1,2tr', 1200000], ['1.2 TR', 1200000], ['2 triệu', 2000000],
    ['', 0], ['abc', null], ['k', null], ['1.250tr', null]]) assert.equal(readPrice(text), want, text);
});

test('"Về thiếu" gồm cả món đã về một phần mà phần còn lại đang nằm trong đơn', () => {
  const line = (o) => ({ name: 'Aptomat', status: 'none', issued: 0, project: '', ...o });
  const lines = [line({ status: 'ordered', issued: 1 }), line({ status: 'part', issued: 2 }), line({ status: 'ordered' }), line({})];
  assert.deepEqual(lines.map((l) => inStatus(l, 'part')), [true, true, false, false]);
  assert.equal(filterBuying(lines, { status: 'part' }, '2026-12-25').length, 2);
  assert.equal(filterBuying(lines, { status: 'ordered' }, '2026-12-25').length, 2);
});

test('tìm bằng tên hay gọi ở xưởng: cb 2 cực, khởi động từ', () => {
  const device = (id, name, spec) => ({ id, name, category: '', purpose: 'Bảo vệ động cơ', departments: [], variants: [{ id, brand: 'Schneider', code: `M${id}`, spec }] });
  const old = catalog.devices;
  catalog.devices = [device(1, 'Aptomat', '2P 10A 6kA'), device(2, 'Aptomat', '3P 32A'), device(3, 'Contactor', '3P 25A')];
  const found = (q) => filterCatalog(q, {}).map((d) => d.id);
  assert.deepEqual(found('cb 2 cực'), [1]);
  assert.deepEqual(found('CB 3 pha'), [2]);
  assert.deepEqual(found('khởi động từ'), [3]);
  assert.deepEqual(found('motor'), [], 'công dụng không kéo theo tên gọi khác');
  catalog.devices = old;
});
