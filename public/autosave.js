import { h, api, toast } from './util.js';

/** Tự lưu phiếu sau mỗi thay đổi. Phiếu bị sửa ở cửa sổ khác thì dừng lại, không ghi đè. */
export function autosave(request, onSaved) {
  const { header, lines } = request;
  let version = request.version;
  const saved = h('span', { class: 'saved' }, 'Đã lưu');
  let timer = null;
  let dirty = false;
  let saving = Promise.resolve();
  let blocked = false;
  const status = (t, bad) => { saved.textContent = t; saved.classList.toggle('bad', Boolean(bad)); };
  const flush = () => {
    clearTimeout(timer);
    saving = saving.catch(() => {}).then(async () => {
      if (!dirty) return;
      if (blocked) throw new Error('Phiếu này đã được sửa ở cửa sổ khác. Hãy tải lại trang.');
      dirty = false;
      status('Đang lưu…');
      try {
        ({ version } = await api('PUT', `/api/requests/${request.id}`, { version, header, lines }));
        onSaved?.();
        status(dirty ? 'Đang lưu…' : 'Đã lưu');
      } catch (e) {
        dirty = true;
        if (e.status === 409) {
          blocked = true;
          toast(e.message, { bad: true, action: 'Tải lại phiếu', onAction: () => { dirty = false; location.reload(); } });
        }
        status('Chưa lưu được', true);
        throw e;
      }
    });
    return saving;
  };
  const changed = () => {
    dirty = true;
    status('Đang lưu…');
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch((e) => { if (e.status !== 409) toast(e.message, { bad: true }); }), 500);
  };
  /** Chặn đóng trang khi chưa lưu xong. Trả về hàm gỡ chặn. */
  const watch = () => {
    const warn = (e) => { if (dirty) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  };
  return { saved, changed, flush, watch };
}
