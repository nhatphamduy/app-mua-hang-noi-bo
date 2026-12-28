// Luồng phụ đọc phiếu, để trang không bị đứng trong lúc đọc. Bộ đọc chữ Tesseract và dữ liệu chữ nằm sẵn trong public/vendor,
// nên không cần Internet và ảnh phiếu không rời khỏi máy đang mở trang.
import tesseract from './vendor/tesseract.js';
import { readSlip } from './slip-ocr.js';

const at = (file) => new URL(`./vendor/${file}`, import.meta.url).href;
const LSTM_ONLY = 1;
let turn = 0;
let report = () => {};
/** Hai bộ đọc: một cho cả trang và chữ tiếng Việt, một chỉ đọc số và mã nên được chọn riêng tập chữ. */
let readers;
const make = async (langs, settings, logger) => {
  const worker = await tesseract.createWorker(langs, LSTM_ONLY, { workerPath: at('tesseract-worker.js'), corePath: at('tesseract-core.js'), langPath: at('').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', logger });
  await worker.setParameters({ user_defined_dpi: '240', ...settings });
  return worker;
};
const load = () => (readers ||= Promise.all([
  make(['vie', 'eng'], { tessedit_pageseg_mode: '11' }, (m) => { if (m.status === 'recognizing text') report(0.15 + m.progress * 0.45); }),
  make(['eng'], {}, () => {}),
]).catch((e) => { readers = null; throw e; }));

/** Bộ đọc trang đổi qua lại giữa Việt lẫn Anh (cả trang) và chỉ tiếng Việt (từng ô tên): khỏi mở thêm một bộ đọc nữa, đỡ bộ nhớ trên điện thoại. */
let langs = 'vie+eng';
const speak = async (want) => {
  const [reader] = await load();
  if (langs !== want) {
    await reader.reinitialize(want.split('+'), LSTM_ONLY);
    await reader.setParameters({ user_defined_dpi: '240', tessedit_pageseg_mode: want === 'vie' ? '6' : '11' });
    langs = want;
  }
  return reader;
};
const page = async (pgm) => {
  const reader = await speak('vie+eng');
  const { data } = await reader.recognize(new Blob([pgm]), {}, { blocks: true, text: false });
  return (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, conf: w.confidence, ...w.bbox })))));
};
const viet = async (pgm) => {
  const step = report;
  report = () => {};
  try { return (await (await speak('vie')).recognize(new Blob([pgm]))).data.text.replace(/\s+/g, ' ').trim(); } finally { report = step; }
};
const cell = async (pgm, { chars, lines }) => {
  const [, reader] = await load();
  await reader.setParameters({ tessedit_char_whitelist: chars, tessedit_pageseg_mode: lines ? '6' : '7' });
  return (await reader.recognize(new Blob([pgm]))).data.text.replace(/\s+/g, ' ').trim();
};

onmessage = async ({ data: { id, gray, words, known, us, force } }) => {
  turn = id;
  report = (part) => { if (turn === id) postMessage({ id, part }); };
  try {
    const { table, ...result } = await readSlip(gray, { page, cell, viet, words, known, us, force, step: report });
    postMessage({ id, result });
  } catch (e) {
    console.error(e);
    postMessage({ id, error: 'App không đọc được ảnh này. Bạn vẫn nhập tay theo ảnh được.' });
  }
};
