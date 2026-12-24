import { api, toast, chooseFile, confirmBox, storeImage, today } from './util.js';
import { toLines, matchLine, liftCommon, isDuplicate } from './match.js';
import { catalog, loadCatalog } from './catalog.js';

/**
 * Mở file Excel. File do app xuất thì dựng lại nguyên phiếu, giữ đúng nội dung trong file.
 * File khác trả về null để người gọi đưa sang bước nhập có kiểm tra.
 * Trả về id của phiếu đã mở.
 */
export async function openOwnFile(file, requests) {
  const res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  if (!data.own) return null;
  if (data.cut) toast('File dài quá 2000 dòng, app chỉ đọc 2000 dòng đầu.', { bad: true });

  const known = data.uid && requests.find((r) => r.uid === data.uid);
  if (known && !await confirmBox('Phiếu này đã có trong app', `${known.header.project || 'Chưa đặt tên'}. Lấy nội dung trong file thay cho bản đang có?`, 'Lấy theo file', { cancel: 'Giữ bản trong app', danger: false })) return known.id;

  await loadCatalog();
  const lines = [];
  for (const { line, row } of toLines(data.rows, data.map)) {
    const extra = data.extras[row];
    // Chỉ nối với danh mục khi chắc chắn; chữ và số luôn lấy đúng như trong file.
    const m = matchLine(line, catalog.devices);
    const hit = m.state === 'ok' ? m.options[0] : null;
    if (extra.link) line.note = line.note.split('\n').filter((x) => x.trim() !== extra.link).join('\n');
    const image = hit?.v.image || (extra.image && await storeImage(await (await fetch(extra.image)).blob()).catch(() => '')) || '';
    lines.push({ ...line, link: extra.link, marked: extra.marked, image, deviceId: hit?.d.id ?? null, variantId: hit?.v.id ?? null });
  }
  const header = { date: today(), ...data.header, deliveryDate: '', type: '', contract: '' };
  liftCommon(lines, header);
  if (known) {
    const { version, header: kept, lines: old } = await api('GET', `/api/requests/${known.id}`);
    // File theo form chung không có cột giá: giữ giá và nhà cung cấp đang có trong app.
    if (!('price' in data.map)) for (const l of lines) Object.assign(l, (({ price = 0, supplier = '' } = {}) => ({ price, supplier }))(old.find((x) => isDuplicate(x, l))));
    // Tên phiếu không có trong file nên giữ tên đang có.
    await api('PUT', `/api/requests/${known.id}`, { version, header: { ...header, title: kept.title }, lines });
    toast('Đã cập nhật theo file');
    return known.id;
  }
  toast('Đã mở phiếu từ file');
  return (await api('POST', '/api/requests', { uid: data.uid, header, lines })).id;
}

export const pickExcel = () => chooseFile('.xlsx', { multiple: true });

/** Mở lần lượt nhiều file. File lỗi hay không phải phiếu app xuất thì ghi lại lý do, các file khác vẫn mở. */
export async function openMany(files) {
  const results = [];
  for (const file of files) {
    try {
      const id = await openOwnFile(file, await api('GET', '/api/requests'));
      results.push(id ? { name: file.name, id } : { name: file.name, error: 'Không phải file app xuất, hãy mở riêng file này để kiểm tra từng cột.' });
    } catch (e) { results.push({ name: file.name, error: e.message }); }
  }
  return results;
}
