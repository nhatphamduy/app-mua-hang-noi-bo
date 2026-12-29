import { h, icon, api, toast, openDialog, caller } from './util.js';
import { allowedWork, seesPapers, seesPrice, stockRights, workRights, workRole } from './roles.js';

/** Người đang dùng. enabled: app có bật đăng nhập không; chưa bật thì ai cũng làm được mọi việc như trước. */
export const me = { enabled: false, user: null, canSetup: false, canStop: false };
/** Chưa bật đăng nhập thì thường mỗi người một máy, phiếu đi lại bằng file Excel: app nhắc gửi file. Bật rồi thì mọi người chung một app, khỏi nhắc. */
export const byFile = () => !me.enabled;
export const ROLES = [['request', 'Người đề nghị'], ['buy', 'Người mua hàng'], ['stock', 'Thủ kho'], ['approve', 'Duyệt'], ['admin', 'Quản trị']];
const has = (r) => Boolean(me.user?.roles.includes(r));

// Vai trò đã chọn được nhớ trên trình duyệt này. Vai trò chỉ đổi cách hiển thị; phân quyền thật là của tài khoản, máy chủ kiểm tra ở needOf.
const KEY = 'dnmh-role';
export const work = {
  /** Các vai trò người đang dùng được chọn. */
  get allowed() { return allowedWork(me); },
  get role() { return workRole(localStorage.getItem(KEY) || '', this.allowed); },
  set role(r) { localStorage.setItem(KEY, r); },
};
// Mọi lời gọi tới máy chủ nói rõ trang đang ở vai trò Thủ kho, để máy chủ không gửi giá về.
caller.hidesPrice = () => !can.price;
// Thủ kho nhìn ảnh để tìm hàng, nên món thiếu ảnh phải nói rõ là không có.
caller.saysNoImage = () => can.keep;
/** Người này lập hay sửa phiếu được không, không tính vai trò đang chọn. Dùng cho việc app tự làm ở nền. */
export const mayEdit = () => work.allowed.some((r) => r !== 'stock');
export const can = {
  get request() { return workRights(work.role, work.allowed).request; },
  get buy() { return workRights(work.role, work.allowed).buy; },
  get edit() { return this.request || this.buy; },
  get price() { return seesPrice(work.role); },
  get papers() { return seesPapers(work.role); },
  get ask() { return stockRights(work.role).ask; },
  get store() { return stockRights(work.role).store; },
  get keep() { return stockRights(work.role).keep; },
  get approve() { return me.enabled && has('approve'); },
  get admin() { return !me.enabled || has('admin'); },
};
export async function loadMe() { Object.assign(me, await api('GET', '/api/auth')); }

const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
/** Biểu mẫu có báo lỗi ngay trong hộp. fields: [tên, nhãn, thuộc tính của ô nhập]. */
export function askForm(title, action, fields, submit, { extra, closable = true } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const inputs = Object.fromEntries(fields.map(([key, , props]) => [key, h('input', { class: 'in', ...props })]));
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn primary' }, action);
    const dlg = openDialog(title, 'small', h('form', { onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      err.textContent = '';
      try { result = await submit(Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, x.value]))) ?? true; dlg.close(); } catch (x) { err.textContent = x.message; go.disabled = false; }
    } }, h('div', { class: 'ask-fields' }, fields.map(([key, label]) => field(label, inputs[key])), extra), h('div', { class: 'ask-foot' }, err, go)));
    if (!closable) { dlg.querySelector('.dlg-head .icon').remove(); dlg.addEventListener('cancel', (e) => e.preventDefault()); }
    dlg.addEventListener('close', () => resolve(result));
    Object.values(inputs)[0]?.focus();
  });
}

let asking = null;
/** Hiện hộp đăng nhập đè lên trang đang mở, nên phiếu đang viết dở không mất khi phiên hết hạn. */
export function askLogin() {
  const before = me.user?.id;
  asking ||= askForm('Đăng nhập', 'Đăng nhập', [
    ['username', 'Tên đăng nhập', { autocomplete: 'username', required: true }], ['password', 'Mật khẩu', { type: 'password', autocomplete: 'current-password', required: true }],
  ], async (x) => { Object.assign(me, await api('POST', '/api/auth/login', x)); }, { closable: false }).then(() => {
    asking = null;
    // Người khác đăng nhập vào thì mở lại từ đầu theo quyền của họ.
    if (before && before !== me.user?.id) location.reload();
  });
  return asking;
}

export async function logout() {
  await api('POST', '/api/auth/logout', {});
  sessionStorage.clear();
  location.hash = '#/';
  location.reload();
}

export const setupLogin = () => askForm('Bật đăng nhập', 'Bật', [
  ['name', 'Họ tên của bạn', { required: true, autocomplete: 'name' }], ['username', 'Tên đăng nhập', { required: true, autocomplete: 'username' }],
  ['password', 'Mật khẩu, ít nhất 8 ký tự', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }],
], async (x) => { Object.assign(me, await api('POST', '/api/auth/setup', x)); }, { extra: h('p', { class: 'warn-text' }, icon('alert'), 'Sau khi bật, ai mở app cũng phải có tài khoản do bạn tạo.') });

export const changePassword = () => askForm('Đổi mật khẩu', 'Đổi', [
  ['old', 'Mật khẩu hiện tại', { type: 'password', required: true, autocomplete: 'current-password' }],
  ['password', 'Mật khẩu mới, ít nhất 8 ký tự', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }],
], async (x) => { Object.assign(me, await api('PUT', '/api/auth/password', x)); toast('Đã đổi mật khẩu'); });
