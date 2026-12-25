import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../lib/db.js';
import { findItems, findSets, readNeed } from '../lib/find.js';

const store = openStore({ dataDir: mkdtempSync(path.join(tmpdir(), 'dnmh-find-')), seedDir: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed') });
const devices = store.catalog();
store.close();
const need = (t) => readNeed(t, devices);
const codes = (t) => { const n = need(t); return (n.set ? findSets : findItems)(n, devices).full.map((x) => x.v.code); };

test('Tìm mã: viết tắt, không dấu, sai một chữ trong tên hãng vẫn ra đúng món', () => {
  for (const t of ['aptomat 2 cực 10A', '2 cb schnieder 2p 10a', 'at 10a schneider', 'MCB 2P 10A']) assert.deepEqual(codes(t), ['A9F74210'], t);
  for (const t of ['nút nhấn đỏ', 'nut nhan do', 'nút ấn màu đỏ']) assert.deepEqual(codes(t), ['LA39-11'], t);
  assert.ok(codes('rơ le').length > 1);
  assert.equal(codes('ro le omrom').length, 1);
});
test('Tìm mã: nhận ra tên hãng dù danh mục chưa có, hiểu công suất, phanh và mua cả bộ', () => {
  for (const t of ['động cơ moon', 'driver moons', '1 bộ driver và động cơ moon']) assert.deepEqual([need(t).brand.name, need(t).brand.have], ['MOONS', false], t);
  assert.deepEqual([need('dong co servo 750w ko phanh').watt, need('dong co servo 750w ko phanh').brake], [750, false]);
  for (const [t, set] of [['1 bộ driver và động cơ moon', true], ['bộ servo 750W', true], ['động cơ servo 750W', false], ['cáp cho bộ servo', false]]) assert.equal(need(t).set, set, t);
  const [one] = findSets(need('bộ servo 750w có phanh'), devices).full;
  assert.deepEqual([one.v.code, one.mates.map((m) => m.role)], ['ELM0H-0750FA80E', ['Driver', 'Cáp encoder', 'Cáp nguồn']]);
  // Không có thì trả về gần giống, không nhận bừa là đúng.
  assert.deepEqual([codes('aptomat 63A'), codes('biến tần 5.5kw')], [[], []]);
});
