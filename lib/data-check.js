import { fold } from './stock.js';
import { loose, nameOf } from '../public/match.js';
import { projectKey, requestName } from '../public/status.js';
import { brandKey } from '../public/brands.js';

const plain = (s) => fold(s).replace(/\s+/g, ' ').trim();

/**
 * Liệt kê chỗ dữ liệu còn thiếu hoặc nghi trùng để người dùng tự sửa. Chỉ đọc, không sửa và không xóa gì.
 * Mỗi mục trỏ tới thiết bị (deviceId), phiếu (requestId) hoặc đơn đặt hàng (orderId).
 */
export function checkData({ devices, requests, orders = [] }) {
  const items = devices.flatMap((d) => d.variants.map((v) => ({ deviceId: d.id, name: nameOf(d, v), brand: v.brand, code: v.code, spec: v.spec, unit: d.unit })));
  const view = ({ deviceId, name, brand, code, spec }, more = '') => ({ deviceId, text: name, sub: [brand, code, spec, more].filter(Boolean).join(' · ') });

  // Nghi trùng: mã chỉ khác dấu cách, gạch nối, O và 0; hoặc không mã mà trùng cả tên, hãng, quy cách.
  const groups = Map.groupBy(items, (x) => (loose(x.code) ? `ma|${loose(x.code)}` : `ten|${plain(x.name)}|${brandKey(x.brand)}|${plain(x.spec)}`));
  const twins = [...groups.values()].filter((g) => g.length > 1).filter((g) => {
    // Cùng một mã ghi giống hệt nhau nhưng quy cách khác nhau là hai màu, hai loại của một mã, không phải trùng.
    const specs = new Set(g.map((x) => plain(x.spec)));
    return !(new Set(g.map((x) => x.code)).size === 1 && g[0].code && specs.size === g.length && !specs.has(''));
  });

  const request = (r) => ({ requestId: r.id, text: requestName(r.id, r.header.title), sub: [r.header.project, r.header.requester, `${r.lineCount} món`].filter(Boolean).join(' · ') });
  return [
    { key: 'code', title: 'Món chưa có mã hàng', items: items.filter((x) => !x.code).map((x) => view(x)) },
    { key: 'brand', title: 'Món chưa ghi hãng', items: items.filter((x) => !x.brand).map((x) => view(x)) },
    { key: 'unit', title: 'Thiết bị chưa có đơn vị tính', items: devices.filter((d) => !d.unit).map((d) => ({ deviceId: d.id, text: d.name, sub: d.variants.map((v) => v.code).filter(Boolean).join(', ') })) },
    { key: 'twin', title: 'Món nghi trùng nhau', items: twins.flatMap((g, i) => g.map((x) => view(x, `nhóm ${i + 1}`))) },
    { key: 'space', title: 'Mã hàng có dấu cách thừa', items: items.filter((x) => /^\s|\s$|\s{2}|\s[-/]|[-/]\s/.test(x.code)).map((x) => view(x)) },
    { key: 'project', title: 'Phiếu chưa ghi dự án', items: requests.filter((r) => !projectKey(r.header.project)).map(request) },
    { key: 'department', title: 'Phiếu chưa ghi bộ phận', items: requests.filter((r) => !r.header.department).map(request) },
    { key: 'free', title: 'Thiết bị chưa phân bộ phận', items: devices.filter((d) => !d.departments.length).map((d) => ({ deviceId: d.id, text: d.name, sub: d.category })) },
    { key: 'order', title: 'Đơn đang chờ có dòng khác với phiếu', items: orders.filter((o) => o.status === 'waiting').flatMap((o) => o.lines.filter((x) => x.changes.length).map((x) => ({ orderId: o.id, text: `${o.number} · ${x.name}`, sub: x.changes.join('; ') }))) },
  ];
}
