import { h, icon, iconBtn, api, copyText, buyLink, toast, confirmBox, dmy, openDialog, download } from './util.js';
import { projectLink, requestName } from './status.js';
import { deviceDialog, findDevice, loadCatalog } from './catalog.js';
import { setChatReading } from './ai.js';
import { me, can, work, ROLES, askForm, setupLogin, changePassword } from './session.js';
import { WORK, homeOf } from './roles.js';
import { zaloKhoSection } from './settings-zalo-kho.js';

const when = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString('vi-VN')} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`; };
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`);
const guard = (fn) => async (e) => {
  const button = e?.currentTarget;
  if (button) button.disabled = true;
  try { await fn(); } catch (x) { toast(x.message, { bad: true }); } finally { if (button) button.disabled = false; }
};
const section = (title, note, action, body) => h('section', { class: 'set' }, h('div', { class: 'set-head' }, h('div', {}, h('h2', {}, title), note), action), body);

/** Các kho Google Sheet: tên, link, bật tắt, kiểm tra. App chỉ đọc Sheet. */
async function stocksSection() {
  let { stocks, reading } = await api('GET', '/api/stock?sheet=now');
  const box = h('div', { id: 'kho' });
  const save = async (method, url, body) => { ({ stocks } = await api(method, url, body)); reading = false; draw(); };
  const edit = (s) => () => {
    const name = h('input', { class: 'in', value: s?.name || `Kho ${stocks.length + 1}`, required: true, maxlength: 60, 'aria-label': 'Tên kho' });
    const link = h('input', { class: 'in', type: 'url', value: s?.link || '', required: true, placeholder: 'https://docs.google.com/spreadsheets/d/…', 'aria-label': 'Link Google Sheet' });
    const note = h('p', { role: 'status', class: 'muted' }, 'App chỉ đọc, không ghi vào Sheet. Sheet phải cho phép người có link xem.');
    const err = h('span', { class: 'err', role: 'alert' });
    const check = h('button', { type: 'button', class: 'btn', onclick: guard(async () => {
      const r = await api('POST', '/api/stocks/check', { link: link.value });
      note.textContent = r.connected ? `Đọc được ${r.count} món.` : r.error;
      note.className = r.connected ? 'ok-text' : 'warn-text';
    }) }, 'Kiểm tra link');
    const dlg = openDialog(s ? `Sửa ${s.name}` : 'Thêm kho', 'mid', h('form', { onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        await save(s ? 'PUT' : 'POST', s ? `/api/stocks/${s.id}` : '/api/stocks', { name: name.value, link: link.value });
        dlg.close();
        toast('Đã lưu kho');
      } catch (x) { err.textContent = x.message; go.disabled = false; }
    } }, h('label', { class: 'field' }, h('span', {}, 'Tên kho'), name), h('label', { class: 'field', style: 'margin-top:12px' }, h('span', {}, 'Mở đúng trang tính rồi chép link'), link), note, h('div', { class: 'ask-foot' }, err, check)));
    const go = h('button', { class: 'btn primary' }, 'Lưu');
    dlg.querySelector('.ask-foot').append(go);
    name.focus();
  };
  const remove = (s) => guard(async () => {
    if (!await confirmBox('Bỏ kho này?', `App không đọc "${s.name}" nữa. Google Sheet không bị đổi, món đã vào danh mục vẫn còn. Muốn ngừng một thời gian thì bấm Tắt.`, 'Bỏ kho')) return;
    await save('DELETE', `/api/stocks/${s.id}`);
    toast('Đã bỏ kho');
  });
  const state = (s) => (!s.on ? h('small', {}, 'Đang tắt') : !s.connected && s.reading ? h('small', {}, 'Đang đọc…') : s.connected ? h('small', {}, `Đọc lúc ${when(s.at)} · ${s.count} món`) : h('small', { class: 'bad-text' }, s.error));
  const draw = () => box.replaceChildren(section('Kho Google Sheet', h('p', {}, 'App đọc số tồn ở mọi kho đang bật rồi cộng lại. App chỉ đọc, không ghi vào Sheet.'),
    h('button', { type: 'button', class: 'btn primary', onclick: edit(null) }, icon('plus'), 'Thêm kho'),
    h('div', { class: 'set-list' }, stocks.map((s) => h('div', { class: `set-row stock-row${s.on ? '' : ' off'}` },
      h('span', { class: `dot${s.on && s.connected ? ' on' : s.on ? ' part' : ''}` }), h('div', { class: 'grow' }, h('b', {}, s.name), state(s)),
      s.on && h('button', { type: 'button', class: 'btn', onclick: guard(() => save('POST', `/api/stocks/${s.id}/refresh`, {})) }, icon('refresh'), 'Kiểm tra'),
      h('button', { type: 'button', class: 'btn', 'aria-pressed': String(s.on), onclick: guard(() => save('PUT', `/api/stocks/${s.id}`, { on: !s.on })) }, s.on ? 'Tắt' : 'Bật'),
      h('button', { type: 'button', class: 'btn', onclick: edit(s) }, icon('edit'), 'Sửa'), buyLink(s.link, 'Mở Google Sheet này'), iconBtn('trash', `Bỏ kho ${s.name}`, remove(s), 'del'))),
    !stocks.length && h('p', { class: 'muted' }, 'Chưa có kho nào'))));
  draw();
  // Đọc Google Sheet có khi mất vài giây, nên hiện danh sách kho trước. Trong lúc chờ mà người dùng đã sửa kho thì lấy kết quả của lần sửa.
  if (reading) api('GET', '/api/stock?sheet').then((x) => { if (!reading) return; ({ stocks, reading } = x); draw(); }, () => {});
  return box;
}

/** Danh sách bộ phận: thêm, đổi tên, ẩn. */
async function departmentsSection() {
  let list = await api('GET', '/api/departments');
  const box = h('div', { id: 'bo-phan' });
  const save = async (method, url, body) => { list = await api(method, url, body); draw(); };
  const add = () => askForm('Thêm bộ phận', 'Thêm', [['name', 'Tên bộ phận', { required: true, maxlength: 60 }]], (x) => save('POST', '/api/departments', x));
  const rename = (d) => () => askForm(`Đổi tên ${d.name}`, 'Lưu', [['name', 'Tên mới', { required: true, maxlength: 60, value: d.name }]], (x) => save('PUT', `/api/departments/${d.id}`, x), { extra: h('p', { class: 'muted' }, 'Thiết bị và phiếu đang ghi tên cũ cũng đổi theo tên mới.') });
  const draw = () => box.replaceChildren(section('Bộ phận', h('p', {}, 'Dùng để lọc thiết bị và phiếu. Ẩn thì không chọn thêm được nữa, chỗ đã ghi vẫn giữ.'),
    h('button', { type: 'button', class: 'btn primary', onclick: add }, icon('plus'), 'Thêm bộ phận'),
    h('div', { class: 'set-list' }, list.map((d) => h('div', { class: `set-row${d.hidden ? ' off' : ''}` }, h('div', { class: 'grow' }, h('b', {}, d.name), d.hidden && h('small', {}, 'Đang ẩn')),
      h('button', { type: 'button', class: 'btn', onclick: rename(d) }, icon('edit'), 'Đổi tên'),
      h('button', { type: 'button', class: 'btn', onclick: guard(() => save('PUT', `/api/departments/${d.id}`, { hidden: !d.hidden })) }, d.hidden ? 'Hiện lại' : 'Ẩn'))))));
  draw();
  return box;
}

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
      data.items.map((x) => h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, when(x.at)), h('small', {}, x.upgrade ? 'Chép trước khi nâng cấp app' : x.arrange ? 'Chép trước khi sắp xếp danh mục' : x.joining ? 'Chép trước khi nối danh sách chung' : x.safety ? 'Chép trước khi khôi phục' : 'Bản hằng ngày')), h('small', {}, size(x.size)),
        h('button', { type: 'button', class: 'btn', onclick: restore(x) }, 'Khôi phục'))),
      !data.items.length && h('p', { class: 'muted' }, 'Chưa có bản nào'))));
  draw();
  return box;
}

/** Danh sách thiết bị dùng chung cả công ty, qua Google Drive bản web (Apps Script) hoặc một thư mục trên máy. */
/** Link kết nối có khóa nên app không gửi về trang: đã nối thì chỉ báo đã nối, muốn đổi thì dán link mới. */
async function syncSection() {
  let data = await api('GET', '/api/sync');
  let changing = false;
  let timer;
  const box = h('div');
  const input = h('input', { type: 'text', class: 'input grow', id: 'link-ket-noi', autocomplete: 'off', 'aria-label': 'Link kết nối', placeholder: 'Dán link kết nối (kết thúc bằng /exec…)' });
  const folder = h('input', { type: 'text', class: 'input grow', 'aria-label': 'Link thư mục Drive', placeholder: 'https://drive.google.com/drive/folders/…' });
  /** Lượt đầu có thể lâu hơn một yêu cầu: xem lại tới khi xong. */
  const watch = () => {
    clearTimeout(timer);
    if (!data.running) return;
    timer = setTimeout(async () => {
      if (!box.isConnected) return;
      try { data = await api('GET', '/api/sync'); if (!data.running) await loadCatalog(); } catch { /* lần sau xem lại */ }
      draw();
    }, 5000);
  };
  const act = (method, body, done, url = '/api/sync') => guard(async () => {
    data = await api(method, url, body);
    input.value = '';
    changing = false;
    if (!data.running) await loadCatalog();
    draw();
    if (data.error) throw new Error(data.error);
    toast(data.running ? 'Đang đồng bộ, lần đầu mất vài phút' : done);
  });
  const save = () => act('PUT', { folder: input.value }, 'Đã kết nối');
  const change = () => { changing = !changing; input.value = ''; draw(); if (changing) input.focus(); };
  const leave = guard(async () => {
    if (!await confirmBox('Ngắt danh sách chung?', `Thiết bị đang có vẫn còn, nhưng máy này không gửi và nhận với máy khác nữa.${data.ready ? ' App không tự nối lại, muốn nối thì bấm "Nối lại" ở đây.' : data.web ? ' App xóa link khỏi máy này. Muốn nối lại thì cần link hoặc file cài, nên hãy tải file cài trước nếu chỉ máy này đang nối.' : ''}`, 'Ngắt')) return;
    await act('DELETE', undefined, 'Đã ngắt')();
  });
  const script = guard(async () => {
    const { code } = await api('POST', '/api/sync/script', { folder: folder.value });
    const area = h('textarea', { class: 'input code', rows: 10, readonly: true, 'aria-label': 'Mã Apps Script' });
    area.value = code;
    openDialog('Làm một lần trên Google', 'script', h('ol', { class: 'news-list' },
      h('li', {}, 'Mở ', h('a', { href: 'https://script.google.com/home/projects/create', target: '_blank', rel: 'noopener' }, 'script.google.com'), ' bằng tài khoản có thư mục.'),
      h('li', {}, 'Xóa mã có sẵn, dán mã dưới đây, bấm Lưu.'),
      h('li', {}, 'Chọn hàm capQuyen, bấm Run (Chạy) và cấp quyền. Google báo chưa xác minh ứng dụng thì bấm Advanced (Nâng cao) rồi đi tiếp: đây là mã của chính bạn.'),
      h('li', {}, 'Deploy (Triển khai) > New deployment > chọn loại Web app. Execute as: Me. Who has access: Anyone.'),
      h('li', {}, 'Chép Web app URL (kết thúc bằng /exec), dán vào ô link kết nối trong app rồi bấm Lưu.')),
    area, h('button', { type: 'button', class: 'btn primary', onclick: () => copyText(code, 'Đã chép mã') }, 'Chép mã'));
  });
  const installer = async (os) => {
    if (!await confirmBox('Tải file cài?', `File này chứa khóa sửa danh sách chung. Chỉ gửi cho người trong công ty, không đưa lên mạng.${os === 'windows' ? ' Ở máy kia, bấm đúp file để cài.' : ' Ở máy kia, mở Terminal, gõ bash và một dấu cách, kéo file vào rồi bấm Enter.'}`, 'Tải file', { danger: false })) return;
    download(`/api/sync/installer/${os}`, 'Đang tải file cài về máy');
  };
  const linkRow = () => h('div', { class: 'set-row' }, input,
    h('button', { type: 'button', class: 'btn primary', onclick: (e) => save()(e) }, 'Lưu'),
    data.connected && h('button', { type: 'button', class: 'btn', onclick: change }, 'Hủy'));
  const joined = () => [
    h('div', { class: 'set-row' },
      h('div', { class: 'grow' }, h('b', {}, 'Đã nối'), h('small', {}, data.web ? 'Qua Google Drive. Link được giữ kín, app không hiện lại.' : data.folder)),
      h('button', { type: 'button', class: 'btn', disabled: data.running, onclick: act('POST', {}, 'Đã đồng bộ') }, 'Đồng bộ ngay'),
      !changing && h('button', { type: 'button', class: 'btn', onclick: change }, 'Đổi link'),
      h('button', { type: 'button', class: 'btn', onclick: leave }, 'Ngắt')),
    changing && linkRow(),
    data.running && h('p', { class: 'muted' }, 'Đang đồng bộ, lần đầu mất vài phút.'),
    data.error && h('p', { class: 'warn-text' }, icon('alert'), data.error),
    data.at && h('p', { class: 'muted' }, `Đồng bộ lúc ${when(data.at)}. Nhận ${data.received} mã, gửi ${data.sent} mã.`),
    data.web && h('div', { class: 'set-row' },
      h('div', { class: 'grow' }, h('b', {}, 'Cài app cho máy khác'), h('small', {}, 'Chạy file này ở máy khác là máy đó tự nối, không phải dán link. Máy đã có app thì chạy cũng được, dữ liệu giữ nguyên.')),
      h('button', { type: 'button', class: 'btn', onclick: () => installer('windows') }, icon('down'), 'Windows'),
      h('button', { type: 'button', class: 'btn', onclick: () => installer('mac-linux') }, icon('down'), 'Mac, Linux')),
    data.web && h('p', { class: 'muted' }, 'Ai có file cài này đều sửa được danh sách, nên đừng gửi ra ngoài công ty.')];
  const apart = () => [
    data.ready && h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, 'Máy này chưa nối'), h('small', {}, 'App có sẵn link danh sách chung, bấm là nối, không phải dán gì.')),
      h('button', { type: 'button', class: 'btn primary', onclick: act('POST', {}, 'Đã kết nối', '/api/sync/default') }, 'Nối lại')),
    linkRow(),
    h('p', { class: 'muted' }, data.ready ? 'Muốn dùng danh sách khác thì dán link kết nối vào ô trên.' : 'Máy này chưa nối. Dễ nhất là chạy file cài tải từ máy đã nối (Cài đặt > Danh sách chung ở máy đó), hoặc dán link kết nối vào ô trên.'),
    h('div', { class: 'set-row' }, folder, h('button', { type: 'button', class: 'btn', onclick: script }, 'Lấy mã Apps Script')),
    h('p', { class: 'muted' }, 'Lấy mã Apps Script chỉ dành cho người tạo danh sách chung, làm một lần.')];
  const draw = () => {
    box.replaceChildren(section('Danh sách chung',
      h('p', {}, 'Thiết bị, mã, ảnh và link được dùng chung qua Google Drive. Dự án và phiếu vẫn chỉ nằm ở máy này.'), null,
      h('div', { class: 'set-list' }, data.connected ? joined() : apart())));
    watch();
  };
  draw();
  return box;
}

/** Thùng rác: phiếu đã xóa, đưa lại hoặc xóa hẳn. */
async function trashSection() {
  // Thủ kho khôi phục được dự án, còn từng phiếu mua thì không thấy.
  let [items, projects] = await Promise.all([can.papers ? api('GET', '/api/trash') : [], api('GET', '/api/trash/projects')]);
  const box = h('div');
  const back = (r) => guard(async () => { await api('POST', `/api/trash/${r.id}/restore`, {}); location.hash = `#/request/${r.id}`; toast('Đã khôi phục phiếu'); });
  const backProject = (p) => guard(async () => { const { name } = await api('POST', `/api/trash/projects/${p.id}/restore`, {}); location.hash = projectLink(name); toast('Đã khôi phục dự án'); });
  const purge = (r) => guard(async () => {
    if (!await confirmBox('Xóa hẳn phiếu này?', `Phiếu #${r.id}, ${r.items.length} món. Không lấy lại được từ thùng rác.`, 'Xóa hẳn')) return;
    items = await api('DELETE', `/api/trash/${r.id}`);
    draw();
  });
  const draw = () => box.replaceChildren(section('Thùng rác', h('p', {}, can.papers ? 'Dự án và phiếu đã xóa nằm ở đây. Phiếu chỉ mất khi bạn xóa hẳn.' : 'Dự án đã xóa nằm ở đây, khôi phục được.'), null, h('div', { class: 'set-list' },
    projects.map((p) => h('div', { class: 'set-row' },
      h('div', { class: 'grow' }, h('b', {}, `Dự án ${p.name}`), h('small', {}, [`xóa ${when(p.deletedAt)}`, p.requests > 0 && `khôi phục cùng ${p.requests} phiếu mua`].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'btn', onclick: backProject(p) }, 'Khôi phục'))),
    items.map((r) => h('div', { class: 'set-row' },
      h('div', { class: 'grow' }, h('b', {}, `${requestName(r.id, r.title)} · ${r.project || 'Chưa ghi dự án'}`),
        h('small', {}, [r.requester, r.date && `lập ${dmy(r.date)}`, `xóa ${when(r.deletedAt)}`, r.items.slice(0, 3).join(', ')].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'btn', onclick: back(r) }, 'Khôi phục'), can.admin && iconBtn('trash', `Xóa hẳn phiếu #${r.id}`, purge(r), 'del'))),
    !items.length && !projects.length && h('p', { class: 'muted' }, 'Thùng rác trống'))));
  draw();
  return box;
}

/** Công tắc cho AI đọc dữ liệu và nhật ký AI. */
async function aiSection() {
  let [{ data: on }, log] = await Promise.all([api('GET', '/api/ai'), api('GET', '/api/ai/log')]);
  let all = false;
  const box = h('div');
  const toggle = guard(async () => {
    if (!on && !await confirmBox('Cho AI đọc dữ liệu của app?', 'Khi có người hỏi, app gửi phần liên quan của dự án, phiếu, đơn đặt hàng, giá, tồn kho, lịch sử mua sang Google. Với khóa miễn phí, Google có thể dùng nội dung này để cải tiến sản phẩm và cho người của họ đọc; Google cũng khuyên không gửi thông tin mật lên gói miễn phí. Khóa AI, tài khoản và link Sheet không bao giờ được gửi.', 'Cho phép', { danger: false })) return;
    ({ data: on } = await api('PUT', '/api/ai/data', { on: !on }));
    log = await api('GET', '/api/ai/log');
    setChatReading(on);
    draw();
    toast(on ? 'AI đã được đọc dữ liệu' : 'AI không đọc dữ liệu nữa');
  });
  const line = (x) => (x.kind === 'switch' ? h('small', {}, x.note) : [
    h('small', {}, [x.sent.length ? `Đã gửi: ${x.sent.map((s) => (s.what === 'photo' ? s.label : `${s.label} (${s.rows} dòng)`)).join(', ')}` : 'Không gửi gì cho AI', x.note].filter(Boolean).join('. ')),
    x.done.length ? h('small', {}, `${x.agreedBy} đồng ý lúc ${when(x.agreedAt)}: ${x.done.map((d) => d.text).join('; ')}`) : x.plan.length > 0 && h('small', {}, `AI soạn ${x.plan.length} việc, chưa ai đồng ý`)]);
  const draw = () => box.replaceChildren(section('AI đọc dữ liệu',
    h('p', {}, on ? 'Đang bật: AI tra được dự án, phiếu, đơn đặt hàng, giá, tồn kho, lịch sử mua. Phần liên quan tới câu hỏi được gửi sang Google.' : 'Đang tắt: AI chỉ thấy danh mục thiết bị và nội dung chat. AI vẫn soạn được dự án, phiếu, thiết bị theo lời nhắn.'),
    h('button', { type: 'button', class: `btn${on ? '' : ' primary'}`, 'aria-pressed': String(on), onclick: toggle }, icon(on ? 'close' : 'check'), on ? 'Tắt' : 'Bật'),
    h('details', { class: 'set-more', open: all, ontoggle: (e) => { all = e.currentTarget.open; } }, h('summary', {}, `Nhật ký AI (${log.length}${log.length === 200 ? ' dòng mới nhất' : ''})`),
      h('div', { class: 'set-list' }, log.map((x) => h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, `${when(x.at)}${x.by ? ` · ${x.by}` : ''}`), line(x)))),
        !log.length && h('p', { class: 'muted' }, 'Chưa có lượt nào')))));
  draw();
  return box;
}

/** Nối app với Zalo Bot: dán khóa bot, ghép tài khoản Zalo bằng mã hiện ở đây. Khóa không bao giờ quay lại trình duyệt. */
async function zaloSection() {
  let z = await api('GET', '/api/zalo');
  const box = h('div', { id: 'zalo' });
  const save = async (method, url, body) => { z = await api(method, url, body); draw(); watch(); };
  // Đang chờ người dùng nhắn mã từ điện thoại thì hỏi lại liên tục để hiện ngay khi ghép xong.
  let timer = null;
  function watch() {
    clearTimeout(timer);
    if (!z.pairing) return;
    timer = setTimeout(async () => {
      if (!box.isConnected) return;
      const before = z;
      try { z = await api('GET', '/api/zalo'); } catch { /* lần sau hỏi lại */ }
      if (z.pairing?.code !== before.pairing?.code || z.error !== before.error || z.owner?.at !== before.owner?.at) draw();
      if (before.pairing && !z.pairing && z.owner && z.owner.at !== before.owner?.at) toast('Đã ghép tài khoản Zalo');
      watch();
    }, 2000);
  }
  let mine = {};
  try { mine = JSON.parse(localStorage.getItem('dnmh-me')) || {}; } catch { /* chưa lập phiếu nào */ }
  const setKey = () => askForm(z.ready ? 'Đổi khóa bot' : 'Dán khóa bot', 'Lưu', [['key', 'Khóa (Bot Token) Zalo gửi cho bạn sau khi tạo bot', { type: 'password', autocomplete: 'off', required: true }]], async ({ key }) => { await save('PUT', '/api/zalo', { key }); toast(`Đã nối với ${z.bot}`); });
  const pair = guard(() => save('POST', '/api/zalo/pair', { header: z.owner?.header || mine }));
  const names = () => askForm('Thông tin ghi vào phiếu lập qua Zalo', 'Lưu', [['requester', 'Người đề nghị', { maxlength: 200, value: z.owner.header.requester || '' }], ['department', 'Bộ phận', { maxlength: 200, value: z.owner.header.department || '' }]],
    (x) => save('PUT', '/api/zalo/header', { header: { ...z.owner.header, ...x } }));
  const unpair = guard(async () => { if (await confirmBox('Bỏ ghép tài khoản này?', `Bot không trả lời ${z.owner.name || 'tài khoản này'} nữa. Phiếu đã lập vẫn còn.`, 'Bỏ ghép')) await save('DELETE', '/api/zalo/pair'); });
  const forget = guard(async () => { if (await confirmBox('Ngắt Zalo?', 'App xóa khóa bot và tài khoản đã ghép. Muốn dùng lại thì dán khóa và ghép lại.', 'Ngắt')) await save('PUT', '/api/zalo', { key: '' }); });
  const step = (done, title, note, ...acts) => h('div', { class: 'set-row' }, h('span', { class: `dot${done ? ' on' : ''}` }), h('div', { class: 'grow' }, h('b', {}, title), note), ...acts);
  const draw = () => box.replaceChildren(section('Đặt hàng qua Zalo',
    h('p', {}, 'Nhắn các món cần đặt cho bot, xem bản nháp, trả lời "đồng ý" thì app ghi phiếu và gửi lại file Excel. Bot chỉ trả lời khi app đang mở trên máy này.'),
    z.ready && h('button', { type: 'button', class: 'btn', onclick: forget }, 'Ngắt Zalo'),
    h('div', { class: 'set-list' },
      z.error && h('p', { class: 'warn-text' }, icon('alert'), z.error),
      step(z.ready, z.ready ? `Bot: ${z.bot}` : '1. Tạo bot và dán khóa', z.ready ? h('small', {}, z.running ? 'Đang chờ tin nhắn' : 'Đang dừng') : h('small', {}, 'Trong Zalo, tìm mini app "Zalo Bot Creator", bấm "Tạo tài khoản Zalo Bot", đặt tên bắt đầu bằng chữ Bot. Zalo gửi khóa qua tin nhắn, chép khóa đó vào đây.'),
        h('button', { type: 'button', class: `btn${z.ready ? '' : ' primary'}`, onclick: setKey }, icon('key'), z.ready ? 'Đổi khóa' : 'Dán khóa')),
      z.ready && step(z.owner, z.owner ? `Chỉ nghe: ${z.owner.name || 'tài khoản đã ghép'}` : '2. Ghép tài khoản Zalo của bạn', z.owner ? h('small', {}, `Ghép lúc ${when(z.owner.at)}${z.lastAt ? ` · tin gần nhất ${when(z.lastAt)}` : ''}`) : h('small', {}, 'Người khác nhắn cho bot thì app bỏ qua.'),
        z.owner && h('button', { type: 'button', class: 'btn', onclick: unpair }, 'Bỏ ghép'),
        !z.pairing && h('button', { type: 'button', class: `btn${z.owner ? '' : ' primary'}`, onclick: pair }, z.owner ? 'Ghép lại' : 'Lấy mã ghép')),
      z.pairing && h('div', { class: 'zalo-code', role: 'status' }, h('span', {}, `Từ điện thoại, nhắn mã này cho ${z.bot}`), h('b', {}, z.pairing.code), h('small', {}, `Dùng được tới ${when(z.pairing.until)}. Đừng đưa mã cho người khác.`)),
      z.owner && h('div', { class: 'set-row' }, h('span', { class: 'dot on' }), h('div', { class: 'grow' }, h('b', {}, 'Ghi trên phiếu'), h('small', {}, [z.owner.header.requester || 'chưa có người đề nghị', z.owner.header.department].filter(Boolean).join(' · '))), h('button', { type: 'button', class: 'btn', onclick: names }, icon('edit'), 'Sửa')),
      z.owner && h('div', { class: 'set-row' }, h('span', { class: `dot${z.morning ? ' on' : ''}` }), h('div', { class: 'grow' }, h('b', {}, 'Nhắc hàng trễ mỗi sáng'), h('small', {}, z.morning ? 'Sau 8 giờ, lúc app đang mở, bot nhắn các món trễ và sắp đến hẹn. Không có thì không nhắn.' : 'Đang tắt')),
        h('button', { type: 'button', class: 'btn', 'aria-pressed': String(z.morning), onclick: guard(() => save('PUT', '/api/zalo/morning', { on: !z.morning })) }, z.morning ? 'Tắt' : 'Bật')),
      z.owner && h('div', { class: 'set-row' }, h('span', { class: `dot${z.photos ? ' on' : ''}` }), h('div', { class: 'grow' }, h('b', {}, 'Kèm ảnh khi đưa mã để chọn'), h('small', {}, z.photos ? 'Mỗi ảnh tính là một tin, gói miễn phí của Zalo cho gửi 3.000 tin mỗi tháng.' : 'Đang tắt, bot chỉ nhắn chữ')),
        h('button', { type: 'button', class: 'btn', 'aria-pressed': String(z.photos), onclick: guard(() => save('PUT', '/api/zalo/photos', { on: !z.photos })) }, z.photos ? 'Tắt' : 'Bật')),
      h('p', { class: 'muted' }, 'Tin nhắn và file Excel đi qua Zalo. Câu nào app không tự đọc được, và ảnh bạn gửi cho bot (tem, tờ danh sách), thì gửi sang Google để AI đọc. Phiếu nháp đang nói dở được giữ trên máy này tối đa 3 giờ. Danh mục, giá và danh sách dự án không gửi đi.'))));
  draw();
  watch();
  return box;
}

/** Chỗ dữ liệu còn thiếu hoặc nghi trùng. Chỉ liệt kê, người dùng tự sửa. */
async function checkSection() {
  const box = h('div');
  const opened = new Set();
  const load = async () => {
    const groups = await api('GET', '/api/data-check');
    const n = groups.reduce((x, g) => x + g.items.length, 0);
    const fix = (x) => guard(async () => { await loadCatalog(); const d = findDevice(x.deviceId); if (!d) await load(); else if (await deviceDialog(d)) await load(); });
    box.replaceChildren(section('Kiểm tra dữ liệu', h('p', {}, n ? 'Những chỗ nên xem lại để dữ liệu gọn và AI tra đúng. App chỉ liệt kê, không tự sửa hay xóa.' : 'Không thấy chỗ nào cần sửa.'),
      h('button', { type: 'button', class: 'btn', onclick: guard(load) }, icon('refresh'), 'Kiểm tra lại'),
      h('div', {}, groups.filter((g) => g.items.length).map((g) => h('details', { class: 'set-more', open: opened.has(g.key), ontoggle: (e) => { if (e.currentTarget.open) opened.add(g.key); else opened.delete(g.key); } }, h('summary', {}, `${g.title} (${g.items.length})`),
        h('div', { class: 'set-list' }, g.items.slice(0, 200).map((x) => h('div', { class: 'set-row' }, h('div', { class: 'grow' }, h('b', {}, x.text), x.sub && h('small', {}, x.sub)),
          x.requestId ? h('a', { class: 'btn', href: `#/request/${x.requestId}` }, 'Mở phiếu') : x.orderId ? h('a', { class: 'btn', href: `#/order/${x.orderId}` }, 'Mở đơn') : h('button', { type: 'button', class: 'btn', onclick: fix(x) }, 'Sửa'))),
          g.items.length > 200 && h('p', { class: 'muted' }, `Còn ${g.items.length - 200} mục nữa, hãy sửa bớt rồi kiểm tra lại.`)))))));
  };
  await load();
  return box;
}

/** Chọn vai trò đang làm. Chỉ hiện các vai trò tài khoản này có; chưa bật đăng nhập thì có đủ ba. */
function roleSection() {
  const { allowed } = work;
  const list = h('div', { class: 'work-roles', role: 'radiogroup', 'aria-label': 'Vai trò' });
  const pick = (key, name) => () => {
    if (work.role === key) return;
    work.role = key;
    dispatchEvent(new CustomEvent('dnmh-rights'));
    // Vẽ lại cả trang Cài đặt, vì mỗi vai trò có các mục khác nhau.
    settingsView(document.getElementById('view'), 'vai-tro').then(() => document.querySelector('.work-roles [aria-checked=true]')?.focus());
    toast(`Đang dùng vai trò ${name}`, { action: 'Mở trang đầu', onAction: () => { location.hash = homeOf(key); } });
  };
  const move = (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...list.children];
    all[(all.indexOf(e.currentTarget) + step + all.length) % all.length].focus();
  };
  list.append(...WORK.filter(([k]) => allowed.includes(k)).map(([key, name, img, , note]) => h('button', { type: 'button', class: 'work-role', role: 'radio', 'aria-checked': String(work.role === key), tabindex: work.role === key ? 0 : -1, onclick: pick(key, name), onkeydown: move },
    icon(img), h('span', {}, h('b', {}, name), h('small', {}, note)), h('i', {}, icon('check')))));
  return section('Vai trò', h('p', {}, me.enabled ? (allowed.length > 1 ? 'Chọn việc bạn đang làm. Quản trị quyết định tài khoản có những vai trò nào.' : 'Vai trò này do quản trị đặt cho tài khoản của bạn.')
    : 'Chọn việc bạn đang làm. App nhớ vai trò trên trình duyệt này. Vai trò chỉ đổi màn hình; muốn khóa quyền theo từng người thì bật đăng nhập ở mục Tài khoản.'), null, list);
}

const NOTES = { request: 'lập và sửa phiếu', buy: 'sửa phiếu, đánh dấu đặt và về', stock: 'xem dự án, phiếu và hàng đang về', approve: 'duyệt, trả lại phiếu', admin: 'tài khoản, sao lưu, link kho, khóa AI, cho AI đọc dữ liệu' };
/** Ô chọn quyền. Trả về phần tử và hàm đọc các quyền đang chọn. */
function rolePicker(chosen) {
  const boxes = ROLES.map(([key, label]) => [key, h('input', { type: 'checkbox', checked: chosen.includes(key) }), label]);
  return { el: h('div', { class: 'role-pick' }, boxes.map(([key, box, label]) => h('label', { class: 'check' }, box, h('span', {}, label, h('small', {}, NOTES[key]))))), read: () => boxes.filter(([, box]) => box.checked).map(([key]) => key) };
}
const PASSWORD = { type: 'password', autocomplete: 'new-password', minlength: 8 };

/** Tài khoản: chưa bật thì mời bật, đã bật thì quản trị thêm, sửa, khóa. */
async function accountSection(redraw) {
  const head = (note, action, body = null) => section('Tài khoản và duyệt phiếu', h('p', {}, note), action, body);
  if (!me.enabled) {
    return head(me.canSetup ? 'Đang tắt: ai mở được app cũng làm được mọi việc. Bật khi nhiều người dùng chung, để mỗi người có quyền riêng và phiếu ghi được ai đã duyệt.' : 'Đang tắt. Muốn bật, hãy mở app trên chính máy đang chạy app.',
      me.canSetup && h('button', { type: 'button', class: 'btn', onclick: guard(async () => { if (await setupLogin()) { dispatchEvent(new CustomEvent('dnmh-rights')); toast('Đã bật đăng nhập'); await redraw(); } }) }, icon('key'), 'Bật đăng nhập'));
  }
  const mine = h('button', { type: 'button', class: 'btn', onclick: () => changePassword() }, icon('key'), 'Đổi mật khẩu');
  if (!can.admin) return head(`Bạn đang dùng tài khoản ${me.user.name}.`, mine);
  let users = await api('GET', '/api/users');
  const box = h('div', { class: 'set-list' });
  const edit = (u) => async () => {
    const roles = rolePicker(u?.roles || ['request']);
    const done = await askForm(u ? `Sửa ${u.name}` : 'Thêm tài khoản', 'Lưu', [
      ['name', 'Họ tên', { required: true, value: u?.name }], ...(u ? [] : [['username', 'Tên đăng nhập', { required: true, autocomplete: 'off' }]]),
      ['password', u ? 'Mật khẩu mới, để trống nếu không đổi' : 'Mật khẩu ban đầu, ít nhất 8 ký tự', { ...PASSWORD, required: !u }],
    ], async ({ password, ...x }) => { users = await api(u ? 'PUT' : 'POST', u ? `/api/users/${u.id}` : '/api/users', { ...x, roles: roles.read(), ...(password && { password }) }); }, { extra: roles.el });
    if (done) { draw(); toast('Đã lưu tài khoản'); }
  };
  const lock = (u) => guard(async () => {
    if (u.active && !await confirmBox('Khóa tài khoản?', `${u.name} bị đăng xuất và không vào được app cho tới khi mở lại.`, 'Khóa')) return;
    users = await api('PUT', `/api/users/${u.id}`, { active: !u.active });
    draw();
  });
  const draw = () => box.replaceChildren(...users.map((u) => h('div', { class: `set-row${u.active ? '' : ' off'}` },
    h('div', { class: 'grow' }, h('b', {}, u.name), h('small', {}, `${u.username} · ${ROLES.filter(([k]) => u.roles.includes(k)).map(([, label]) => label).join(', ')}${u.active ? '' : ' · đang khóa'}`)),
    iconBtn('edit', `Sửa ${u.name}`, edit(u)), u.id !== me.user.id && h('button', { type: 'button', class: 'btn', onclick: lock(u) }, u.active ? 'Khóa' : 'Mở lại'))));
  draw();
  return head('Duyệt chỉ để ghi nhận: phiếu chưa duyệt vẫn đặt mua được.', h('div', { class: 'acts' }, mine, h('button', { type: 'button', class: 'btn primary', onclick: edit(null) }, icon('plus'), 'Thêm')), box);
}

/** Máy khác vào app: đang mở hay đóng, địa chỉ để gõ, và các bước tự làm. App không tự đổi cài đặt này. */
async function networkSection() {
  const net = await api('GET', '/api/network');
  const step = (title, ...more) => h('li', {}, h('b', {}, title), h('span', {}, more));
  const copy = (text) => iconBtn('copy', `Chép ${text}`, guard(() => copyText(text, 'Đã chép')));
  const code = (text) => h('span', { class: 'net-code' }, h('code', {}, text), copy(text));
  const sites = [...net.sites, ...(net.name ? [net.name] : [])];
  const account = h('button', { type: 'button', class: 'link', onclick: () => settingsView(document.getElementById('view'), 'tai-khoan') }, 'Cài đặt > Tài khoản');
  const state = net.open ? (net.login ? 'Máy khác trong mạng đang mở được app và phải đăng nhập.' : 'Máy khác trong mạng đang mở được app.') : 'Chỉ máy này mở được app.';
  const guide = [
    !net.login && step('Bật đăng nhập trước.', 'Vào ', account, ' trên máy chạy app, bấm "Bật đăng nhập" rồi thêm tài khoản cho từng người. Thủ kho chỉ tích quyền Thủ kho thì máy chủ mới giấu giá.'),
    !net.open && step('Cho máy khác vào.', 'Mở file ', net.file ? code(net.file) : code('data/cau-hinh.txt'), ' bằng Notepad, thêm một dòng ', code('HOST=0.0.0.0'), ' rồi lưu.'),
    !net.open && step('Mở lại app.', 'Vào Cài đặt > Tắt app, rồi mở lại bằng biểu tượng App mua hàng.'),
    step('Cho qua tường lửa.', 'Windows hỏi về Node.js thì chỉ tích mạng riêng (Private), không tích mạng công cộng (Public). Lỡ bấm hủy thì vào Windows Security > Firewall & network protection > Allow an app through firewall, tìm Node.js và tích Private.'),
    step('Mở từ máy khác.', 'Máy đó dùng chung mạng với máy này, mở trình duyệt và gõ địa chỉ ở trên. Điện thoại nên dùng địa chỉ số.'),
  ].filter(Boolean);
  return section('Cho máy khác dùng', h('p', {}, state), null, h('div', { class: 'net' },
    net.open && !net.login && h('p', { class: 'warn-text' }, icon('alert'), 'App chưa bật đăng nhập, nên ai trong mạng cũng xem được giá và sửa được số tồn.'),
    sites.length > 0 ? h('div', {}, h('small', { class: 'muted' }, net.open ? 'Địa chỉ gõ ở máy khác:' : 'Khi đã mở, địa chỉ gõ ở máy khác là:'), sites.map(code)) : h('p', { class: 'warn-text' }, icon('alert'), 'Máy này chưa nối mạng nào.'),
    h('ol', { class: 'net-steps' }, guide),
    h('ul', { class: 'net-notes' }, h('li', {}, 'Máy này phải bật và không ngủ thì máy khác mới dùng được.'), h('li', {}, 'Địa chỉ số có thể đổi khi cục phát mạng khởi động lại. Không vào được thì xem lại mục này.'), h('li', {}, 'Đường truyền không mã hóa: chỉ dùng trong mạng công ty, đừng mở ra Internet.'))));
}

/** Tắt app: chỉ hiện trên chính máy đang chạy app. */
const stopSection = () => section('Tắt app', h('p', {}, 'App chạy ẩn trên máy này, đóng trình duyệt thì app vẫn chạy để người khác dùng.'),
  h('button', { type: 'button', class: 'btn danger', onclick: guard(async () => {
    if (!await confirmBox('Tắt app?', 'Người khác trong mạng đang mở app sẽ mất kết nối, phần đang gõ dở của họ chưa lưu được. Mở lại bằng biểu tượng App mua hàng hoặc file mo-app trên máy này.', 'Tắt app')) return;
    await api('POST', '/api/stop', {});
    document.body.replaceChildren(h('main', { class: 'stopped' }, h('h1', {}, 'Đã tắt app'), h('p', {}, 'Dữ liệu đã lưu. Bạn đóng trang này được rồi, mở lại app bằng biểu tượng App mua hàng hoặc file mo-app.')));
  }) }, 'Tắt app'));

/** Mỗi lần chỉ hiện một phần, chọn ở cột bên trái. focus: phần mở sẵn, ví dụ 'kho'. */
export async function settingsView(root, focus) {
  const parts = [
    ['vai-tro', 'user', 'Vai trò', roleSection, work.allowed.length > 0], ['tai-khoan', 'key', 'Tài khoản', () => accountSection(() => settingsView(root, 'tai-khoan')), true], ['may-khac', 'phone', 'Cho máy khác dùng', networkSection, can.admin], ['bo-phan', 'box', 'Bộ phận', departmentsSection, can.admin], ['kho', 'link', 'Kho Google Sheet', stocksSection, can.admin], ['chung', 'copy', 'Danh sách chung', syncSection, can.admin],
    ['ai', 'spark', 'AI đọc dữ liệu', aiSection, can.admin], ['zalo', 'phone', 'Zalo', zaloSection, can.admin], ['zalo-kho', 'truck', 'Zalo thủ kho', () => zaloKhoSection({ section, guard, when }), can.admin], ['kiem-tra', 'check', 'Kiểm tra dữ liệu', checkSection, can.edit], ['sao-luu', 'history', 'Sao lưu', backupSection, can.admin],
    ['thung-rac', 'trash', 'Thùng rác', trashSection, can.ask], ['tat-app', 'close', 'Tắt app', stopSection, me.canStop],
  ].filter((x) => x[4]);
  // Hiện ngay phần đang mở, các phần khác tải dần ở nền để bấm sang là có.
  const sections = parts.map(() => h('div'));
  const loading = new Map();
  const open = (key, i) => {
    if (!loading.has(key)) {
      sections[i].replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Đang tải…'));
      loading.set(key, Promise.resolve(parts[i][3]()).then((el) => { sections[i].replaceChildren(el); }, (e) => {
        loading.delete(key);
        sections[i].replaceChildren(h('p', { class: 'warn-text' }, icon('alert'), e.message));
      }));
    }
    return loading.get(key);
  };
  const show = (key) => Promise.all(parts.map(([k], i) => { sections[i].hidden = k !== key; tabs[i].setAttribute('aria-selected', String(k === key)); return k === key && open(k, i); }));
  const tabs = parts.map(([key, name, label]) => h('button', { type: 'button', class: 'set-tab', role: 'tab', onclick: () => { history.replaceState(null, '', `#/settings/${key}`); show(key); } }, icon(name), label));
  root.replaceChildren(h('div', { class: 'page settings' }, h('div', { class: 'page-head' }, h('h1', {}, 'Cài đặt')),
    h('div', { class: 'set-cols' }, h('div', { class: 'set-tabs', role: 'tablist', 'aria-label': 'Các phần cài đặt' }, tabs), h('div', {}, sections))));
  await show(parts.some(([k]) => k === focus) ? focus : parts[0][0]);
  if (focus === 'chung') document.getElementById('link-ket-noi')?.focus();
  (async () => {
    for (const [i, [key]] of parts.entries()) {
      // Kiểm tra dữ liệu có thể dài cả nghìn dòng, nên chờ người dùng bấm tới.
      if (key === 'kiem-tra') continue;
      if (!sections[i].isConnected) return;
      await open(key, i);
    }
  })();
}
