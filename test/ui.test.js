import test from 'node:test';
import assert from 'node:assert/strict';

// Không cần trình duyệt: chỉ mượn đủ phần mà h() dùng.
const make = () => Object.assign(new EventTarget(), { append() {}, setAttribute() {}, click() { this.dispatchEvent(new Event('click', { cancelable: true })); } });
globalThis.document = { createElement: () => make() };
globalThis.location = { hash: '#/' };
const { h, chooseFile, thumb, caller } = await import('../public/util.js');
const tick = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

test('bấm nhanh hai lần thì việc chỉ chạy một lần, xong rồi mới bấm lại được', async () => {
  let runs = 0;
  let finish;
  const b = h('button', { onclick: () => { runs += 1; return new Promise((ok, no) => { finish = no; }); } });
  b.click(); b.click();
  assert.equal(runs, 1);
  finish(new Error('mất mạng')); await tick();
  b.click();
  assert.equal(runs, 2, 'lỗi rồi thì bấm lại được');

  // Việc dẫn sang trang khác: nút còn trên màn hình một lúc nữa cũng không chạy lại.
  let made = 0;
  const go = h('button', { onclick: async () => { made += 1; await tick(1); location.hash = `#/request/${made}`; } });
  go.click(); await tick(20); go.click(); await tick(20);
  assert.equal(made, 1);

  // Việc xong ngay (cộng, trừ số lượng) thì bấm bao nhiêu tính bấy nhiêu.
  let n = 0;
  const plus = h('button', { onclick: () => { n += 1; } });
  plus.click(); plus.click(); plus.click();
  assert.equal(n, 3);
});

test('đóng cửa sổ chọn file mà không chọn gì thì vẫn có trả lời', async () => {
  let input;
  document.createElement = () => { input = make(); input.click = () => {}; return input; };
  const one = chooseFile();
  input.dispatchEvent(new Event('cancel'));
  assert.equal(await one, undefined);
  const many = chooseFile('.xlsx', { multiple: true });
  input.dispatchEvent(new Event('cancel'));
  assert.deepEqual(await many, []);
});

test('món không có ảnh: Thủ kho thấy chữ "Không có ảnh", kể cả khi file ảnh không còn; vai trò khác như cũ', () => {
  const old = document.createElement;
  const node = (tag) => ({ tag, kids: [], append(...x) { this.kids.push(...x); }, setAttribute() {}, replaceWith(x) { this.now = x; }, addEventListener(k, f) { this[k] = f; } });
  document.createElement = node;
  document.createElementNS = (_, tag) => node(tag);
  const all = (n) => [n, ...(n.kids || []).flatMap(all)];
  const says = (n) => all(n).some((x) => (typeof x === 'string' ? x : x.textContent || '').includes('Không có ảnh'));
  try {
    assert.equal(says(thumb('', '', 'Aptomat')), false);
    caller.saysNoImage = () => true;
    for (const name of ['', 'Aptomat']) assert.equal(says(thumb('', '', name)), true);
    const real = thumb('co-anh.jpg', '', 'Aptomat');
    assert.equal(says(real), false, 'có ảnh thì hiện ảnh');
    const img = all(real).find((x) => x.tag === 'img');
    (img.error || img.onerror)();
    assert.equal(says(real.now), true, 'ảnh tải không được');
  } finally { document.createElement = old; delete document.createElementNS; caller.saysNoImage = () => false; }
});
