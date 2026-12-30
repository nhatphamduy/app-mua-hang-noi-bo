# App đề nghị mua hàng

Lập danh sách thiết bị cần mua từ danh mục có sẵn và xuất Excel theo form chung.

## Chạy app

Trên Windows, bấm đúp `mo-app.bat`. Trên Mac và Linux, xem mục Cài đặt trên Mac và Linux ở dưới. Lần đầu cần Internet để cài thư viện. App chạy ẩn, trang mở tại http://localhost:3210 khi app đã sẵn sàng. Cửa sổ đen chỉ nháy lúc mở rồi tự đóng.

- Tắt app: Cài đặt > Tắt app, trên chính máy đang chạy. Đóng trình duyệt không tắt app.
- App đang chạy mà bấm lại `mo-app.bat` thì chỉ mở trang, không chạy bản thứ hai.
- Có lỗi hoặc cần cài thư viện thì cửa sổ hiện ra và dừng ở chỗ lỗi. Lỗi khi đang chạy nằm ở `data/app.log` (tối đa 1 MB, bản cũ hơn là `app.log.cu`).
- Cách cũ vẫn dùng được: `start.bat` mở app kèm cửa sổ đen, đóng cửa sổ là tắt app.
- Không muốn thấy cửa sổ nháy: tạo lối tắt (shortcut) của `mo-app.bat`, vào Properties, chọn Run là Minimized.

Cài đặt của máy (nơi sao lưu, cổng, cho máy khác mở) nằm trong `data/cau-hinh.txt`, app tạo sẵn file mẫu ở lần chạy đầu. Cả hai cách mở app cùng đọc file này.

Cần Node.js 22.13 trở lên.

## Cài đặt trên Mac và Linux

1. Tải file `cai-dat.sh`: mở file đó trên trang GitHub của app, bấm nút tải về (Download raw file). Người trong công ty dùng file `cai-dat-mac-linux.sh` do máy đã nối danh sách chung tạo, xem mục Danh sách thiết bị dùng chung.
2. Mở Terminal, gõ `bash` rồi một dấu cách, kéo file vừa tải vào cửa sổ, bấm Enter. Mở bằng cách này thì Mac không chặn file tải từ mạng, và không cần cấp quyền chạy cho file.
3. Chờ cài xong, trang app tự mở.

Lần sau mở "App mua hang" trong thư mục Applications của tài khoản (Mac), hoặc "App mua hàng" trong danh sách ứng dụng (Linux). Mở bằng lệnh cũng được: `sh mo-app.sh` trong thư mục app.

- App nằm ở `~/Library/Application Support/app-mua-hang` (Mac) hoặc `~/.local/share/app-mua-hang` (Linux).
- Máy chưa có Node.js 22.13 trở lên thì file cài tải một bản riêng cho app từ nodejs.org, đặt cạnh thư mục app, không cần quyền quản trị.
- Máy chưa có Git: trên Mac, cửa sổ cài của Apple hiện ra; trên Linux, file cài nói rõ lệnh cần quyền quản trị và hỏi trước khi chạy.
- Không chạy file cài bằng `sudo`. Chạy lại file cài lúc nào cũng được, dữ liệu giữ nguyên.

## Gỡ app

- **Windows:** bấm Windows + R, dán `%LOCALAPPDATA%\app-mua-hang\go-app.bat` rồi bấm Enter. App cài ở chỗ khác thì bấm đúp `go-app.bat` trong thư mục đó.
- **Mac:** mở Terminal, chạy `bash "$HOME/Library/Application Support/app-mua-hang/go-app.sh"`.
- **Linux:** mở Terminal, chạy `bash ~/.local/share/app-mua-hang/go-app.sh`.

App hỏi trước khi làm. Mặc định, dự án, phiếu, đơn hàng và ảnh được chuyển ra thư mục `App mua hang - du lieu ...` trong thư mục người dùng; cài lại app bằng file cài thì app hỏi để dùng tiếp. Muốn xóa hẳn dữ liệu thì phải chọn riêng và gõ `XOA`.

File gỡ tắt app, rồi chỉ xóa thư mục app, lối tắt và bản Node.js riêng mà file cài đã tạo. Thư mục có thứ không phải của app thì file gỡ dừng lại, không xóa gì. Git, Node.js cài chung cho máy, bản sao lưu ở `BACKUP_DIR` ngoài thư mục app và danh sách thiết bị dùng chung giữ nguyên.

## Dự án và phiếu

Mỗi dự án chứa nhiều phiếu mua hàng. Phiếu thuộc dự án nào là theo tên dự án ghi trong phiếu, nên đổi tên dự án thì mọi phiếu của nó đổi theo, cùng số tồn, phiếu nhập, phiếu xuất và ảnh phiếu Zalo đang chờ. Phiếu đã duyệt vẫn là đã duyệt. Máy khác còn mở theo tên cũ thì app tự chuyển sang tên mới. Trạng thái phiếu (Chưa mua, Đang mua, Đã đủ) tự tính từ dấu "Đặt", "Về" của người mua hàng. Chỉ xóa được dự án không còn phiếu.

Các mục của app nằm ở thanh bên trái. Mỗi trang, mỗi thẻ chỉ để sẵn các nút dùng nhiều; việc ít dùng hơn (đổi tên, tạo bản sao, chuyển dự án, xóa...) nằm trong nút "Khác".

Nút "Xuất dữ liệu" ở trang dự án tải về một file Excel có mọi dữ liệu của dự án: trang "Tổng hợp" liệt kê các phiếu, trang "Thiết bị" liệt kê mọi món kèm số phiếu, số lượng, trạng thái, ngày giao, đơn giá, nhà cung cấp. File có giá nên chỉ dùng nội bộ. Các cột bên phải và ảnh giữ đủ dữ liệu để nạp lại. Đây không phải form đề nghị mua hàng; muốn gửi phiếu thì dùng "Xuất Excel" ở từng phiếu.

Thẻ "Tổng hợp" cạnh "Tất cả" gộp mọi phiếu của dự án thành một bảng theo món để xem dự án mua tổng bao nhiêu và tốn bao nhiêu, chia nhóm theo hãng hoặc nhà cung cấp được. Cùng món thì cộng số lượng theo quy tắc của mục "Cần mua", khác đơn vị tính thì để riêng. Các phiếu ghi giá khác nhau thì app hiện khoảng giá, tiền cộng theo giá từng phiếu. Món lấy kho không tính tiền. Bấm một dòng để xem món đó ở phiếu nào. Bảng này chỉ để xem, không đổi phiếu; file "Xuất dữ liệu" cũng có trang "Gộp theo món" như vậy.

Nút "Xuất báo cáo Excel" ở thẻ này tạo file báo cáo chi phí để nộp cấp trên, gồm ba trang:

- **Báo cáo:** tiền hàng, hàng đã về, đang chờ về, chưa đặt; bảng chi phí dự án; chi phí theo phiếu, bộ phận, nhà cung cấp, hãng; các món nhiều tiền nhất; chỗ ký.
- **Theo món:** mỗi món một dòng, có ảnh, tổng số lượng, đơn giá, thành tiền, tỷ trọng.
- **Chi tiết:** từng dòng của từng phiếu, là gốc của mọi con số ở hai trang kia.

Ô vàng là ô để điền trong Excel: giá còn thiếu ở trang Chi tiết; thuế GTGT, vận chuyển, gia công, nhân công, chi phí khác, dự phòng và ngân sách ở trang Báo cáo. App không biết các khoản này nên để trống, không tự đoán. Điền vào thì tổng tự tính lại. Số tiền điền trong file không quay về app.

Nút "Nạp dự án" ở trang danh sách dự án đọc lại file đó, cho xem trước tên dự án, số phiếu, số món rồi mới ghi:

- Dự án hoặc phiếu đã có trong app thì chọn "Chỉ thêm phiếu chưa có" hoặc "Tạo thành dự án mới" với tên khác. Phiếu đang có không bị ghi đè. Phiếu đã chuyển sang dự án khác vẫn tính là đã có.
- Phiếu nạp vào nhận số mới và ở trạng thái đang soạn. Trạng thái duyệt không lấy từ file, phải duyệt lại trong app.
- Có thể sửa file trong Excel trước khi nạp, nhưng giữ nguyên hàng tiêu đề. Trạng thái, tổng và thành tiền do app tự tính. Ngày giao, kiểu, hợp đồng ở trang "Thiết bị" là công thức thì theo phiếu; gõ đè là đặt riêng cho món đó.
- Có dòng sai thì app chỉ ra từng dòng và không ghi gì. Món chưa có trong danh mục vẫn vào phiếu, danh mục không bị đổi.
- File tối đa 40 MB, gồm tối đa 25 MB ảnh; vượt mức này thì các món sau không kèm ảnh.

## Vai trò

Chọn ở Cài đặt > Vai trò. App nhớ vai trò trên từng trình duyệt. Khi chưa bật đăng nhập, vai trò chỉ đổi màn hình, không phải phân quyền. Đã bật đăng nhập thì mỗi người chỉ chọn được trong các vai trò quản trị cho tài khoản của họ. Vai trò đang dùng luôn hiện ở thanh bên, chỉ để xem.

- **Người đề nghị:** lập phiếu, xuất Excel.
- **Cả hai:** tạo phiếu trong dự án bằng nút "Phiếu mới". Phiếu chưa có món nào luôn mở ở màn hình lập phiếu.
- **Người mua hàng:** không nhập kho; mở phiếu Excel, đánh dấu "Đặt" và "Về", ghi số lượng và ngày về thực tế. "Đặt" ghi "Đã đặt" vào ghi chú của món; "Về" ghi vào cột Thực tế xuất và Ngày giao thực tế. Xuất lại rồi gửi về, người đề nghị mở file là thấy.
- **Thủ kho:** nhập hàng về, xác nhận xuất, xem hàng còn của từng dự án; tạo, đổi tên, xóa và khôi phục dự án. Không thấy giá, phiếu mua, Cần mua, Đơn hàng và lịch sử mua. Không sửa danh mục thiết bị, kể cả khi tài khoản có thêm quyền khác: muốn làm thì đổi vai trò.

### Thủ kho không thấy giá

Ở vai trò Thủ kho, đơn giá, thành tiền, tổng tiền, khoảng giá và báo cáo chi phí không hiện ở trang nào, cũng không có trong file Excel tải về. Máy chủ bỏ giá ra trước khi trả dữ liệu (`lib/price-view.js`), không phải chỉ giấu trên màn hình.

- **Đã bật đăng nhập:** tài khoản chỉ có quyền Thủ kho không lấy được giá bằng cách nào, kể cả gọi thẳng địa chỉ của máy chủ.
- **Chưa bật đăng nhập:** ai cũng tự đổi được vai trò, nên đổi sang vai trò khác là lại thấy giá. Muốn khóa thật thì bật đăng nhập.

## Gửi mua hàng

Phiếu mới ở trạng thái "Đang soạn". Soạn xong thì bấm "Gửi mua hàng": app kiểm tra dòng thiếu tên, thiếu số lượng, dòng trùng (thiếu ngày giao chỉ nhắc), rồi các món mới vào mục "Cần mua" và người mua mới đánh dấu đặt, về được. "Rút lại" đưa phiếu về đang soạn khi chưa món nào được đặt. Ai lập được phiếu thì gửi được.

Gửi mua hàng khác với gửi duyệt: duyệt chỉ để ghi nhận, phiếu chưa duyệt vẫn gửi mua được. Phiếu tạo bản sao, phiếu mở từ file Excel và phiếu nạp cùng dự án đều bắt đầu là đang soạn. Phiếu có từ trước khi app có nút này được coi là đã gửi.

### Mỗi người một máy

Khi chưa bật đăng nhập, app hiểu là mỗi người dùng một máy và phiếu đi lại bằng file Excel, nên nhắc đúng lúc cần gửi file:

1. Người đề nghị bấm "Gửi mua hàng": app báo cần gửi file cho người mua, có nút "Xuất Excel" ngay trên thông báo.
2. Người mua bấm "Mở phiếu Excel" ở Cần mua, rồi "Đưa vào Cần mua".
3. Có hàng, người mua mở phiếu, bấm "Xuất Excel" và gửi lại file. Muốn người đề nghị thấy giá thì dùng "Excel kèm giá".
4. Người đề nghị mở Theo dõi, bấm "Cập nhật từ Excel".

Sửa phiếu sau khi đã gửi thì app nhắc gửi lại file, mỗi lần mở phiếu một lần. Sổ "Đã nhận" chỉ có ở máy người đề nghị, nên máy người mua không báo "chưa nhận". Bật đăng nhập (cả nhóm dùng chung một app) thì các lời nhắc này không hiện.

### Ghi chú của người mua

Mỗi món ở Cần mua và trong phiếu có ô "Ghi chú của người mua", ví dụ "chờ báo giá, hẹn 30/12". Ô này tách với ghi chú của người đề nghị, nên không ai ghi đè lên ai. Món gộp từ nhiều phiếu thì ghi một lần vào mọi phiếu; ghi chú đang khác nhau thì mỗi phiếu một ô.

Người đề nghị đọc ghi chú này ở Theo dõi và trong phiếu. File Excel của phiếu cũng có, và mở lại file vẫn giữ. File đơn đặt hàng gửi nhà cung cấp thì không ghi.

## Theo dõi và Đã nhận

Thẻ phiếu có hai nút: "Sửa" mở phiếu để soạn, "Theo dõi" mở trang chỉ xem: từng món đang chưa mua, đã đặt hay đã về, hẹn ngày nào. Với người đề nghị, bấm vào thẻ thì phiếu đang soạn mở ra để sửa, phiếu đã gửi mở trang Theo dõi.

- Hàng tới tay thì người đề nghị tích "Đã nhận". Mặc định là nhận đủ, nhận thiếu thì sửa số. App ghi ngày nhận, và tên người nhận khi đã bật đăng nhập.
- "Đã nhận" tách với "Về" của người mua, tích bên này không đổi bên kia. Hai bên ghi khác nhau thì cả hai màn hình đều báo.
- Nút "Nhận hết món đã về" ghi một lần cho mọi món người mua đã ghi về. Mục "Về nhưng chưa nhận" lọc các món còn lệch.
- Ghi nhận hàng không sửa phiếu, nên không đụng tới phiếu người mua đang mở và phiếu đã duyệt vẫn là đã duyệt.
- Số đã nhận không có trong form Excel của công ty. File "Xuất dữ liệu" có, và nạp lại được. Bản sao của phiếu thì để trống.

## Cần mua

Mục "Cần mua" gom món chưa mua và đang chờ về của mọi dự án đang làm, theo hãng, nhà cung cấp, ngày cần hoặc dự án. Vai người mua mở app là vào thẳng mục này. "Mở phiếu Excel" chọn được nhiều file một lần. Cùng món ở nhiều phiếu thì cộng số lượng; khác đơn vị tính thì để riêng, còn "pcs" tính là "Cái", "Set" tính là "Bộ" (xem Đơn vị tính). Bấm "Đặt" là đánh dấu ở mọi phiếu có món đó. File Excel của danh sách này không ghi tên dự án và giá.

- Mở nhiều file phiếu xong, người mua bấm "Đưa … phiếu vào Cần mua" một lần cho mọi phiếu vừa mở.
- Món đã đặt hoặc về thiếu có nút "Về" để ghi số đã về ngay tại đây.
- Nhãn "Tồn" cho biết kho đang có bao nhiêu trước khi đặt.
- "Xuất Excel" ra đúng danh sách đang hiện, gồm cả chữ đang tìm và mục "Quá ngày giao".
- Mở một phiếu rồi quay lại thì còn nguyên mục đang xem, chữ đang tìm, các món đã tích. Cách gom nhóm được nhớ cho lần sau.
- Danh sách dài thì app vẽ 120 món đầu, bấm "Hiện thêm" để xem tiếp; tìm, chọn cả nhóm và xuất Excel vẫn tính đủ mọi món.

## Đơn đặt hàng

Ở Cần mua, người mua tích các món của một nhà cung cấp (nhiều phiếu cũng được) rồi bấm "Tạo đơn". Mỗi đơn có số đơn, ngày đặt, nhà cung cấp, ngày hẹn giao, đơn giá và ghi chú gửi nhà cung cấp. Số lượng đặt sửa được, đặt một phần thì phần còn lại vẫn ở mục Chưa mua.

- Tạo đơn xong các món thành "Đã đặt". Đơn giá và nhà cung cấp cũng ghi vào phiếu.
- Số đơn tự tăng theo năm (DH2026-001) và sửa được, không trùng nhau.
- Mục Đơn hàng liệt kê đơn đang chờ, quá hẹn, đã về đủ, đã hủy. Số đã về lấy từ dấu "Về" trong phiếu; một dòng nằm ở nhiều đơn thì đơn đặt trước tính về trước.
- Hàng về thì bấm "Hàng về" ở đơn: số còn chờ điền sẵn cho mọi dòng, dòng về thiếu thì sửa số, dòng chưa về thì để 0. Ghi nhầm thì bấm "Hoàn tác".
- Hàng về làm nhiều đợt thì app nhớ từng đợt, ví dụ "Về 2 đợt: 5 (20/12), 3 (24/12)", hiện ở đơn, ở phiếu và ở Theo dõi. Cột ngày về trong file Excel vẫn là ngày của đợt cuối.
- Ở hộp tạo đơn, phím Enter xuống ô của món dưới, không tạo đơn. Từ hai món đã có giá ở phiếu trước thì có nút lấy giá lần trước cho cả loạt.
- "Sửa đơn" sửa được mọi thứ của đơn đã tạo: số đơn, ngày, nhà cung cấp, ghi chú, đơn giá, số lượng, bỏ món, và thêm món đang còn ở Cần mua.
  - Bỏ món hay giảm số thì phần thiếu trở lại "Chưa mua". Giá và nhà cung cấp của món bỏ ra vẫn ghi trong phiếu, để tham khảo khi đặt chỗ khác.
  - Món đã có hàng về thì không bỏ được và không giảm xuống dưới số đã về. Đơn đã về đủ vẫn sửa được giá theo hóa đơn. Đơn đã hủy thì không sửa được.
  - Giá, nhà cung cấp vừa đổi được ghi lại vào phiếu, nên Tổng hợp và báo cáo theo giá mới. Dòng nằm ở nhiều đơn thì phiếu chỉ đổi khi đang ghi đúng giá cũ của đơn này.
  - Dòng còn nằm trong đơn khác đã có hàng về thì app không cho sửa làm lệch số về của đơn kia.
  - Đơn giữ lịch sử sửa món và giá. File Excel xuất lại ghi thêm ngày sửa, để nhà cung cấp phân biệt với file cũ; app không tự gửi.
- Hủy đơn thì các món chưa về trở lại Chưa mua.
- Ngày hẹn hiện trong phiếu. Quá ngày cần hoặc quá ngày hẹn đều báo trễ.
- Phiếu sửa hay xóa sau khi đặt thì đơn giữ nguyên nội dung lúc đặt và báo chỗ khác.
- File Excel của đơn không ghi tên dự án, người đề nghị và ghi chú của phiếu. Giá chưa gồm thuế. App chỉ tạo file, không gửi cho nhà cung cấp.
- Nút "Đặt" nhanh vẫn dùng được khi không cần đơn.
- Đơn hàng nằm trong bản sao lưu. File "Xuất dữ liệu" ghi số đơn và ngày hẹn để xem, nạp lại thì không tạo đơn.

## Trễ hàng

Món chưa về đủ mà đã qua ngày giao, hoặc qua ngày nhà cung cấp hẹn trong đơn, thì dự án và phiếu hiện nhãn "món trễ"; còn 3 ngày thì hiện "sắp đến hạn" (đổi ở `SOON_DAYS` trong `public/status.js`). Ngày giao riêng của món được ưu tiên hơn ngày giao của phiếu. Món lấy kho và dự án đã xong không tính.

## Đơn giá và nhà cung cấp

Ghi được trong chi tiết từng dòng hoặc ở màn hình mua hàng. Đơn giá tính bằng đồng cho một đơn vị tính; app không tự cộng thuế. Món từng có giá ở phiếu trước thì app gợi ý, bấm mới lấy. Ở màn hình mua hàng, giá, nhà cung cấp và ghi chú còn trống thì thu thành nút, bấm mới hiện ô; phím Enter ở ô giá xuống thẳng món dưới. Tổng tiền không tính món lấy kho và ghi rõ còn mấy món chưa có giá.

File Excel theo form chung không có giá. Nút "Excel kèm giá" ở màn hình mua hàng thêm ba cột vào cuối bảng. Mở lại file không có cột giá thì app giữ giá đang có.

## Đăng nhập và duyệt phiếu

Mặc định app không cần đăng nhập. Bật trong mục Cài đặt, trên chính máy đang chạy app; người bật là quản trị và tạo tài khoản cho người khác. Một người có thể có nhiều quyền:

- **Người đề nghị:** lập và sửa phiếu, danh mục, gửi duyệt.
- **Người mua hàng:** như trên, thêm đánh dấu đặt ở mục Cần mua.
- **Thủ kho:** nhập kho, xác nhận xuất, hủy phiếu kho; tạo, đổi tên, xóa, khôi phục dự án. Chỉ có quyền này thì không sửa được phiếu mua, không mở được Cần mua và Đơn hàng, và máy chủ không trả giá.
- **Duyệt:** xem mọi phiếu, duyệt hoặc trả lại kèm lý do. Chỉ có quyền này thì không sửa được phiếu.
- **Quản trị:** tài khoản, sao lưu, link kho, khóa AI, công tắc cho AI đọc dữ liệu, nhật ký AI, xóa hẳn phiếu.

Duyệt chỉ để ghi nhận: phiếu chưa duyệt vẫn đặt mua được. Mỗi lần gửi, duyệt, trả lại đều được ghi lại. Đổi dự án, món hoặc số lượng sau khi duyệt thì phiếu hiện "Đã sửa sau khi duyệt"; ghi chú, giá, "Đặt", "Về" thì không. Xuất Excel mà ô người duyệt còn trống thì app ghi tên người đã duyệt, chữ ký vẫn ký tay.

Quên mật khẩu thì quản trị đặt lại trong mục Cài đặt. Quản trị quên thì mở cửa sổ lệnh ở thư mục app, chạy `node server.js reset-password <tên đăng nhập>` để nhận mật khẩu tạm.

## Đọc file Excel

File do app xuất được mở thẳng thành phiếu. Nếu phiếu đó đã có trong app thì app hỏi lấy bản nào. File khác (.xlsx, .csv) đi qua bước xem lại: chỉ mã trùng khớp chắc chắn mới tự ghép, còn lại bạn chọn.

Mở lại file của một phiếu đã có trong app (người kia sửa rồi gửi lại) thì app liệt kê chỗ khác nhau trước khi ghi: món thêm, món bỏ, số lượng, ngày cần. File không có gì mới thì app không hỏi.

- Người mua mở: dấu đã đặt, số đã về, giá, nhà cung cấp và đơn hàng của các món còn trong phiếu vẫn giữ. Món nằm trong đơn mà tăng số lượng thì phần tăng thêm vào "Chưa mua"; món chỉ đánh dấu "Đặt" bằng tay thì app nhắc đặt thêm bao nhiêu. Món đã đặt mà bị bỏ thì app báo đỏ.
- Người đề nghị mở file người mua gửi về: dấu đã đặt và số đã về lấy theo file, sổ "Đã nhận" vẫn giữ.
- Tên phiếu đi theo file ở một ô ẩn, không hiện trên form.
- Phiếu đã gửi mà người đề nghị mở lại file thì app đưa thẳng tới trang Theo dõi.

## Chat AI

Nút "Chat AI" ở thanh bên trái ẩn hoặc hiện khung chat; nút X trong khung và phím Esc cũng ẩn được. Kéo thanh ngăn ở mép trái khung để thu hẹp hoặc mở rộng, kéo sát mép phải thì ẩn, bấm đúp thì về cỡ thường; nút trên đầu khung mở rộng, thu nhỏ một lần bấm. App nhớ đang ẩn hay hiện và bề rộng của khung. Mô tả thứ cần mua để AI lên danh sách, rồi nhắn tiếp để thêm, bớt, đổi món. "Xem lại, thêm vào phiếu" mở bảng xem lại như khi nhập Excel; không mở phiếu nào thì app tạo phiếu mới, đúng dự án đang xem. Sửa danh sách rồi thêm lần nữa vào cùng phiếu thì app chỉ lấy phần chênh. Cuộc chat còn khi chuyển trang, mất khi đóng thẻ trình duyệt hoặc bấm "Chat mới".

Dùng Gemini API của Google, gói miễn phí. Mỗi máy chạy app cần một khóa lấy ở https://aistudio.google.com/apikey rồi dán vào cửa sổ chat; khi đã bật đăng nhập thì chỉ quản trị dán hoặc đổi khóa được. Khóa nằm trong `data/app.db`, nên đừng gửi thư mục `data` cho người khác. Khóa của tài khoản chưa bật thanh toán thì không phát sinh phí; hết lượt thì chờ.

App gửi cho Google nội dung chat và tên, hãng, mã, quy cách trong danh mục. Theo điều khoản của Google (https://ai.google.dev/gemini-api/terms), ở gói miễn phí Google có thể dùng nội dung gửi lên để cải tiến sản phẩm và cho người của họ đọc, và khuyên không gửi thông tin mật; gói trả phí thì không dùng để cải tiến sản phẩm. Tên model khai báo ở `lib/ai.js`.

### AI đọc dữ liệu của app

Công tắc nằm ở Cài đặt > AI đọc dữ liệu, mặc định tắt; khi đã bật đăng nhập thì chỉ quản trị đổi được.

- **Tắt:** AI chỉ thấy danh mục và nội dung chat, không trả lời được về dự án, phiếu, giá, tồn kho.
- **Bật:** AI tra được dự án, phiếu (kể cả số đã về, đã nhận), đơn đặt hàng, tồn kho, giá, lịch sử mua, món cần mua, đúng bằng quyền xem của người đang hỏi. Mỗi câu hỏi app chỉ gửi các hàng liên quan, tối đa 60 hàng một lần tra. Dưới câu trả lời có dòng "Đã đọc" ghi loại dữ liệu đã gửi. Tắt lại thì các câu trả lời cũ có dữ liệu không được gửi lại nữa.

Khóa AI, tài khoản, mật khẩu, phiên đăng nhập và link Sheet không bao giờ được gửi; mọi link trong ghi chú cũng bị bỏ. AI chỉ đọc qua lớp tra cứu ở `lib/ai-data.js`: muốn thêm loại dữ liệu hay bớt cột thì sửa ở đó.

### AI soạn dự án, phiếu, thiết bị

Nhắn "tạo dự án…", "tạo phiếu…", "thêm vào phiếu 12…", "thêm vào danh mục…" thì AI đưa một bản nháp. App chỉ ghi khi bạn bấm đồng ý, bằng quyền của chính bạn; có món thì bạn xem lại bảng món trước. Lệnh thêm vào phiếu chỉ lấy món trong câu vừa nhắn, không kéo theo danh sách của các câu trước: món bạn không nhắc tới, hoặc AI chép lại từ câu trước, bị bỏ tích sẵn. App tự kiểm tra món AI chọn: mã khớp hoặc trong danh mục chỉ có một món khớp thì ghi "Khớp", còn lại bạn phải chọn. Phiếu nhận món là số hoặc tên phiếu bạn nói, không nói thì là phiếu đang mở, không rõ thì AI hỏi lại. Phiếu AI soạn ở trạng thái "Đang soạn", bạn tự bấm "Gửi mua hàng". AI không xóa, sửa, gửi mua hàng, đặt hàng, ghi hàng về, duyệt hay đổi giá được.

Cài đặt > AI đọc dữ liệu > Nhật ký AI ghi ai hỏi, lúc nào, loại dữ liệu nào đã gửi đi, AI soạn gì và ai đồng ý. Nhật ký không ghi nội dung chat, giữ 5000 dòng mới nhất, không bị đổi khi khôi phục bản sao lưu; khi đã bật đăng nhập thì chỉ quản trị xem được.

## Đặt hàng qua Zalo

Nhắn các món cần đặt cho một Zalo Bot, xem bản nháp, trả lời "đồng ý" thì app ghi phiếu và gửi lại file Excel ngay trong đoạn chat. App tự hỏi Zalo có tin mới không nên không cần máy chủ; bot chỉ trả lời khi app đang mở trên máy đã nối. Hầu hết câu đặt hàng do app tự đọc, không cần AI. Có khóa AI (xem mục Chat AI) thì bot hiểu thêm các câu nói vòng vo và đọc được ảnh tem.

1. Trong Zalo, tìm mini app "Zalo Bot Creator", bấm "Tạo tài khoản Zalo Bot" ở cuối màn hình, đặt tên bắt đầu bằng chữ Bot. Có máy còn vào được từ mục Tạo bot trong đoạn chat với "Zalo Bot Manager". Zalo gửi khóa (Bot Token) qua tin nhắn.
2. Trong app, mở Cài đặt > Zalo, bấm "Dán khóa" và dán khóa đó. Đừng gửi khóa cho ai: người có khóa điều khiển được bot.
3. Bấm "Lấy mã ghép", rồi từ điện thoại nhắn mã 6 số đó cho bot. Từ lúc này bot chỉ nghe tài khoản Zalo vừa nhắn đúng mã; người khác và nhóm bị bỏ qua, không được trả lời. Mã dùng một lần, hết hạn sau 10 phút hoặc sau 10 lần sai.

Nhắn được những câu như:

- "Dự án Máy đóng gói, PO 12345: 2 aptomat 2 cực 10A, 5 nút nhấn đỏ, cần ngày 30/12"
- "1 bộ driver và động cơ 750W có phanh": mua cả bộ, gồm động cơ, driver và cáp đi cùng
- "Mua 1 bộ đầy đủ driver và động cơ MOONS", rồi "máy A" là có file
- "Lấy cái thứ 2", "750W", "loại có phanh", "xem thêm" khi bot đang đưa mã để chọn
- "Thêm 3 cái nữa", "đổi sang loại có phanh", "bỏ cáp", "bỏ món 2" khi đang có bản nháp
- "Thêm 3 rơ le MY2N vào phiếu 12"
- "Gửi file phiếu 12", "gửi lại file"
- "đồng ý" để ghi, "bỏ" để hủy bản nháp
- "Hàng nào đã về?", "cảm biến Omron về chưa?", "món nào trễ?", "phiếu nào chưa đặt?"

- "Có những loại rơ le nào?", "giá aptomat", "tồn kho rơ le"
- "Mua lại như phiếu 12", "như lần trước cho máy B, gấp đôi", "lấy 2 rơ le như hôm trước"
- "Phiếu 12 có gì?", "các phiếu gần đây", "tình hình dự án Máy A", "tổng tiền phiếu này"
- "Gửi mua hàng", rồi "hôm nay về 2 aptomat", "phiếu 12 về đủ", "đã nhận 3 rơ le": bot đọc lại, đồng ý mới ghi; nhắn "hoàn tác" để bỏ lần ghi vừa rồi
- "Từ giờ con ro lớn là MY4N", "quên con ro lớn": cách gọi riêng, giữ trên máy
- Một chục, nửa tá, "10 nút nhấn: 5 đỏ, 5 xanh", "mỗi loại 2 cái", "mỗi máy 2 contactor, làm 3 máy"

Dán được cả bảng chép từ Excel. Gửi ảnh chụp tờ danh sách thì AI đọc thành nhiều món, app tra mã rồi đưa phiếu nháp để so lại. Nhắn liền nhiều tin thì bot đọc hết rồi mới trả lời một lần. Một tin có món của hai dự án thì tách thành hai phiếu.

Trong phiếu nháp bot nhắc khi kho còn hàng, khi món đó đang chờ về ở phiếu khác hoặc dự án vừa mua. Nhắn "lấy kho" thì dòng đó không vào phiếu mua. Phiếu vừa ghi còn đang soạn thì sửa tiếp được bằng tin nhắn; đã gửi mua hàng thì sửa trong app.

App chọn mã, ghép bộ, đối chiếu dự án, tạo phiếu và viết câu trả lời bằng chính các hàm của app. AI chỉ được gọi khi app không đọc nổi câu nhắn, và chỉ để tách câu đó thành món, hãng, thông số, số lượng; những gì AI trả về mà không có trong lời người dùng thì app bỏ đi.

Món nào chắc thì vào phiếu nháp ngay. Bot chỉ hỏi khi có nhiều loại cùng khớp hoặc thiếu số lượng; dự án được hỏi luôn trong tin phiếu nháp, nhắn tên hoặc số thứ tự dự án là ghi phiếu.

- Hỏi driver thì chỉ ra driver, hỏi động cơ thì chỉ ra động cơ. Danh mục chưa ghi động cơ nào đi với driver nào thì bot nói rõ, và sau khi ghi phiếu mới hỏi có muốn nhớ cặp đó không; nhắn "nhớ" thì app ghi vào danh mục.
- Món danh mục chưa có thì ghi theo lời bạn, không kèm mã.
- Tên dự án gần giống một dự án đang có thì bot hỏi lại; dự án mới thì báo trước khi tạo.

- App tự tìm trong danh mục, hiểu viết tắt, không dấu, tên hãng viết thiếu hoặc sai một chữ. Chỉ một mã khớp thì lấy, nhiều mã thì đưa tối đa 4 mã mỗi lần kèm ảnh để chọn số. Mã đã mua trong dự án đó và mã hay mua đứng trước; phần này tính trên máy, không gửi sang Google.
- Bot chỉ đưa mã có trong danh mục. Hãng chưa có thì bot nói rõ, đưa loại của hãng khác, và nhắn 0 để tự nhập mã. Mã tự nhập được ghi vào phiếu là món chưa nối danh mục.
- Gửi ảnh chụp tem thì AI đọc mã trên ảnh, app tra danh mục rồi luôn hỏi lại. Ảnh đó được gửi sang Google.
- Vừa ghi phiếu xong, "thêm 3 cái nữa" là thêm chính món đó vào phiếu vừa ghi.

Phiếu lập qua Zalo ở trạng thái "Đang soạn" như phiếu AI soạn, bạn bấm "Gửi mua hàng" trong app hoặc nhắn "gửi mua hàng". Việc này chỉ đổi trạng thái trong app, bot không nhắn cho ai khác. File Excel là form chung, không có giá.

- Câu hỏi về hàng đã về, chưa về, trễ, chưa đặt do app tự trả lời từ dữ liệu trên máy, không qua Google, kể cả khi "AI đọc dữ liệu" đang tắt. Nội dung trả lời đi qua Zalo. Giá đã mua, tồn kho và danh mục cũng do app tự tra.
- Cài đặt > Zalo có công tắc "Nhắc hàng trễ mỗi sáng", mặc định tắt.
- Tin nhắn và file đi qua Zalo; câu nào app không tự đọc được thì gửi sang Google câu đó, hai tin ngay trước và các món trong phiếu nháp. Danh mục, danh sách dự án, giá, tồn kho không gửi đi, dù công tắc "AI đọc dữ liệu" bật hay tắt. Nhật ký AI ghi các lượt này là "Qua Zalo".
- Khóa bot và tài khoản đã ghép nằm trong `data/app.db`, không vào bản sao lưu, không trả về trình duyệt. Khi chưa bật đăng nhập thì chỉ cài được trên chính máy chạy app; đã bật thì chỉ quản trị cài được, và bot làm việc bằng quyền của tài khoản đã lấy mã ghép.
- Gói miễn phí của Zalo Bot cho gửi 3.000 tin mỗi tháng, mỗi file và mỗi ảnh tính là một tin. Cài đặt > Zalo tắt được phần kèm ảnh. Mỗi máy cần một bot riêng: hai máy dùng chung một khóa thì tin sẽ chia ngẫu nhiên giữa hai máy.
- Phiếu nháp giữ trên máy tối đa 3 giờ, tắt app mở lại vẫn trả lời tiếp được. Ngắt Zalo hoặc ghép lại thì xóa ngay. Tài liệu của Zalo không nói tin gửi lúc app tắt có được giữ lại hay không.

### Bot thứ hai cho Thủ kho

Thủ kho chụp phiếu giao hàng gửi vào một Zalo Bot riêng. Bot hỏi phiếu của dự án nào, rồi trang đang mở ở vai trò Thủ kho tự mở cửa sổ Nhập hàng của dự án đó, có sẵn ảnh và đọc luôn như khi tải ảnh lên. Thủ kho vẫn kiểm tra rồi bấm Xác nhận; bot không ghi gì vào kho.

1. Tạo thêm một bot như bước 1 ở trên, khác với bot đặt hàng. Mở Cài đặt > Zalo thủ kho, dán khóa.
2. Bấm "Lấy mã ghép", thủ kho nhắn mã đó cho bot từ điện thoại của mình. Ghép được nhiều thủ kho, mỗi người một mã.
3. Ở máy của kho, mở app và để vai trò Thủ kho.

- Mỗi ảnh là một phiếu. Gửi liền nhiều ảnh thì bot hỏi dự án cho từng ảnh, gửi kèm lại ảnh đang hỏi. Phiếu nhiều trang thì gửi trang đầu, các trang sau thêm bằng nút "Tải ảnh" trong cửa sổ Nhập hàng.
- Trả lời bằng số trong danh sách hoặc bằng tên. Tên thiếu dấu, thiếu chữ, sai một hai chữ, viết tắt chữ đầu ("mdg2") đều được; chỉ một dự án khớp thì bot nhắc lại tên rồi mở, nhiều dự án giống nhau thì đưa ra để chọn. Bot không tạo dự án mới. Viết sẵn tên dự án trong lời nhắn kèm ảnh thì bot không hỏi.
- "đổi sang máy B" chuyển phiếu vừa chọn sang dự án khác, kể cả khi cửa sổ đang mở, miễn là chưa Xác nhận. "bỏ" là bỏ phiếu đang hỏi. "Kho chung" là hàng không thuộc dự án nào. Không trả lời thì sau 15 phút bot nhắc một lần.
- Đang nhập dở phiếu khác thì app không chen ngang, xong mới mở phiếu tiếp. Nhiều máy cùng mở thì chỉ máy vừa dùng gần nhất mở. Không máy nào mở thì phiếu chờ ở trang Dự án. Đóng cửa sổ mà chưa nhập thì phiếu trở về danh sách chờ, không tự mở lại.
- Ảnh đi qua máy chủ của Zalo, không gửi sang Google. Ảnh chờ nằm ở `data/phieu-zalo`, nhập xong hoặc bỏ thì app xóa. Nhận ảnh JPG, PNG, WebP và file PDF tới 25 MB; HEIC của iPhone thì không.
- Tài liệu Zalo không ghi ảnh bot nhận được có cỡ bao nhiêu. Cài đặt > Zalo thủ kho hiện cỡ ảnh nhận gần nhất; cạnh dài dưới 1200 điểm thì bot nhắc gửi lại dạng Tệp.

Mã ở `lib/zalo-kho.js` (cuộc chat), `lib/slip-inbox.js` (phiếu chờ, màn hình nào mở phiếu nào), `lib/project-name.js` (dò tên dự án), `public/slip-inbox.js` (tự mở cửa sổ).

Mã của bot đặt hàng ở `lib/zalo.js` (nối với Zalo, dùng chung cho cả hai bot, ghép tài khoản) và `lib/zalo-chat.js` (cuộc chat), `lib/zalo-order.js` (đọc câu đặt hàng), `lib/zalo-table.js` (bảng dán từ Excel), `lib/zalo-words.js` (câu trả lời ngắn), `lib/zalo-read.js` (mua lại, hàng về, xem phiếu), `lib/zalo-ledger.js` (tra phiếu cũ, nhắc kho và hàng đang chờ), `lib/zalo-answers.js` (giá, tồn kho), `lib/find.js` (tìm mã theo lời nói), `lib/zalo-ask.js` (câu hỏi nhanh), `lib/zalo-usage.js` (món hay mua). Bộ hội thoại mẫu để chấm bot ở `test/zalo-talk.test.js`: thêm câu mới vào đó mỗi khi bot trả lời chưa đúng.

## Kiểm tra dữ liệu

Cài đặt > Kiểm tra dữ liệu liệt kê món thiếu mã hàng, hãng, đơn vị tính, món nghi trùng nhau, thiết bị chưa phân bộ phận, phiếu chưa ghi dự án hoặc bộ phận, và đơn đang chờ có dòng khác với phiếu. App chỉ liệt kê, bạn bấm "Sửa", "Mở phiếu" hoặc "Mở đơn" để tự sửa.

## Quét mã

Dùng camera của máy đang chạy app, hoặc đọc từ ảnh. Mã vạch chưa biết thì chọn món một lần, lần sau app nhớ. Điện thoại chưa quét được vì trình duyệt chỉ mở camera cho trang HTTPS. Bộ đọc mã là zxing-wasm (giấy phép MIT, `public/vendor`).

## Cảnh báo mua trùng

Món đã có trong phiếu khác trong 30 ngày thì hiện nhãn "Đã đề nghị". Đổi số ngày ở `RECENT_DAYS` trong `lib/form.js`.

## Dữ liệu

Phiếu tự lưu sau mỗi thay đổi. Mất kết nối với app thì app tự thử lại và giữ bạn ở phiếu cho tới khi lưu xong. Phiếu hoặc thiết bị vừa được sửa ở nơi khác thì app báo, không ghi đè. Số phiếu đã xóa không được dùng lại.

Toàn bộ dữ liệu nằm trong thư mục `data/`: `app.db` là danh mục và phiếu, `images/` là ảnh. `backups/` là bản sao lưu. Xóa `data/` sẽ đưa app về danh mục ban đầu trong `seed/`.

## Sao lưu và thùng rác

Khi đang chạy, app tự sao lưu mỗi ngày một bản vào `data/backups/` và giữ 30 bản mới nhất. Trong ngày, bản hôm nay được ghi lại mỗi giờ nếu dữ liệu có đổi. Mục Cài đặt cho sao lưu ngay và khôi phục; trước khi khôi phục, app chép lại dữ liệu hiện tại. Bản app mới cần đổi dữ liệu cũ thì cũng chép lại một bản trước.

Nên để bản sao lưu ở ổ khác: sửa dòng `BACKUP_DIR` trong `data/cau-hinh.txt`. Dòng `BACKUP_DIR` đã sửa trong `start.bat` từ trước vẫn được đọc. Khi đó ảnh cũng được chép theo. Bản sao lưu không chứa khóa AI.

Phiếu và dự án bị xóa vào thùng rác trong mục Cài đặt, khôi phục được. Xóa một dự án thì app nói rõ dự án còn bao nhiêu phiếu mua và bao nhiêu món trong kho rồi mới hỏi xác nhận:

- Phiếu mua của dự án vào thùng rác cùng dự án. Khôi phục dự án thì các phiếu đó cũng trở lại.
- Số còn, lịch sử nhập xuất và các yêu cầu đang chờ không đổi. Xem ở danh sách dự án, nhóm "Đã xóa, còn sổ kho".
- Tạo lại dự án cùng tên thì hàng còn trong kho tự nối lại.

Thủ kho thấy các dự án đã xóa trong thùng rác, không thấy từng phiếu mua. Chỉ quản trị xóa hẳn được phiếu.

## Danh sách thiết bị dùng chung

Mỗi người cài app trên máy của mình; dự án, phiếu và đơn hàng nằm riêng ở máy đó. Chỉ danh sách thiết bị (tên, loại, hãng, mã, quy cách, ảnh, link, thông số, bộ phận) được dùng chung.

Người giữ thư mục làm một lần:

1. Tạo một thư mục trên [Google Drive](https://drive.google.com), để quyền truy cập chung là "Bị hạn chế".
2. Trong app, mở Cài đặt > Danh sách chung, dán link thư mục, bấm "Lấy mã Apps Script" và làm theo các bước hiện ra.
3. Dán URL ứng dụng web vào ô "Link kết nối", bấm Lưu. Nối máy có dữ liệu đầy đủ nhất trước.

4. Muốn máy nào cài app cũng tự nối: trên trang GitHub của app, mở file `link-chung.txt`, bấm nút sửa (hình bút chì), dán link kết nối đầy đủ (có phần `?key=`) vào dòng cuối rồi bấm Commit changes.

**File `link-chung.txt` ai đọc được kho GitHub cũng đọc được.** Kho để công khai thì bất kỳ ai có link đều xem, sửa và xóa được danh sách thiết bị chung. Họ không vào được dự án, phiếu, đơn hàng hay các file khác trên Drive, vì đoạn mã Apps Script chỉ mở đúng thư mục chung. Thư mục chung còn có tên các máy đang nối và mật khẩu quyền xóa ở dạng băm, nên đừng dùng mật khẩu đó ở nơi khác.

Mỗi lần mở, app xem `link-chung.txt`:

- Máy chưa nối thì tự nối, không ai phải dán gì. Các món máy đó tự thêm cũng được gửi lên danh sách chung.
- Máy đã dán link riêng, dùng file cài có link, hoặc nối bằng thư mục thì giữ kết nối đang có. Link riêng trùng với link trong file thì coi như đang dùng link trong file.
- Máy đã tự bấm "Ngắt" thì không tự nối lại. Muốn nối lại thì bấm "Nối lại" ở Cài đặt > Danh sách chung.
- File trống hoặc link sai dạng thì app bỏ qua. Muốn một máy không bao giờ tự nối thì thêm dòng `LINK_CHUNG=0` vào `data/cau-hinh.txt`.

Lần nối đầu, app chép một bản sao lưu trước (Cài đặt > Sao lưu, "Chép trước khi nối danh sách chung"). Món đã có trên danh sách chung thì lấy theo bản chung; ô nào bản chung còn trống mà máy này đã điền thì giữ phần của máy này và gửi cho mọi máy.

Khi danh sách bị phá, hoặc muốn đổi khóa:

1. Mở dự án Apps Script, sửa giá trị `KEY` ở đầu đoạn mã thành một chuỗi mới, từ 16 ký tự, chỉ dùng chữ không dấu, số, gạch nối, gạch dưới. Bấm Lưu.
2. Bấm Deploy (Triển khai) > Manage deployments, bấm nút sửa, chọn New version rồi Deploy. Từ lúc này link cũ không dùng được nữa.
3. Trong thư mục chung trên Drive, mỗi máy có một file ở `thiet-bi`. Xóa file lạ, hoặc dùng lịch sử phiên bản của Drive để đưa file về trước lúc bị phá.
4. Sửa `link-chung.txt` trên GitHub: thay phần sau `?key=` bằng khóa mới. Các máy đang dùng link trong file tự chuyển theo ở lần mở app sau. Máy dán link riêng thì phải tự dán lại.

Nối xong thì app giữ kín link: trang Cài đặt chỉ ghi "Đã nối", không hiện lại link, kể cả với quản trị. Bấm "Đổi link" để dán link khác; link mới không dùng được thì app giữ kết nối cũ. Bấm "Ngắt" thì app xóa link khỏi máy đó.

Để máy mới khỏi phải dán link: trên máy đã nối, mở Cài đặt > Danh sách chung, bấm "Windows" hoặc "Mac, Linux" ở dòng "Cài app cho máy khác". File tải về có sẵn link, chạy xong là máy đó tự nối danh sách chung. Máy đã có app thì chạy file này cũng được: app lấy bản mới, mở lại và tự nối, dữ liệu giữ nguyên. Máy đang nối thì giữ kết nối đang có. Máy đã tự ngắt thì mở app không tự nối lại, chạy lại file cài này thì nối. File chứa khóa: chỉ gửi trong công ty.

Máy chưa nối thì trang Thiết bị có dòng nhắc, bấm "Nối ngay" là tới ô dán link.

Cách khác, dùng khi máy kia không tải được từ GitHub: chạy `node server.js make-setup` trên máy đã nối. App tạo file `bo-cai/app-mua-hang.zip` kèm sẵn link kết nối; máy khác giải nén, cài [Node.js](https://nodejs.org) rồi bấm `mo-app.bat` (Mac, Linux: `sh mo-app.sh`). File này chứa khóa, chỉ gửi trong công ty.

Lệnh này cũng tạo `bo-cai/cai-dat.bat`: máy khác chỉ cần tải đúng file này và bấm đúp, nó tự cài Node.js, Git (bằng winget), tải bản mới nhất, nối danh sách chung, tạo lối tắt ngoài màn hình và mở app. File `bo-cai/cai-dat-mac-linux.sh` làm việc đó cho Mac và Linux. Cả hai file cũng chứa khóa: chỉ gửi trong công ty, không đưa lên GitHub. File `cai-dat.sh` trên GitHub không có khóa: cài xong thì app nối theo `link-chung.txt`, file đó trống thì dán link kết nối trong app.

Máy khác cũng có thể dán link kết nối: người giữ thư mục lấy URL ứng dụng web trong Apps Script, thêm `?key=` và giá trị `KEY` ở đầu đoạn mã. Ai có link này đều sửa được danh sách, nên giữ kín như mật khẩu. Máy đã cài Google Drive cho máy tính thì có thể dán đường dẫn thư mục thay cho link.

- App chỉ đồng bộ lúc mở: khi khởi động và mỗi lần mở lại trang. Muốn gửi hay nhận ngay thì bấm "Đồng bộ ngay" trong Cài đặt. Ai cũng thêm và sửa được; hai người sửa cùng một mã thì bản sửa sau cùng được giữ.
- Xóa món hoặc mã cần mật khẩu quyền xóa (đặt một lần trên một máy, các máy khác nhận khi đồng bộ). Món đã xóa cũng mất ở các máy khác khi họ đồng bộ, kể cả máy nối sau; phiếu đã lập giữ nguyên. Nếu có người sửa món đó sau lúc xóa thì mọi máy đều giữ lại món.
- Hai máy cùng thêm một món thì app nhập làm một, giữ bản sửa sau cùng.
- Ảnh được xét riêng: máy chưa có ảnh mà sửa món thì ảnh máy khác đã thêm vẫn còn. Muốn bỏ ảnh thì bấm "Bỏ ảnh" ở ô ảnh, mọi máy sẽ bỏ theo. Máy còn dùng bản app cũ vẫn có thể gửi bản không ảnh; máy dùng bản mới ghép ảnh lại khi đồng bộ, nên hãy cập nhật mọi máy.
- Thêm hay sửa thiết bị xong, app gửi lên ngay.
- Số tồn kho không đi qua thư mục chung, mỗi máy đọc từ Google Sheet.
- Đừng sửa tay các file trong thư mục chung.

## Báo cập nhật

- Khi người khác thêm hoặc sửa thiết bị, app tự nhận về rồi hiện dòng báo ở đầu trang; bấm "Xem" để biết món nào.
- Mỗi lần bấm mở app, app tự lấy bản mới trên GitHub: sao lưu dữ liệu, cài bản mới rồi mở. Mạng chậm hay mất mạng thì chờ tối đa vài giây rồi mở luôn bản đang có. App chạy ẩn từ trước mà không còn trang nào mở trong 3 phút thì bấm mở app cũng cập nhật; đang mở trang thì app không tự khởi động lại, chỉ hiện nút "Cập nhật".
- Bản mới không khởi động được thì app tự quay về bản cũ, báo ở đầu trang, và không tự cài lại đúng bản đó.
- Máy đang đứng ở một nhánh thử thì theo nhánh đó tới khi nhánh được gộp vào `main`, rồi theo `main`. Máy có file app bị sửa tay thì app không tự cập nhật.
- Tắt tự cập nhật: thêm dòng `AUTO_UPDATE=0` vào `data/cau-hinh.txt`.
- Tự cập nhật và nút "Cập nhật" chỉ chạy khi máy có [Git](https://git-scm.com/downloads) và app được cài bằng `git clone https://github.com/nhatphamduy/app-mua-hang-noi-bo`, không phải tải file zip.

## Kho

Mọi việc kho nằm trong từng dự án: mở một dự án thì có ba thẻ Hàng còn, Nhập hàng, Xuất hàng, chỉ của dự án đó. Kho chỉ có số lượng, không có giá, không quét mã. Ảnh lấy theo mã hàng, món không có ảnh, hoặc file ảnh không còn trên máy, thì Thủ kho thấy ô ghi "Không có ảnh" (chỉ để hiện, không ghi vào dữ liệu).

- **Danh sách dự án:** mỗi thẻ ghi số món còn trong kho và số yêu cầu xuất đang chờ kèm giờ cần sớm nhất. Ở vai trò Thủ kho, dự án có yêu cầu gấp nhất đứng trước. Gõ tên hay mã hàng vào ô Tìm thì app cho biết món đó đang ở dự án nào, còn bao nhiêu.
- **Kho chung:** hàng không thuộc dự án nào, gồm tồn đầu lấy từ Google Sheet. Đứng cùng danh sách dự án, không xóa được.
- **Nhập hàng** (chỉ thủ kho): mở dự án, bấm "Nhập hàng", ghi nhà cung cấp và số phiếu giao, rồi thêm từng món theo phiếu. Một dự án nhập bao nhiêu phiếu, từ bao nhiêu nhà cung cấp cũng được; thẻ Nhập hàng liệt kê các phiếu đó.
  - Mọi thứ trong cửa sổ là bản nháp. Bấm "Xác nhận nhập hàng" thì mới ghi, một lần cho cả phiếu.
  - App gợi ý các món dự án đang chờ, chỉ hiện món và số lượng. Bấm một món thì số đang chờ điền sẵn, giao thiếu mới phải sửa. Món khớp thì tính sẵn vào số đang chờ để phiếu mua tự ghi "Về", bỏ dấu được; phần dư vẫn vào kho. Nhiều phiếu mua cùng chờ một món thì app cộng chung và ghi cho phiếu lập trước trước. Một mã khớp nhiều món khác nhau thì thủ kho tự chọn theo tên và quy cách. Nhập vào Kho chung món mà một dự án đang chờ thì app nhắc (`public/receive-plan.js`).
  - Ảnh phiếu giao (tối đa 10, dán bằng Ctrl+V được) giữ kèm phiếu nhập, nằm trong `data/images/`. File Excel, CSV của nhà cung cấp thì app điền sẵn các dòng để kiểm tra; giá trong file không được đọc.
  - Ảnh chụp và file PDF phiếu giao (tối đa 10 trang) thì app tự đọc rồi điền nháp: tên, mã, đơn vị, số lượng, số phiếu, nhà cung cấp. Đọc ngay trong trình duyệt, không cần Internet, không gửi phiếu đi đâu, không dùng AI. Chữ đọc được ghi thẳng vào ô để sửa; món khớp danh mục thì hiện tên trong danh mục, bấm bút chì nếu muốn ghi theo phiếu. Cả tờ phiếu hiện bên cạnh để so, bấm vào thì phóng to. Tên hàng, nhà cung cấp và số phiếu được đọc hai lần, lần sau bằng bộ chữ tiếng Việt cho đủ dấu; hai lần khác nhau thì nhắc xem lại. Mã mới ở cột mã mà hai lần đọc rõ và giống hệt nhau thì không bắt xem lại, chỉ ghi "Mã mới". Dòng nào chưa chắc thì viền vàng và phải bấm "Đã xem, đúng" mới xác nhận được phiếu; số lượng chưa chắc vẫn điền sẵn số đọc được, chỗ nào không đọc ra số thì để trống. Ảnh mờ thì app nhắc chụp lại.
  - Đã chụp phiếu thì app coi hàng trên phiếu là đủ, dấu tích bút không được đọc. "Phiếu xuất kho", "Purchase Order", "Delivery Note" của nhà cung cấp đều là hàng về. Mã nằm trong tên hàng thì app lấy ra ô mã và nhắc xem lại. Phiếu ghi số PO của dự án khác thì app nhắc xem lại. Tên công ty mình (`COMPANY` trong `lib/form.js`) không bao giờ được điền làm nhà cung cấp.
  - Chụp cho dễ đọc: trọn tờ phiếu, đủ sáng, giữ chắc tay. Bộ đọc này dành cho chữ in, chữ viết tay thì chưa thử. Bộ đọc là Tesseract (tesseract.js) và pdf.js, giấy phép Apache 2.0, nằm trong `public/vendor` (khoảng 10 MB).
  - Nhập lại số phiếu đã nhập của cùng nhà cung cấp thì app dừng và hỏi. Hai cách viết như "Công ty TNHH Minh Phát" và "Minh Phát" được coi là một.
  - Nút "Về" của người mua hàng không đổi số trong kho. Món họ đã ghi "Về" mà chưa nhập kho vẫn nằm trong gợi ý; thủ kho nhập vào thì phiếu không bị cộng hai lần.
- **Hàng còn** (mọi người xem): mỗi món một dòng, kèm số đang có người chờ xuất. Tải được ra Excel. Gõ số ngay ở dòng, hoặc bấm vào dòng, là chọn món đó để xuất. Tìm một mã ở danh sách dự án rồi bấm kết quả thì tới đúng món đó.
- **Yêu cầu xuất:** chọn món ở Hàng còn, ghi số lượng, xuất cho ai, dự án nào, cần lúc nào, ghi chú cho thủ kho. Số còn chưa trừ. Xuất cho dự án khác vẫn được: yêu cầu nằm ở dự án đang giữ hàng, còn dự án nhận thấy ở thẻ Xuất hàng, nhóm "Nhận từ nơi khác".
- **Xuất hàng:** thủ kho giao xong thì bấm "Đã xuất", lúc đó số còn mới trừ. Hàng về trước ra trước. Không xuất quá số còn. Thủ kho lập phiếu thì có thêm ô "Đã giao hàng rồi, trừ kho luôn".
- **Phiếu xuất kho:** nút "Excel" và "In phiếu" ở từng phiếu ra đúng mẫu của công ty. SLN là số nhập của lần về đó, SLX là số xuất, "Người oder" là người yêu cầu xuất. Mẫu không có cột mã nên mã viết sau tên vật tư. Một món lấy từ hai lần về thì là hai dòng.
- **Ghi nhầm:** phiếu nhập có nút Sửa để đổi số lượng hoặc bỏ một món. Số còn và dấu "Về" ở phiếu mua đổi theo, phiếu ghi lại ai sửa, lúc nào, từ mấy thành mấy. Không sửa xuống dưới số đã xuất. Sai cả phiếu thì hủy: không xóa, chỉ hủy. Hủy phiếu xuất thì hàng trở lại kho; hủy phiếu nhập thì dấu "Về" ở phiếu mua trở lại như trước. Hàng của phiếu nhập đã xuất đi thì phải hủy phiếu xuất trước.
- **Tồn đầu:** thủ kho bấm "Lấy tồn đầu" ở Kho chung để lấy số từ kho Google Sheet, mỗi kho một lần. App liệt kê món mà Sheet chỉ ghi số nhập để bỏ ra nếu không đúng. Từ đó số tồn ở mọi trang là số trong app, sửa Sheet không làm đổi nữa.

Sổ kho nằm trong `data/app.db`, đi cùng bản sao lưu. Số còn luôn tính lại từ các phiếu nhập và xuất, không ghi riêng một con số. Mã ở `lib/warehouse.js` (sổ), `lib/issue-form.js` và `public/issue-rows.js` (phiếu xuất), `public/projects.js` (danh sách và trang dự án), `public/receive.js` (nhập hàng), `public/warehouse.js` (hàng còn, xuất hàng), `public/project-papers.js` (phiếu mua).

## Tồn kho từ Google Sheet

Chưa lấy tồn đầu vào mục Kho thì số tồn vẫn đọc từ Sheet như dưới đây.

App đọc trang tính tồn kho khi mở phiếu, rồi đọc lại vài phút một lần. Mở trang thì hiện ngay số đọc lần trước kèm giờ đọc và chữ "đang đọc lại", Google trả lời xong thì số tự đổi; số đọc quá 30 phút thì không hiện nữa. App chỉ đọc, không ghi vào Sheet. Sheet phải cho phép người có link xem.

Thêm, sửa, tắt hay bỏ kho ở Cài đặt > Kho Google Sheet (nút mắt xích cạnh giờ đọc kho mở mục này), dùng được nhiều Sheet cùng lúc. Khi đã bật đăng nhập thì chỉ quản trị sửa được.

- App cộng số tồn của mọi kho đang bật; bấm số tồn để xem từng kho. Các kho ghi khác đơn vị tính thì app không cộng.
- Kho nào không đọc được thì các kho khác vẫn chạy, số tồn ghi rõ là thiếu mấy kho.
- Một trang tính chỉ thêm được một lần, để không cộng đôi. Tắt hoặc bỏ một kho không xóa món trong danh mục.

Cách app đọc mỗi kho:

- Số tồn là cột "SỐ LƯỢNG SAU KHI XUẤT"; ô trống thì lấy "SỐ LƯỢNG NHẬP".
- Món mới trong Sheet tự vào danh mục. Món đã xóa khỏi danh mục không được thêm lại.
- Trùng mã thì tự khớp. Mã gần giống chỉ được gợi ý, bạn xác nhận mới tính là cùng món.
- Mất kết nối thì app không hiện số tồn, các phần khác vẫn chạy.
- Số viết "1,000" hay "1.000" đều đọc là một nghìn; "0,125" là số lẻ. File Excel, CSV nhập vào cũng theo quy tắc này.

## Ảnh mẫu và link mua hàng

Mỗi sản phẩm (một hãng, một mã) có ảnh và link riêng. Ảnh có thể chọn từ máy, dán, hoặc lấy từ link mua hàng. Link và ảnh tra sẵn khai báo ở `seed/product-info.json` (`brand` là hãng, `detail` là quy cách), file ảnh ở `seed/images`. Ảnh có chữ "Cùng dòng" là ảnh của mã khác trong cùng dòng sản phẩm. Ảnh có chữ "Minh họa" là ảnh loại sản phẩm, dùng cho món không ghi mã. Món chưa có ảnh thì app vẽ hình theo loại, hình này không vào file Excel. Món mới của app khai báo ở `seed/additions.json`, mỗi món một `id` riêng: máy đang dùng cũng nhận đúng một lần, trừ khi danh mục đã có mã đó; xóa đi thì app không thêm lại.

Món đang thiếu ảnh mà máy còn giữ ảnh cũ của đúng món đó (trong bản sao lưu, trong phiếu, hoặc ảnh có sẵn của app) thì app báo khi mở. Bấm "Xem", hoặc vào Thiết bị > Gợi ý > "Lấy lại ảnh", xem rồi bấm mới ghi. App chỉ điền chỗ trống. Bỏ tích món nào thì lần sau không hỏi lại món đó.

App chỉ điền thông tin tra sẵn (hãng, quy cách, link, ảnh) vào ô còn trống, không đè lên gì bạn đã ghi. Máy đang nối danh sách chung thì các máy khác nhận theo.

Món bạn tự thêm không có trong thông tin tra sẵn của app thì dùng file bổ sung: Thiết bị > Gợi ý > "Nạp file bổ sung", chọn file `.json`, xem từng món rồi mới ghi. App cũng chỉ điền ô trống; ảnh minh họa có sẵn của app thì thay được bằng ảnh đúng mã, ảnh bạn tự thêm thì không. Mỗi lần nạp, app sao lưu trước. Nên nối danh sách chung trước rồi mới nạp: nạp trên máy chưa nối thì thông tin chỉ nằm ở máy đó, lúc nối app chỉ gửi lên những ô mà danh sách chung còn trống. File có dạng `{"kind":"bo-sung-thiet-bi","items":[{"name":"","code":"","was":"quy cách đang ghi","brand":"","spec":"","link":""}]}`. File này chứa danh sách riêng của bạn, đừng đưa lên GitHub.

Khi thêm ảnh vào `seed`, tăng `INFO_VERSION` trong `lib/db.js` để máy đang dùng app nhận ảnh mới.

## Bộ phận

Danh sách bộ phận (ban đầu là Điện, Cơ khí, Vision) sửa ở Cài đặt: thêm, đổi tên, ẩn. Đổi tên thì thiết bị và phiếu đang ghi tên cũ đổi theo.

- Mỗi thiết bị thuộc được nhiều bộ phận. Trang Thiết bị và danh sách bên trái khi lập phiếu lọc được theo bộ phận. Món chưa phân, kể cả món mới từ Google Sheet, nằm ở "Chưa phân".
- Nút "Phân bộ phận" ở trang Thiết bị gợi ý theo ô Loại cho các món chưa phân. App không tự ghi, bạn xem rồi bấm nhận.
- Bộ phận của phiếu là ô chọn. Chữ gõ tay ở phiếu cũ giữ nguyên; khác hoa thường hay dấu vẫn tính là một bộ phận.
- Trang dự án, Cần mua và thẻ Tổng hợp lọc theo bộ phận của phiếu. Đang lọc thì tổng tiền ở Tổng hợp và file xuất ghi rõ là của riêng bộ phận đó.

## Phiếu đi theo mục Thiết bị

Mỗi mã hàng có một mã ẩn chỉ app dùng, không đổi suốt đời. Món trong phiếu và trong file Excel của phiếu nối với thiết bị bằng mã này, nên sửa tên, mã hàng, hãng, gộp hay tách thẻ đều không đứt.

- Sửa thiết bị thì món đó trong mọi phiếu đổi theo: tên, hãng, mã hàng, quy cách, đơn vị, EMC code, ảnh, link. Số lượng, giá, ghi chú, ngày và chỗ tự sửa trong phiếu thì giữ nguyên.
- Phiếu đã gửi mua cũng đổi. Món đó có nhãn "Đã đổi", bấm để xem thông tin cũ; app nhắc gửi lại file Excel. Phiếu đã duyệt mà đổi thì báo "đã sửa sau khi duyệt".
- Đơn đặt hàng giữ nội dung lúc đặt và báo chỗ khác. Bấm "Cập nhật đơn theo phiếu" để lấy thông tin mới rồi xuất lại file cho nhà cung cấp.
- Máy khác mở file Excel thì nhận ra đúng món nhờ mã ẩn; nội dung phiếu lấy như trong file.
- Xóa thiết bị thì món vẫn nằm nguyên trong phiếu.
- Phiếu lập từ bản app trước mà đang ghi khác thiết bị thì app hỏi một lần: lấy theo thiết bị hay giữ như phiếu.

## Đơn vị tính

"pcs", "pc", "ea" tính là "Cái"; "Set" tính là "Bộ"; "m" tính là "Mét". Cần mua, Tổng hợp, đơn đặt hàng, lịch sử mua và các file Excel của chúng chỉ dùng một cách ghi này. Món thêm từ danh mục cũng được ghi như vậy. Phiếu đã lập, file của phiếu và file người khác gửi tới giữ đúng chữ đã ghi. Đơn vị lạ thì app để nguyên và không gộp.

## Tên phiếu

Mỗi phiếu đặt được tên riêng, bằng nút "Đổi tên phiếu" ở danh sách phiếu hoặc gõ thẳng vào dòng tên lớn ở đầu phiếu (tên dự án nằm ngay dưới); để trống thì hiện số phiếu. Tên này không hiện trên form Excel; app ghi nó ở ô ẩn để người mở file thấy đúng tên phiếu. Thẻ phiếu chỉ hiện thông tin phiếu, bấm vào mới thấy thiết bị; ô Tìm vẫn tìm được theo thiết bị.

## Nhiều mã cùng loại

Các mã cùng loại có thể gộp vào một thẻ, thẻ này vẽ kiểu xếp chồng. Khi lập phiếu, bấm thẻ để so sánh thông số, lọc, tích các mã cần đặt và điền số lượng từng mã, rồi bấm "Thêm vào phiếu". Điền số lượng thì mã đó tự được tích; mã đã có trong phiếu thì số điền được cộng thêm vào dòng cũ. Nút "Đổi mã" ở từng dòng vẫn chọn một mã. Thông số lấy từ quy tắc đọc mã; có thể thêm cột thông số riêng khi sửa thiết bị. Muốn gộp nhiều món một lần thì dùng "Sắp xếp danh mục", xem mục dưới. Muốn gộp món khác thì dùng nút gộp ở từng thiết bị. Gộp nhầm thì tách từng mã ra được.

## Mua theo bộ

Động cơ, driver, cáp servo của một hãng nằm chung một thẻ, mỗi món vẫn là một mã riêng. App nhớ mỗi động cơ đi cùng driver, cáp nào, nên không phải lập thêm mã cho từng bộ.

- **Chọn món:** bấm thẻ thì chọn "Cả bộ", hoặc "Chỉ động cơ", "Chỉ driver", "Chỉ cáp" để mua lẻ. Mua cả bộ thì bỏ tích được món không cần.
- **Trong phiếu:** món của một bộ đứng liền nhau, chỉnh số bộ một chỗ. Bấm × ở một món để không lấy món đó, bấm nút tên món để thêm lại. Bỏ động cơ thì các món còn lại thành mua lẻ. Cùng một mã có thể vừa nằm trong bộ vừa mua lẻ, app không cộng lẫn.
- **Giá:** mỗi bộ ghi "Giá từng món" hoặc "Giá cả bộ". Giá cả bộ chỉ tính một lần; hàng về thì tính tiền theo số bộ đã về đủ mọi món. Món nào không về nữa thì người mua sửa giá bộ hoặc chuyển sang giá từng món, app không tự trừ. App nhớ riêng giá mua theo bộ và giá mua lẻ.
- **Đơn đặt hàng:** bộ ghi giá cả bộ phải nằm trọn trong một đơn. Muốn mua ở hai nhà cung cấp thì chuyển sang giá từng món. Đổi cách ghi giá ở đơn thì phiếu đổi theo.
- **File Excel:** dưới bảng món có ô "Bộ trong file Excel": mỗi món một dòng (mặc định), hoặc một dòng cho cả bộ. Bộ có món lấy từ kho, khác số lượng hay khác ngày giao thì vẫn in từng món. Mở lại file bằng app thì bộ còn nguyên.
- **Báo cáo:** tiền của bộ ghi giá chung tính vào hãng của động cơ.

Danh mục đang có thì app chỉ đề nghị: bấm "Sắp xếp danh mục", xem phần "Mua theo bộ", sửa món đi cùng nếu app đoán sai rồi mới ghi. App ghép driver theo công suất và cáp nguồn theo phanh; chỗ nào không chắc thì để trống. Sửa sau này bằng nút "Món đi cùng" trong thẻ ở trang Thiết bị. Cách ghép nằm ở `public/sets.js`. Mọi máy cần bấm "Cập nhật" thì mới đọc đủ file và danh sách có bộ.

## Sắp xếp danh mục

Trang Thiết bị, nút "Gợi ý", chọn "Sắp xếp danh mục". App đưa ra một bảng xem trước, đã tích sẵn:

- **Mua theo bộ:** động cơ, driver, cáp servo của một hãng, xem mục trên.
- **Cùng loại, cùng hãng:** các thẻ nên gộp thành một, ví dụ ba thẻ trục trượt cùng hãng. Hành trình, chiều dài thành cột để so sánh. Hai món khác kiểu thì không gộp dù cùng ô "Loại", ví dụ rơ le và đế rơ le, nút ấn và nút dừng khẩn cấp.
- **Mã gần giống nhau:** app chưa chắc cùng loại nên không tích sẵn.
- **Ghi ô Loại:** món còn trống ô "Loại" mà tên hoặc mã đã nói rõ, và loại đang viết hai kiểu trong danh mục.

Bỏ tích chỗ chưa đúng, sửa tên chung nếu muốn, rồi bấm nút ở dưới; lúc đó app mới ghi. App chép một bản sao lưu trước, và có nút "Hoàn tác". Món chưa ghi hãng không được gộp, bảng có liệt kê để bạn điền hãng. Mã giữ nguyên nên phiếu, tồn kho, ảnh và nhãn hay dùng không đổi; tên cũ hiện cạnh mã và vẫn được ghi vào phiếu. Các thẻ khác công dụng khi gộp lại thì mỗi mã giữ công dụng riêng ở cột "Công dụng".

Có danh sách dùng chung thì chỉ một máy cần bấm, các máy khác nhận theo ở lần đồng bộ sau; "Hoàn tác" cũng bấm ở máy đã sắp xếp. Máy cài mới có danh mục mẫu đã gộp sẵn. Cách nhận loại theo tên là bảng `KINDS` trong `public/kinds.js`.

## Nhãn "Hay dùng"

Mã có trong từ 3 phiếu trở lên trong 6 tháng gần nhất tự có nhãn "Hay dùng" (phiếu trong thùng rác không tính). Nút ngôi sao ở trang Thiết bị gắn hoặc bỏ nhãn, lựa chọn này thắng số app tự tính. Thẻ nhiều mã có nhãn khi có ít nhất một mã hay dùng; bấm thẻ để xem đó là mã nào. Lọc theo nhãn được ở màn lập phiếu và trang Thiết bị. Hai con số trên là `FREQUENT_REQUESTS` và `FREQUENT_MONTHS` trong `public/history.js`.

## Sửa tên viết sai

Hãng viết sai chính tả được đưa về một tên, khai báo ở `public/brands.js`. Trong app, "Sửa tên hãng" ở bộ lọc Hãng đổi tên cho cả danh mục và nhớ cách viết cũ. Tên món đặt bừa trong phiếu cũ và Sheet được sửa theo `seed/corrections.json`: chỉ đổi khi món còn đúng tên cũ (`was`), không đè tên bạn tự đặt. Mã hàng và Google Sheet giữ nguyên.

## Giải thích mã hàng

Bấm vào một món (trong phiếu, danh mục hoặc màn hình mua hàng) để xem ý nghĩa từng đoạn của mã, kèm link tài liệu. Quy tắc đọc mã khai báo ở `public/decode.js`, theo dòng sản phẩm nên mã mới cùng dòng cũng đọc được. Đoạn nào tài liệu không nói rõ thì app ghi "Tài liệu không ghi".

## Không trùng món

Hai món là một khi cùng mã và quy cách không khác nhau, nên cùng mã nhưng khác màu vẫn là hai món. Món không có mã thì so tên, hãng và quy cách. Thêm món đã có vào phiếu thì cộng số lượng vào dòng cũ. Sửa mã của một dòng sang mã khác thì dòng đó không còn nối với món cũ trong danh mục.

## Form Excel của phiếu đề nghị

File gửi cho người mua theo đúng form "Phiếu đề nghị mua hàng" của công ty: cùng thứ tự cột, độ rộng, cỡ chữ, màu và chỗ ký. Phiếu dài thì đầu bảng lặp lại ở mỗi trang.

- **Tên:** món có mã chỉ ghi tên; món không có mã ghi thêm quy cách ở dòng dưới, để người mua biết là món gì.
- **Maker:** là hãng. Món có link mua thì bấm vào hãng là mở link.
- **Quản lý xác nhận:** ghi chú riêng của từng món. Ghi chú của người mua đứng sau chữ "Người mua:".
- **Note** và **Mã hợp đồng:** ô gộp cho cả phiếu. Các món khác hợp đồng nhau thì mỗi món một ô.
- **Lý do xuất:** cột ẩn, như file mẫu.

Tên file là `DNMH 251226 TÊN DỰ ÁN PO12345.xlsx`: ngày trên phiếu viết liền ngày tháng năm, rồi tên dự án và mã PO. Phiếu chưa có mã PO thì dừng ở tên dự án. Có hai, ba mã thì ghi hết, nhiều hơn thì ghi mã đầu "và 3 mã khác".

Quy cách, số bộ, ảnh và link không có chỗ trên form nằm ở cột T ẩn và trang `Sheet1` ẩn, nên mở lại file bằng app không mất gì. Ô nào sửa trong Excel thì app lấy theo Excel. File xuất theo form cũ vẫn mở được. Máy còn bản app cũ thì không nhận ra form này là phiếu của app, nên cả hai máy cần bấm "Cập nhật".

Tên cột, thứ tự và độ rộng khai báo ở `lib/form.js`. Bố cục phần đầu phiếu và chữ ký ở `lib/excel.js`.

## Cho máy khác dùng chung

Một máy chạy app và giữ dữ liệu; máy khác và điện thoại cùng mạng chỉ cần trình duyệt. Mặc định chỉ máy đang chạy mở được app. Trong app, Cài đặt > "Cho máy khác dùng" ghi đủ các bước và địa chỉ để mở.

1. Bật đăng nhập ở Cài đặt, rồi tạo tài khoản cho từng người. Không có đăng nhập thì ai trong mạng cũng mở được app và tự chọn vai trò, nên thủ kho vẫn xem được giá.
2. Mở `data/cau-hinh.txt`, đặt `HOST=0.0.0.0`, lưu lại.
3. Tắt hẳn app rồi mở lại. Windows hỏi quyền cho Node.js thì chỉ cho phép ở mạng riêng (Private).
4. Trên máy khác, mở địa chỉ mà Cài đặt cho thấy, ví dụ `http://192.168.1.20:3210`.

- Máy chạy app phải bật và không ngủ thì máy khác mới dùng được. Muốn địa chỉ không đổi thì đặt địa chỉ cố định cho máy đó ở bộ phát mạng.
- Hai máy cùng xuất món cuối thì chỉ một máy ghi được, máy kia được báo hết hàng. Mất mạng giữa chừng thì cửa sổ vẫn giữ nguyên, bấm lại không ghi hai lần. Trang kho tự lấy số mới sau khoảng 20 giây.
- Đường truyền trong mạng không mã hóa, nên chỉ mở trong mạng nội bộ tin cậy, đừng mở ra Internet.
- Dùng tên miền nội bộ (có dấu chấm) thì khai báo ở `ALLOWED_HOSTS`, ví dụ `ALLOWED_HOSTS=muahang.congty.vn`, để trang web lạ không mượn tên miền đọc dữ liệu được. Đổi cổng bằng `PORT`, đổi nơi lưu dữ liệu bằng `DATA_DIR`.

## Kiểm thử

`npm test`
