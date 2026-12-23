import { HttpError } from './db.js';
import { codeKey, nameOf } from '../public/match.js';

// Gemini API của Google, dùng gói miễn phí. Hết lượt ở model đầu thì thử model sau.
// Tên model đổi theo thời gian: xem https://ai.google.dev/gemini-api/docs/pricing
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const URL_API = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIMEOUT_MS = 60_000;
const MAX_TEXT = 6000;

const SCHEMA = {
  type: 'object',
  properties: {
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
  required: ['items', 'ask'],
};

const RULES = `Bạn giúp kỹ sư tự động hóa lập danh sách thiết bị cần mua. Trả lời bằng tiếng Việt.
- Ưu tiên món có trong DANH MỤC và ghi đúng id của món đó.
- Danh mục không có món phù hợp thì đặt id = 0 và ghi tên cùng thông số chung. Chỉ ghi mã hàng hoặc hãng nếu YÊU CẦU có nêu, không tự nghĩ ra.
- Chỉ liệt kê món người dùng nêu hoặc rõ ràng phải có để làm được việc họ mô tả.
- Không đoán số lượng: không suy ra được thì qty = 0. Điều gì chưa rõ thì hỏi ở ask.`;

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

export async function suggestList({ key, text, devices, fetchImpl = fetch }) {
  const asked = String(text || '').trim();
  if (!key) throw new HttpError(400, 'Chưa có khóa AI.');
  if (!asked) throw new HttpError(400, 'Hãy mô tả thứ bạn cần.');
  if (asked.length > MAX_TEXT) throw new HttpError(400, `Mô tả quá dài, tối đa ${MAX_TEXT} ký tự.`);
  const input = `${RULES}\n\nDANH MỤC (id|tên|hãng|mã|quy cách):\n${catalogText(devices)}\n\nYÊU CẦU:\n${asked}`;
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
      try { return checkItems(JSON.parse(outputText(JSON.parse(body))), devices, asked); } catch { throw new HttpError(502, 'AI trả lời không đọc được, hãy thử lại.'); }
    }
    console.error('AI:', model, res.status, body.slice(0, 300));
    if (res.status === 401 || res.status === 403 || /API[_ ]key/i.test(body)) throw new HttpError(400, 'Khóa AI không dùng được. Hãy kiểm tra lại khóa.');
    last = res.status;
    if (![404, 429, 500, 503].includes(res.status)) break;
  }
  throw new HttpError(502, last === 429 ? 'Đã hết lượt AI miễn phí, hãy thử lại sau.' : `AI báo lỗi ${last}, hãy thử lại sau.`);
}
