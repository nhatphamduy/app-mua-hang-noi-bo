import { h, api, toast } from './util.js';
import { ensureIds } from './line-id.js';

const RETRY_MS = 5000;

/** Tự lưu phiếu sau mỗi thay đổi. Phiếu bị sửa ở cửa sổ khác thì dừng lại, không ghi đè. */
export function autosave(request, onSaved) {
  const { header, lines } = request;
  let version = request.version;
  const saved = h('span', { class: 'saved' }, 'Đã lưu');
  let timer = null;
  let dirty = false;
  let saving = Promise.resolve();
  let blocked = false;
  let offline = false;
  const status = (t, bad) => { saved.textContent = t; saved.classList.toggle('bad', Boolean(bad)); };
  const flush = () => {
    clearTimeout(timer);
    saving = saving.catch(() => {}).then(async () => {
      if (!dirty) return;
      if (blocked) throw new Error('Phiếu này đã được sửa ở cửa sổ khác. Hãy tải lại trang.');
      dirty = false;
      status('Đang lưu…');
      ensureIds(lines);
      try {
        const out = await api('PUT', `/api/requests/${request.id}`, { version, header, lines });
        version = out.version;
        request.saver.onApproval?.(out.approval);
        onSaved?.();
        offline = false;
        status(dirty ? 'Đang lưu…' : 'Đã lưu');
      } catch (e) {
        dirty = true;
        if (e.status === 409) {
          blocked = true;
          toast(e.message, { bad: true, action: 'Tải lại phiếu', onAction: () => { dirty = false; location.reload(); } });
        }
        // Mất kết nối với app thì tự thử lại, không chờ người dùng sửa thêm.
        if (e.status === 0 || e.status === 401) {
          clearTimeout(timer);
          timer = setTimeout(() => flush().catch(() => {}), RETRY_MS);
          status(e.status ? 'Chưa đăng nhập, chưa lưu' : 'Mất kết nối, đang thử lại…', true);
          if (offline) e.quiet = true;
          offline = true;
        } else status('Chưa lưu được', true);
        throw e;
      }
    });
    return saving;
  };
  const changed = () => {
    dirty = true;
    status('Đang lưu…');
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch((e) => { if (e.status !== 409 && !e.quiet) toast(e.message, { bad: true }); }), 500);
  };
  /** Chặn đóng trang khi chưa lưu xong. Trả về hàm gỡ chặn. */
  const watch = () => {
    const warn = (e) => { if (dirty) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  };
  /** Bỏ phần chưa lưu, khi người dùng vẫn muốn rời phiếu. */
  const drop = () => { clearTimeout(timer); dirty = false; };
  request.saver = { flush, version: () => version };
  return { saved, changed, flush, watch, drop };
}
