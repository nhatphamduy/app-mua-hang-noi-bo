// Nạp lại một dự án từ file "Xuất dữ liệu": xem trước, chọn cách nạp, rồi mới ghi.
import { h, icon, chooseFile, openDialog, toast } from './util.js';
import { projectKey, requestName } from './status.js';

async function send(file, query = '') {
  const res = await fetch(`/api/projects/import${query}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

/** Trả về tên dự án vừa nạp, null nếu không nạp. */
export async function loadProject() {
  const file = await chooseFile('.xlsx');
  if (!file) return null;
  const plan = await send(file);
  return new Promise((resolve) => {
    let done = null;
    const { requests, errors } = plan;
    const fresh = requests.filter((r) => !r.exists);
    const items = (list) => list.reduce((n, r) => n + r.count, 0);
    // Có phiếu đã nằm trong app hoặc trùng tên dự án thì phải hỏi. Mặc định là cách không tạo thêm bản thứ hai.
    const clash = plan.nameTaken || fresh.length < requests.length;
    let mode = clash ? 'add' : 'new';
    const input = h('input', { class: 'in', value: clash && plan.name ? `${plan.name} (nạp lại)` : plan.name, maxlength: 300, 'aria-label': 'Tên dự án', placeholder: 'Tên dự án', oninput: () => { choose('new'); } });
    const err = h('span', { class: 'err', role: 'alert' });
    const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      go.disabled = true;
      err.textContent = '';
      try {
        const out = await send(file, `?mode=${mode}&name=${encodeURIComponent(input.value.trim())}`);
        done = out.name;
        dlg.close();
        toast(`Đã nạp ${out.added} phiếu${out.skipped ? `, bỏ qua ${out.skipped} phiếu đã có` : ''}`);
      } catch (e) { err.textContent = e.message; draw(); }
    } });
    const radio = (value, label) => h('input', { type: 'radio', name: 'load-mode', value, checked: mode === value, 'aria-label': label, onchange: () => choose(value) });
    const list = h('div', { class: 'set-list load-list' });
    const draw = () => {
      const chosen = mode === 'add' ? fresh : requests;
      go.replaceChildren(icon('check'), chosen.length ? `Nạp ${chosen.length} phiếu, ${items(chosen)} món` : 'Không có phiếu nào mới');
      go.disabled = !chosen.length || (mode === 'new' && !projectKey(input.value));
      list.replaceChildren(...requests.map((r) => h('div', { class: `set-row${mode === 'add' && r.exists ? ' off' : ''}` }, h('div', { class: 'grow' }, h('b', {}, requestName(r.ref, r.title)), h('small', {}, [`${r.count} món`, r.requester].filter(Boolean).join(' · '))),
        r.exists && h('span', { class: 'pill' }, `Đã có: #${r.exists.id}${projectKey(r.exists.project) !== projectKey(plan.name) ? ` ở dự án ${r.exists.project || 'chưa ghi tên'}` : ''}`))));
    };
    const choose = (value) => { mode = value; for (const x of dlg.querySelectorAll('input[type=radio]')) x.checked = x.value === mode; draw(); };
    const body = errors.length ? [
      h('p', { class: 'warn-text' }, icon('alert'), `File có ${errors.length} chỗ cần sửa nên app chưa ghi gì. Hãy sửa trong Excel rồi nạp lại.`),
      h('ul', { class: 'load-errors' }, errors.map((x) => h('li', {}, x))),
    ] : [
      h('p', {}, h('b', {}, plan.name || 'Chưa ghi dự án'), ` · ${requests.length} phiếu · ${items(requests)} món${plan.closed ? ' · Đã xong' : ''}`),
      clash ? h('div', { class: 'load-modes', role: 'radiogroup', 'aria-label': 'Cách nạp' },
        h('label', {}, radio('add', 'Chỉ thêm phiếu chưa có'), h('span', {}, h('b', {}, 'Chỉ thêm phiếu chưa có'), h('small', {}, `Vào dự án ${plan.name || 'chưa ghi tên'}. Phiếu đang có giữ nguyên.`))),
        h('label', {}, radio('new', 'Tạo thành dự án mới'), h('span', {}, h('b', {}, 'Tạo thành dự án mới'), input)))
        : h('label', { class: 'field' }, h('span', {}, 'Tên dự án'), input),
      list,
      plan.missingImages > 0 && h('p', { class: 'muted' }, `${plan.missingImages} món không lấy được ảnh trong file, app để trống ảnh.`),
      h('p', { class: 'muted' }, 'Phiếu nạp vào nhận số mới và ở trạng thái đang soạn, bạn xem lại rồi gửi mua hàng. Trạng thái duyệt không lấy từ file.'),
      h('div', { class: 'ask-foot' }, err, go),
    ];
    const dlg = openDialog('Nạp dự án', 'mid', body);
    dlg.addEventListener('close', () => resolve(done));
    if (!errors.length) draw();
  });
}
