import { h, icon, api, toast, confirmBox, openDialog } from './util.js';

const EVERY_MS = 60_000;

/** Dòng báo ở đầu trang: thiết bị người khác vừa thêm, sửa; và bản app mới. */
export function watchUpdates(onCatalogChanged) {
  const box = document.getElementById('banner');
  let shown = '';
  let loaded = '';

  const list = (news) => {
    const dlg = openDialog('Thiết bị vừa cập nhật', 'news', h('ul', { class: 'news-list' }, news.map((x) => h('li', {},
      h('b', {}, x.kind === 'new' ? 'Mới' : x.kind === 'deleted' ? 'Đã xóa' : 'Đã sửa'), ' ', [x.name, x.brand, x.code].filter(Boolean).join(' · ')))));
    dlg.addEventListener('close', async () => {
      await api('POST', '/api/updates/seen', { until: news[0].at }).catch(() => {});
      poll();
    });
  };

  async function update() {
    if (!await confirmBox('Cập nhật app?', 'App sao lưu dữ liệu, tải bản mới rồi tự mở lại, mất khoảng một phút. Phiếu và danh sách giữ nguyên.', 'Cập nhật')) return;
    box.replaceChildren(h('div', { class: 'banner' }, 'Đang cập nhật, đừng tắt máy…'));
    try {
      const { updated } = await api('POST', '/api/updates/apply', {});
      if (!updated) { shown = ''; return poll(); }
    } catch (e) {
      toast(e.message, { bad: true });
      shown = '';
      return poll();
    }
    // Chờ bản mới chạy lên rồi tải lại trang.
    await new Promise((r) => setTimeout(r, 4000));
    for (let i = 0; i < 90; i += 1) {
      if (await api('GET', '/api/app').then(() => true, () => false)) return location.reload();
      await new Promise((r) => setTimeout(r, 2000));
    }
    toast('App chưa mở lại. Hãy mở lại bằng biểu tượng App mua hàng hoặc file mo-app.', { bad: true });
  }

  function draw({ news, app, canUpdate }) {
    const added = news.filter((x) => x.kind === 'new').length;
    const gone = news.filter((x) => x.kind === 'deleted').length;
    const changed = news.length - added - gone;
    const key = `${news[0]?.at || ''}|${news.length}|${app.available}|${canUpdate}`;
    if (key === shown) return;
    shown = key;
    box.replaceChildren(...[
      news.length && h('div', { class: 'banner' }, icon('kit'),
        h('span', {}, `Danh sách thiết bị: ${[added && `${added} món mới`, changed && `${changed} món vừa sửa`, gone && `${gone} món đã xóa`].filter(Boolean).join(', ')}`),
        h('button', { type: 'button', class: 'btn', onclick: () => list(news) }, 'Xem')),
      app.available && h('div', { class: 'banner' }, icon('alert'),
        h('span', { title: app.notes.join('\n') }, canUpdate ? 'Có bản app mới' : 'Có bản app mới, cập nhật trên máy đang chạy app'),
        canUpdate && h('button', { type: 'button', class: 'btn primary', onclick: update }, 'Cập nhật')),
    ].filter(Boolean));
  }

  async function poll() {
    let data;
    try { data = await api('GET', '/api/updates'); } catch { return; }
    const newest = data.news[0]?.at || '';
    if (newest > loaded) { loaded = newest; await onCatalogChanged(); }
    draw(data);
  }
  poll();
  setInterval(poll, EVERY_MS);
}
