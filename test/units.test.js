// Đơn vị tính: nhận các cách ghi của cùng một đơn vị, không đổi chữ trong phiếu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitKey, unitOf } from '../public/units.js';
import { groupItems, projectItems } from '../public/group-items.js';

test('mỗi đơn vị một cách ghi, đơn vị lạ giữ nguyên', () => {
  assert.deepEqual(['pcs', 'PCS', ' Pcs. ', 'cái', 'ea', 'Set', 'bộ', 'mét', 'm'].map(unitOf), ['Cái', 'Cái', 'Cái', 'Cái', 'Cái', 'Bộ', 'Bộ', 'Mét', 'Mét']);
  assert.deepEqual(['Cuộn', 'bó', 'Chiếc', '', undefined, 'mm'].map(unitOf), ['Cuộn', 'bó', 'Chiếc', '', '', 'mm']);
  assert.notEqual(unitKey('bó'), unitKey('Bộ'));
  assert.equal(unitKey('cuon'), unitKey('Cuộn'));
  assert.notEqual(unitKey(''), unitKey('Cái'));
});

test('bảng gộp cộng "pcs" với "Cái", dòng của phiếu giữ chữ gốc', () => {
  const l = (unit, qty) => ({ name: 'Aptomat', code: 'A1', brand: 'Hãng A', spec: '', unit, qty, sets: 1, left: qty, issued: 0, due: '', note: '', price: 1000 });
  const [{ items }] = groupItems([l('pcs', 2), l('Cái', 3), l('Mét', 4)]);
  assert.deepEqual(items.map((x) => [x.unit, x.left, x.lines.map((y) => y.unit)]), [['Cái', 5, ['pcs', 'Cái']], ['Mét', 4, ['Mét']]]);
  const requests = [{ id: 1, header: {}, lines: [l('Set', 1)] }, { id: 2, header: {}, lines: [l('Bộ', 2)] }];
  const [{ items: all }] = projectItems(requests);
  assert.deepEqual([all.length, all[0].unit, all[0].total, all[0].cost], [1, 'Bộ', 3, 3000]);
  assert.equal(requests[0].lines[0].unit, 'Set');
});
