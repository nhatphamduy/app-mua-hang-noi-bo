// Cài đặt > Zalo thủ kho: nối bot nhận ảnh phiếu, ghép tài khoản Zalo của từng thủ kho. Khóa không bao giờ quay lại trình duyệt.
import { h, icon, api, toast, confirmBox } from './util.js';
import { askForm } from './session.js';

/** tools: { section, guard, when } của trang Cài đặt. */
export async function zaloKhoSection({ section, guard, when }) {
  let z = await api('GET', '/api/zalo-kho');
  const box = h('div', { id: 'zalo-kho' });
  const save = async (method, url, body) => { z = await api(method, url, body); draw(); watch(); };
  // Đang chờ nhắn mã từ điện thoại thì hỏi lại liên tục để hiện ngay khi ghép xong.
  let timer = null;
  function watch() {
    clearTimeout(timer);
    if (!z.pairing) return;
    timer = setTimeout(async () => {
      if (!box.isConnected) return;
      const before = z;
      try { z = await api('GET', '/api/zalo-kho'); } catch { /* lần sau hỏi lại */ }
      if (JSON.stringify(z) !== JSON.stringify(before)) draw();
      if (before.pairing && !z.pairing && JSON.stringify(z.owners) !== JSON.stringify(before.owners)) toast(`Đã ghép ${z.owners.at(-1)?.name || 'tài khoản Zalo'}`);
      watch();
    }, 2000);
  }
  const setKey = () => askForm(z.ready ? 'Đổi khóa bot' : 'Dán khóa bot', 'Lưu', [['key', 'Khóa (Bot Token) Zalo gửi cho bạn sau khi tạo bot', { type: 'password', autocomplete: 'off', required: true }]], async ({ key }) => { await save('PUT', '/api/zalo-kho', { key }); toast(`Đã nối với ${z.bot}`); });
  const pair = guard(() => save('POST', '/api/zalo-kho/pair', {}));
  const unpair = (o) => guard(async () => { if (await confirmBox('Bỏ ghép tài khoản này?', `Bot không nhận ảnh của ${o.name || 'tài khoản này'} nữa. Phiếu đang chờ vẫn còn trong app.`, 'Bỏ ghép')) await save('POST', '/api/zalo-kho/unpair', { at: o.at }); });
  const forget = guard(async () => { if (await confirmBox('Ngắt bot thủ kho?', 'App xóa khóa bot và các tài khoản đã ghép. Phiếu đang chờ vẫn còn trong app.', 'Ngắt')) await save('PUT', '/api/zalo-kho', { key: '' }); });
  const step = (done, title, note, ...acts) => h('div', { class: 'set-row' }, h('span', { class: `dot${done ? ' on' : ''}` }), h('div', { class: 'grow' }, h('b', {}, title), h('small', {}, note)), ...acts);
  const size = (x) => (x.pdf ? 'file PDF' : x.w ? `${x.w} x ${x.h} điểm${x.small ? ', nhỏ nên app có thể đọc sai: thử gửi dạng Tệp' : ', đủ lớn để đọc'}` : 'không rõ cỡ');
  const draw = () => box.replaceChildren(section('Nhận phiếu qua Zalo cho Thủ kho',
    h('p', {}, 'Thủ kho chụp phiếu giao hàng gửi cho bot, mỗi ảnh là một phiếu. Bot hỏi dự án, rồi trang đang mở ở vai trò Thủ kho tự mở cửa sổ Nhập hàng với ảnh đó.'),
    z.ready && h('button', { type: 'button', class: 'btn', onclick: forget }, 'Ngắt bot'),
    h('div', { class: 'set-list' },
      z.error && h('p', { class: 'warn-text' }, icon('alert'), z.error),
      step(z.ready, z.ready ? `Bot: ${z.bot}` : '1. Tạo bot riêng và dán khóa', z.ready ? (z.running ? 'Đang chờ ảnh' : 'Đang dừng') : 'Đây là bot thứ hai, khác bot Đặt hàng. Trong Zalo, tìm mini app "Zalo Bot Creator", bấm "Tạo tài khoản Zalo Bot", đặt tên bắt đầu bằng chữ Bot. Zalo gửi khóa qua tin nhắn, chép khóa đó vào đây.',
        h('button', { type: 'button', class: `btn${z.ready ? '' : ' primary'}`, onclick: setKey }, icon('key'), z.ready ? 'Đổi khóa' : 'Dán khóa')),
      ...(z.owners || []).map((o) => step(true, o.name || 'Tài khoản đã ghép', `Ghép lúc ${when(o.at)}`, h('button', { type: 'button', class: 'btn', onclick: unpair(o) }, 'Bỏ ghép'))),
      z.ready && !z.pairing && step(false, z.owners.length ? 'Ghép thêm thủ kho' : '2. Ghép tài khoản Zalo của thủ kho', 'Bot chỉ nhận ảnh của tài khoản đã ghép, người khác nhắn thì app bỏ qua.', h('button', { type: 'button', class: `btn${z.owners.length ? '' : ' primary'}`, onclick: pair }, 'Lấy mã ghép')),
      z.pairing && h('div', { class: 'zalo-code', role: 'status' }, h('span', {}, `Từ điện thoại của thủ kho, nhắn mã này cho ${z.bot}`), h('b', {}, z.pairing.code), h('small', {}, `Dùng được tới ${when(z.pairing.until)}. Mỗi mã ghép một người.`)),
      z.last && step(!z.last.small, 'Ảnh nhận gần nhất', `${when(z.last.at)} · ${size(z.last)}`),
      h('p', { class: 'muted' }, 'Ảnh phiếu đi qua máy chủ của Zalo rồi về máy này, không gửi sang Google. App xóa ảnh gửi qua Zalo khi phiếu đã nhập hoặc đã bỏ; ảnh kèm phiếu nhập thì giữ như khi tải lên bằng tay. Bot chỉ nhận ảnh khi app đang chạy: thấy bot trả lời thì app mới có ảnh.'))));
  draw();
  watch();
  return box;
}
