// Tên hãng viết đúng. Cách viết sai đã gặp trong phiếu cũ và kho khai báo ở KNOWN; người dùng thêm cách viết khác ngay trong app.
export const brandKey = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const KNOWN = {
  Zmotion: ['zmotion'], Misumi: ['misumi', 'misuni'], Panasonic: ['panasonic'], Advantech: ['advantech'], ADTECH: ['adtech'], Hanyoung: ['hanyoung', 'hanyong'], MOONS: ['moons'],
  // Mã MV-… là camera, dây và nguồn của Hikrobot.
  // MR-J3 là driver servo của Mitsubishi, phiếu cũ ghi hãng là "Servor".
  Mitsubishi: ['mitsubishi', 'servor'],
  Hikrobot: ['hikrobot', 'hik', 'hilrobot'], CHINT: ['chint'], 'Mean Well': ['meanwell'],
};
export const KNOWN_BRANDS = Object.keys(KNOWN);
const known = Object.fromEntries(Object.entries(KNOWN).flatMap(([name, keys]) => keys.map((k) => [k, name])));

/** aliases: { cách viết: tên đúng } do người dùng thêm, được ưu tiên. existing: các tên đang có, để "omron" thành "OMRON". */
export function canonBrand(name, aliases = {}, existing = []) {
  const s = String(name ?? '').trim();
  const key = brandKey(s);
  if (!key) return s;
  const to = aliases[key];
  if (to) return aliases[brandKey(to)] || to;
  return known[key] || existing.find((x) => brandKey(x) === key) || s;
}

// Phía trình duyệt: danh sách nạp cùng danh mục.
let shared = { aliases: {}, names: [] };
export const useBrands = (aliases, names) => { shared = { aliases, names }; };
export const brandName = (name) => canonBrand(name, shared.aliases, shared.names);
