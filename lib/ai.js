import { HttpError } from './db.js';
import { codeKey, nameOf } from '../public/match.js';

// Gemini API của Google, dùng gói miễn phí. Hết lượt ở model đầu thì thử model sau.
// Tên model đổi theo thời gian: xem https://ai.google.dev/gemini-api/docs/pricing
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const URL_API = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIMEOUT_MS = 60_000;
const MAX_TEXT = 6000;
// Chỉ gửi lại phần cuối của cuộc chat, vì mỗi lượt đều kèm cả danh mục.
const MAX_TURNS = 20;
const MAX_HISTORY = 24_000;

const SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Câu trả lời cho người dùng, ngắn gọn, chữ thường không định dạng' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer', description: 'id trong danh mục, hoặc 0 nếu danh mục không có món phù hợp' },
          name: { type: 'string' }, brand: { type: 'string' }, code: { type: 'string' }, spec: { type: 'string' }, unit: { type: 'string' },
          qty: { type: 'number', description: '0 nếu không suy ra được số lượng' },
          why: { type: 'string', description: 'Lý do chọn, tối đa 12 từ' },
        },
        required: ['id', 'name', 'brand', 'code', 'spec', 'unit', 'qty', 'why'],
      },
    },
    ask: { type: 'array', items: { type: 'string' }, description: 'Điều còn thiếu cần người dùng làm rõ, tối đa 3 câu ngắn' },
  },
  required: ['reply', 'items', 'ask'],
};

const RULES = `Bạn là trợ lý trong app mua hàng nội bộ, giúp kỹ sư tự động hóa chọn thiết bị và lập danh sách cần mua. Trả lời bằng tiếng Việt.
- reply: trả lời thẳng câu mới nhất, ngắn gọn, không dùng Markdown, không chép lại danh sách vì app đã hiện items.
- items: danh sách ĐẦY ĐỦ sau khi sửa theo câu mới nhất, giữ nguyên các món người dùng không nhắc tới. Câu mới nhất không làm danh sách thay đổi thì để items rỗng, app giữ danh sách cũ.
- Ưu tiên món có trong DANH MỤC và ghi đúng id của món đó.
- Danh mục không có món phù hợp thì đặt id = 0 và ghi tên cùng thông số chung. Chỉ ghi mã hàng hoặc hãng nếu người dùng có nêu, không tự nghĩ ra.
- Chỉ liệt kê món người dùng nêu hoặc rõ ràng phải có để làm được việc họ mô tả.
- Không đoán số lượng: không suy ra được thì qty = 0. Điều gì chưa rõ thì hỏi ở ask.
- Bạn không thấy tồn kho, giá, phiếu và dự án. Được hỏi tới thì nói rõ là không thấy và chỉ chỗ xem trong app, không đoán. Không chắc thông số kỹ thuật thì nói là cần xem tài liệu của hãng.`;

const clip = (s, n) => String(s || '').replace(/[\s|]+/g, ' ').trim().slice(0, n);

/** Chỉ gửi tên, hãng, mã, quy cách. Không gửi tồn kho, phiếu, dự án hay tên người. */
const catalogText = (devices) => devices.flatMap((d) => d.variants.map((v) => [v.id, clip(nameOf(d, v), 100), clip(v.brand, 40), clip(v.code, 60), clip(v.spec, 120)].join('|'))).join('\n');

const outputText = (data) => (data.steps || []).filter((s) => s.type === 'model_output')
  .flatMap((s) => s.content || []).filter((c) => typeof c.text === 'string').map((c) => c.text).join('');

/** AI có thể trả sai: id lạ thì bỏ, mã và hãng không có trong lời người dùng thì xóa. */
export function checkItems(answer, devices, asked) {
  const variants = new Map(devices.flatMap((d) => d.variants.map((v) => [v.id, d])));
  const said = codeKey(asked);
  const known = (s) => (s && said.includes(codeKey(s)) ? clip(s, 200) : '');
  return {
    items: (Array.isArray(answer?.items) ? answer.items : []).slice(0, 200).flatMap((x) => {
      const variantId = variants.has(x?.id) ? x.id : null;
      const name = clip(x?.name, 300);
      if (!variantId && !name) return [];
      const qty = Number(x.qty);
      return [{ variantId, name, brand: known(x.brand), code: known(x.code), spec: clip(x.spec, 500), unit: clip(x.unit, 50), qty: qty > 0 && qty < 1e6 ? qty : 0, why: clip(x.why, 160) }];
    }),
    ask: (Array.isArray(answer?.ask) ? answer.ask : []).map((s) => clip(s, 200)).filter(Boolean).slice(0, 3),
  };
}

/** Cuộc chat thành chữ cho AI. Chỉ kèm danh sách gần nhất, vì các bản trước đã được thay. */
function transcript(messages) {
  const latest = messages.findLastIndex((m) => m.role === 'ai' && m.items.length);
  return messages.map((m, i) => (m.role === 'user' ? `NGƯỜI DÙNG: ${m.text}` : `TRỢ LÝ: ${m.text}${i === latest ? `\nDANH SÁCH HIỆN TẠI: ${JSON.stringify(m.items)}` : ''}`)).join('\n\n');
}

/** Nhận cuộc chat từ trình duyệt: bỏ phần lạ, giữ các lượt cuối vừa giới hạn. */
function cleanMessages(list) {
  const messages = (Array.isArray(list) ? list : []).filter((m) => m && ['user', 'ai'].includes(m.role)).map((m) => ({
    role: m.role, text: String(m.text ?? '').trim(),
    items: (Array.isArray(m.items) ? m.items : []).slice(0, 200).map((x) => ({
      id: Number(x?.variantId) || 0, name: clip(x?.name, 200), brand: clip(x?.brand, 60), code: clip(x?.code, 100), spec: clip(x?.spec, 200), unit: clip(x?.unit, 30), qty: Number(x?.qty) || 0,
    })),
  }));
  const last = messages.at(-1);
  if (last?.role !== 'user' || !last.text) throw new HttpError(400, 'Hãy nhập điều bạn cần.');
  if (last.text.length > MAX_TEXT) throw new HttpError(400, `Tin nhắn quá dài, tối đa ${MAX_TEXT} ký tự.`);
  const kept = messages.slice(-MAX_TURNS);
  while (kept.length > 1 && kept.reduce((n, m) => n + m.text.length, 0) > MAX_HISTORY) kept.shift();
  // Mã và hãng người dùng từng nêu ở bất kỳ lượt nào đều tính là đã nêu.
  return { kept, asked: messages.filter((m) => m.role === 'user').map((m) => m.text).join('\n') };
}

/** Một lượt chat. Trả về { reply, items, ask }; items rỗng nghĩa là danh sách không đổi. */
export async function chat({ key, messages, devices, fetchImpl = fetch }) {
  if (!key) throw new HttpError(400, 'Chưa có khóa AI.');
  const { kept, asked } = cleanMessages(messages);
  const input = `${RULES}\n\nDANH MỤC (id|tên|hãng|mã|quy cách):\n${catalogText(devices)}\n\nCUỘC CHAT:\n${transcript(kept)}`;
  let last;
  for (const model of MODELS) {
    let res;
    try {
      res = await fetchImpl(URL_API, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ model, input, store: false, response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA } }),
      });
    } catch (e) {
      throw new HttpError(502, e.name === 'TimeoutError' ? 'AI trả lời quá lâu, hãy thử lại.' : 'Không kết nối được tới AI. Hãy kiểm tra mạng.');
    }
    const body = await res.text();
    if (res.ok) {
      try {
        const answer = JSON.parse(outputText(JSON.parse(body)));
        const { items, ask } = checkItems(answer, devices, asked);
        const reply = String(answer.reply ?? '').trim().slice(0, 4000) || (items.length ? 'Đây là danh sách tôi lập được.' : '');
        if (!reply && !ask.length) throw new Error();
        return { reply, items, ask };
      } catch { throw new HttpError(502, 'AI trả lời không đọc được, hãy thử lại.'); }
    }
    console.error('AI:', model, res.status, body.slice(0, 300));
    if (res.status === 401 || res.status === 403 || /API[_ ]key/i.test(body)) throw new HttpError(400, 'Khóa AI không dùng được. Hãy kiểm tra lại khóa.');
    last = res.status;
    if (![404, 429, 500, 503].includes(res.status)) break;
  }
  throw new HttpError(502, last === 429 ? 'Đã hết lượt AI miễn phí, hãy thử lại sau.' : `AI báo lỗi ${last}, hãy thử lại sau.`);
}
