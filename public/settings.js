import { h, icon, iconBtn, api, toast, confirmBox, dmy } from './util.js';

const when = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString('vi-VN')} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`; };
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`);
const guard = (fn) => async (e) => {
  const button = e?.currentTarget;
  if (button) button.disabled = true;
  try { await fn(); } catch (x) { toast(x.message, { bad: true }); } finally { if (button) button.disabled = false; }
};
const section = (title, note, action, body) => h('section', { class: 'set' }, h('div', { class: 'set-head' }, h('div', {}, h('h2', {}, title), note), action), body);

/** Phần sao lưu: các bản đang có, sao lưu ngay, khôi phục. */
async function backupSection() {
  let data = await api('GET', '/api/backups');
  const box = h('div');
  const restore = (x) => guard(async () => {
    if (!await confirmBox('Khôi phục bản này?', `Phiếu, danh mục, dự án và bộ mẫu sẽ về như lúc ${when(x.at)}. App chép lại dữ liệu hiện tại trước, nên vẫn quay về được.`, 'Khôi phục')) return;
    data = await api('POST', '/api/backups/restore', { name: x.name });
    draw();
    toast('Đã khôi phục');
  });
  const draw = () => box.replaceChildren(section('Sao lưu',
    h('p', {}, data.outside ? 'Lưu tại ' : 'Lưu cùng máy với dữ liệu, tại ', h('span', { class: 'code' }, data.dir)),
    h('button', { type: 'button', class: 'btn', onclick: guard(async () => { data = await api('POST', '/api/backups', {}); draw(); if (data.error) throw new Error(data.error); toast('Đã sao lưu'); }) }, icon('copy'), 'Sao lưu ngay'),
    h('div', { class: 'set-list' },
      data.error && h('p', { class: 'warn-text' }, icon('alert'), data.error),
      !data.outside && h('p', { class: 'warn-text' }, icon('alert'), 'Hỏng ổ cứng thì mất cả bản sao lưu. Nên đặt nơi sao lưu sang ổ khác, xem mục Sao lưu trong README.'),
      data.items.map((x) => h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, when(x.at)), h('small', {}, x.safety ? 'Chép trước khi khôi phục' : 'Bản hằng ngày')), h('small', {}, size(x.size)),
        h('button', { type: 'button', class: 'btn', onclick: restore(x) }, 'Khôi phục'))),
      !data.items.length && h('p', { class: 'muted' }, 'Chưa có bản nào'))));
  draw();
  return box;
}

/** Thùng rác: phiếu đã xóa, đưa lại hoặc xóa hẳn. */
async function trashSection() {
  let items = await api('GET', '/api/trash');
  const box = h('div');
  const back = (r) => guard(async () => { await api('POST', `/api/trash/${r.id}/restore`, {}); location.hash = `#/request/${r.id}`; toast('Đã khôi phục phiếu'); });
  const purge = (r) => guard(async () => {
    if (!await confirmBox('Xóa hẳn phiếu này?', `Phiếu #${r.id}, ${r.items.length} món. Không lấy lại được từ thùng rác.`, 'Xóa hẳn')) return;
    items = await api('DELETE', `/api/trash/${r.id}`);
    draw();
  });
  const draw = () => box.replaceChildren(section('Thùng rác', h('p', {}, 'Phiếu đã xóa nằm ở đây cho tới khi bạn xóa hẳn.'), null, h('div', { class: 'set-list' },
    items.map((r) => h('div', { class: 'set-row' },
      h('div', { class: 'grow' }, h('b', {}, `Phiếu #${r.id} · ${r.project || 'Chưa ghi dự án'}`),
        h('small', {}, [r.requester, r.date && `lập ${dmy(r.date)}`, `xóa ${when(r.deletedAt)}`, r.items.slice(0, 3).join(', ')].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'btn', onclick: back(r) }, 'Khôi phục'), iconBtn('trash', `Xóa hẳn phiếu #${r.id}`, purge(r), 'del'))),
    !items.length && h('p', { class: 'muted' }, 'Thùng rác trống'))));
  draw();
  return box;
}

export async function settingsView(root) {
  const sections = await Promise.all([backupSection(), trashSection()]);
  root.replaceChildren(h('div', { class: 'page settings' }, h('div', { class: 'page-head' }, h('h1', {}, 'Cài đặt')), sections));
}
