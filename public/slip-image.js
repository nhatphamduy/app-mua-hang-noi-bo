// Sửa ảnh chụp phiếu trước khi đọc chữ: nắn thẳng tờ giấy, làm đều ánh sáng, tìm rồi xóa đường kẻ bảng.
// Chỉ tính trên mảng xám { w, h, px }, không đụng tới trang, nên kiểm thử được bằng Node.

const image = (w, h, px = new Uint8Array(w * h)) => ({ w, h, px });

/** Ảnh RGBA của canvas thành ảnh xám. Mực màu như con dấu đỏ, nét bút xanh thì làm nhạt đi, để chữ in đen bị đè lên vẫn đọc được. */
export function toGray({ width: w, height: h, data }) {
  const out = image(w, h);
  for (let i = 0, j = 0; i < out.px.length; i += 1, j += 4) {
    const [r, g, b] = [data[j], data[j + 1], data[j + 2]];
    const v = (r * 77 + g * 150 + b * 29) >> 8;
    const top = Math.max(r, g, b);
    const gap = top - Math.min(r, g, b);
    // Chữ đen chụp chỗ tối hơi ám màu, nên phải lệch màu rõ mới coi là mực màu.
    const color = Math.min((gap / (top || 1) - 0.18) * 5, (gap - 34) / 26);
    out.px[i] = color > 0 && top > 70 ? v + (top - v) * Math.min(1, color) : v;
  }
  return out;
}
/** Thu nhỏ bằng trung bình ô. k: số điểm ảnh gộp mỗi chiều. */
function shrink(src, k) {
  const out = image(Math.floor(src.w / k), Math.floor(src.h / k));
  for (let y = 0; y < out.h; y += 1) for (let x = 0; x < out.w; x += 1) {
    let sum = 0;
    for (let j = 0; j < k; j += 1) for (let i = 0; i < k; i += 1) sum += src.px[(y * k + j) * src.w + x * k + i];
    out.px[y * out.w + x] = sum / (k * k);
  }
  return out;
}
/** Ngưỡng tách sáng tối của cả ảnh, cách của Otsu. */
function splitAt(px) {
  const hist = new Float64Array(256);
  for (const v of px) hist[v] += 1;
  let all = 0;
  for (let i = 0; i < 256; i += 1) all += i * hist[i];
  let [n, sum, best, at] = [0, 0, 0, 128];
  for (let i = 0; i < 256; i += 1) {
    n += hist[i];
    sum += i * hist[i];
    const rest = px.length - n;
    if (!n || !rest) continue;
    const gap = n * rest * (sum / n - (all - sum) / rest) ** 2;
    if (gap > best) { best = gap; at = i; }
  }
  return at;
}

/** Vùng sáng lớn nhất trên ngưỡng cut và bốn góc của nó. fill: vùng sáng lấp bao nhiêu phần tứ giác. */
function brightest(s, cut) {
  const seen = new Uint8Array(s.px.length);
  let page = [];
  for (let start = 0; start < s.px.length; start += 1) {
    if (seen[start] || s.px[start] <= cut) continue;
    const stack = [start];
    const list = [];
    seen[start] = 1;
    while (stack.length) {
      const at = stack.pop();
      list.push(at);
      const x = at % s.w;
      for (const next of [x > 0 ? at - 1 : -1, x < s.w - 1 ? at + 1 : -1, at - s.w, at + s.w]) if (next >= 0 && next < s.px.length && !seen[next] && s.px[next] > cut) { seen[next] = 1; stack.push(next); }
    }
    if (list.length > page.length) page = list;
  }
  if (page.length < s.px.length * 0.2) return null;
  const pick = (f) => page.reduce((best, at) => { const v = f(at % s.w, Math.floor(at / s.w)); return v > best.v ? { v, at } : best; }, { v: -Infinity, at: 0 }).at;
  const corners = [pick((x, y) => -x - y), pick((x, y) => x - y), pick((x, y) => x + y), pick((x, y) => y - x)].map((at) => [at % s.w, Math.floor(at / s.w)]);
  const area = Math.abs(corners.reduce((n, [x, y], i) => { const [u, v] = corners[(i + 1) % 4]; return n + x * v - u * y; }, 0)) / 2;
  if (!area) return null;
  // Cạnh đối của tờ giấy chụp hơi xiên vẫn gần bằng nhau; lệch nhiều là góc bắt nhầm.
  const side = corners.map(([x, y], i) => Math.hypot(x - corners[(i + 1) % 4][0], y - corners[(i + 1) % 4][1]));
  const even = Math.min(side[0], side[2]) / Math.max(side[0], side[2]) * (Math.min(side[1], side[3]) / Math.max(side[1], side[3]));
  // Sát mép trong là giấy, sát mép ngoài là bàn: chênh sáng ở cả bốn cạnh, lấy cạnh kém nhất.
  const [mx, my] = [corners.reduce((n, c) => n + c[0], 0) / 4, corners.reduce((n, c) => n + c[1], 0) / 4];
  const edge = Math.min(...corners.map(([x, y], i) => {
    const [u, v] = corners[(i + 1) % 4];
    const d = Math.hypot(u - x, v - y) || 1;
    let [nx, ny] = [(v - y) / d, (x - u) / d];
    if ((x + u) / 2 * nx + (y + v) / 2 * ny < mx * nx + my * ny) [nx, ny] = [-nx, -ny];
    const at = (px, py) => s.px[Math.max(0, Math.min(s.h - 1, Math.round(py))) * s.w + Math.max(0, Math.min(s.w - 1, Math.round(px)))];
    const gaps = [];
    for (let t = 0.05; t < 0.96; t += 0.05) { const [px, py] = [x + (u - x) * t, y + (v - y) * t]; const inside = at(px - nx * 5, py - ny * 5); gaps.push((inside - at(px + nx * 5, py + ny * 5)) / Math.max(20, inside)); }
    return gaps.sort((a, b) => a - b)[Math.floor(gaps.length * 0.3)];
  }));
  return { corners, area, fill: page.length / area, even, edge };
}
/** Bù chỗ sáng chỗ tối: tờ giấy thường nằm giữa ảnh, nên lấy độ sáng của nó ở giữa làm chuẩn rồi chia cả ảnh theo một mặt nghiêng. */
function levelLight(s) {
  const dots = [];
  for (let y = Math.floor(s.h * 0.25); y < s.h * 0.75; y += 8) for (let x = Math.floor(s.w * 0.25); x < s.w * 0.75; x += 8) {
    let top = 1;
    for (let j = 0; j < 8; j += 2) for (let i = 0; i < 8; i += 2) top = Math.max(top, s.px[(y + j) * s.w + x + i]);
    dots.push([x / s.w - 0.5, y / s.h - 0.5, Math.log(top)]);
  }
  // Độ dốc sáng theo từng chiều, trung bình các chênh lệch giữa hai nửa; ở giữa ảnh hai trục không ảnh hưởng nhau.
  const mean = dots.reduce((n, d) => n + d[2], 0) / dots.length;
  const slope = (k) => { let [a, b] = [0, 0]; for (const d of dots) { a += d[k] * (d[2] - mean); b += d[k] * d[k]; } return a / b; };
  const [gx, gy] = [slope(0), slope(1)];
  const out = new Float32Array(s.px.length);
  for (let y = 0; y < s.h; y += 1) for (let x = 0; x < s.w; x += 1) { const v = s.px[y * s.w + x] / Math.exp(mean + gx * (x / s.w - 0.5) + gy * (y / s.h - 0.5)); out[y * s.w + x] = v; }
  for (let i = 0; i < out.length; i += 1) s.px[i] = Math.min(255, out[i] * 200);
}
/** Bốn góc tờ giấy trên nền tối hơn: [trên trái, trên phải, dưới phải, dưới trái], hoặc null nếu không thấy rõ. */
export function findPage(src) {
  const k = Math.max(1, Math.round(Math.max(src.w, src.h) / 400));
  const s = shrink(src, k);
  levelLight(s);
  const mid = splitAt(s.px);
  // Ảnh chỗ sáng chỗ tối thì một ngưỡng chung có thể cắt mất phần giấy tối, nên thử vài ngưỡng rồi lấy tứ giác đầy đặn có mép rõ nhất.
  const found = [1.2, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5].map((x) => brightest(s, mid * x)).filter((x) => x && x.fill > 0.88 && x.fill < 1.08 && x.even > 0.65 && x.edge > 0.12);
  const best = found.sort((a, b) => b.edge * b.fill * b.even - a.edge * a.fill * a.even)[0];
  return best ? best.corners.map(([x, y]) => [(x + 0.5) * k, (y + 0.5) * k]) : null;
}

/** Hệ số đổi từ hình chữ nhật w x h sang tứ giác. */
function mapping(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const [dx1, dx2, sx] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, sy] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const det = dx1 * dy2 - dx2 * dy1;
  const [g, k] = [(sx * dy2 - dx2 * sy) / det, (dx1 * sy - sx * dy1) / det];
  const [a, b, d, e] = [x1 - x0 + g * x1, x3 - x0 + k * x3, y1 - y0 + g * y1, y3 - y0 + k * y3];
  return (x, y) => { const [u, v] = [x / w, y / h]; const z = g * u + k * v + 1; return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z]; };
}
/** Vẽ lại ảnh w x h, mỗi điểm lấy ở chỗ from(x, y) của ảnh gốc. */
function redraw(src, w, h, from) {
  const out = image(w, h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const [u, v] = from(x, y);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    if (i < 0 || j < 0 || i >= src.w - 1 || j >= src.h - 1) { out.px[y * w + x] = 255; continue; }
    const [p, q, at] = [u - i, v - j, j * src.w + i];
    out.px[y * w + x] = (src.px[at] * (1 - p) + src.px[at + 1] * p) * (1 - q) + (src.px[at + src.w] * (1 - p) + src.px[at + src.w + 1] * p) * q;
  }
  return out;
}

/** Chia cho độ sáng của nền giấy quanh đó: chỗ tối chỗ sáng thành trắng đều. */
export function evenLight(src, cell = 40) {
  const [cw, ch] = [Math.ceil(src.w / cell), Math.ceil(src.h / cell)];
  const back = new Float32Array(cw * ch);
  for (let cy = 0; cy < ch; cy += 1) for (let cx = 0; cx < cw; cx += 1) {
    const list = [];
    for (let y = cy * cell; y < Math.min(src.h, (cy + 1) * cell); y += 3) for (let x = cx * cell; x < Math.min(src.w, (cx + 1) * cell); x += 3) list.push(src.px[y * src.w + x]);
    list.sort((a, b) => a - b);
    back[cy * cw + cx] = list[Math.floor(list.length * 0.8)] || 1;
  }
  // Ô nằm trọn trong mảng chữ đậm hay nền xám thì lấy theo các ô bên cạnh.
  const wide = back.map((_, i) => { const [x, y] = [i % cw, Math.floor(i / cw)]; let m = 1; for (let j = -1; j <= 1; j += 1) for (let k = -1; k <= 1; k += 1) if (x + k >= 0 && x + k < cw && y + j >= 0 && y + j < ch) m = Math.max(m, back[(y + j) * cw + x + k]); return Math.max(back[i], m * 0.8); });
  const out = image(src.w, src.h);
  for (let y = 0; y < src.h; y += 1) {
    const fy = Math.min(ch - 1, Math.max(0, y / cell - 0.5));
    const [j, q] = [Math.min(ch - 1, Math.floor(fy)), fy - Math.floor(fy)];
    const down = Math.min(ch - 1, j + 1);
    for (let x = 0; x < src.w; x += 1) {
      const fx = Math.min(cw - 1, Math.max(0, x / cell - 0.5));
      const [i, p] = [Math.floor(fx), fx - Math.floor(fx)];
      const right = Math.min(cw - 1, i + 1);
      const light = (wide[j * cw + i] * (1 - p) + wide[j * cw + right] * p) * (1 - q) + (wide[down * cw + i] * (1 - p) + wide[down * cw + right] * p) * q;
      out.px[y * src.w + x] = Math.min(255, (src.px[y * src.w + x] / light) * 255);
    }
  }
  return out;
}
/** Kéo giãn độ đậm nhạt: mực về đen, giấy về trắng. */
function stretch(src) {
  const hist = new Uint32Array(256);
  for (const v of src.px) hist[v] += 1;
  let [n, low] = [0, 0];
  while (low < 200 && n < src.px.length * 0.012) { n += hist[low]; low += 1; }
  const span = Math.max(40, 235 - low);
  return image(src.w, src.h, src.px.map((v) => Math.max(0, Math.min(255, ((v - low) / span) * 255))));
}
function smooth(src) {
  const out = image(src.w, src.h, src.px.slice());
  for (let y = 1; y < src.h - 1; y += 1) for (let x = 1; x < src.w - 1; x += 1) {
    const i = y * src.w + x;
    const p = src.px;
    out.px[i] = (p[i] * 4 + (p[i - 1] + p[i + 1] + p[i - src.w] + p[i + src.w]) * 2 + p[i - src.w - 1] + p[i - src.w + 1] + p[i + src.w - 1] + p[i + src.w + 1]) >> 4;
  }
  return out;
}

/** Độ nét: chênh lệch lớn nhất giữa hai điểm cạnh nhau ở mép chữ, 0 tới 1. Ảnh nhòe thì mép chữ thoai thoải. */
export function sharpness(src) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let y = 0; y < src.h; y += 2) for (let x = 1; x < src.w; x += 1) { const d = Math.abs(src.px[y * src.w + x] - src.px[y * src.w + x - 1]); if (d > 20) { hist[d] += 1; n += 1; } }
  let [d, sum] = [255, 0];
  while (d > 20 && sum < n * 0.1) { sum += hist[d]; d -= 1; }
  return d / 255;
}
/** Góc nghiêng còn lại, độ. Đúng góc thì các dòng chữ dồn thành hàng rõ nhất. */
export function findTilt(src, most = 12) {
  const k = Math.max(1, Math.round(src.w / 700));
  const s = shrink(src, k);
  const dots = [];
  for (let y = 0; y < s.h; y += 1) for (let x = 0; x < s.w; x += 1) if (s.px[y * s.w + x] < 190) dots.push([x - s.w / 2, y]);
  if (dots.length < 200) return 0;
  const score = (deg) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const rows = new Float64Array(s.h + s.w);
    for (const [x, y] of dots) rows[Math.round(y - x * t + s.w / 2)] += 1;
    let sum = 0;
    for (let i = 1; i < rows.length; i += 1) sum += (rows[i] - rows[i - 1]) ** 2;
    return sum;
  };
  let [best, at] = [score(0), 0];
  for (let step = 1, around = most; step >= 0.05; around = step, step /= 4) {
    const mid = at;
    for (let deg = mid - around; deg <= mid + around + 1e-9; deg += step) { const v = score(deg); if (v > best) { best = v; at = deg; } }
  }
  return at;
}

/**
 * Đường kẻ dài của bảng: rows [{ y, x0, x1 }], cols [{ x, y0, y1 }]. Trả về cả ảnh đã xóa các đường đó, vì đường kẻ dính vào chữ làm đọc sai.
 */
export function takeLines(src) {
  const { w, h } = src;
  const dark = src.px.map((v) => (v < 185 ? 1 : 0));
  const out = image(w, h, src.px.slice());
  const wipe = new Uint8Array(w * h);
  const scan = (long, wide, at, least) => {
    const parts = [];
    for (let b = 0; b < wide; b += 1) {
      let [start, gap] = [-1, 0];
      for (let a = 0; a <= long; a += 1) {
        // Đường hơi cong hoặc hơi lệch: coi điểm sát trên, sát dưới cũng là của đường.
        const on = a < long && (dark[at(a, b)] || (b > 0 && dark[at(a, b - 1)] && dark[at(a, Math.min(wide - 1, b + 1))]));
        if (on) { if (start < 0) start = a; gap = 0; continue; }
        gap += 1;
        if (start >= 0 && (gap > 3 || a === long)) { const end = a - gap; if (end - start >= least) parts.push({ b, from: start, to: end }); start = -1; gap = 0; }
      }
    }
    return parts;
  };
  const group = (parts) => {
    const lines = [];
    for (const p of parts) {
      const near = lines.find((l) => p.b - l.last <= 3 && p.from < l.to + 40 && p.to > l.from - 40);
      if (near) { near.last = p.b; near.from = Math.min(near.from, p.from); near.to = Math.max(near.to, p.to); near.parts.push(p); } else lines.push({ first: p.b, last: p.b, from: p.from, to: p.to, parts: [p] });
    }
    // Dày quá thì là mảng đậm hay chữ to, không phải đường kẻ.
    return lines.filter((l) => l.last - l.first <= Math.max(14, (l.to - l.from) * 0.04));
  };
  /** Đường kẻ thì mảnh gần như suốt chiều dài; dòng chữ đậm bị nhòe thì chỗ dày chỗ mỏng. */
  const thin = (p, wide, at) => {
    let [ok, all] = [0, 0];
    for (let a = p.from; a <= p.to; a += 4) {
      let n = 1;
      for (let d = 1; d <= 14 && p.b - d >= 0 && dark[at(a, p.b - d)]; d += 1) n += 1;
      for (let d = 1; d <= 14 && p.b + d < wide && dark[at(a, p.b + d)]; d += 1) n += 1;
      all += 1;
      if (n <= 13) ok += 1;
    }
    return ok / all > 0.8;
  };
  const [atRow, atCol] = [(a, b) => b * w + a, (a, b) => a * w + b];
  const flat = scan(w, h, atRow, w * 0.07).filter((p) => thin(p, h, atRow));
  // Chụp hơi xiên thì đường dọc lệch dần, mỗi cột điểm ảnh chỉ được một khúc ngắn: nối các khúc lại. Khúc ngắn phải nối gần kín mới tính, kẻo các chữ "l", "1" xếp chồng cũng thành đường kẻ.
  const bits = scan(h, w, atCol, 26).filter((p) => thin(p, w, atCol));
  const solid = (l) => { const on = new Uint8Array(l.to - l.from + 1); let long = 0; for (const p of l.parts) { on.fill(1, p.from - l.from, p.to - l.from + 1); long = Math.max(long, p.to - p.from); } return long >= 62 ? true : on.length >= 90 && on.reduce((n, v) => n + v, 0) / on.length > 0.93; };
  const [rows, cols] = [group(flat), group(bits).filter(solid)];
  const tall = cols.flatMap((l) => l.parts);
  for (const p of flat) if (rows.some((l) => p.b >= l.first && p.b <= l.last)) for (let x = p.from; x <= p.to; x += 1) for (let d = -2; d <= 2; d += 1) if (p.b + d >= 0 && p.b + d < h) wipe[(p.b + d) * w + x] = 1;
  for (const p of tall) for (let y = p.from; y <= p.to; y += 1) for (let d = -2; d <= 2; d += 1) if (p.b + d >= 0 && p.b + d < w) wipe[y * w + p.b + d] = 1;
  // Vệt xám còn sót của đường kẻ mờ và vân giấy cũng về trắng.
  for (let i = 0; i < wipe.length; i += 1) if (wipe[i] || out.px[i] > 200) out.px[i] = 255;
  return { clean: out, rows: rows.map((l) => ({ y: (l.first + l.last) / 2, x0: l.from, x1: l.to })), cols: cols.map((l) => ({ x: (l.first + l.last) / 2, y0: l.from, y1: l.to })) };
}

const MAX_THICK = 13;
/**
 * Các đường kẻ mảnh, kể cả khi cong: mỗi đường là các điểm [dọc theo đường, vị trí]. down: tìm đường dọc.
 * Điểm mực thuộc một vệt dài theo hướng đường kẻ thì giữ, rồi nối các vệt chạm nhau ở hàng trên, hàng dưới.
 */
function traceLines(src, down, { run = 22, least }) {
  const [long, wide] = down ? [src.h, src.w] : [src.w, src.h];
  const at = down ? (a, b) => a * src.w + b : (a, b) => b * src.w + a;
  const dark = (a, b) => src.px[at(a, b)] < 150;
  const runs = [];
  const byRow = [];
  for (let b = 0; b < wide; b += 1) {
    byRow.push(runs.length);
    let [start, gap] = [-1, 0];
    for (let a = 0; a <= long; a += 1) {
      if (a < long && dark(a, b)) { if (start < 0) start = a; gap = 0; continue; }
      gap += 1;
      if (start < 0 || (gap <= 4 && a < long)) continue;
      const to = a - gap;
      if (to - start >= run) {
        // Mảng đậm hay nét chữ to thì dày.
        let [thin, all] = [0, 0];
        for (let x = start; x <= to; x += 5) { let n = 1; while (n <= MAX_THICK && b - n >= 0 && dark(x, b - n)) n += 1; let m = 1; while (n + m <= MAX_THICK + 1 && b + m < wide && dark(x, b + m)) m += 1; all += 1; if (n + m - 1 <= MAX_THICK) thin += 1; }
        if (thin / all > 0.7) runs.push({ b, from: start, to, on: runs.length });
      }
      start = -1;
      gap = 0;
    }
  }
  byRow.push(runs.length);
  const root = (i) => { let x = i; while (runs[x].on !== x) x = runs[x].on; for (let y = i; runs[y].on !== x;) { const next = runs[y].on; runs[y].on = x; y = next; } return x; };
  for (let b = 0; b < wide; b += 1) for (let i = byRow[b]; i < byRow[b + 1]; i += 1) for (let up = 1; up <= 2 && b - up >= 0; up += 1) for (let j = byRow[b - up]; j < byRow[b - up + 1]; j += 1) if (runs[j].from <= runs[i].to + 14 && runs[j].to >= runs[i].from - 14) runs[root(i)].on = root(j);
  const groups = new Map();
  for (let i = 0; i < runs.length; i += 1) { const k = root(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(runs[i]); }
  const out = [];
  for (const list of groups.values()) {
    const [from, to] = [Math.min(...list.map((x) => x.from)), Math.max(...list.map((x) => x.to))];
    if (to - from < least) continue;
    const step = 12;
    const sums = Array.from({ length: Math.ceil((to - from + 1) / step) }, () => [0, 0]);
    for (const x of list) for (let i = Math.floor((x.from - from) / step); i <= (x.to - from) / step; i += 1) { sums[i][0] += x.b; sums[i][1] += 1; }
    const points = sums.map(([n, k], i) => [from + (i + 0.5) * step, n / k, k]).filter((x) => x[2]);
    if (points.length < sums.length * 0.75) continue;
    // Cụm nối lẫn nhiều đường thì nhảy bậc: không dùng.
    if (points.some((p, i) => i && Math.abs(p[1] - points[i - 1][1]) > 9)) continue;
    out.push(points);
  }
  return out;
}
/** Giải hệ phương trình tuyến tính nhỏ. */
function solve(m, v) {
  const n = v.length;
  const a = m.map((row, i) => [...row, v[i]]);
  for (let i = 0; i < n; i += 1) {
    let best = i;
    for (let j = i + 1; j < n; j += 1) if (Math.abs(a[j][i]) > Math.abs(a[best][i])) best = j;
    [a[i], a[best]] = [a[best], a[i]];
    if (Math.abs(a[i][i]) < 1e-9) return null;
    for (let j = 0; j < n; j += 1) if (j !== i) { const k = a[j][i] / a[i][i]; for (let c = i; c <= n; c += 1) a[j][c] -= k * a[i][c]; }
  }
  return a.map((row, i) => row[n] / row[i]);
}
/**
 * Độ lệch cần bù để mọi đường trong lines thành thẳng: hàm (dọc, ngang) -> số điểm ảnh. Mỗi đường được nằm ở vị trí nào cũng được, miễn là thẳng.
 * terms: các cặp số mũ [dọc, ngang]; mũ dọc luôn từ 1, vì phần chỉ theo chiều ngang không làm đường cong hay thẳng.
 */
function bend(lines, terms, long, wide) {
  const basis = (a, b) => terms.map(([i, j]) => (a / long - 0.5) ** i * (b / wide - 0.5) ** j);
  const n = terms.length;
  const m = Array.from({ length: n }, () => new Float64Array(n));
  const v = new Float64Array(n);
  for (const line of lines) {
    const rows = line.map(([a, b]) => basis(a, b));
    const mean = terms.map((_, k) => rows.reduce((s, x) => s + x[k], 0) / rows.length);
    const mid = line.reduce((s, p) => s + p[1], 0) / line.length;
    rows.forEach((x, i) => { for (let k = 0; k < n; k += 1) { v[k] += (x[k] - mean[k]) * (line[i][1] - mid); for (let q = 0; q < n; q += 1) m[k][q] += (x[k] - mean[k]) * (x[q] - mean[q]); } });
  }
  // Chỗ không có đường kẻ thì đừng đoán: kéo các hệ số về 0.
  for (let k = 0; k < n; k += 1) m[k][k] += lines.reduce((s, l) => s + l.length, 0) * 2e-5 * (1 + terms[k][0] + terms[k][1]);
  const w = solve(m.map((row) => [...row]), [...v]);
  return w && ((a, b) => basis(a, b).reduce((s, x, k) => s + x * w[k], 0));
}
const powers = (i, j) => { const out = []; for (let a = 1; a <= i; a += 1) for (let b = 0; b <= j; b += 1) if (a + b <= Math.max(i, j) + 1) out.push([a, b]); return out; };
const lengthOf = (lines) => lines.reduce((n, l) => n + l.at(-1)[0] - l[0][0], 0);
/** Giấy cong, gập, chụp xiên: đường kẻ của phiếu bị cong thì bẻ cả trang cho đường kẻ thẳng lại, chữ thẳng theo. Lặp vài lần, lần sau bù phần còn lại. */
function flatten(src) {
  let out = src;
  for (const [i, j] of [[2, 1], [4, 2], [6, 3]]) {
    const flat = traceLines(out, false, { least: out.w * 0.12 });
    const tall = traceLines(out, true, { least: 90 });
    const dy = lengthOf(flat) > out.w * 0.8 ? bend(flat, powers(i, j), out.w, out.h) : null;
    const dx = lengthOf(tall) > out.w * 0.5 ? bend(tall, powers(i, j), out.h, out.w) : null;
    if (!dy && !dx) break;
    // Tính độ lệch ở lưới thưa rồi nội suy cho nhanh.
    const cell = 25;
    const [cw, ch] = [Math.ceil(out.w / cell) + 1, Math.ceil(out.h / cell) + 1];
    const [mx, my] = [new Float32Array(cw * ch), new Float32Array(cw * ch)];
    const cap = out.w * 0.08;
    let most = 0;
    for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) {
      const k = y * cw + x;
      my[k] = dy ? Math.max(-cap, Math.min(cap, dy(x * cell, y * cell))) : 0;
      mx[k] = dx ? Math.max(-cap, Math.min(cap, dx(y * cell, x * cell))) : 0;
      most = Math.max(most, Math.abs(mx[k]), Math.abs(my[k]));
    }
    if (most < 2) continue;
    const lerp = (m, x, y) => { const [i0, j0] = [Math.floor(x / cell), Math.floor(y / cell)]; const [p, q, k] = [x / cell - i0, y / cell - j0, j0 * cw + i0]; return (m[k] * (1 - p) + m[k + 1] * p) * (1 - q) + (m[k + cw] * (1 - p) + m[k + cw + 1] * p) * q; };
    out = redraw(out, out.w, out.h, (x, y) => [x + lerp(mx, x, y), y + lerp(my, x, y)]);
  }
  return out;
}

/** Ảnh chụp thành trang giấy thẳng, sáng đều, rộng khoảng width điểm. */
export function straighten(src, width = 2000) {
  const page = findPage(src);
  let flat;
  if (page) {
    const far = ([a, b], [c, d]) => Math.hypot(a - c, b - d);
    const [w0, h0] = [(far(page[0], page[1]) + far(page[3], page[2])) / 2, (far(page[0], page[3]) + far(page[1], page[2])) / 2];
    // Tờ giấy ngang hay dọc đều giữ chữ cỡ như nhau.
    const k = (w0 > h0 ? width * 1.3 : width) / w0;
    const [w, h] = [Math.round(w0 * k), Math.round(h0 * k)];
    flat = redraw(src, w, h, mapping(w, h, page));
    // Viền giấy và phần bàn sát mép không phải chữ.
    const edge = Math.round(w * 0.012);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (x < edge || y < edge || x >= w - edge || y >= h - edge) flat.px[y * w + x] = flat.px[Math.min(h - 1 - edge, Math.max(edge, y)) * w + Math.min(w - 1 - edge, Math.max(edge, x))];
  } else {
    const k = width / src.w;
    flat = redraw(src, width, Math.round(src.h * k), (x, y) => [x / k, y / k]);
  }
  let even = stretch(evenLight(smooth(flat)));
  const tilt = findTilt(even, page ? 3 : 14);
  if (Math.abs(tilt) > 0.08) {
    const [t, mid] = [(tilt * Math.PI) / 180, [even.w / 2, even.h / 2]];
    const [c, s] = [Math.cos(t), Math.sin(t)];
    even = redraw(even, even.w, even.h, (x, y) => [mid[0] + (x - mid[0]) * c - (y - mid[1]) * s, mid[1] + (x - mid[0]) * s + (y - mid[1]) * c]);
  }
  const sharp = sharpness(even);
  even = flatten(even);
  return { ...even, page: Boolean(page), tilt, sharp };
}
/** File ảnh xám PGM, dạng đơn giản nhất mà bộ đọc chữ nhận. */
export function toPgm({ w, h, px }) {
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
  const out = new Uint8Array(head.length + px.length);
  out.set(head);
  out.set(px, head.length);
  return out;
}
