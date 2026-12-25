// Bộ hội thoại mẫu của người đặt hàng điện, cơ khí. App chạy thật với Zalo giả; phần "ai" là kết quả viết tay thay cho Gemini.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeKey } from '../public/match.js';
import { addMoons, open } from './fixtures/zalo-app.js';

/** Danh mục như trên máy người dùng: MOONS có một động cơ, một driver, chưa ghép với nhau và chưa có cáp. */
const moons = async (x) => { for (const [name, code] of [['Động cơ servo', 'THUM- 062AXBPV'], ['Driver servo', 'THUD-23A0RD']]) await x.call('POST', '/api/devices', { name, category: 'Servo motor', unit: 'Cái', variants: [{ brand: 'MOONS', code }] }); };
const it = (want, type, x = {}) => ({ want, type, qty: 0, ...x });

/**
 * [tên, các tin người dùng nhắn, kết quả]. lines: [mã, số lượng] ghi trong phiếu, '' là món không có mã. bot: số tin bot trả lời tối đa, kể cả file.
 * ai: số lần được nhờ AI, mặc định 0. answers: AI trả lời gì. first: tin đầu của bot phải có gì. never: không tin nào được có.
 */
const TALKS = [
  ['câu trong ảnh chụp', ['Mua 1 bộ đày đủ driver và động cơ moons', 'dự án máy a'], { with: moons, lines: [['THUM- 062AXBPV', 1], ['THUD-23A0RD', 1]], project: 'Máy A', bot: 2, first: /1 bộ servo MOONS\n.*THUM.*\n.*THUD.*\n.*chưa ghi hai mã này đi với nhau.*\n.*chưa có cáp MOONS/, never: /Món 2|bạn lấy số mấy/ }],
  ['không ghi dự án', ['1 bo driver va dong co moon', 'ok'], { with: moons, lines: [['THUM- 062AXBPV', 1], ['THUD-23A0RD', 1]], project: '', bot: 2 }],
  ['chỉ mua driver', ['mua 2 driver moons, dự án Máy A', 'đồng ý'], { with: moons, lines: [['THUD-23A0RD', 2]], project: 'Máy A', bot: 2, never: /THUM/ }],
  ['chỉ mua động cơ', ['cần 1 động cơ moons cho dự án máy a', 'ok'], { with: moons, lines: [['THUM- 062AXBPV', 1]], project: 'Máy A', bot: 2, never: /THUD/ }],
  ['mã viết liền, danh mục có dấu cách thừa', ['đặt 3 cái THUM-062AXBPV', 'máy a'], { with: moons, lines: [['THUM- 062AXBPV', 3]], project: 'Máy A', bot: 2 }],
  ['bộ servo đã ghép sẵn', ['1 bộ servo 750W có phanh, dự án Máy đóng gói', 'đồng ý'], { lines: [['ELM0H-0750FA80E', 1], ['L5N-750', 1], ['CABLE-BMH5M0-114-TS', 1], ['CABLE-RZSH5M0-114-TS', 1]], project: 'Máy đóng gói', bot: 2 }],
  ['bộ servo còn phải chọn', ['anh cần 2 bộ động cơ và driver leadshine 400w', 'loại ko phanh', 'bỏ cáp', 'máy a'], { lines: [['ELM0H-0400FA60F', 2], ['L5N-400', 2]], project: 'Máy A', bot: 4 }],
  ['hãng bộ servo chưa có', ['mua 1 bộ servo yaskawa', '0', 'SGM7J-04A, SGD7S-2R8A', 'ok'], { lines: [['SGM7J-04A', 1], ['SGD7S-2R8A', 1]], project: '', bot: 4, first: /chưa có hãng Yaskawa/ }],
  ['bộ có nhiều loại MOONS', ['1 bộ servo moon 750', 'có phanh', 'dự án máy a'], { with: addMoons, lines: [['THU-M750', 1], ['THU-D750', 1], ['THU-C1', 1]], project: 'Máy A', bot: 3 }],
  ['tủ điện nhiều món', ['Dự án Máy đóng gói, PO 12345: 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, 1 contactor 25A, cần ngày 30/12', 'đồng ý'], { lines: [['A9F74210', 2], ['LA39-11', 5], ['LC1D25M7', 1]], project: 'Máy đóng gói', bot: 2, header: { contract: '12345', deliveryDate: /-12-30$/ } }],
  ['viết tắt, không dấu', ['2 cb 2p 10a, 5 nut nhan do', 'may dong goi'], { lines: [['A9F74210', 2], ['LA39-11', 5]], project: 'Máy đóng gói', bot: 2 }],
  ['nói lễ phép', ['anh ơi đặt giúp em 2 con át 2p 10a schnieder nhé', 'cho dự án máy đóng gói ạ'], { lines: [['A9F74210', 2]], project: 'Máy đóng gói', bot: 2 }],
  ['số lượng đứng sau', ['nút nhấn đỏ 5 cái, nút nhấn vàng 3 cái', 'ok'], { lines: [['LA39-11', 5], ['LA38-11', 3]], project: '', bot: 2 }],
  ['danh sách mã', ['A9F74210 x2\nLC1D25M7: 1\n- 3 EDR-240-24', '1'], { lines: [['A9F74210', 2], ['LC1D25M7', 1], ['EDR-240-24', 3]], project: 'Máy A', bot: 2 }],
  ['số lượng bằng chữ', ['lấy hai contactor 25A và một nguồn 24V', 'máy a'], { lines: [['LC1D25M7', 2], ['EDR-240-24', 1]], project: 'Máy A', bot: 2 }],
  ['rơ le kèm đế', ['3 rơ le omron kèm đế cho dự án máy a', 'chốt'], { lines: [['MY2-GSDC24(8PIN', 3], ['PYF08A-N', 3]], project: 'Máy A', bot: 2 }],
  ['rơ le có hai loại, chọn kèm dự án', ['mua 3 rơ le', 'số 2, dự án máy a', 'ok'], { lines: [['R4T-16P-S', 3]], project: 'Máy A', bot: 3 }],
  ['quên số lượng', ['cần aptomat 2p 10a', '4', 'ok'], { lines: [['A9F74210', 4]], project: '', bot: 3, first: /cần mấy cái/ }],
  ['quên số lượng, trả lời gộp dự án', ['cần contactor', '2 cái, dự án máy a', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 3 }],
  ['món chưa có trong danh mục', ['1 biến tần delta 2.2kw, dự án máy a', 'VFD022EL43A', 'ok'], { lines: [['VFD022EL43A', 1]], project: 'Máy A', bot: 3, first: /danh mục chưa có/ }],
  ['món chưa có, không biết mã', ['cần 2 van khí smc và 3 xy lanh', 'ok'], { lines: [['', 2], ['', 3]], project: '', bot: 2 }],
  ['mã lạ', ['2 cái E2E-X5ME1 dự án máy a', 'ok'], { lines: [['E2E-X5ME1', 2]], project: 'Máy A', bot: 2 }],
  ['cảm biến tiệm cận không phải cảm biến vùng', ['4 cảm biến tiệm cận', 'ok'], { lines: [['', 4]], project: '', bot: 2, never: /DK-QCE/ }],
  ['cáp mạng theo độ dài', ['2 dây mạng 3m, 1 dây mạng 0,5m', 'ok'], { lines: [['50175', 2], ['50172', 1]], project: '', bot: 2 }],
  ['đồ cơ khí', ['1 trục toyo L5, 1 thanh trượt hiwin 400', 'dự án Máy A'], { lines: [['ETH22-L5-800-BR-M75B-C4-P', 1], ['KK60-10-C-400-A-1-F6-C-S2', 1]], project: 'Máy A', bot: 2 }],
  ['cầu đấu không lẫn nắp che', ['20 cầu đấu', '1', 'ok'], { lines: [['', 20]], project: '', bot: 3, never: /Nắp che|Thanh ngắn/ }],
  ['đổi ý giữa chừng', ['2 aptomat 10A, 5 nút nhấn đỏ', 'đổi aptomat thành 4 cái', 'bỏ nút nhấn', 'thêm 1 contactor', 'ok'], { lines: [['A9F74210', 4], ['LC1D25M7', 1]], project: '', bot: 5 }],
  ['thêm nữa, bớt đi', ['2 contactor', 'thêm 3 cái nữa', 'bớt 1', 'ok'], { lines: [['LC1D25M7', 4]], project: '', bot: 4 }],
  ['nhắn thêm ngày và PO sau', ['2 contactor 25a', 'cần trước ngày 15/1', 'PO 778', 'máy a'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 4, header: { contract: '778', deliveryDate: /-01-15$/ } }],
  ['dự án không có dấu phẩy', ['dự án máy a 2 contactor', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2 }],
  ['dự án gõ nhầm', ['2 contactor', 'dự án máy dóng gió', '1'], { lines: [['LC1D25M7', 2]], project: 'Máy đóng gói', bot: 3 }],
  ['dự án mới', ['2 contactor', 'dự án Robot hàn', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Robot hàn', bot: 3 }],
  ['hỏi loại rồi đặt', ['có những loại rơ le nào?', 'số 1, 3 cái', 'máy a'], { lines: [['MY2-GSDC24(8PIN', 3]], project: 'Máy A', bot: 3 }],
  ['ghi xong thêm nữa', ['1 contactor dự án máy a', 'ok', 'thêm 2 cái nữa', 'ok'], { lines: [['LC1D25M7', 3]], project: 'Máy A', bot: 4 }],
  ['bỏ phiếu', ['2 contactor', 'thôi bỏ đi'], { lines: null, bot: 2 }],
  // Các câu dưới đây được viết sau khi bot đã đạt hết những câu trên, để thử với câu chưa từng thấy.
  ['viết tắt dính liền, cho máy không có chữ dự án', ['e cần 2 cái mcb 2p10a với 1 khởi động từ 25A cho máy đóng gói', 'ok'], { lines: [['A9F74210', 2], ['LC1D25M7', 1]], project: 'Máy đóng gói', bot: 2 }],
  ['hai món lạ', ['báo mua giúp: 10 đầu cos, 5 mét ống ruột gà', 'ok'], { lines: [['', 10], ['', 5]], project: '', bot: 2 }],
  ['số lượng chung cho hai màu', ['lấy thêm mỗi loại 2 cái nút nhấn đỏ và vàng', 'ok'], { lines: [['LA39-11', 2], ['LA38-11', 2]], project: '', bot: 2 }],
  ['động cơ + driver + cáp', ['Mua 1 bộ động cơ + driver moons + cáp, máy a', 'ok'], { with: moons, lines: [['THUM- 062AXBPV', 1], ['THUD-23A0RD', 1]], project: 'Máy A', bot: 2, first: /chưa có cáp MOONS/ }],
  ['mua bộ không ghi số', ['mua gấp bộ động cơ driver moons', 'máy đóng gói'], { with: moons, lines: [['THUM- 062AXBPV', 1], ['THUD-23A0RD', 1]], project: 'Máy đóng gói', bot: 2 }],
  ['bộ servo, dặn không lấy cáp', ['chị ơi mua cho em 1 bộ servo 400w ko phanh ko lấy cáp nhé máy a', 'ok'], { lines: [['ELM0H-0400FA60F', 1], ['L5N-400', 1]], project: 'Máy A', bot: 2 }],
  ['danh sách gạch đầu dòng', ['Đặt hàng dự án Máy A:\n- Aptomat 2P 10A: 2 cái\n- Contactor 25A: 1 cái\n- Nút nhấn xanh: 3 cái', 'ok'], { lines: [['A9F74210', 2], ['LC1D25M7', 1], ['LA38-11', 3]], project: 'Máy A', bot: 2 }],
  ['hai mã nối bằng dấu cộng', ['Mua 2 LC1D25M7 + 3 A9F74210 cho máy A', 'ok'], { lines: [['LC1D25M7', 2], ['A9F74210', 3]], project: 'Máy A', bot: 2 }],
  ['cảm biến vùng, quên số lượng', ['tôi muốn mua cảm biến vùng', '1', 'ok'], { lines: [['DK-QCE08-20-140 2AA', 1]], project: '', bot: 3 }],
  ['cáp mạng không lẫn cáp USB', ['5 cáp mạng', 'loại 3m', 'ok'], { lines: [['50175', 5]], project: '', bot: 3, never: /USB/ }],
  ['driver lẻ theo công suất', ['driver leadshine 750 2 cái', 'ok'], { lines: [['L5N-750', 2]], project: '', bot: 2, never: /ELM0H/ }],
  ['hỏi có không rồi lấy', ['có driver moons không', 'lấy 2 cái', 'máy a'], { with: moons, lines: [['THUD-23A0RD', 2]], project: 'Máy A', bot: 3 }],
  ['xem loại rồi chọn', ['cho xem mấy loại aptomat', 'cái 1 lấy 2', 'ok'], { lines: [['A9F74210', 2]], project: '', bot: 3 }],
  ['sửa số lượng kiểu nói', ['2 aptomat 10a', 'sai rồi, 3 cái chứ', 'đúng rồi'], { lines: [['A9F74210', 3]], project: '', bot: 3 }],
  ['đính chính dự án', ['2 aptomat 10a', 'không phải máy a, máy đóng gói'], { lines: [['A9F74210', 2]], project: 'Máy đóng gói', bot: 2 }],
  ['không có loại 63A', ['1 aptomat 2p 63a', 'bỏ qua', 'máy a'], { lines: [['', 1]], project: 'Máy A', bot: 3, first: /không có đúng/ }],
  ['ốc vít', ['20 con ốc M6x20', 'ok'], { lines: [['', 20]], project: '', bot: 2 }],
  ['dự án mới nói bằng tên', ['cảm biến áp suất keyence 1 cái, dự án mới tên Lò sấy', 'ok'], { lines: [['', 1]], project: 'Lò sấy', bot: 2, first: /dự án mới/ }],
  ['sửa khi bot đang hỏi món khác', ['2 aptomat, 3 contactor', 'đổi contactor sang 5', 'bỏ aptomat đi', 'máy a'], { lines: [['LC1D25M7', 5]], project: 'Máy A', bot: 4 }],
  ['thêm món vào phiếu vừa ghi', ['rơ le 5', 'số 1', 'máy a', 'thêm 5 nút nhấn đỏ', 'ok'], { lines: [['MY2-GSDC24(8PIN', 5], ['LA39-11', 5]], project: 'Máy A', bot: 5 }],
  ['nói dự án trước', ['dự án máy a', '2 contactor', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 3 }],
  ['đơn vị riêng của món lạ', ['cần mua dây hàn', '5 cuộn', 'máy a'], { lines: [['', 5]], project: 'Máy A', bot: 3 }],
  ['ngày cần viết liền', ['cần gấp 2 contactor schneider 25a trước 28/12', 'ok'], { lines: [['LC1D25M7', 2]], project: '', bot: 2, header: { deliveryDate: /-12-28$/ } }],
  ['thiếu dấu phẩy', ['lấy 3 contactor 2 cb 2p 10a 5 nút nhấn đỏ cho máy a', 'ok'], { lines: [['LC1D25M7', 3], ['A9F74210', 2], ['LA39-11', 5]], project: 'Máy A', bot: 2 }],
  ['một chục', ['một chục nút nhấn đỏ', 'máy a'], { lines: [['LA39-11', 10]], project: 'Máy A', bot: 2 }],
  ['nửa tá', ['nửa tá contactor', 'máy a'], { lines: [['LC1D25M7', 6]], project: 'Máy A', bot: 2 }],
  ['tổng rồi chia màu', ['đặt giúp mình 10 nút nhấn: 5 đỏ, 5 xanh', 'máy a'], { lines: [['LA39-11', 5], ['LA38-11', 5]], project: 'Máy A', bot: 2 }],
  ['thêm màu khác, bớt màu cũ', ['mua 5 nút nhấn đỏ', 'à thêm 3 xanh nữa', 'bớt đỏ còn 2', 'máy a'], { lines: [['LA39-11', 2], ['LA38-11', 3]], project: 'Máy A', bot: 4 }],
  ['lời dẫn trước chữ mua', ['Sếp bảo mua 2 cái contactor 25A cho máy A', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2 }],
  ['hết rồi đặt thêm', ['hết nút nhấn đỏ rồi, đặt thêm 10 cái nhé', 'ok'], { lines: [['LA39-11', 10]], project: '', bot: 2 }],
  ['còn 2 mua thêm 5', ['nút nhấn đỏ còn 2 cái, mua thêm 5', 'ok'], { lines: [['LA39-11', 5]], project: '', bot: 2 }],
  ['dự án đứng giữa câu', ['mua cho máy a 2 contactor, 1 nút nhấn đỏ', 'ok'], { lines: [['LC1D25M7', 2], ['LA39-11', 1]], project: 'Máy A', bot: 2 }],
  ['số lượng trong ngoặc', ['đặt mua: contactor 25a (3 cái), nút nhấn đỏ (2 cái)', 'ok'], { lines: [['LC1D25M7', 3], ['LA39-11', 2]], project: '', bot: 2 }],
  ['không phải, ý là', ['2 contactor', 'không phải, ý là 2 aptomat 2p 10a', 'máy a'], { lines: [['A9F74210', 2]], project: 'Máy A', bot: 3 }],
  ['để mai tính', ['2 contactor cho máy a', 'chưa vội, để mai tính', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 3 }],
  ['đổi ý trong cùng câu', ['cho 2 con contactor, à mà thôi lấy 3', 'máy a'], { lines: [['LC1D25M7', 3]], project: 'Máy A', bot: 2 }],
  ['nhân số lượng kiểu x3', ['Contactor 25A x3, CB 2P10A x2, Nút đỏ x4 - máy a', 'ok'], { lines: [['LC1D25M7', 3], ['A9F74210', 2], ['LA39-11', 4]], project: 'Máy A', bot: 2 }],
  ['đơn hàng có ngày giao và dự án ở cuối', ['đơn hàng: aptomat 10a 2 cái; contactor 1 cái. Giao trước 5/1. Dự án máy a', 'ok'], { lines: [['A9F74210', 2], ['LC1D25M7', 1]], project: 'Máy A', bot: 2, header: { deliveryDate: /-01-05$/ } }],
  ['tin chuyển tiếp có lời chào', ['Dear anh, em cần đặt các thiết bị sau:\n1. Aptomat 2P 10A - 02 cái\n2. Contactor 25A - 01 cái\nCảm ơn anh', 'máy a'], { lines: [['A9F74210', 2], ['LC1D25M7', 1]], project: 'Máy A', bot: 2 }],
  ['dán từ Excel', ['stt\ttên thiết bị\tmã\tsl\n1\tAptomat\tA9F74210\t3\n2\tContactor\tLC1D25M7\t2', 'máy đóng gói'], { lines: [['A9F74210', 3], ['LC1D25M7', 2]], project: 'Máy đóng gói', bot: 2 }],
  ['hỏi loại rồi lấy cho dự án', ['cho hỏi có loại contactor nào 25A không', 'lấy 2 cái cho máy a', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 3 }],
  ['hỏi kho giữa chừng không thành tên dự án', ['2 contactor', 'còn hàng trong kho không', 'máy a'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 3 }],
  ['thêm cho đủ sau khi ghi', ['3 contactor cho máy a', 'ok', 'thêm 2 cái nữa cho đủ 5', 'ok'], { lines: [['LC1D25M7', 5]], project: 'Máy A', bot: 4 }],
  ['ngày cần nói sau khi ghi', ['2 contactor cho máy a', 'ok', 'mai cần rồi nhé', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 4, header: { deliveryDate: /^20/ } }],
  ['mỗi máy nhân lên', ['mỗi máy 2 contactor, 1 nút nhấn đỏ, làm 3 máy', 'ok'], { lines: [['LC1D25M7', 6], ['LA39-11', 3]], project: '', bot: 2 }],
  ['lời dẫn có tên máy', ['tủ máy a đang thiếu 2 contactor với 3 nút nhấn đỏ', 'ok'], { lines: [['LC1D25M7', 2], ['LA39-11', 3]], project: 'Máy A', bot: 2 }],
  ['chốt cho mình', ['chốt cho mình 4 aptomat 2p 10a nha, dự án máy đóng gói', 'ok'], { lines: [['A9F74210', 4]], project: 'Máy đóng gói', bot: 2 }],
  ['gấp trong hôm nay', ['cần gấp trong hôm nay: 1 nút dừng khẩn cấp, 2 nút nhấn xanh. cho máy a', 'ok'], { lines: [['LA38/203', 1], ['LA38-11', 2]], project: 'Máy A', bot: 2, header: { deliveryDate: /^20/ } }],
  ['món đứng trước, lấy mấy đứng sau', ['contactor lấy 2, nút đỏ lấy 5, aptomat 10a lấy 1', 'máy a'], { lines: [['LC1D25M7', 2], ['LA39-11', 5], ['A9F74210', 1]], project: 'Máy A', bot: 2 }],
  ['cái đầu lấy 4 thôi', ['2 contactor, 3 nút nhấn đỏ', 'cái đầu lấy 4 thôi', 'máy a'], { lines: [['LC1D25M7', 4], ['LA39-11', 3]], project: 'Máy A', bot: 3 }],
  ['tên máy đứng giữa, ngày giao sau', ['2 contactor 25a máy a, giao thứ 2', 'ok'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2, header: { deliveryDate: /^20/ } }],
  ['sửa số sau khi đã ghi', ['5 nút nhấn đỏ máy a', 'ok', 'ủa nhầm, 6 cái mới đúng', 'ok'], { lines: [['LA39-11', 6]], project: 'Máy A', bot: 4 }],
  ['loại nào cũng được', ['lấy cho tôi 2 cái contactor loại nào cũng được', 'máy a'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2 }],
  ['đặt lại mà không nhắc phiếu nào', ['đặt lại contactor 2 cái', 'máy a'], { lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2 }],
  ['nói theo từng tủ', ['tủ 1 cần 2 aptomat 10a, tủ 2 cần 3 contactor', 'ok'], { lines: [['A9F74210', 2], ['LC1D25M7', 3]], project: '', bot: 2 }],
  ['tiếng lóng phải nhờ AI', ['kiếm hộ mấy con đóng cắt khởi động motor 25 am, chừng 2 con, máy a nha', 'ok'], { ai: 1, answers: [{ intent: 'order', project: 'máy a', items: [it('mấy con đóng cắt khởi động motor 25 am', 'contactor', { spec: '25A', qty: 2 })] }], lines: [['LC1D25M7', 2]], project: 'Máy A', bot: 2 }],
  ['AI bịa hãng, mã và số', ['bốc cho cái rờ le lô gô, chắc 2 con', 'bỏ qua', 'ok'], { ai: 1, answers: [{ intent: 'order', items: [it('cái rờ le lô gô', 'rơ le', { brand: 'Panasonic', code: 'BIA-999', spec: '48V', qty: 2 })] }], lines: [['', 2]], project: '', bot: 3, never: /BIA-999|Panasonic|48V/ }],
  ['AI sửa phiếu nháp', ['2 aptomat 10A, 5 nút nhấn đỏ', 'à khoan aptomat tăng gấp đôi giùm, nút nhấn khỏi', 'ok'], { ai: 1, answers: [{ intent: 'edit', items: [it('aptomat tăng gấp đôi', 'aptomat', { action: 'change', target: 1, qty: 4 }), it('nút nhấn khỏi', 'nút nhấn', { action: 'remove', target: 2 })] }], lines: [['A9F74210', 4]], project: '', bot: 3 }],
];

for (const [name, says, want] of TALKS) {
  test(`Đặt hàng qua Zalo: ${name}`, async () => {
    const x = await open();
    try {
      await x.call('PUT', '/api/ai', { key: 'khoa-ai-thu' });
      for (const p of ['Máy A', 'Máy đóng gói']) await x.call('POST', '/api/projects', { name: p });
      await want.with?.(want.with === addMoons ? x.call : x);
      await x.join();
      x.say(...(want.answers || [{ intent: 'other', items: [] }]));
      const start = x.z.sent.length;
      for (const s of says) await x.z.tell(s);
      const texts = [...x.z.sent.slice(start).map((s) => s.text), ...x.z.files.map((f) => f.caption)];
      const talk = says.map((s) => `> ${s}`).join('\n') + '\n' + texts.join('\n---\n');
      const { data: list } = await x.call('GET', '/api/requests');
      if (!want.lines) assert.equal(list.length, 0, talk);
      else {
        assert.equal(list.length, 1, talk);
        const { data: r } = await x.call('GET', `/api/requests/${list[0].id}`);
        assert.deepEqual(r.lines.map((l) => [l.code, l.qty]), want.lines, talk);
        assert.equal(r.header.project, want.project, talk);
        for (const [k, v] of Object.entries(want.header || {})) if (v instanceof RegExp) assert.match(r.header[k], v, talk); else assert.equal(r.header[k], v, talk);
        // Không bao giờ có mã nào ngoài danh mục và lời người dùng.
        const known = new Set((await x.call('GET', '/api/catalog')).data.flatMap((d) => d.variants.map((v) => codeKey(v.code))));
        for (const l of r.lines) assert.ok(!l.code || known.has(codeKey(l.code)) || codeKey(says.join(' ')).includes(codeKey(l.code)), `mã lạ ${l.code}`);
      }
      assert.ok(texts.length <= want.bot, `bot trả lời ${texts.length} tin, tối đa ${want.bot}\n${talk}`);
      assert.equal(x.ai.inputs.length, want.ai || 0, `số lần nhờ AI\n${talk}`);
      if (want.first) assert.match(texts[0], want.first);
      if (want.never) assert.doesNotMatch(texts.join('\n'), want.never);
      // AI không được nhận danh mục, tồn kho hay tên dự án của app.
      for (const i of x.ai.inputs) assert.doesNotMatch(i, /A9R30225|Máy đóng gói/);
    } finally { await x.close(); }
  });
}
