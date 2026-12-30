// Tải ảnh từ một địa chỉ công khai. Nếu là trang sản phẩm thì lấy ảnh đại diện (og:image) của trang.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

// Chặn địa chỉ nội bộ để không ai dùng app làm cầu nối vào máy khác trong mạng công ty.
const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(net, bits, 'ipv6');
export function isPrivate(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] || ip;
  return PRIVATE.check(v4, isIP(v4) === 6 ? 'ipv6' : 'ipv4');
}

export class ImageError extends Error {
  constructor(message, permanent) { super(message); this.permanent = permanent; }
}

async function get(start, fetchImpl, resolve, max = MAX_BYTES) {
  let url = start;
  for (let hop = 0; hop < 6; hop += 1) {
    const u = URL.parse(url);
    if (!u || !['http:', 'https:'].includes(u.protocol)) throw new ImageError('Link không hợp lệ.', true);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    let addresses;
    try { addresses = await resolve(host, { all: true }); } catch { throw new ImageError(`Không kết nối được tới ${host}.`, false); }
    if (addresses.some((a) => isPrivate(a.address))) throw new ImageError('Không lấy ảnh từ địa chỉ trong mạng nội bộ.', true);
    let res;
    try {
      res = await fetchImpl(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DNMH-app)', Accept: 'image/*,text/html;q=0.9' } });
    } catch { throw new ImageError(`Không kết nối được tới ${host}.`, false); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel();
      url = new URL(res.headers.get('location'), u).href;
      continue;
    }
    if (!res.ok) throw new ImageError(`Trang ${host} không cho lấy ảnh (lỗi ${res.status}).`, res.status < 500 && res.status !== 429);
    const chunks = [];
    let size = 0;
    for await (const c of res.body) {
      size += c.length;
      if (size > max) throw new ImageError('Trang hoặc ảnh quá lớn.', true);
      chunks.push(c);
    }
    return { url: u.href, type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
  }
  throw new ImageError('Link chuyển hướng quá nhiều lần.', true);
}

export function findImage(html, base) {
  for (const tag of html.match(/<(?:meta|link)\b[^>]*>/gi) || []) {
    if (!/(?:og:image(?::secure_url|:url)?|twitter:image|image_src)["']/i.test(tag)) continue;
    const m = /(?:content|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag);
    const url = m && URL.parse((m[1] || m[2]).replaceAll('&amp;', '&'), base);
    if (url) return url.href;
  }
  return null;
}

const RASTER = /^image\/(png|jpeg|webp|gif|avif|bmp)$/;
export async function webImage(link, { fetchImpl = fetch, resolve = lookup } = {}) {
  let r = await get(link, fetchImpl, resolve);
  if (r.type === 'text/html') {
    const image = findImage(r.body.toString('utf8'), r.url);
    if (!image) throw new ImageError('Trang này không có ảnh đại diện. Hãy dán ảnh trực tiếp.', true);
    r = await get(image, fetchImpl, resolve);
  }
  if (!RASTER.test(r.type)) throw new ImageError('Link không dẫn tới ảnh.', true);
  return r;
}

/** Tải nguyên một file người dùng gửi, ví dụ ảnh gốc hay PDF gửi qua Zalo. Người gọi tự xem nội dung là loại gì. */
export const webFile = async (link, { fetchImpl = fetch, resolve = lookup, max } = {}) => (await get(link, fetchImpl, resolve, max)).body;
