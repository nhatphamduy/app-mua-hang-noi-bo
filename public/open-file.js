import { h, api, toast, chooseFile, confirmBox, storeImage, today } from './util.js';
import { toLines, matchLine, liftCommon } from './match.js';
import { mergeFile } from './merge-file.js';
import { requestName } from './status.js';
import { catalog, loadCatalog } from './catalog.js';

const MAX_SHOWN = 12;

/**
 * Mở file Excel. File do app xuất thì dựng lại nguyên phiếu, giữ đúng nội dung trong file.
 * File khác trả về null để người gọi đưa sang bước nhập có kiểm tra.
 * buying: người mua đang mở, xem mergeFile. Trả về id của phiếu đã mở.
 */
export async function openOwnFile(file, requests, { buying = false } = {}) {
  const res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  if (!data.own) return null;
  if (data.cut) toast('File dài quá 2000 dòng, app chỉ đọc 2000 dòng đầu.', { bad: true });

  const known = data.uid && requests.find((r) => r.uid === data.uid);

  await loadCatalog();
  const lines = [];
  for (const { line, row } of toLines(data.rows, data.map, data.extras)) {
    const extra = data.extras[row];
    // Chỉ nối với danh mục khi chắc chắn; chữ và số luôn lấy đúng như trong file.
    const m = matchLine(line, catalog.devices);
    const hit = m.state === 'ok' ? m.options[0] : null;
    if (extra.link) line.note = line.note.split('\n').filter((x) => x.trim() !== extra.link).join('\n');
    const image = hit?.v.image || (extra.image && await storeImage(await (await fetch(extra.image)).blob()).catch(() => '')) || '';
    lines.push({ ...line, link: extra.link, marked: extra.marked, image, deviceId: hit?.d.id ?? null, variantId: hit?.v.id ?? null });
  }
  const header = { date: today(), ...data.header, title: data.title || '', deliveryDate: '', type: '', contract: '' };
  liftCommon(lines, header);
  if (known) {
    const old = await api('GET', `/api/requests/${known.id}`);
    // Tên phiếu đã đặt trong app thì giữ.
    header.title = old.header.title || header.title;
    // Kiểu ghi bộ trong Excel là lựa chọn ở app, không nằm trong file.
    header.setRows = old.header.setRows || '';
    // File của form cũ không có ghi chú chung thì giữ ghi chú đang có.
    header.note ??= old.header.note;
    const changes = mergeFile(old, { header, lines }, { buying, hasPrice: 'price' in data.map });
    if (!changes.length) { toast('File không có gì mới so với phiếu trong app'); return known.id; }
    const body = h('div', {}, h('p', {}, `${requestName(known.id, old.header.title)}, ${old.header.project || 'chưa ghi dự án'}. File khác với bản trong app ${changes.length} chỗ:`),
      h('ul', { class: 'opened' }, changes.slice(0, MAX_SHOWN).map((x) => h('li', { class: x.bad ? 'warn-text' : '' }, x.text)), changes.length > MAX_SHOWN && h('li', {}, `và ${changes.length - MAX_SHOWN} chỗ nữa`)),
      h('p', { class: 'muted' }, buying ? 'Lấy theo file thì dấu đã đặt, số đã về, giá và đơn hàng của các món còn trong phiếu vẫn giữ.' : 'Lấy theo file thì đơn hàng và số đã nhận của các món còn trong phiếu vẫn giữ.'));
    if (!await confirmBox('Phiếu này đã có trong app', body, 'Lấy theo file', { cancel: 'Giữ bản trong app', danger: false })) return known.id;
    await api('PUT', `/api/requests/${known.id}`, { version: old.version, header, lines });
    toast('Đã cập nhật theo file');
    return known.id;
  }
  toast('Đã mở phiếu từ file');
  return (await api('POST', '/api/requests', { uid: data.uid, header, lines })).id;
}

export const pickExcel = () => chooseFile('.xlsx', { multiple: true });

/** Mở lần lượt nhiều file. File lỗi hay không phải phiếu app xuất thì ghi lại lý do, các file khác vẫn mở. */
export async function openMany(files, options) {
  const results = [];
  for (const file of files) {
    try {
      const id = await openOwnFile(file, await api('GET', '/api/requests'), options);
      results.push(id ? { name: file.name, id } : { name: file.name, error: 'Không phải file app xuất, hãy mở riêng file này để kiểm tra từng cột.' });
    } catch (e) { results.push({ name: file.name, error: e.message }); }
  }
  return results;
}
