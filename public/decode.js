// Giải thích mã hàng theo tài liệu của hãng. Mỗi quy tắc: `re` chia mã thành các đoạn liền nhau, `means` là nghĩa của
// từng đoạn theo thứ tự: chuỗi, hàm, bảng tra, SEP (dấu nối) hoặc null (tài liệu không ghi).
// Chỉ ghi điều đọc được trong `source`; giá trị không có trong bảng thì để trống, không đoán.
const SEP = false;
const mm = (what) => (s) => `${what} ${Number(s.replace(/\D/g, ''))} mm`;
const watt = (s) => `Công suất ${Number(s)} W`;

const LEADSHINE = 'https://leadshinevietnam.com/wp-content/uploads/2023/10/Leadshine_Servo_Product_Catalog_2024_V1.1.pdf';
const LEADSHINE_CABLE = 'https://www.leadshine.com/upfiles/downloads/1938e2bfc6ba7cf37a4a6337eb30954e_1758506827603.pdf';
const TOYO = 'https://accu-techusa.com/wp-content/uploads/2020/10/Clean-Room-Actuators-20180302.pdf';

const cableLength = (s) => `Dài ${Number(s.replace('M', '.'))} m`;
const cableMotorEnd = { 1: 'Đầu phía động cơ: giắc nhựa AMP', 3: 'Đầu phía động cơ: giắc hàng không, loại lắp ráp', 4: 'Đầu phía động cơ: giắc cắm thẳng' };
const cableKind = { T: 'Cáp mềm', TS: 'Cáp mềm, chịu dầu' };
const cableUse = { H: 'Cho servo AC', D: 'Cho servo DC' };

const toyoTail = [
  SEP, { BC: 'Động cơ lộ ngoài', BM: 'Động cơ gập xuống dưới', BL: 'Động cơ gập bên trái', BR: 'Động cơ gập bên phải', M: 'Động cơ nối thẳng, nằm trong thân', LU: 'Động cơ bên trái, phía trên', LD: 'Động cơ bên trái, phía dưới', RU: 'Động cơ bên phải, phía trên', RD: 'Động cơ bên phải, phía dưới' },
  SEP, { M: 'Hãng động cơ: Mitsubishi', P: 'Hãng động cơ: Panasonic', Y: 'Hãng động cơ: Yaskawa', T: 'Hãng động cơ: Delta' },
  { '05': 'Động cơ 50 W', 10: 'Động cơ 100 W', 20: 'Động cơ 200 W', 40: 'Động cơ 400 W', 75: 'Động cơ 750 W' }, 'Có phanh',
  SEP, { C: 'Cảm biến gốc: bên ngoài, phía động cơ', D: 'Cảm biến gốc: bên ngoài, phía đối diện động cơ', E: 'Không có cảm biến gốc' },
  { 3: 'Cảm biến giới hạn: 1 cái, bên ngoài', 4: 'Cảm biến giới hạn: 2 cái, bên ngoài', 5: 'Không có cảm biến giới hạn' },
  SEP, null,
];
const TOYO_TAIL = '(-)(B[CMLR]|M|[LR][UD])(-)([A-Z])(\\d\\d)(B)?(-)([A-E])(\\d)(?:(-)(\\w+))?';

const toyoAttrs = (m) => ({
  'Dòng máy': m[1] + m[2], 'Bước': `${m[4].slice(1)} mm`, 'Hành trình': `${m[6]} mm`, 'Động cơ': { '05': '50 W', 10: '100 W', 20: '200 W', 40: '400 W', 75: '750 W' }[m[11]] || '', 'Phanh': m[12] ? 'Có' : 'Không', 'Hướng động cơ': m[8],
});

// family: tên chung để gợi ý gộp các mã cùng loại; attrs: thông số đưa vào bảng so sánh.
export const RULES = [
  {
    maker: 'DADISICK', source: 'https://www.dadisick.com/comm22/General-Purpose-safety-light-curtain-QCE-series.htm',
    note: 'Đọc theo công thức của hãng: chiều cao = bước tia × (số tia − 1).',
    re: /^(DK-QCE|QCE)( ?)(\d{2})(-)(\d+)(-)(\d+)(?:([ -])(\w+))?$/, check: (m) => m[5] * (m[3] - 1) === Number(m[7]),
    family: 'Cảm biến vùng an toàn', attrs: (m) => ({ 'Chiều cao': `${m[7]} mm`, 'Bước tia': `${m[5]} mm`, 'Số tia': String(Number(m[3])), 'Đuôi mã': m[9] || '' }),
    means: ['Rèm quang an toàn, dòng QCE', SEP, (s) => `${Number(s)} tia`, SEP, mm('Bước tia'), SEP, mm('Chiều cao bảo vệ'), SEP, null],
  },
  {
    maker: 'Schneider', source: 'https://download.se.com/doc/TeSys_Motor%20control%20and%20protection%20components_Catalog/TeSys%20-%20Motor%20control%20and%20protection%20components.pdf',
    re: /^(LC1D)(09|12|18|25)([A-Z]\d)$/,
    family: 'Contactor', attrs: (m) => ({ 'Dòng': `${Number(m[2])} A`, 'Cuộn hút': m[3] === 'M7' ? '220 V AC' : '' }),
    means: ['Contactor TeSys D, 3 cực', (s) => `Dòng định mức ${Number(s)} A (AC-3)`, { M7: 'Cuộn hút 220 V AC, 50/60 Hz' }],
  },
  {
    // Chỉ nhận loại 1 đến 3 cực: catalog đánh số loại 4 cực theo kiểu khác.
    maker: 'Schneider', source: 'https://download.se.com/files?p_Doc_Ref=Acti9F8K_Cat&p_File_Name=ACTI9-F8-FOR-EDIT-converted.pdf&p_enDocType=Catalog',
    note: 'Đọc từ bảng mã của dòng iC60N trong catalog.',
    re: /^(A9F7)([345])([123])(0[1-9]|[1-6]\d)$/,
    family: 'Aptomat', attrs: (m) => ({ 'Cực': m[3], 'Dòng': `${Number(m[4])} A`, 'Đường cong': { 3: 'B', 4: 'C', 5: 'D' }[m[2]] }),
    means: ['Aptomat Acti9 iC60N', { 3: 'Đường cong B', 4: 'Đường cong C', 5: 'Đường cong D' }, (s) => `${s} cực`, (s) => `Dòng định mức ${Number(s)} A`],
  },
  {
    maker: 'OMRON', source: 'https://assets.omron.eu/downloads/latest/datasheet/en/my-gs_datasheet_en.pdf', open: true,
    re: /^(MY)([24])(I)?(N)?(-)(?:(D1|D2|CR)(-))?(GS)(-R)?( *)([AD]C ?\d+(?:\/\d+)?)/,
    family: 'Rơ le trung gian', attrs: (m) => ({ 'Cực': m[2], 'Cuộn hút': `${m[11].slice(0, 2)} ${m[11].slice(2).trim()} V` }),
    means: ['Rơ le trung gian dòng MY', (s) => `${s} cực`, 'Có cần gạt giữ', 'Có đèn LED báo', SEP, { D1: 'Có đi-ốt dập xung (chân 13 dương)', D2: 'Có đi-ốt dập xung (chân 14 dương)', CR: 'Có mạch dập xung CR' }, SEP, 'Loại GS', null, SEP, (s) => `Cuộn hút ${s.slice(0, 2)} ${s.slice(2).trim()} V`],
  },
  {
    maker: 'Mean Well', source: 'https://files.machinevisiondirect.com/MeanWell/NDR-240-24/NDR-240-24_Datasheet.pdf',
    note: 'Cách đọc lấy từ tài liệu dòng NDR; dòng EDR ghi mã cùng kiểu.',
    re: /^([EN]DR)([- ])(\d+)(-)(\d+)$/,
    family: 'Nguồn DIN', attrs: (m) => ({ 'Công suất': `${m[3]} W`, 'Điện áp ra': `${m[5]} V` }),
    means: ['Tên dòng nguồn, gắn thanh ray DIN', SEP, watt, SEP, (s) => `Điện áp ra ${s} V DC`],
  },
  {
    maker: 'Siron', source: 'https://www.siron-group.com/SiRON-T11-C-IP20-EtherCAT-Bus-Module-pd590461548.html',
    re: /^(T1)(10)(-)([3-9])(-)(C)$/,
    family: 'Mô đun I/O Siron',
    means: ['Mô đun bus thế hệ 2', null, SEP, { 3: '16 ngõ vào số, 16 ngõ ra số', 4: '32 ngõ vào số', 5: '32 ngõ ra số', 6: '8 ngõ vào analog 0–10 V', 7: '8 ngõ vào analog 0–20 mA', 8: '8 ngõ ra analog 0–10 V', 9: '8 ngõ ra analog 0–20 mA' }, SEP, null],
  },
  {
    maker: 'Leadshine', source: LEADSHINE, note: 'Cách đọc lấy từ bảng mã dòng ELM1/ELM2; catalog không có bảng riêng cho ELM0.',
    re: /^(ELM\d)([LMH])(-)(\d{4})([LMNFD])([A-E])(\d{2,3})([EF])$/,
    family: 'Động cơ servo', attrs: (m) => ({ 'Công suất': `${Number(m[4])} W`, 'Phanh': m[8] === 'E' ? 'Có' : 'Không', 'Mặt bích': `${m[7]} mm` }),
    means: ['Dòng động cơ servo ELM', { L: 'Quán tính thấp', M: 'Quán tính trung bình', H: 'Quán tính cao' }, SEP, watt,
      { L: 'Encoder quang 23 bit, đa vòng', M: 'Encoder từ 23 bit, đa vòng', N: 'Encoder quang 26 bit, đa vòng', F: 'Encoder từ 17 bit', D: 'Encoder quang 17 bit' },
      { A: 'Tốc độ 3000 vòng/phút', B: 'Tốc độ 2500 vòng/phút', C: 'Tốc độ 2000 vòng/phút', D: 'Tốc độ 1500 vòng/phút', E: 'Tốc độ 1000 vòng/phút' },
      mm('Mặt bích'), { E: 'Có phanh, có phớt dầu', F: 'Không phanh, có phớt dầu' }],
  },
  {
    maker: 'Leadshine', source: 'https://leadshinevietnam.com/shop/uncategorized/bo-ac-servo-750w-motor-elm0h-0750fa80f-drive-l5n-750-ethercat/',
    note: 'Đọc từ thông số trên trang sản phẩm; chưa thấy bảng mã chính thức của dòng L5N.',
    re: /^(L5N)(-)(400|750)$/, family: 'Driver servo', attrs: (m) => ({ 'Công suất': `${m[3]} W` }),
    means: ['Driver servo L5N, EtherCAT', SEP, watt],
  },
  {
    maker: 'Leadshine', source: LEADSHINE_CABLE,
    re: /^(CABLE)(-)(RZS?)([HD])(\d+M\d)(-)(\d)(\d)(\d)(?:(-)(TS?))?$/,
    family: 'Cáp servo', attrs: (m) => ({ 'Loại cáp': m[3] === 'RZS' ? 'Nguồn, có phanh' : 'Nguồn, không phanh', 'Dài': `${Number(m[5].replace('M', '.'))} m` }),
    means: ['Cáp', SEP, { RZ: 'Cáp nguồn động cơ, loại không phanh', RZS: 'Cáp nguồn động cơ, loại có phanh' }, cableUse, cableLength, SEP,
      { 1: 'Đầu phía driver: đầu cốt', 2: 'Đầu phía driver: cốt chữ Y' }, cableMotorEnd,
      { 1: 'Cỡ dây 20AWG', 2: 'Cỡ dây 18AWG', 3: 'Cỡ dây 16AWG', 4: 'Cỡ dây 15AWG', 5: 'Cỡ dây 14AWG', 6: 'Cỡ dây 12AWG', 7: 'Cỡ dây 10AWG' }, SEP, cableKind],
  },
  {
    maker: 'Leadshine', source: LEADSHINE_CABLE,
    re: /^(CABLE)(-)(BMA?)([HD])(\d+M\d)(-)(\d)(\d)(\d)(?:(-)(TS?))?$/,
    family: 'Cáp servo', attrs: (m) => ({ 'Loại cáp': 'Encoder', 'Dài': `${Number(m[5].replace('M', '.'))} m` }),
    means: ['Cáp', SEP, { BM: 'Cáp encoder tương đối', BMA: 'Cáp encoder tuyệt đối, kèm bộ pin' }, cableUse, cableLength, SEP,
      { 1: 'Đầu phía driver: giắc 1394-6P', 2: 'Đầu phía driver: giắc MOLEX' }, cableMotorEnd,
      { 1: 'Cỡ dây 2 đôi × 24AWG', 2: 'Cỡ dây 3 đôi × 24AWG', 3: 'Cỡ dây 2 đôi × 26AWG', 4: 'Cỡ dây 3 đôi × 26AWG' }, SEP, cableKind],
  },
  {
    maker: 'Toyo', source: TOYO, note: 'Cách đọc lấy từ catalog phòng sạch của Toyo (dòng GCH/ECH/ECB); dòng ETH ghi mã cùng kiểu.',
    re: new RegExp(`^(ETH)(\\d+)(-)(L\\d+)(-)(\\d+)${TOYO_TAIL}$`),
    family: 'Trục trượt điện', attrs: toyoAttrs,
    means: ['Trục trượt vít me bi, dòng ETH', (s) => `Cỡ thân ${s}`, SEP, mm('Bước vít'), SEP, mm('Hành trình'), ...toyoTail],
  },
  {
    maker: 'Toyo', source: TOYO,
    re: new RegExp(`^(ECB)(\\d+)(-)(L\\d+)(-)(\\d+)${TOYO_TAIL}$`),
    family: 'Trục trượt điện', attrs: toyoAttrs,
    means: ['Trục trượt phòng sạch, dòng ECB', (s) => `Cỡ thân ${s}`, SEP, mm('Bước dẫn'), SEP, mm('Hành trình'), ...toyoTail],
  },
  {
    maker: 'HIWIN', source: 'https://www.ahrinternational.com/PDF_catalogues/HIWIN/HIWIN_Single%20Axis%20Robot_K02TE02-0701_311.pdf',
    re: /^(KK)(\d{2,3})(-?)(\d{1,2})(-?)([PC])(-)(\d+)(-?)([AS])(-?)([12])(-)(F\d)(-?)([CB])?(-?)(S\d)?$/,
    family: 'Trục trượt điện', attrs: (m) => ({ 'Dòng máy': `KK${m[2]}`, 'Bước': `${m[4]} mm`, 'Ray dài': `${m[8]} mm`, 'Mặt bích': m[14] }),
    means: ['Trục trượt vít me, dòng KK', mm('Bề rộng'), SEP, mm('Bước vít'), SEP, { P: 'Cấp chính xác cao', C: 'Cấp chính xác thường' }, SEP, mm('Ray dài'), SEP,
      { A: 'Con trượt loại thường', S: 'Con trượt loại ngắn' }, SEP, (s) => `${s} con trượt`, SEP, (s) => `Mặt bích gắn động cơ, kiểu ${s}`, SEP,
      { C: 'Nắp che nhôm', B: 'Nắp che dạng xếp' }, SEP, { S0: 'Chỉ có ray cảm biến', S1: 'Cảm biến Omron SX671', S2: 'Cảm biến Omron SX674', S3: 'Cảm biến từ tiệm cận' }],
  },
  {
    maker: 'Misumi', source: 'https://vn.misumi-ec.com/vona2/detail/110310559799/',
    re: /^(E-SFJZ)(\d+)(-)(\d+)(-)(M\d+)(-)(N\d+)(-)(SC\d+)$/,
    family: 'Trục thép', attrs: (m) => ({ 'Đường kính': `${m[2]} mm`, 'Dài': `${m[4]} mm` }),
    means: ['Trục thép S45C hoặc GCr15, tôi cao tần, dung sai g7', mm('Đường kính'), SEP, mm('Dài'), SEP, (s) => `Ren ${s} ở một đầu`, SEP, (s) => `Ren M${s.slice(1)} ở đầu còn lại`, SEP, (s) => `Mặt phẳng kẹp cờ lê, giá trị ${s.slice(2)} mm`],
  },
  {
    maker: 'Mitsubishi', source: 'https://us.mitsubishielectric.com/fa/en/~/media/a039d17fb79647edb2c96adf41785a23.pdf',
    re: /^(HG-KN)(\d+)(3)(B)?(J)?(?:(-)(S100))?$/,
    family: 'Động cơ servo', attrs: (m) => ({ 'Công suất': m[2] === '7' ? '750 W' : '', 'Phanh': m[4] ? 'Có' : 'Không' }),
    means: ['Động cơ servo quán tính thấp, công suất nhỏ', { 7: 'Công suất 750 W' }, 'Tốc độ 3000 vòng/phút', 'Có phanh điện từ', 'Có phớt dầu', SEP, null],
  },
  {
    maker: 'Panasonic', source: 'https://risacorpscom.s3.ap-southeast-1.amazonaws.com/2.%20Panasonic/Servo/MINAS%20A6/minas-a6_partNum_options_e.pdf',
    re: /^(MFMCA0|MFMCB0)(03|05|10|20)(0EED|0GET)$/,
    family: 'Cáp servo', attrs: (m) => ({ 'Loại cáp': m[1] === 'MFMCA0' ? 'Nguồn, không phanh' : 'Phanh', 'Dài': `${Number(m[2])} m` }),
    means: [{ MFMCA0: 'Cáp động cơ, loại không phanh', MFMCB0: 'Cáp phanh' }, (s) => `Dài ${Number(s)} m`, null],
  },
  {
    maker: 'Festo', source: 'https://ftp.festo.com/Public/PNEUMATIC/SOFTWARE_SERVICE/Documentation/2023/EN/SFAB_EN.PDF',
    re: /^(SFAB)(-)(600)(U)(-)(H)(Q10)(-)(2SV)(-)(M12)$/,
    means: ['Cảm biến lưu lượng', SEP, 'Đo tối đa 600 lít/phút', 'Đo một chiều', SEP, 'Gắn thanh ray', 'Đầu cắm nhanh, ống 10 mm', SEP, '2 ngõ ra PNP hoặc NPN và 1 ngõ ra analog 0–10 V', SEP, 'Giắc M12'],
  },
];

const bare = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Kho hay ghi mã có dấu cách thừa ("MFMCA 0050EED"): thử đúng như ghi trước, rồi thử bỏ dấu cách. */
function find(code, brand) {
  const raw = String(code ?? '').normalize('NFKC').trim().toUpperCase();
  return findIn(raw, brand) || findIn(raw.replace(/\s+/g, ''), brand);
}
function findIn(s, brand) {
  const b = bare(brand);
  for (const rule of RULES) {
    // Hãng khác có thể dùng mã giống, khi đó không được giải thích thay họ.
    if (b && !b.includes(bare(rule.maker))) continue;
    const m = rule.re.exec(s);
    if (m && (!rule.check || rule.check(m))) return { s, m, rule };
  }
  return null;
}

/** Trả về { maker, source, note, parts: [{ text, mean, sep }] }, hoặc null khi chưa có tài liệu cho mã này. */
export function decode(code, brand = '') {
  const hit = find(code, brand);
  if (!hit) return null;
  const { s, m, rule: { means, open, maker, source, note } } = hit;
  const parts = m.slice(1).flatMap((text, i) => {
    if (!text) return [];
    const how = means[i];
    const mean = typeof how === 'function' ? how(text) : typeof how === 'object' && how ? how[text] : how;
    return [{ text, mean: mean || '', sep: how === SEP }];
  });
  if (open && s.length > m[0].length) parts.push({ text: s.slice(m[0].length), mean: '', sep: false });
  return { maker, source, note: note || '', parts };
}

export const familyOf = (code, brand) => find(code, brand)?.rule.family || '';
/** Thông số đọc được từ mã, ví dụ { 'Chiều cao': '140 mm' }. */
export const attrsOf = (code, brand) => { const hit = find(code, brand); return hit?.rule.attrs?.(hit.m) || {}; };
