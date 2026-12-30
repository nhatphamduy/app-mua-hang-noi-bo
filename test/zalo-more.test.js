// Các việc ngoài đặt hàng mới qua Zalo: mua lại, hàng về, nhớ cách gọi, xem phiếu, giữ phiếu nháp. App chạy thật, Zalo giả, không dùng AI trừ khi ghi rõ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byCode, open, wait } from './fixtures/zalo-app.js';
import { readTable } from '../lib/zalo-table.js';
import { tidy, readArrival, readInfo, readNick, readRepeat, readReplace, splitProjects } from '../lib/zalo-read.js';

const SHEET = 'MÃ SẢN PHẨM,TÊN SẢN PHẨM,HÃNG,ĐƠN VỊ,SỐ LƯỢNG NHẬP,SỐ LƯỢNG SAU KHI XUẤT\nLC1D25M7,Contactor,Schneider,Cái,9,5\n';
const use = async (work, opts) => {
  const x = await open(opts);
  try {
    for (const name of ['Máy A', 'Máy đóng gói']) await x.call('POST', '/api/projects', { name });
    await x.join();
    x.lines = async (id) => (await x.call('GET', `/api/requests/${id}`)).data.lines;
    /** Nhắn lần lượt, trả về câu trả lời cuối (chữ hoặc lời kèm file). */
    x.talk = async (...list) => { let last = ''; for (const t of list) { const [s, f] = [x.z.sent.length, x.z.files.length]; await x.z.tell(t); await wait(30); last = [...x.z.files.slice(f).map((y) => y.caption), ...x.z.sent.slice(s).map((y) => y.text)].join('\n'); } return last; };
    await work(x);
  } finally { await x.close(); }
};

test('Zalo: mua lại theo phiếu cũ, đổi dự án, nhân số lượng, giữ cả bộ', () => use(async ({ talk, lines, call }) => {
  await talk('1 bộ servo 750W có phanh, 2 contactor, 3 van khí SMC, dự án máy a', 'ok');
  assert.match(await talk('mua lại như phiếu 1 cho máy đóng gói gấp đôi'), /^Theo phiếu #1 của Máy A, số lượng nhân 2\.\n\nPhiếu nháp cho dự án Máy đóng gói:\n1\. 2 bộ servo/);
  await talk('ok');
  assert.deepEqual((await lines(2)).map((l) => [l.code, l.qty, Boolean(l.set)]), (await lines(1)).map((l) => [l.code, l.qty * 2, Boolean(l.set)]));
  assert.equal((await call('GET', '/api/requests/2')).data.header.project, 'Máy đóng gói');
  assert.match(await talk('như phiếu trước'), /^Theo phiếu #2/);
  await talk('bỏ');
  assert.match(await talk('đặt lại phiếu của máy a'), /^Theo phiếu #1 của Máy A/);
  await talk('bỏ');
  assert.match(await talk('mua lại đơn hôm qua'), /không có phiếu nào/);
  assert.match(await talk('mua lại phiếu 99'), /Không có phiếu #99/);
}));

test('Zalo: nhắc món kho còn, món đang chờ ở phiếu khác, món dự án vừa mua; lấy kho được', () => use(async ({ talk, lines, call }) => {
  await call('POST', '/api/stocks', { name: 'Kho thử', link: `https://docs.google.com/spreadsheets/d/${'a'.repeat(30)}/edit#gid=0` });
  const draft = await talk('3 contactor, 2 aptomat 2p 10a cho máy a');
  assert.match(draft, /Contactor.*\n {3}Kho còn \d+, lấy kho thì nhắn "lấy kho"\.\n2\. 2 cái Aptomat [^\n]*\n\n/);
  assert.match(await talk('lấy kho'), /1\. 3 cái Contactor .*, lấy kho\n2\. 2 cái Aptomat/);
  assert.doesNotMatch(await talk('thôi không lấy kho nữa'), /, lấy kho\n/);
  await talk('contactor lấy kho', 'ok');
  assert.deepEqual((await lines(1)).map((l) => [l.code, l.note]), [['LC1D25M7', 'Tồn kho'], ['A9F74210', '']]);
  await talk('gửi mua hàng');
  assert.match(await talk('1 aptomat 2p 10a cho máy đóng gói'), /\n {3}Phiếu #1 \(Máy A\) còn chờ 2\./);
}, { sheet: SHEET }));

test('Zalo: ghi hàng về và đã nhận bằng tin nhắn, đồng ý mới ghi, hoàn tác được', () => use(async ({ talk, lines, call }) => {
  await talk('2 contactor, 3 aptomat 2p 10a, dự án máy a', 'ok');
  assert.match(await talk('nhận đủ phiếu 1'), /đang soạn, chưa gửi mua hàng/);
  assert.match(await talk('gửi mua hàng'), /App không tự nhắn cho ai/);
  const issued = async () => (await lines(1)).map((l) => l.issued);
  const got = async () => { const { data } = await call('GET', '/api/requests/1'); return data.lines.map((l) => data.receipts[l.uid]?.qty || 0); };
  assert.match(await talk('đã nhận 1 aptomat'), /^Ghi hàng về và đã nhận hôm nay:\n• 1 cái Aptomat A9F74210, phiếu #1 \(Máy A\), còn thiếu 2\nNhắn "đồng ý" để ghi\.$/);
  assert.deepEqual([await issued(), await got()], [[0, 0], [0, 0]], 'chưa đồng ý thì chưa ghi');
  await talk('đồng ý');
  assert.deepEqual([await issued(), await got()], [[0, 1], [0, 1]]);
  await talk('hoàn tác');
  assert.deepEqual([await issued(), await got()], [[0, 0], [0, 0]]);
  assert.match(await talk('contactor về 5 cái'), /• 2 cái Contactor.*đủ\n.*nhiều hơn 3 nên phần thừa tôi không ghi/);
  await talk('ok');
  assert.deepEqual([await issued(), await got()], [[2, 0], [0, 0]], 'hàng về khác với đã nhận');
  assert.match(await talk('contactor về đủ rồi'), /đều ghi đã về đủ rồi/);
  assert.match(await talk('đã nhận rơ le'), /Không thấy "rơ le"/);
  await talk('đã nhận 1 aptomat');
  assert.match(await talk('không'), /không ghi gì/);
  assert.match(await talk('ok'), /đã ghi xong|Không có phiếu nháp/);
  assert.deepEqual(await issued(), [2, 0]);
  assert.match(await talk('phiếu 1 có gì'), /Contactor LC1D25M7: đã về\n.*Aptomat A9F74210: chưa đặt/);
  assert.match(await talk('tình hình dự án máy a'), /^Dự án Máy A: 1 phiếu\.\nĐã gửi mua 2 món: 1 đã về, 1 chưa đặt\./);
  assert.match(await talk('máy a có những phiếu nào'), /#1: 2 món, đã về 1\/2/);
  assert.match(await talk('à nhầm, 3 cái'), /sửa trong app giúp/, 'phiếu đã gửi thì không sửa qua Zalo');
}));

test('Zalo: nhớ cách gọi riêng khi người dùng bảo, quên được', () => use(async ({ talk }) => {
  assert.match(await talk('2 rơ le', '2', 'ok'), /^Xong phiếu/);
  assert.doesNotMatch(await talk('1 rơ le', 'R4T-16P-S', 'ok').then((t) => t.split('\n').at(0)), /nhớ/);
  assert.match(await talk('nhớ'), /Đã nhớ\. Bạn nói "rơ le" là tôi lấy R4T-16P-S/);
  assert.match(await talk('5 rơ le'), /1\. 5 cái Rơ le khối SAMWON ACT R4T-16P-S/);
  await talk('bỏ');
  assert.match(await talk('nhớ cb nhỏ là A9F74210'), /Bạn nói "cb nhỏ"/);
  assert.match(await talk('đang nhớ gì'), /• rơ le: .*R4T-16P-S\n• cb nhỏ: .*A9F74210/);
  assert.match(await talk('3 cb nhỏ'), /3 cái Aptomat Schneider A9F74210/);
  await talk('bỏ', 'quên rơ le');
  assert.match(await talk('5 rơ le'), /có 2 loại/);
  assert.match(await talk('nhớ cái kia là KHONG-CO-1'), /chưa có mã KHONG-CO-1/);
}));

test('Zalo: sửa phiếu vừa ghi khi còn đang soạn, dòng không đổi thì giữ giá và ghi chú', () => use(async ({ talk, lines, call }) => {
  await talk('2 contactor, 3 aptomat 2p 10a, dự án máy a', 'ok');
  const { data: r } = await call('GET', '/api/requests/1');
  await call('PUT', '/api/requests/1', { ...r, lines: r.lines.map((l) => ({ ...l, price: 1000, note: 'gấp' })) });
  assert.match(await talk('à nhầm, contactor lấy 4 cái'), /^Sửa phiếu #1, dự án Máy A:\n1\. 4 cái Contactor/);
  assert.match(await talk('đổi sang máy đóng gói'), /dự án Máy đóng gói/);
  assert.equal((await lines(1))[0].qty, 2, 'chưa đồng ý thì chưa sửa');
  assert.match(await talk('ok'), /^Đã sửa phiếu #1\. File này thay cho file trước\./);
  assert.deepEqual((await lines(1)).map((l) => [l.code, l.qty, l.price, l.note]), [['LC1D25M7', 4, 1000, 'gấp'], ['A9F74210', 3, 1000, 'gấp']]);
  assert.equal((await call('GET', '/api/requests')).data.length, 1);
  assert.match(await talk('tổng tiền bao nhiêu'), /^Khoảng 7\.000 đ/);
}));

test('Zalo: một tin cho hai dự án thì tách hai phiếu', () => use(async ({ talk, lines, call }) => {
  await talk('2 aptomat 10a cho máy a, 3 contactor cho máy đóng gói', 'ok', 'ok');
  const { data } = await call('GET', '/api/requests');
  assert.deepEqual(data.map((r) => r.header.project).sort(), ['Máy A', 'Máy đóng gói']);
  assert.deepEqual((await lines(1)).concat(await lines(2)).map((l) => [l.code, l.qty]), [['A9F74210', 2], ['LC1D25M7', 3]]);
}));

test('Zalo: tắt app rồi mở lại vẫn trả lời tiếp được phiếu nháp', async () => {
  const a = await open();
  await a.join();
  await a.z.tell('2 contactor, 3 rơ le');
  await a.z.tell('2');
  // App ghi phiếu nháp ngay sau khi trả lời; máy chậm thì chờ ghi xong rồi mới tắt.
  await wait(150);
  await a.close();
  const b = await open({ dataDir: a.dataDir });
  try {
    await b.z.tell('thêm 1 aptomat 2p 10a');
    await b.z.tell('đồng ý');
    const { data } = await b.call('GET', '/api/requests/1');
    assert.deepEqual(data.lines.map((l) => [l.code, l.qty]), [['LC1D25M7', 2], ['R4T-16P-S', 3], ['A9F74210', 1]]);
  } finally { await b.close(); }
});

test('Zalo: nhiều tin nhắn liền nhau thì gộp lại trả lời một lần; đồng ý khi chưa thấy bản nháp mới thì hỏi lại', () => use(async ({ z, call }) => {
  const before = z.sent.length;
  await Promise.all([z.tell('2 contactor schneider 25a', { count: 0 }), z.tell('3 aptomat 2p 10a nữa nhé', { count: 0 }), z.tell('cho dự án máy a nhé bạn', { count: 0 })]);
  for (let i = 0; i < 100 && z.sent.length === before; i += 1) await wait(20);
  await wait(300);
  assert.equal(z.sent.length - before, 1, z.sent.slice(before).map((x) => x.text).join('\n---\n'));
  assert.match(z.sent.at(-1).text, /Máy A:\n1\. 2 cái Contactor.*\n2\. 3 cái Aptomat/);
  assert.equal((await call('GET', '/api/requests')).data.length, 0);
}, { delays: { gather: 250 } }));

test('Zalo: ảnh chụp tờ danh sách thì đọc thành nhiều món (AI giả)', () => use(async ({ z, call, say, ai }) => {
  await call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
  say({ codes: [], brand: '', name: '', items: [{ name: 'Aptomat 2P 10A', qty: 2 }, { name: 'Van khí', brand: 'SMC', code: 'SY-THU-1', qty: 4, unit: 'Cái' }] });
  assert.match(await z.tell('cho dự án máy a', { event: 'message.image.received', photo: 'https://anh-zalo.example/a.png' }), /^Trên ảnh tôi đọc được 2 món, bạn so lại.*\n\nPhiếu nháp cho dự án Máy A:\n1\. 2 cái Aptomat Schneider A9F74210.*\n2\. 4 cái Van khí SMC SY-THU-1/);
  assert.equal(ai.inputs.length, 1);
}));

test('Zalo: tài khoản thiếu quyền thì không ghi hàng về được', () => use(async ({ z, call, join, lines }) => {
  await call('POST', '/api/auth/setup', { name: 'Quản trị', username: 'admin', password: 'mat-khau-dai-1' });
  await call('POST', '/api/users', { name: 'Người đề nghị', username: 'nguoidn', password: 'mat-khau-dai-2', roles: ['request'] });
  await call('POST', '/api/auth/logout', {});
  await call('POST', '/api/auth/login', { username: 'admin', password: 'mat-khau-dai-1' });
  await join();
  await z.tell('2 contactor cho máy a');
  await z.tell('ok');
  await z.tell('gửi mua hàng');
  assert.ok((await lines(1)).length);
  assert.ok(await byCode(call, 'LC1D25M7'));
}));

test('Zalo: đọc bảng dán từ Excel, có tiêu đề hay không', () => {
  const short = (t) => readTable(t)?.map((x) => [x.name, x.code, x.qty, x.unit]);
  assert.deepEqual(short('STT\tTên hàng\tHãng\tMã\tĐVT\tSL\n1\tAptomat\tSchneider\tA9F74210\tCái\t2\n2\tVan khí\tSMC\tSY-1\tCái\t4'), [['Aptomat Schneider', 'A9F74210', 2, 'cái'], ['Van khí SMC', 'SY-1', 4, 'cái']]);
  assert.deepEqual(short('1\tAptomat\tA9F74210\t2\tcái\n2\tRơ le\tMY2N-X\t3\tcái'), [['Aptomat', 'A9F74210', 2, 'cái'], ['Rơ le', 'MY2N-X', 3, 'cái']]);
  assert.deepEqual(short('| Tên | SL |\n|---|---|\n| Contactor 25A | 1 |'), [['Contactor 25A', '', 1, '']]);
  for (const t of ['2 aptomat', '2 aptomat, 3 rơ le\n1 contactor', 'xin chào']) assert.equal(readTable(t), null, t);
});

test('Zalo: phân biệt mua lại, xem phiếu, báo hàng về với câu đặt hàng và câu hỏi', () => {
  for (const t of ['2 contactor', 'lấy lại 2 cái', 'thêm 2 rơ le vào phiếu 12', 'nút nhấn đỏ 5 cái', 'rơ le về chưa', 'hàng nào đã về', 'mua 3 nút nhấn vàng', 'phiếu nào chưa đặt']) {
    assert.deepEqual([readRepeat(t), readInfo(t), readArrival(t), readNick(t)], [null, null, null, null], t);
  }
  assert.deepEqual([readRepeat('mua lại như phiếu 12').request, readRepeat('giống phiếu của máy A cho máy B').source, readRepeat('giống phiếu của máy A cho máy B').project], [12, 'máy A', 'máy B']);
  assert.deepEqual(readArrival('mới về 2 aptomat và 3 rơ le').items, [{ name: 'aptomat', qty: 2 }, { name: 'rơ le', qty: 3 }]);
  assert.deepEqual(readReplace('3 aptomat 2p thay cho contactor'), { into: '3 aptomat 2p', out: 'contactor' });
  assert.equal(splitProjects('2 aptomat, 3 contactor cho máy a', (x) => (x === 'máy a' ? 'Máy A' : '')), null);
});

test('Zalo: ngắt Zalo thì bỏ luôn phiếu nháp đang nói dở', () => use(async ({ z, call, talk }) => {
  await talk('2 contactor cho máy a');
  assert.equal((await call('DELETE', '/api/zalo/pair')).status, 200);
  const { data } = await call('POST', '/api/zalo/pair', { header: {} });
  await z.tell(data.pairing.code);
  assert.match(await talk('ok'), /Không có phiếu nháp nào đang chờ/);
  assert.equal((await call('GET', '/api/requests')).data.length, 0);
}));

test('Zalo: "gửi đi" thì hỏi lại rồi mới chuyển sang gửi mua hàng', () => use(async ({ call, talk }) => {
  assert.match(await talk('2 contactor cho máy a', 'ok', 'gửi đi'), /^Chuyển phiếu #1 sang gửi mua hàng trong app nhé\?/);
  assert.equal(Boolean((await call('GET', '/api/requests/1')).data.sentAt), false);
  await talk('ok');
  assert.equal(Boolean((await call('GET', '/api/requests/1')).data.sentAt), true);
  assert.match(await talk('phiếu đó gửi mua hàng chưa'), /^Phiếu #1/);
  assert.match(await talk('bổ sung 2 contactor vào phiếu tủ điện'), /không thấy phiếu nào tên "tủ điện"/);
}));

test('Zalo: viết lại câu cho dễ đọc mà không đổi ý', () => {
  for (const [from, to] of [['nửa tá rơ le', '6 rơ le'], ['2 chục nút nhấn', '20 nút nhấn'], ['cho em hỏi giá aptomat', 'giá aptomat'], ['ê bot, mua 2 aptomat', 'mua 2 aptomat'],
    ['10 nút nhấn: 4 đỏ, 5 xanh', '10 nút nhấn: 4 đỏ, 5 xanh'], ['tá dược 2 cái', 'tá dược 2 cái'], ['vài chục nút nhấn', 'vài chục nút nhấn'], ['chục nút nhấn đỏ', '10 nút nhấn đỏ'], ['2 aptomat 3 pha', '2 aptomat 3 pha']]) assert.equal(tidy(from), to);
});

test('Zalo: mua lại y như vậy, thêm màu khác, cách gọi có chữ "con"', () => use(async ({ talk, lines }) => {
  await talk('một chục nút nhấn đỏ máy a', 'ok');
  assert.match(await talk('mua lại y như vậy cho máy đóng gói, gấp đôi'), /^Theo phiếu #1 của Máy A, số lượng nhân 2\./);
  await talk('thêm 3 xanh nữa', 'ok');
  assert.deepEqual((await lines(2)).map((l) => [l.code, l.qty]), [['LA39-11', 20], ['LA38-11', 3]]);
  await talk('từ giờ con khởi to là LC1D25M7', '2 con khởi to, máy a', 'ok');
  assert.deepEqual((await lines(3)).map((l) => [l.code, l.qty]), [['LC1D25M7', 2]]);
}));
