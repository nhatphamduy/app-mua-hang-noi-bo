// "Gửi mua hàng": phiếu soạn xong thì gửi, lúc đó các món mới vào mục Cần mua. Không liên quan tới duyệt phiếu.
import { h, icon, textBtn, moreMenu, api, toast, confirmBox, downloadExcel } from './util.js';
import { firstProblem } from './match.js';
import { dueOf, fromStock, isPending } from './status.js';
import { byFile, can } from './session.js';

const when = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };

/** Cuộn tới dòng cần sửa trong màn lập phiếu và báo lỗi. */
export function showProblem({ at, message }) {
  toast(message, { bad: true });
  document.querySelectorAll('tr.line')[at]?.scrollIntoView({ block: 'center' });
}

/** Nhãn và nút ở đầu phiếu đang mở. request.more: các việc ít dùng của màn hình đang mở, nằm chung trong nút "Khác". done: chạy sau khi gửi hoặc rút lại, để màn hình đổi theo. buying: màn hình của người mua. */
export function sendBox(request, done, buying = false) {
  const box = h('span', { class: 'sending' });
  const change = (on) => async (e) => {
    const button = e.currentTarget;
    const { header, lines } = request;
    if (on) {
      if (!lines.length) { toast('Phiếu chưa có thiết bị nào.', { bad: true }); return; }
      const problem = firstProblem(lines);
      if (problem) { showProblem(problem); return; }
      const late = lines.filter((l) => !fromStock(l) && isPending(l) && !dueOf(l, header)).length;
      if (late && !buying && !await confirmBox('Gửi khi chưa có ngày giao?', `${late} món chưa có ngày giao, người mua sẽ không biết món nào cần trước.`, 'Vẫn gửi', { cancel: 'Để tôi điền', danger: false })) return;
    }
    button.disabled = true;
    try {
      await request.saver.flush();
      ({ sentAt: request.sentAt } = await api('POST', `/api/requests/${request.id}/send`, { on, version: request.saver.version() }));
      if (!on) toast('Đã rút lại, các món không còn ở mục Cần mua');
      else if (buying) toast('Các món đã vào mục Cần mua', { action: 'Mở Cần mua', onAction: () => { location.hash = '#/to-buy'; } });
      else if (byFile()) toast('Phiếu đã vào Cần mua trên máy này. Người mua dùng máy khác thì gửi họ file Excel.', { action: 'Xuất Excel', onAction: () => downloadExcel(request.id) });
      else toast('Đã gửi mua hàng, các món đã vào mục Cần mua');
      draw();
      done?.();
    } catch (x) { button.disabled = false; toast(x.message, { bad: true }); }
  };
  const draw = () => box.replaceChildren(...(request.sentAt ? [
    h('span', { class: 'pill good', title: 'Các món của phiếu đang ở mục Cần mua' }, `Đã gửi mua · ${when(request.sentAt)}`),
    h('a', { class: 'btn', href: `#/track/${request.id}`, title: 'Xem từng món đang mua tới đâu và ghi nhận hàng' }, icon('truck'), 'Theo dõi'),
    moreMenu([...(request.more || []), can.edit && textBtn('back', 'Rút lại', 'Đưa phiếu về đang soạn. Chỉ rút được khi chưa món nào được đặt', change(false))], { cls: 'btn' }),
  ] : [
    h('span', { class: 'pill warn', title: 'Chưa gửi nên các món chưa vào mục Cần mua' }, buying ? 'Chưa vào Cần mua' : 'Đang soạn'),
    can.edit && h('button', { type: 'button', class: 'btn primary', onclick: change(true) }, icon('cart'), buying ? 'Đưa vào Cần mua' : 'Gửi mua hàng'),
    moreMenu(request.more || [], { cls: 'btn' }),
  ]).filter(Boolean));
  draw();
  return box;
}
