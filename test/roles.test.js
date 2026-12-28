// Ba vai trò: ai được chọn vai trò nào, app nhớ vai trò ra sao, Thủ kho chỉ xem phiếu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLES } from '../lib/auth.js';
import { WORK, allowedWork, homeOf, seesPapers, seesPrice, workRights, workRole } from '../public/roles.js';

const off = { enabled: false, user: null };
const as = (...roles) => ({ enabled: true, user: { roles } });

test('chưa bật đăng nhập thì chọn được cả ba; bật rồi thì theo quyền của tài khoản', () => {
  assert.deepEqual(allowedWork(off), ['request', 'buy', 'stock']);
  assert.deepEqual(allowedWork(as('stock')), ['stock']);
  assert.deepEqual(allowedWork(as('request', 'buy')), ['request', 'buy']);
  assert.deepEqual(allowedWork(as('admin')), ['request', 'buy', 'stock']);
  assert.deepEqual(allowedWork(as('approve')), []);
  assert.deepEqual(allowedWork({ enabled: true, user: null }), [], 'chưa đăng nhập thì chưa có vai trò nào');
  for (const [key] of WORK) assert.ok(ROLES.includes(key), `máy chủ cũng có quyền ${key}`);
});

test('vai trò đã nhớ được giữ nếu còn được phép, không thì lấy vai trò đầu tiên', () => {
  assert.equal(workRole('', allowedWork(off)), 'request', 'máy mới mở như trước');
  assert.equal(workRole('buy', allowedWork(off)), 'buy', 'máy cũ đã chọn người mua thì vẫn là người mua');
  assert.equal(workRole('stock', allowedWork(as('request'))), 'request');
  assert.equal(workRole('request', allowedWork(as('stock'))), 'stock');
  assert.equal(workRole('chu-la', allowedWork(as('buy'))), 'buy');
  assert.equal(workRole('buy', allowedWork(as('approve'))), '');
  assert.equal(homeOf('buy'), '#/to-buy');
  assert.equal(homeOf(''), '#/');
  assert.equal(homeOf('stock'), '#/', 'thủ kho vào danh sách dự án');
});

test('Thủ kho không thấy phiếu mua và giá; hai vai trò kia làm được như trước', () => {
  const all = allowedWork(off);
  assert.deepEqual(workRights('stock', all), { request: false, buy: false });
  assert.deepEqual(workRights('request', all), { request: true, buy: true });
  assert.deepEqual(workRights('buy', all), { request: true, buy: true });
  assert.deepEqual(workRights('buy', allowedWork(as('buy'))), { request: false, buy: true });
  assert.deepEqual(workRights('', []), { request: false, buy: false });
  for (const role of ['request', 'buy', 'stock', '']) assert.deepEqual([seesPapers(role), seesPrice(role)], role === 'stock' ? [false, false] : [true, true]);
});
