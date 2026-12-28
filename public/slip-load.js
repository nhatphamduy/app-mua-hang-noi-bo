// Đưa ảnh và file PDF phiếu giao cho luồng đọc (slip-worker.js), nhận về các dòng nháp.
import { h } from './util.js';
import { toGray } from './slip-image.js';

/** Cạnh dài khi đọc. Lớn hơn chỉ chậm thêm chứ không đúng hơn. */
const LONG = 2400;
/** Trang PDF vẽ đúng bề rộng mà bộ đọc dùng. */
const PDF_WIDTH = 2000;
export const PDF_PAGES = 10;

const pixels = (canvas) => toGray(canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height));
const blank = (width, height) => {
  const canvas = h('canvas', { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  return [canvas, ctx];
};
export async function photoGray(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, LONG / Math.max(bmp.width, bmp.height));
  const [canvas, ctx] = blank(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return pixels(canvas);
}

/** Một đoạn chữ của PDF có thể gồm nhiều từ: chia bề ngang cho từng từ theo số chữ. */
export function wordsOf(items, turn) {
  return items.flatMap(({ str, width, height, transform }) => {
    const size = Math.hypot(transform[2], transform[3]) || height;
    if (!str.trim() || !size) return [];
    const step = width / str.length;
    return [...str.matchAll(/\S+/g)].map((m) => {
      const [x0, x1] = [transform[4] + step * m.index, transform[4] + step * (m.index + m[0].length)];
      const [a, b] = [turn(x0, transform[5] + size * 0.75), turn(x1, transform[5] - size * 0.05)];
      return { text: m[0], conf: 100, x0: Math.round(Math.min(a[0], b[0])), x1: Math.round(Math.max(a[0], b[0])), y0: Math.round(Math.min(a[1], b[1])), y1: Math.round(Math.max(a[1], b[1])) };
    });
  });
}
/** Các trang của file PDF: [{ blob, gray, words }]. words là null nếu trang chỉ là ảnh quét. cut: file còn trang chưa đọc. */
export async function pdfPages(file) {
  const pdfjs = await import('./vendor/pdf.js');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf-worker.js', import.meta.url).href;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise.catch((e) => { throw new Error(e.name === 'PasswordException' ? `"${file.name}" có mật khẩu nên app không mở được.` : `App không mở được "${file.name}". File có thể bị hỏng.`); });
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, PDF_PAGES); n += 1) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: PDF_WIDTH / page.getViewport({ scale: 1 }).width });
      const [canvas, canvasContext] = blank(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas, canvasContext, viewport }).promise;
      const words = wordsOf((await page.getTextContent()).items.filter((i) => i.str), (x, y) => viewport.convertToViewportPoint(x, y));
      pages.push({ blob: await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9)), gray: pixels(canvas), words: words.length >= 12 ? words : null });
    }
    return { pages, cut: doc.numPages > PDF_PAGES };
  } finally { await task.destroy(); }
}

/**
 * Bộ đọc phiếu của một cửa sổ. read(gray, { words, known, us, force, step }): đọc lần lượt, trả về kết quả của readSlip. stop(): bỏ các lượt đang chờ và trả lại bộ nhớ.
 */
export function slipReader() {
  let worker = null;
  let last = 0;
  let line = Promise.resolve();
  const waiting = new Map();
  const fail = (message) => { for (const w of waiting.values()) w.reject(Object.assign(new Error(message), { stopped: !message })); waiting.clear(); worker?.terminate(); worker = null; };
  const start = () => {
    worker = new Worker(new URL('./slip-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = (e) => { console.error(e); fail('Trình duyệt này không chạy được bộ đọc phiếu. Hãy cập nhật trình duyệt, hoặc nhập tay theo ảnh.'); };
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      if (data.part !== undefined) { w.step(data.part); return; }
      waiting.delete(data.id);
      if (data.error) w.reject(new Error(data.error)); else w.resolve(data.result);
    };
  };
  const ask = (gray, { words = null, known, us = '', force = false, step }) => new Promise((resolve, reject) => {
    if (!worker) start();
    last += 1;
    waiting.set(last, { resolve, reject, step });
    // Chỉ gửi phần cần để so mã; kết quả trả về số thứ tự rồi lấy lại món gốc.
    worker.postMessage({ id: last, gray, words, us, force, known: known.map(({ code, name, unit }, i) => ({ code, name, unit, i })) });
  }).then((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, item: l.item && known[l.item.i], near: l.near.map((x) => known[x.i]) })) }));
  let round = 0;
  return {
    read(gray, options) {
      const mine = round;
      const job = line.then(() => { if (mine !== round) throw Object.assign(new Error(''), { stopped: true }); return ask(gray, options); });
      line = job.catch(() => {});
      return job;
    },
    stop() { round += 1; fail(''); },
  };
}
