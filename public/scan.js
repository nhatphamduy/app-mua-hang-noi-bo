import { h, icon, toast, tile, openDialog, chooseFile } from './util.js';
import { matchScan, nameOf } from './match.js';
import { catalog, filterCatalog, saveDevice } from './catalog.js';

const AGAIN_MS = 4000;
let reader;
/** Bộ đọc mã vạch, QR (zxing, giấy phép MIT) nằm sẵn trong app nên không cần Internet. */
const loadReader = () => (reader ||= new Promise((resolve, reject) => {
  document.head.append(h('script', { src: '/vendor/zxing-reader.js', onload: resolve, onerror: () => { reader = null; reject(new Error('Không nạp được bộ đọc mã.')); } }));
}).then(() => {
  window.ZXingWASM.prepareZXingModule({ overrides: { locateFile: (file) => `/vendor/${file}` } });
  return (image) => window.ZXingWASM.readBarcodes(image, { tryHarder: true, maxNumberOfSymbols: 1 }).then((r) => r.find((x) => x.isValid)?.text.trim());
}));

const cameraError = (e) => ({
  NotAllowedError: 'Trình duyệt đang chặn camera. Hãy cho phép camera ở thanh địa chỉ.',
  NotFoundError: 'Máy này không có camera.', NotReadableError: 'Camera đang được ứng dụng khác dùng.',
}[e.name] || 'Không mở được camera.');

/** Quét mã để thêm món. onAdd(d, v) */
export async function scanDialog(onAdd) {
  const video = h('video', { muted: true, playsinline: true });
  video.muted = true;
  const hint = h('p', { class: 'scan-hint' }, 'Đưa mã vạch hoặc QR vào khung');
  const cameras = h('div');
  const found = h('div', { class: 'scan-found' });
  let stream = null;
  let open = true;
  let waiting = false;
  let last = { text: '', at: 0 };
  const stop = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

  const dlg = openDialog('Quét mã', 'mid',
    h('div', { class: 'scan-view' }, video, h('i')), hint, cameras,
    h('button', { type: 'button', class: 'btn', onclick: async () => {
      const file = await chooseFile();
      if (!file) return;
      try {
        const text = await (await loadReader())(file);
        if (text) hit(text); else toast('Không thấy mã trong ảnh này.', { bad: true });
      } catch (e) { toast(e.message, { bad: true }); }
    } }, icon('image'), 'Đọc từ ảnh'), found);
  dlg.addEventListener('close', () => { open = false; stop(); });

  const add = (d, v) => {
    onAdd(d, v);
    waiting = false;
    found.replaceChildren(h('div', { class: 'scan-ok' }, icon('check'), h('b', {}, nameOf(d, v)), h('span', {}, v.code)));
  };
  function hit(text) {
    if (waiting || (text === last.text && Date.now() - last.at < AGAIN_MS)) return;
    last = { text, at: Date.now() };
    const m = matchScan(text, catalog.devices);
    if (m.sure) { add(m.options[0].d, m.options[0].v); return; }
    // Chưa chắc là món nào: để người dùng chọn, lần quét sau app nhận ra ngay.
    waiting = true;
    const list = h('div', { class: 'tiles choose' });
    const learn = async (d, v) => {
      try {
        const full = catalog.devices.find((x) => x.id === d.id);
        await saveDevice(full.id, { ...full, variants: full.variants.map((x) => (x.id === v.id ? { ...x, barcode: text } : x)) });
        add(d, v);
      } catch (e) { toast(e.message, { bad: true }); }
    };
    const show = (options) => list.replaceChildren(...options.slice(0, 12).map((o) => tile(o.d, o.v, { twin: true, onclick: () => learn(o.d, o.v) })));
    show(m.options);
    found.replaceChildren(
      h('div', { class: 'scan-ask' }, h('b', {}, 'Mã này là món nào?'), h('code', {}, text.slice(0, 120)),
        h('button', { type: 'button', class: 'btn', onclick: () => { waiting = false; last.at = Date.now(); found.replaceChildren(); } }, 'Bỏ qua')),
      h('div', { class: 'search' }, icon('search'), h('input', { class: 'in', type: 'search', placeholder: 'Tìm món', 'aria-label': 'Tìm món cho mã này', oninput: (e) => show(e.target.value.trim() ? filterCatalog(e.target.value, {}).flatMap((d) => d.variants.map((v) => ({ d, v }))) : m.options) })),
      list);
  }

  async function start(deviceId) {
    stop();
    const s = await navigator.mediaDevices.getUserMedia({ video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }), width: { ideal: 1280 } } });
    if (!open) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s;
    video.srcObject = s;
    await video.play();
  }
  try {
    if (!navigator.mediaDevices) throw new Error();
    await start();
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    if (list.length > 1) cameras.replaceChildren(h('select', { class: 'in', 'aria-label': 'Camera', onchange: (e) => start(e.target.value).catch((x) => toast(cameraError(x), { bad: true })) }, list.map((d, i) => h('option', { value: d.deviceId }, d.label || `Camera ${i + 1}`))));
  } catch (e) { if (open) { hint.textContent = cameraError(e); hint.classList.add('bad'); } return; }

  const canvas = h('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    const decode = await loadReader();
    while (open) {
      if (!waiting && video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const text = await decode(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (text && open) hit(text);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  } catch (e) { if (open) toast(e.message, { bad: true }); }
}
