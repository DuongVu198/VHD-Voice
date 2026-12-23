# VHD Voice: bản đồ dự án

Ghi lại ngày 23/12/2026, theo mã nguồn v2.7.2; phần giao diện cập nhật theo v2.17. Khi sửa app làm thay đổi điều gì dưới đây, hãy cập nhật file này.

## App làm gì

PWA tiếng Việt để cán bộ giải phóng mặt bằng (GPMB) kiểm kê tài sản của từng hộ ngay tại hiện trường, chủ yếu trên iPhone. Người dùng tạo hồ sơ hộ, nhập Nhà/Công trình và Cây bằng bàn phím số trong app, đọc chính tả hoặc mic web, rồi xuất PDF hoặc JSON.

App không có máy chủ, tài khoản hay đồng bộ. Dữ liệu chỉ nằm trong trình duyệt của máy đó và trong các file JSON người dùng tự lưu. Từ v2.16, mỗi lần mở app có mạng sẽ báo một lượt tới GoatCounter (xem Luồng chính), không kèm dữ liệu hồ sơ. App chưa tính đơn giá; README ghi phần này dành cho một module Windows về sau.

## Kỹ thuật

- HTML, CSS và JavaScript thuần (ES modules). Không framework, không npm (thư viện PDF chép sẵn trong `lib/`), không bước build, không test tự động, thư mục chưa có git.
- Triển khai: đưa nội dung thư mục `VHD-Voice-main/` lên gốc repository GitHub Pages.
- Chạy thử trên máy: `python -m http.server 8000 --bind 127.0.0.1 --directory VHD-Voice-main`. Không mở thẳng `index.html` vì ES modules cần HTTP.

## Các file

Trong `VHD-Voice-main/` (phần chạy thật):

| File | Vai trò |
|---|---|
| `index.html` | Toàn bộ khung giao diện, một trang duy nhất |
| `unified.mjs` | Bộ điều khiển chính (~1.120 dòng): trạng thái, form, danh sách, mic, bàn phím số, lưu trữ, nhập/xuất, thùng rác |
| `commands.mjs` | Hàm thuần: đọc số tiếng Việt, chuẩn hóa phép tính, định dạng tiêu đề, kiểm tra tài sản |
| `asset-catalog.mjs` | Các cặp `[tên, đơn vị tính]` lấy từ `Bang_gia.xlsx`: 790 mục nhà, 948 mục cây, đã gộp tên trùng. Không có mã, đơn giá |
| `field-import.mjs` | Kiểm tra hồ sơ và chuyển định dạng cũ `vhd.voice.export` sang định dạng hiện tại |
| `unified-data.mjs` | Đọc file sao lưu; đọc dữ liệu bản cũ từ IndexedDB/localStorage `vhd-voice-v1` |
| `report.mjs`, `report.css` | Bản kiểm kê A4 trên màn hình; nút Lưu PDF (bảng chia sẻ trên điện thoại, tải xuống trên máy tính) và nút In |
| `report-pdf.mjs` | Tạo file PDF từ cùng mô tả `describeReport()` với bản trên màn hình |
| `lib/` | jsPDF, jsPDF-AutoTable và phông `vhd-report-sans` (rút gọn từ Liberation Sans) đặt sẵn để chạy offline; giấy phép ở `LICENSES.txt` |
| `field.css` | Giao diện chính, một cột: ô "Tài sản đã lưu" (cao tối đa 18rem, tự cuộn) nằm ngay trên form nhập |
| `swipe-actions.mjs` | Vuốt dòng trong "Tài sản đã lưu" sang trái để hiện nút + (thêm dòng phía trên), Sửa, Xóa; dùng cho cả ngón tay và chuột. Vuốt hết cỡ không tự xóa |
| `sw.js`, `manifest.webmanifest` | Cache offline và cài lên màn hình chính |

Ngoài thư mục đó là hai bản mẫu, không được app nạp:

- `giao-dien-vhd-voice.html`: ba phương án giao diện. App hiện tại theo phương án "Sổ hiện trường".
- `research/vhd-voice-mobile.html`: ý tưởng **chưa có trong app**: chọn tên cây theo bảng giá, cảnh báo đường kính lệch khoảng của mục đã chọn, màn hình "Rà hồ sơ", nút "Lưu và nhập tiếp cùng tên".

## Dữ liệu

Một hồ sơ hộ (`format: "gpmb-field-v1"`):

```js
{
  format, id, name, updatedAt,
  house: [{ id, mode: "house", name, spec: "2,5 x 4", review_status }],
  tree:  [{ id, mode: "tree", name, diameterCm, heightM, quantity, review_status }],
  draft: { mode, editingId, insertBeforeId, fields }   // nội dung đang gõ dở
}
```

- Dòng tiêu đề nằm chung mảng: `{ id, mode, kind: "title", name }`. Quan hệ nhóm chỉ thể hiện qua thứ tự dòng.
- `spec` là chuỗi phép tính, không phải kết quả. `diameterCm` và `heightM` có thể là `null`.
- Hồ sơ chuyển từ bản cũ giữ thêm `legacyProject`, `legacyHouseholdCode`, `legacyAsset`. Đừng làm rơi các trường này.
- Sao lưu toàn bộ: `{ format: "gpmb-field-backup-v1", households: [...] }`. Nút tạo file này đã bỏ ở v2.15; Mở file đã lưu vẫn phải đọc được.

Khóa localStorage:

| Khóa | Nội dung |
|---|---|
| `gpmb-household-v3:<id>` | Hồ sơ |
| `gpmb-trash-v1:<id>` | Hồ sơ đã xóa; khóa hồ sơ gốc vẫn còn |
| `gpmb-active-household-v3` | Hồ sơ đang mở; được ghi nhưng không nơi nào đọc |
| `gpmb-catalog-suggestions-v1` | Bật/tắt gợi ý theo bảng giá |
| `gpmb-field-house-v2`, `gpmb-field-tree-v2`, `gpmb-field-assets-v1` | Dữ liệu bản cũ, chỉ còn đọc |

## Luồng chính

0. **Phím chức năng** (`.function-keys` trong `index.html`): theo yêu cầu người dùng chỉ có đúng 5 phím, mỗi phím có icon và tên: Mở file đã lưu, Lưu File, Xuất PDF, Đóng hồ sơ, Xóa hồ sơ. Khi chưa mở hồ sơ chỉ hiện Mở file đã lưu. Tiêu đề trên trang là "Tài Sản", tên trong `manifest.webmanifest` vẫn là VHD Voice.
1. **Tạo hồ sơ**: sinh id, tự lưu và tải ngay một file JSON.
2. **Nhập**: mỗi lần gõ, `persistHousehold()` ghi lại cả hồ sơ kèm bản nháp.
3. **Lưu dòng**: `saveAsset()` → `validateAsset()` → thêm vào mảng → ghi localStorage. Nếu có tiêu đề, dòng tiêu đề được thêm ngay trước tài sản. Nút + đặt `insertBeforeId`: dòng mới (và tiêu đề) chèn ngay trên dòng đó, lưu xong thì trở lại thêm vào cuối.
   Danh sách giữ thứ tự nhập (tiêu đề và PDF phụ thuộc thứ tự này); `revealAsset()` cuộn tới dòng vừa lưu. `notify()` hiện thông báo ở `#entry-status` khi thao tác trong khu nhập, ở `#status` khi thao tác với hồ sơ.
   Mỗi dòng có nút sao chép chuỗi `assetDescription()` vào clipboard; dòng tiêu đề không có nút này.
4. **Gợi ý tên**: tên đã dùng trong hồ sơ trước, bảng giá sau, bỏ dấu khi so khớp; chỉ chấp nhận sai một chữ khi không có kết quả khớp.
5. **Giọng nói**: mặc định dùng đọc chính tả của bàn phím iPhone. Mic web (`SpeechRecognition`, `vi-VN`) là tùy chọn, mỗi lần nghe gắn với một ô và tự dừng sau 9 giây không có kết quả mới.
6. **PDF**: chỉ gồm dòng đã Lưu, không gồm bản nháp. File được tạo sẵn khi mở bản kiểm kê, vì iPhone chỉ cho mở bảng chia sẻ ngay trong lần bấm. `window.print()` không chạy khi mở app từ Màn hình chính iPhone, nên nút In bị ẩn ở đó.
7. **Đếm lượt mở** (từ v2.16): thẻ `<script async>` cuối `index.html` nạp `count.js` từ `gc.zgo.at` và gửi một lượt tới `duongvu198.goatcounter.com` mỗi lần trang được tải. `count.js` không nằm trong `files` của `sw.js`; mất mạng hoặc bị chặn thì app vẫn chạy, chỉ là không đếm. Không đếm khi chạy ở localhost.

## Quy tắc khi sửa

- **Phát hành bản mới**: luôn đổi `cacheName` trong `sw.js`. Cache trả file cũ trước, nên quên bước này thì máy đã cài không nhận bản mới. Nếu đổi `?v=` của một file, phải sửa khớp ở `index.html`, lệnh `import` trong `unified.mjs` và danh sách `files` trong `sw.js`. File mới cũng phải thêm vào `files`.
- **Không gửi dữ liệu hồ sơ tới GoatCounter**: giữ `path` và `title` cố định trong `window.goatcounter` ở cuối `index.html`. Bỏ `title` thì có thể lộ tên hộ, vì `report.mjs` đổi `document.title` thành "GPMB - <tên hộ>". Không đưa tên hộ vào URL và không gọi `goatcounter.count()` với dữ liệu nhập.
- **Dữ liệu cũ phải mở được**: đổi cấu trúc thì viết bước chuyển đổi trong `field-import.mjs`, giữ nguyên trường lạ.
- **Hiển thị dữ liệu bằng `textContent`**, như toàn bộ mã hiện tại, để nội dung nhập không thành HTML.
- **Hiển thị số bằng dấu phẩy thập phân**, lưu bằng kiểu number.
- **Hồ sơ hỏng không được chặn hồ sơ khác**: đọc từng khóa qua `readProfile()`, đếm bản lỗi và báo ở `#unreadable-households`, không xóa dữ liệu gốc.
- **`updatedAt` chỉ đổi khi nội dung đổi** (gõ vào ô, lưu, xóa dòng), không đổi khi mở hồ sơ hay chuyển tab.
- **Thông số dạng chữ từ bản cũ** được lưu lại nếu giữ nguyên (`editedSpec()`); đã sửa thì phải là số hoặc phép tính.
- **Dữ liệu v2 chỉ được mời nhập khi chưa dòng nào của nó nằm trong hồ sơ nào** (so theo `id`, kể cả thùng rác). Khóa v2 gốc không bị xóa.
- Bàn phím số dựa vào `inputmode="none"` và `preventDefault` ở `pointerdown`, `mousedown` trên cả `#math-keys` (kể cả khe giữa các phím) để giữ focus. Nếu iPhone vẫn làm ô mất focus trước khi `click` tới, `pressedKeypad` giữ bàn phím mở và không chuẩn hóa ô đang gõ dở. Chạm ô số thì `revealKeypad()` cuộn trang xuống cuối, nhưng dừng lại nếu ô đang nhập sắp bị khuất; khi trang đã đứng yên, `settleKeypad()` kiểm tra lại vị trí một lần. Thử trên iPhone thật khi đụng phần này.
- **Chạm ô số chỉ được cuộn một lần** (từ v2.17). iPhone tự cuộn để đưa ô vừa chọn ra giữa màn hình, nên khi chạm, `mousedown` trên form tự gọi `focus({ preventScroll: true })` thay cho cách chọn ô mặc định; con trỏ nằm ở cuối ô, chạm lần nữa để đặt vào giữa. Chuyển giữa hai ô số thì không ẩn bàn phím, vì ẩn sẽ làm trang ngắn lại và nhảy.

## Vấn đề đã biết

Đã tái hiện khi chạy app:

1. **Tải lại trang không mở lại hồ sơ đang làm.** Bản nháp vẫn còn khi chọn lại hồ sơ.
2. **Đọc số còn thiếu hoặc sai**: "một trăm hai" ra 102, "1.500" ra 1,5. Không hiểu "ba mét rưỡi", "ba mét hai", "hai lăm", "25 phân", "3m x 4m".

Nhận ra khi đọc mã, chưa tái hiện:

3. Mở cùng một hồ sơ ở hai tab thì tab ghi sau đè tab ghi trước.
4. Nhập JSON trùng id có hỏi trước khi thay, nhưng không cho biết bản nào mới hơn.
5. Đọc thêm bằng mic web vào ô thông số đang có chữ có thể làm mất phần không phải số (`spokenValue()` dùng kết quả đã cắt của `formatHouseSpec()`).
6. localStorage thường giới hạn khoảng 5 MB, có thể bị trình duyệt dọn, và dữ liệu cá nhân của hộ không được mã hóa. Thùng rác không có xóa vĩnh viễn.
7. Mã không còn dùng: `parseCommands()` (điều khiển bằng câu lệnh), `commitRows()`.
8. Mục bảng giá "Cột BTCT … < 0,625m2" có thể là 0,0625m2; cần đối chiếu file Excel gốc.

Chưa kiểm chứng: chạy offline (trình duyệt thử nghiệm không đăng ký được service worker), nhận giọng nói thật và giao diện trên iPhone.

## Hướng nâng cấp gợi ý

1. **An toàn dữ liệu trước**: đưa thư mục vào git, viết test cho `commands.mjs` và `field-import.mjs` (đều là hàm thuần, dễ test).
2. **Nhập nhanh và đúng hơn**: bổ sung cách đọc số ở mục 2; đưa ý tưởng trong `research/` vào app; thêm đổi tên hộ và sắp xếp dòng (hiện chưa có).
3. **Nền cho tính tiền**: tài sản hiện chỉ lưu tên dạng chữ. Cần mã mục bảng giá, đơn vị tính, đơn giá, phiên bản bảng giá, và hàm tính `spec` ra số. 568 mục cây có chữ "đường kính" ngay trong tên, nhiều mục kèm khoảng như "(5-10] cm", nên cần tách loài và khoảng đường kính thành dữ liệu riêng.
4. **Nhiều người dùng, đồng bộ**: cần máy chủ, đăng nhập và cách xử lý xung đột. Nên chuyển lưu trữ sang IndexedDB trước.

Nên tách `unified.mjs` dần theo từng nâng cấp (lưu trữ, giọng nói, danh sách) thay vì viết lại một lần.
