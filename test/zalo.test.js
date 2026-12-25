import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { ME, PNG, TOKEN, addMoons, byCode, open, wait } from './fixtures/zalo-app.js';
import { splitText } from '../lib/zalo.js';
import { readChange, readCode, readFind, readPick, readQty, readRemove, readSwap } from '../lib/zalo-words.js';
import { readOrder } from '../lib/zalo-order.js';
import { readAsk } from '../lib/zalo-ask.js';

test('Zalo: khóa sai thì không lưu, khóa đúng thì không bao giờ trả về trình duyệt', async () => {
  const { z, call, close } = await open();
  try {
    assert.equal((await call('GET', '/api/zalo')).data.ready, false);
    const bad = await call('PUT', '/api/zalo', { key: '999:khoa-sai-hoan-toan' });
    assert.equal(bad.status, 400);
    assert.equal(JSON.stringify(bad.data).includes('khoa-sai'), false);
    assert.equal((await call('PUT', '/api/zalo', { key: 'a b/../c' })).status, 400);
    z.hook = 'https://he-thong-khac.example';
    assert.equal((await call('PUT', '/api/zalo', { key: TOKEN })).status, 409);
    z.hook = '';
    const { data } = await call('PUT', '/api/zalo', { key: TOKEN });
    assert.deepEqual([data.ready, data.bot, data.owner], [true, 'Bot Mua Hàng', null]);
    assert.equal(JSON.stringify(data).includes('bi-mat'), false);
    assert.equal((await call('PUT', '/api/zalo', { key: '' })).data.ready, false);
  } finally { await close(); }
});

test('Zalo: chỉ ghép tài khoản nhắn đúng mã, người lạ và nhóm bị bỏ qua', async () => {
  const { z, call, say, ai, close } = await open();
  try {
    say({ reply: 'Chào.' });
    await call('PUT', '/api/zalo', { key: TOKEN });
    await z.tell('đặt 2 aptomat', { from: { id: 'la', display_name: 'Lạ' }, count: 0 });
    const { data } = await call('POST', '/api/zalo/pair', { header: { requester: 'Anh Kỹ', la: 'x' } });
    assert.match(data.pairing.code, /^\d{6}$/);
    const wrong = data.pairing.code === '111111' ? '222222' : '111111';
    await z.tell(wrong, { from: { id: 'la' }, count: 0 });
    await z.tell(data.pairing.code, { from: { id: 'nhom' }, chat: 'GROUP', count: 0 });
    await wait(80);
    assert.equal((await call('GET', '/api/zalo')).data.owner, null);
    assert.equal(z.sent.length, 0);
    assert.match(await z.tell(` ${data.pairing.code.slice(0, 3)} ${data.pairing.code.slice(3)}`), /Đã ghép/);
    const now = (await call('GET', '/api/zalo')).data;
    assert.deepEqual([now.owner.name, now.owner.header, now.pairing], ['Nhất', { requester: 'Anh Kỹ' }, null]);
    // Mã đã dùng thì người khác nhắn lại cũng vô ích.
    await z.tell(data.pairing.code, { from: { id: 'la' }, count: 0 });
    await z.tell('đồng ý', { from: { id: 'la' }, count: 0 });
    await wait(80);
    assert.equal(z.sent.length, 1);
    assert.equal(ai.inputs.length, 0);
    assert.equal((await call('GET', '/api/zalo')).data.owner.name, 'Nhất');
    // Đoán mã nhiều lần thì mã bị hủy.
    const again = (await call('POST', '/api/zalo/pair', {})).data.pairing.code;
    for (let i = 0; i < 10; i += 1) await z.tell(String((Number(again) + 1 + i) % 1e6).padStart(6, '0'), { from: { id: 'la' }, count: 0 });
    await wait(150);
    const voided = (await call('GET', '/api/zalo')).data;
    assert.equal(voided.pairing, null);
    assert.match(voided.error, /quá nhiều mã sai/);
  } finally { await close(); }
});

test('Zalo: nhắn món, xem nháp, đồng ý, nhận file Excel đúng form và đúng tên', async () => {
  const { z, call, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    const { v } = await byCode(call, 'A9F74210');
    const draft = await z.tell('Dự án Máy đóng gói, PO 12345: 2 aptomat A9F74210, 5 van khí SMC, cần ngày 30/12');
    assert.match(draft, /^Phiếu nháp cho dự án Máy đóng gói \(dự án mới\), cần ngày 30\/12, PO 12345:\n1\. 2 cái Aptomat Schneider A9F74210 .*\n2\. 5 cái Van khí SMC \(danh mục chưa có\)\nMón chưa có mã/);
    assert.match(draft, /Nhắn "đồng ý" là tôi ghi phiếu và gửi file Excel\.$/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0, 'chưa đồng ý thì chưa ghi');
    await z.tell('Đồng ý!');
    const [f] = z.files;
    const { data: [r] } = await call('GET', '/api/requests');
    const { data: full } = await call('GET', `/api/requests/${r.id}`);
    const [y, m, d] = full.header.date.split('-');
    assert.deepEqual([f.to, f.name, f.own], [ME.id, `DNMH ${d}${m}${y.slice(2)} Máy đóng gói PO12345.xlsx`, f.name]);
    assert.match(f.caption, new RegExp(`^Xong phiếu #${r.id}, dự án Máy đóng gói \\(vừa tạo\\)\\. Đưa người mua rồi thì nhắn "gửi mua hàng"`));
    assert.deepEqual([full.header.project, full.header.requester, full.header.department, full.header.deliveryDate.slice(5), full.header.type, Boolean(full.sentAt)], ['Máy đóng gói', 'Anh Kỹ', 'Điện', '12-30', 'Mua theo dự án', false]);
    assert.deepEqual(full.lines.map((l) => [l.name, l.code, l.qty, l.variantId, Boolean(l.sid)]), [['Aptomat', 'A9F74210', 2, v.id, true], ['Van khí SMC', '', 5, null, false]]);
    // File gửi qua Zalo phải đọc lại được và là form không có giá.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(f.data);
    const words = [];
    wb.worksheets[0].eachRow((row) => row.eachCell((c) => words.push(String(c.value ?? ''))));
    assert.ok(words.includes('A9F74210') && words.some((t) => t.includes('PHIẾU ĐỀ NGHỊ')));
    assert.equal(words.some((t) => /Đơn giá/.test(t)), false);
    // Câu app tự đọc được thì không có gì gửi sang AI.
    assert.equal(ai.inputs.length, 0);
    // Đồng ý lần nữa không tạo thêm phiếu; xin lại file thì gửi lại.
    assert.match(await z.tell('đồng ý'), /Phiếu vừa rồi đã ghi xong/);
    await z.tell('gửi lại file');
    await z.tell(`gửi file phiếu ${r.id}`);
    assert.equal(z.files.length, 3);
    assert.match(await z.tell('gửi file phiếu 999'), /Không có phiếu #999/);
    assert.equal((await call('GET', '/api/requests')).data.length, 1);
  } finally { await close(); }
});

test('Zalo: chọn số, lọc, đổi ý, tin gửi trước bản nháp mới', async () => {
  const { z, call, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await call('POST', '/api/devices', { name: 'Biến áp thử', unit: 'Cái', variants: [{ brand: 'Hãng A', code: 'BA-100', spec: '100VA' }, { brand: 'Hãng B', code: 'BA-200', spec: '200VA' }] });
    await join();
    assert.match(await z.tell('đặt 3 biến áp thử'), /^Biến áp thử có 2 loại, bạn lấy số mấy\?\n1\. .*BA-100.*\n2\. .*BA-200.*\n\(Mấy mã này chưa có ảnh trong app\.\)\nKhông có loại đúng/s);
    assert.match(await z.tell('ok'), /nhắn số từ 1 đến 2/);
    assert.match(await z.tell('9'), /nhắn số từ 1 đến 2/);
    assert.match(await z.tell('lấy cái thứ 2'), /1\. 3 cái Biến áp thử Hãng B BA-200/);
    assert.match(await z.tell('thêm 3 cái nữa'), /1\. 6 cái .*BA-200/);
    assert.match(await z.tell('lấy cái thứ 1'), /1\. 6 cái .*BA-100/);
    assert.match(await z.tell('à lấy cái thứ 2'), /1\. 6 cái .*BA-200/);
    // Dự án mới thì hỏi lại một lần rồi mới tạo.
    assert.match(await z.tell('Máy B'), /^Chưa có dự án "Máy B" nên tôi sẽ tạo mới\. Nhắn "đồng ý"/);
    assert.match(await z.tell('cần hàng ngày 5/1 nha'), /^Phiếu nháp cho dự án Máy B \(dự án mới\), cần ngày 05\/01:/);
    assert.match(await z.tell('đồng ý', { date: z.now - 5000 }), /vừa được sửa, bạn xem lại/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
    assert.match(await z.tell('bỏ'), /chưa ghi gì/);
    assert.match(await z.tell('đồng ý'), /Không có phiếu nháp nào/);
    assert.equal((await call('GET', '/api/requests')).data.length, 0);
    assert.equal(ai.inputs.length, 0);
  } finally { await close(); }
});

test('Zalo: mua cả bộ, lọc theo công suất và phanh, bỏ rồi thêm cáp, thêm bộ nữa thì cộng dồn', async () => {
  const { z, call, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await addMoons(call);
    await call('POST', '/api/projects', { name: 'Máy A' });
    await join();
    const ask = await z.tell('mua 1 bộ driver và động cơ moon');
    assert.match(ask, /có 3 loại, bạn lấy số mấy\?/);
    assert.match(ask, /1\. Servo MOONS 400W có phanh: THU-M400 \+ THU-D400 \+ cáp/);
    assert.match(ask, /Lọc nhanh: 400W, 750W, có phanh, không phanh/);
    assert.match(await z.tell('loại 750w'), /có 2 loại.*THU-M750.*THU-M751/s);
    assert.match(await z.tell('ko phanh'), /1\. 1 bộ servo MOONS 750W không phanh\n   • .*THU-M751.*\n   • .*THU-D750.*\n   • .*THU-C1/);
    assert.match(await z.tell('đổi sang loại có phanh'), /1 bộ servo MOONS 750W có phanh\n   • .*THU-M750/);
    assert.equal(/THU-C1/.test(await z.tell('bỏ cáp')), false);
    assert.match(await z.tell('thêm cáp'), /THU-C1/);
    assert.match(await z.tell('lấy 2 bộ'), /1\. 2 bộ servo/);
    await z.tell('máy a');
    const { data: [r] } = await call('GET', '/api/requests');
    const lines = async () => (await call('GET', `/api/requests/${r.id}`)).data.lines;
    const got = await lines();
    assert.deepEqual(got.map((l) => [l.code, l.qty, Boolean(l.lead), l.set === got[0].set && Boolean(l.set)]), [['THU-M750', 2, true, true], ['THU-D750', 2, false, true], ['THU-C1', 2, false, true]]);
    assert.match(await z.tell('thêm 1 bộ nữa'), /^Thêm vào phiếu #\d+:\n1\. 1 bộ servo MOONS 750W có phanh/);
    await z.tell('đồng ý');
    assert.deepEqual((await lines()).map((l) => [l.code, l.qty]), [['THU-M750', 3], ['THU-D750', 3], ['THU-C1', 3]]);
    assert.equal(ai.inputs.length, 0);
  } finally { await close(); }
});

test('Zalo: cặp động cơ và driver chưa ghi trong danh mục thì nói rõ, chỉ nhớ khi người dùng bảo nhớ', async () => {
  const { z, call, join, close } = await open();
  try {
    for (const [name, codes] of [['Động cơ servo thử', ['THU-MA']], ['Driver servo thử', ['THU-DA', 'THU-DB']]]) await call('POST', '/api/devices', { name, unit: 'Cái', variants: codes.map((code) => ({ brand: 'MOONS', code, spec: '' })) });
    await join();
    const ask = await z.tell('1 bộ driver và động cơ moon');
    // Món đã rõ thì nói trước, rồi mới hỏi món còn lại; loại nào ra loại đó.
    assert.match(ask, /^Động cơ MOONS tôi lấy THU-MA\.\nDriver MOONS có 2 loại, bạn lấy số mấy\?\n1\. .*THU-DA.*\n2\. .*THU-DB/);
    const draft = await z.tell('số 2');
    assert.match(draft, /1 bộ servo MOONS\n   • .*THU-MA\n   • .*THU-DB\n   Danh mục chưa ghi hai mã này đi với nhau/);
    await z.tell('ok');
    assert.match(z.files[0].caption, /Muốn app nhớ THU-MA đi với THU-DB là một bộ thì nhắn "nhớ"/);
    const mates = async () => (await byCode(call, 'THU-MA')).v.mates || {};
    assert.deepEqual(await mates(), {}, 'chưa bảo nhớ thì danh mục giữ nguyên');
    assert.match(await z.tell('nhớ'), /^Đã nhớ\. Lần sau mua bộ có THU-MA, tôi lấy kèm THU-DB\./);
    assert.equal((await mates()).Driver, (await byCode(call, 'THU-DB')).v.sid);
    assert.equal(/chưa ghi hai mã này/.test(await z.tell('1 bộ servo moons')), false);
  } finally { await close(); }
});

test('Zalo: hãng chưa có trong danh mục thì nói rõ, đưa loại của hãng khác, cho tự gõ mã', async () => {
  const { z, call, join, close } = await open();
  try {
    await join();
    const ask = await z.tell('dat 1 bo driver va dong co yaskawa');
    assert.match(ask, /Danh mục chưa có hãng Yaskawa\. Hàng tương tự đang có:/);
    assert.match(await z.tell('0'), /mã động cơ và mã driver/);
    assert.match(await z.tell('SM-THU-01, SD-THU-02'), /1 bộ servo Yaskawa\n   • Động cơ servo SM-THU-01\n   • Driver servo SD-THU-02/);
    await z.tell('chốt');
    const { data: [r] } = await call('GET', '/api/requests');
    assert.deepEqual((await call('GET', `/api/requests/${r.id}`)).data.lines.map((l) => [l.code, l.brand, l.qty, l.variantId, Boolean(l.set)]), [['SM-THU-01', 'Yaskawa', 1, null, true], ['SD-THU-02', 'Yaskawa', 1, null, true]]);
  } finally { await close(); }
});

test('Zalo: gửi kèm ảnh của từng mã, món hay mua và mã đã mua trong dự án đứng trước; tắt ảnh được', async () => {
  const { z, call, join, close } = await open();
  try {
    const { data } = await call('GET', '/api/catalog');
    const [one, two] = [...new Set(data.flatMap((d) => d.variants.map((v) => v.image)).filter(Boolean))];
    await call('POST', '/api/devices', { name: 'Biến áp thử', unit: 'Cái', variants: [{ brand: 'Hãng A', code: 'BA-100', image: one }, { brand: 'Hãng A', code: 'BA-150', image: one }, { brand: 'Hãng B', code: 'BA-200', image: two }] });
    const { d, v } = await byCode(call, 'BA-200');
    await call('POST', '/api/requests', { header: { project: 'Máy Bí Mật' }, lines: [{ name: d.name, code: v.code, brand: v.brand, variantId: v.id, deviceId: d.id, qty: 1 }] });
    await join();
    assert.match(await z.tell('dự án Máy Bí Mật 2 biến áp thử'), /1\. .*BA-200.*, đã mua trong dự án này/);
    assert.deepEqual(z.photos.map((p) => p.caption), ['1. Hãng B BA-200', '2, 3. Hãng A BA-100, BA-150'], 'món chung ảnh gửi một lần');
    assert.ok(z.photos.every((p) => p.before === z.sent.length - 1), 'ảnh tới trước câu hỏi');
    // Lọc bớt rồi hỏi lại thì không gửi lại ảnh.
    await z.tell('hãng a');
    assert.equal(z.photos.length, 2);
    await z.tell('bỏ');
    assert.equal((await call('PUT', '/api/zalo/photos', { on: false })).data.photos, false);
    await z.tell('1 biến áp thử');
    assert.equal(z.photos.length, 2);
    // Gửi ảnh lỗi thì vẫn hỏi được bằng chữ và nói lý do.
    await z.tell('bỏ');
    await call('PUT', '/api/zalo/photos', { on: true });
    z.fail.sendPhoto = 424;
    assert.match(await z.tell('1 biến áp thử'), /bạn lấy số mấy.*Không gửi được ảnh/s);
  } finally { await close(); }
});

test('Zalo: đọc ảnh tem rồi luôn hỏi lại; mã lạ thì ghi đúng mã đọc được', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    say({ codes: ['A9F74210'], brand: 'Schneider', name: 'Aptomat' });
    const ask = await z.tell('lấy 3 cái này', { event: 'message.image.received', photo: 'https://anh-zalo.example/a.png' });
    assert.match(ask, /^Trên ảnh tôi đọc được Schneider A9F74210\.\n\nMã A9F74210 là mã này phải không\?/);
    assert.equal(ai.inputs[0][1].type, 'image');
    assert.equal(Buffer.from(ai.inputs[0][1].data, 'base64').equals(PNG), true);
    assert.match(await z.tell('đúng rồi'), /1\. 3 cái Aptomat Schneider A9F74210/);
    say({ codes: ['LA-777-X'], brand: 'Hãng lạ', name: 'Cảm biến' });
    assert.match(await z.tell('', { event: 'message.image.received', photo: 'https://anh-zalo.example/b.png' }), /Đọc sai thì bạn nhắn lại mã đúng\..*Bạn cần mấy cái/s);
    assert.match(await z.tell('2'), /2\. 2 cái Cảm biến Hãng lạ LA-777-X \(danh mục chưa có mã này\)/);
    say({ codes: [], brand: '', name: '' });
    assert.match(await z.tell('', { event: 'message.image.received', photo: 'https://anh-zalo.example/c.png' }), /không đọc được mã nào/);
    const logs = (await call('GET', '/api/ai/log')).data;
    assert.ok(logs.some((l) => l.sent[0]?.what === 'photo'));
  } finally { await close(); }
});

test('Zalo: AI chỉ nhận câu nhắn, hai tin trước và phiếu nháp; thêm bớt gì ngoài lời người dùng đều bị bỏ', async () => {
  const { z, call, say, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await call('POST', '/api/projects', { name: 'Máy Bí Mật' });
    await join();
    say({ intent: 'order', items: [{ want: 'ông rờ le lô gô xịn xịn chừng hai con', type: 'rơ le', brand: 'Panasonic', spec: '48V', code: 'MA-BIA-999', qty: 700 }] });
    const text = 'bốc cho cái ông rờ le lô gô xịn xịn chừng hai con xem nào';
    const out = await z.tell(text);
    assert.equal(ai.inputs.length, 1);
    assert.doesNotMatch(out, /BIA|Panasonic|48V|700/);
    assert.match(ai.inputs[0], new RegExp(text));
    assert.doesNotMatch(ai.inputs[0], /Máy Bí Mật|A9F74210|khoa-bot/);
    const [log] = (await call('GET', '/api/ai/log')).data;
    assert.deepEqual([log.sent.map((s) => s.label), log.note], [['Câu nhắn Zalo'], 'Qua Zalo']);
    // AI không trả lời được thì app tự đọc, không thì nói rõ và chỉ cách nhắn.
    await z.tell('bỏ');
    say(new Response('{}', { status: 429 }));
    assert.match(await z.tell('nghĩ giúp tôi cần gì cho tủ điện'), /chưa hiểu.*hết lượt AI.*2 aptomat 10A/s);
    assert.match(await z.tell('kiếm mấy con rơ le omron dùng cho tủ kia ấy, tôi cần 2 aptomat 2p 10a'), /./);
  } finally { await close(); }
});

test('Zalo: thêm vào phiếu đã có thì cộng dồn món trùng, giữ giá, gửi lại file mới', async () => {
  const { z, call, join, close } = await open();
  try {
    const { d, v } = await byCode(call, 'A9F74210');
    const { data: r } = await call('POST', '/api/requests', { header: { project: 'Máy A', title: 'Tủ chính' }, lines: [{ name: d.name, code: v.code, brand: v.brand, spec: v.spec, variantId: v.id, deviceId: d.id, qty: 3, price: 5000 }] });
    await join();
    assert.match(await z.tell(`thêm 2 aptomat A9F74210 vào phiếu ${r.id}`), /^Thêm vào phiếu Tủ chính:\n1\. 2 cái Aptomat/);
    await z.tell('đồng ý');
    const { data: full } = await call('GET', `/api/requests/${r.id}`);
    assert.deepEqual(full.lines.map((l) => [l.code, l.qty, l.price]), [['A9F74210', 5, 5000]]);
    assert.match(z.files[0].caption, /^Đã thêm 1 món vào phiếu Tủ chính/);
    assert.match(await z.tell('thêm 2 aptomat A9F74210 vào phiếu 999'), /Không có phiếu #999/);
  } finally { await close(); }
});

test('Zalo: hỏi giá đã mua và tồn kho thì app tự trả lời từ dữ liệu của mình', async () => {
  const { z, call, ai, join, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    const { d, v } = await byCode(call, 'A9F74210');
    await join();
    assert.match(await z.tell('giá A9F74210'), /Chưa phiếu nào ghi giá/);
    await call('POST', '/api/requests', { header: { project: 'Máy A' }, lines: [{ name: d.name, code: v.code, brand: v.brand, variantId: v.id, deviceId: d.id, qty: 3, price: 215000 }] });
    assert.match(await z.tell('giá A9F74210'), /215\.000/);
    assert.match(await z.tell('tồn kho rơ le'), /chưa đọc được tồn kho/);
    assert.match(await z.tell('có hàng siemens không'), /chưa có hãng Siemens/);
    assert.equal(ai.inputs.length, 0);
  } finally { await close(); }
});

test('Zalo: lỗi AI, lỗi gửi file, tin không phải chữ, tin trùng đều có câu trả lời rõ', async () => {
  const { z, call, join, close } = await open();
  try {
    await join();
    assert.match(await z.tell('nghĩ giúp tôi cần gì cho tủ điện'), /Chưa có khóa AI.*dán khóa/s);
    assert.match(await z.tell(null, { event: 'message.image.received' }), /chỉ đọc được chữ và ảnh/);
    assert.match(await z.tell(null, { event: 'message.unsupported.received' }), /Zalo không chuyển nội dung/);
    assert.match(await z.tell('xin chào'), /Ví dụ/);
    const count = z.sent.length;
    await z.tell('đặt 2 van khí', { id: 'trung' });
    await z.tell('đặt 2 van khí', { id: 'trung', count: 0 });
    await wait(80);
    assert.equal(z.sent.length, count + 1);
    z.fail.sendFile = 429;
    assert.match(await z.tell('đồng ý'), /^Xong phiếu.*file Excel chưa gửi được: Bot đã hết hạn mức.*gửi lại file/s);
    z.fail = {};
    await z.tell('gửi lại file');
    assert.equal(z.files.length, 1);
    // Mất mạng rồi có lại thì tự nối tiếp.
    z.fail.getUpdates = 503;
    await wait(700);
    assert.match((await call('GET', '/api/zalo')).data.error, /bảo trì/);
    z.fail = {};
    assert.match(await z.tell('hi'), /Ví dụ/);
    assert.equal((await call('GET', '/api/zalo')).data.error, '');
  } finally { await close(); }
});

test('Zalo: khóa bot không vào bản sao lưu; bật đăng nhập thì bot theo quyền tài khoản đã ghép', async () => {
  const { z, call, say, join, dataDir, close } = await open();
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    await call('POST', '/api/backups', {});
    const dir = path.join(dataDir, 'backups');
    for (const f of readdirSync(dir)) assert.equal(readFileSync(path.join(dir, f)).includes('khoa-bot-rat-bi-mat'), false);
    await call('POST', '/api/auth/setup', { name: 'Quản trị', username: 'admin', password: 'mat-khau-dai-1' });
    assert.match(await z.tell('có gì mới'), /ghép lại tài khoản/);
    await join();
    say({ intent: 'other' });
    assert.match(await z.tell('có gì mới'), /chưa làm được/);
    const [log] = (await call('GET', '/api/ai/log')).data;
    assert.equal(log.by, 'Quản trị');
  } finally { await close(); }
});

test('Zalo: hỏi hàng đã về, trễ, chưa đặt thì app tự trả lời, không gửi gì sang AI; nhắc sáng mặc định tắt', async () => {
  let now = new Date();
  now.setHours(7, 0, 0, 0);
  const { z, call, say, ai, join, close } = await open({ clock: () => now.getTime() });
  try {
    await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
    await join();
    assert.match(await z.tell('món nào trễ?'), /Không món nào trễ/);
    const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
    const { data: r } = await call('POST', '/api/requests', { header: { project: 'Máy A', title: 'Tủ chính', deliveryDate: day(-4) }, lines: [
      { name: 'Aptomat', brand: 'Schneider', code: 'APT-1', unit: 'Cái', qty: 5 }, { name: 'Cảm biến', brand: 'Omron', code: 'CB-2', unit: 'Cái', qty: 2, note: 'Đã đặt', deliveryDate: day(2) }, { name: 'Van khí', code: 'VK-3', qty: 4, issued: 3, actualDate: day(-1), deliveryDate: day(30) }] });
    assert.match(await z.tell('phiếu nào chưa đặt'), /Có 1 phiếu đang soạn/);
    await call('POST', `/api/requests/${r.id}/send`, { on: true, version: r.version });
    const late = await z.tell('Món nào trễ?');
    assert.match(late, /Đang trễ hẹn \(1\):\n• Aptomat · Schneider · APT-1: thiếu 5 Cái, hẹn .* \(trễ 4 ngày\), phiếu #\d+, chưa đặt/);
    assert.match(late, /Đến hẹn trong 3 ngày \(1\):\n• Cảm biến · Omron · CB-2/);
    assert.match(await z.tell('dự án Máy A trễ gì'), /Đang trễ hẹn \(1\)/);
    assert.match(await z.tell('dự án Máy B trễ gì'), /Không thấy món nào khớp "may b"/);
    assert.match(await z.tell('hàng nào đã về'), /Đã về trong 14 ngày qua \(1\):\n• Van khí · VK-3: về 3\/4 ngày/);
    assert.match(await z.tell('cảm biến omron về chưa'), /^Đang chờ về \(1\):\n• Cảm biến/);
    assert.match(await z.tell('aptomat về chưa'), /^Chưa đặt \(1\)/);
    assert.match(await z.tell('phiếu nào chưa đặt'), /Phiếu còn món chưa đặt \(1\):\n• Phiếu Tủ chính \(#\d+\), Máy A: 1 món/);
    assert.match(await z.tell('biến tần về chưa'), /Không thấy món nào khớp "bien tan"/);
    assert.equal(ai.inputs.length, 0);
    const count = z.sent.length;
    await wait(150);
    assert.equal(z.sent.length, count, 'chưa bật thì không tự nhắn');
    assert.equal((await call('PUT', '/api/zalo/morning', { on: true })).data.morning, true);
    await wait(150);
    assert.equal(z.sent.length, count, 'chưa tới 8 giờ');
    now = new Date(now.getTime() + 2 * 36e5);
    await wait(250);
    assert.equal(z.sent.length, count + 1, 'mỗi ngày một tin');
    assert.match(z.sent.at(-1).text, /Nhắc hàng hôm nay.*Aptomat/s);
  } finally { await close(); }
});

test('Zalo: phân biệt câu hỏi với câu đặt hàng', () => {
  for (const x of ['đặt 2 aptomat hàng chưa về', 'thêm 2 van vì chưa đặt', 'mua 5 rơ le', 'dự án Máy A: 2 aptomat']) assert.equal(readAsk(x), null, x);
  assert.deepEqual([readAsk('phiếu 12 về chưa').request, readAsk('phiếu 12 về chưa').words], [12, []]);
  assert.deepEqual(readAsk('Dự án Máy A trễ gì').words, ['may', 'a']);
  assert.deepEqual(readAsk('hàng nào trễ ạ').words, []);
  assert.deepEqual(readAsk('hàng Omron trễ không?').words, ['omron']);
});

test('Zalo: chia tin dài theo dòng, đọc câu trả lời ngắn', () => {
  const long = Array.from({ length: 200 }, (_, i) => `Dòng ${i} ${'x'.repeat(40)}`).join('\n');
  const parts = splitText(long);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 1900));
  assert.equal(parts.join('\n'), long);
  assert.ok(splitText('y'.repeat(5000)).every((p) => p.length <= 1900));
  const at = (t) => readPick(t)?.at ?? null;
  for (const [t, n] of [['2', 1], ['lấy cái thứ 2', 1], ['cái đầu tiên', 0], ['cai cuoi', -1], ['không, lấy cái 3', 2], ['cái thứ hai', 1], ['2 cái', null], ['750W', null], ['bỏ món 2', null], ['bộ 2', 1]]) assert.equal(at(t), n, t);
  assert.equal(readPick('số 2, 3 cái').qty, 3);
  for (const [t, n] of [['5', 5], ['2 cái', 2], ['lấy 5 bộ thôi', 5], ['hai bộ', 2], ['1,5 mét', 1.5], ['750W', 0], ['5 nút nhấn', 0]]) assert.equal(readQty(t)?.qty || 0, n, t);
  assert.deepEqual([readChange('thêm 3 cái nữa'), readChange('bớt 1'), readChange('thêm 3 rơ le')], [3, -1, 0]);
  assert.deepEqual([readRemove('bỏ món 2'), readRemove('bỏ món này'), readRemove('bỏ qua')], [{ at: 1 }, { focus: true }, null]);
  assert.deepEqual([readSwap('đổi sang loại có phanh'), readSwap('lay loai 750w'), readSwap('có phanh')], ['có phanh', '750w', '']);
  for (const [t, code] of [['mã là A9F74210', 'A9F74210'], ['my2n dc24', 'my2n dc24'], ['loai 2 cuc 10a', ''], ['750W', ''], ['động cơ SM06', 'SM06'], ['không có loại nào', '']]) assert.equal(readCode(t), code, t);
  assert.equal(readCode('động cơ SM0602', { strict: true }), '');
});

test('Zalo: app tự đọc câu đặt hàng thành món, số lượng, dự án, ngày, PO', () => {
  const read = (t) => readOrder(t, '2026-12-25');
  const items = (t) => read(t)?.items.map((x) => [x.qty, x.name]);
  assert.deepEqual(items('Dự án Máy A: 2 aptomat 2 cực, 5 nút nhấn đỏ'), [[2, 'aptomat 2 cực'], [5, 'nút nhấn đỏ']]);
  assert.deepEqual(items('mua 1 bộ driver và động cơ moons'), [[1, 'driver và động cơ moons']], 'một bộ, không phải hai món');
  assert.deepEqual(items('3 rơ le kèm đế'), [[3, 'rơ le'], [3, 'đế rơ le']]);
  assert.deepEqual(items('mỗi loại 2 cái nút nhấn đỏ và vàng'), [[2, 'nút nhấn đỏ'], [2, 'nút nhấn vàng']]);
  assert.deepEqual(items('2 cuộn dây đỏ và 3 cuộn đen'), [[2, 'dây đỏ'], [3, 'dây đen']]);
  assert.deepEqual(items('Mua 2 LC1D25M7 + 3 A9F74210'), [[2, 'LC1D25M7'], [3, 'A9F74210']]);
  const all = read('2 contactor cho dự án Lò sấy, PO 778, cần trước ngày 5/1');
  assert.deepEqual([all.project, all.contract, all.due, all.items.length], ['Lò sấy', '778', '2027-01-05', 1]);
  assert.equal(read('thêm 2 rơ le vào phiếu 12').request, 12);
  assert.equal(read('món nào trễ?'), null);
  assert.equal(read('hôm nay trời đẹp'), null);
});

test('Zalo: nhận ra câu hỏi danh mục, giá, tồn kho', () => {
  assert.deepEqual(['có những loại rơ le nào?', 'giá aptomat', 'tồn kho rơ le', 'mua 2 rơ le', 'xem mấy loại aptomat'].map((t) => readFind(t)?.kind), ['find', 'price', 'stock', undefined, 'find']);
});
