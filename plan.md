# Take Care App: kế hoạch (bản 2: cây phân cấp, ảnh thường)

> Bản 1 (tour 360°) đã làm xong và đang chạy. Bản 2 đổi cách trình bày theo instruction.md mới; các phần đăng nhập, đồng bộ, Supabase, chia sẻ và cài app được giữ nguyên.

## 1. Ý tưởng
Mục tiêu: **khách thấy hết các tính năng của căn nhà.** Nội dung được sắp thành **cây phân cấp**:

```
🏠 Căn nhà
 ├─ 🛋 Phòng khách            ảnh bao quát cả phòng, có ghim các đồ vật
 │   ├─ 📺 Tivi               ảnh của tivi, có ghim các điểm
 │   │   ├─ • Nút nguồn       mô tả + FAQ
 │   │   └─ • Cổng HDMI
 │   └─ ❄️ Điều hòa
 ├─ 🍳 Bếp
 │   └─ 🧊 Tủ lạnh
 │       ├─ [view] Mặt ngoài
 │       └─ [view] Bên trong → • Ngăn đá → • Núm chỉnh nhiệt
 └─ 🧺 Phòng giặt → Máy giặt → • Ngăn bột giặt
```

- Ảnh chụp bằng điện thoại thường, **không cần ảnh 360°**.
- **Đường vào nhà:** một video, có hoặc không.

## 2. Quyết định đã chốt
| Mục | Quyết định |
|---|---|
| Cấu trúc | Cây, **sâu không giới hạn**. Phòng, đồ vật, điểm chú thích đều là cùng một loại "entity". |
| Ảnh | Mỗi entity có **tối đa 6 view**, mỗi view là **1 ảnh** (ví dụ: mặt trước, bảng điều khiển, bên trong). Entity không có ảnh cũng được, chẳng hạn một điểm chú thích. |
| Nội dung mỗi entity | **Mô tả + FAQ** (giữ bộ FAQ mẫu theo loại đồ vật). |
| Đường vào nhà | **1 video, không bắt buộc**. |
| Giữ nguyên | Đăng nhập host, Supabase, đồng bộ web ↔ app, link + QR, cài app từ trình duyệt, tiếng Anh, không AI. |

## 3. Cấu trúc dữ liệu (phiên bản 2)
```
Property  { version: 2, code, name, address, welcome,
            wayInVideo?: { url, caption },
            root: Entity }                      // root = căn nhà

Entity    { id, name, type,                     // type → icon + FAQ mẫu (tivi, máy giặt, ...)
            description,
            faqs: [{ id, question, answer }],
            views: View[]   (0–6),
            children: Entity[] }                // sâu không giới hạn

View      { id, label, image,                   // label: "Front", "Control panel"...
            pins: [{ childId, x, y }] }         // x, y = vị trí theo % của ảnh (0–1)
```
- Một entity con có thể được ghim trên một hoặc nhiều view của cha, hoặc không ghim (vẫn hiện trong danh sách).
- Xóa một entity sẽ xóa luôn toàn bộ nhánh con của nó và các ghim trỏ tới nó.
- Dữ liệu vẫn lưu dạng JSON trong bảng `properties`, nên database không phải đổi. Các căn nhà thử ở bản 1 sẽ bỏ.

## 4. Màn hình khách
1. **Trang căn nhà:** tên, lời chào, nút **▶ Way in** (nếu có video), ô **tìm kiếm**, danh sách các phòng.
2. **Trang entity** (dùng chung cho mọi cấp):
   - Thanh vị trí: `Home › Kitchen › Fridge` (bấm để quay lại).
   - Ảnh của view đang chọn, có ghim các entity con. Nếu có nhiều view thì hiện tab hoặc vuốt để đổi view.
   - Mô tả, FAQ (bấm để mở câu trả lời), danh sách entity con.
3. **Tìm kiếm:** tìm trong tên, mô tả và FAQ của mọi entity. Chọn một kết quả thì mở đúng entity đó, đúng view có ghim, ghim nhấp nháy.
4. **Xem toàn bộ:** màn hình liệt kê cả cây để thấy hết căn nhà.

## 5. Màn hình host (web + trong app)
- **Bên trái:** cây entity. Thêm con, đổi tên, kéo lên/xuống, xóa.
- **Ở giữa:** các view (tối đa 6) của entity đang chọn.
  - Tải ảnh hoặc chụp ảnh (trên điện thoại).
  - Bấm lên ảnh để ghim: chọn một entity con có sẵn hoặc tạo con mới ngay tại chỗ.
  - Kéo ghim để đổi vị trí.
- **Bên phải:** tên, loại, mô tả, FAQ (+ câu hỏi mẫu theo loại).
- **Trên điện thoại:** chia thành 3 tab như hiện tại (Cây / Ảnh / Sửa).
- **Đường vào nhà:** tải video lên ở phần cài đặt căn nhà.
- Tự lưu và báo xung đột khi sửa ở 2 nơi, như bản hiện tại.

## 6. Kỹ thuật
- **Bỏ** viewer 360 (Photo Sphere Viewer). Thay bằng ảnh thường có ghim đặt theo %; nhẹ hơn và mở nhanh hơn.
- Ảnh tự thu nhỏ về khoảng **2560 px** cạnh dài trước khi tải lên (thường chỉ còn 0,5–1 MB).
- Video: MP4, tối đa **50 MB** (giới hạn mỗi file của Supabase Free). Nên quay ngắn dưới 1 phút, độ phân giải 720p.
- Kho lưu chuyển từ `panoramas` sang `media` (nhận cả ảnh và video), vẫn mỗi host một thư mục riêng.
- Viết lại: trình chỉnh sửa host, viewer khách, dữ liệu mẫu. Giữ: `cloud.ts` (đăng nhập, lưu, tải lên), trang My stays, chia sẻ, PWA, app Expo.

## 7. Chi phí cần để ý
| Khoản | Ghi chú |
|---|---|
| Supabase Free | Khoảng 1 GB lưu trữ và giới hạn băng thông mỗi tháng. Ảnh thường nhỏ nên không đáng lo; **video là phần tốn băng thông nhất**, vì mỗi lượt khách xem là tải lại cả file. |
| Cách giảm tải video | Nén video nhỏ (≤ 20 MB), hoặc cho phép dán link YouTube (unlisted) thay vì tải video lên. |
| App Store / CH Play | 99 USD/năm (Apple), 25 USD một lần (Google). Chưa cần, vì đang dùng app cài từ trình duyệt. |

## 8. Các giai đoạn
| GĐ | Nội dung | Trạng thái |
|---|---|---|
| 1–3 | Tour 360°, web host, Supabase, đồng bộ, chia sẻ, PWA | ✅ Xong 2026-12-06 (bản 1) |
| 4 | **Bản 2:** cây entity, tối đa 6 view/entity, ghim trên ảnh thường, mô tả + FAQ, video đường vào nhà | Chờ duyệt kế hoạch |
| 5 | Thống kê câu hỏi khách hay tìm | Sau |

## 9. Đã chốt thêm
- Video đường vào nhà: cho phép **cả tải file lên lẫn dán link YouTube**.
- Trang đầu của khách: **ảnh bao quát căn nhà**. Root cũng có view (tối đa 6), ghim các phòng lên đó.

## 10. Tốc độ và băng thông
Nguyên tắc: **mỗi ảnh chỉ tải một lần, và chỉ tải cỡ vừa đủ.**

| # | Cách làm | Tác dụng |
|---|---|---|
| 1 | **Mỗi ảnh có 3 cỡ**, do trình duyệt của host tạo lúc tải lên (máy chủ không tốn gì): `thumb` khoảng 320 px (~20–40 KB) cho danh sách và tab view; `medium` khoảng 1280 px (~150–250 KB) để xem trên điện thoại; `full` khoảng 2560 px, chỉ tải khi khách phóng to. Ưu tiên định dạng WebP (nhẹ hơn JPEG khoảng 25–35%); trình duyệt nào không tạo được WebP thì dùng JPEG. | Chuyển view chỉ tải ảnh khoảng 200 KB thay vì 1–2 MB |
| 2 | **Tên file không bao giờ đổi:** mỗi lần tải ảnh lên là một tên mới. Gắn `Cache-Control: max-age=1 năm, immutable`. | Trình duyệt và CDN giữ ảnh, lần sau **không tải lại** |
| 3 | **Bộ nhớ đệm của app** (service worker): ảnh đã xem được lưu trên máy khách. | Mở lại app không tải lại ảnh; mạng yếu, thậm chí mất mạng vẫn xem được phần đã xem |
| 4 | **Không tải lại trang khi chuyển view hay entity.** Mọi thứ chạy trong một trang; dữ liệu căn nhà (JSON vài chục KB) chỉ tải một lần. Ảnh đã tải được giữ trong bộ nhớ, quay lại là hiện ngay. | Chuyển view gần như tức thì |
| 5 | **Tải trước khi máy rảnh:** mở một entity thì tải ngầm ảnh `medium` của các view khác và ảnh `thumb` của các entity con. Không tải trước khi điện thoại bật chế độ tiết kiệm dữ liệu. | Bấm sang view khác là có ảnh sẵn |
| 6 | **Hiện ngay bản cũ, cập nhật sau:** dữ liệu căn nhà được lưu trên máy; mở app là hiện ngay, đồng thời kiểm tra bản mới ở nền và chỉ tải lại khi host có sửa. | Mở app tức thì |
| 7 | **Video chỉ tải khi khách bấm Play** (`preload="none"`, có ảnh bìa). Video được phát theo từng đoạn nên chỉ tải phần khách xem. Dùng link YouTube thì băng thông là của YouTube. | Video không ăn băng thông nếu khách không xem |

**Ước tính:** một khách xem 30 entity, mỗi entity 2 view.
- Nếu mỗi lần đều tải ảnh gốc: khoảng 60 MB.
- Theo cách trên: khoảng 10 MB cho lần đầu, và gần 0 MB cho những lần mở lại sau.

## 11. Phần 2: Yêu cầu và hỏi đáp với host (chờ duyệt)
Ứng dụng của khách giờ có 2 phần: **Ngôi nhà** (phần hướng dẫn đã làm) và **Yêu cầu** (phần mới).

### Đã chốt
- Host nhận thông báo theo 2 cách:
  - **Trong web/app host**: cập nhật ngay, có tiếng chuông và thông báo của trình duyệt.
  - **Telegram**: bot nhắn vào điện thoại kể cả khi host không mở web.
- Mỗi yêu cầu là **1 cuộc chat** giữa khách và host, kèm trạng thái.
- Có **mẫu yêu cầu sẵn**; mỗi căn nhà bật/tắt, sửa hoặc thêm mẫu riêng.
- Khách **không cần nhập gì** về bản thân. Mỗi máy của khách tự có 1 mã bí mật, nên khách chỉ thấy yêu cầu của chính mình. Đổi máy hoặc xóa dữ liệu trình duyệt thì mất lịch sử cũ.

### Khách
- Thanh dưới có 2 nút: **🏠 Home** và **🛎 Requests**. Nút Requests có số đỏ khi host vừa trả lời.
- Trang Requests:
  - Lưới nút có sẵn (khách chỉ việc nhấn):
    - 💧 Drinking water
    - 🧻 Toilet paper
    - 🛁 Towels
    - 🛏 Extra bedding
    - 🧹 Cleaning
    - ⚡ Power problem
    - 🚿 Water problem / no hot water
    - 📶 Wi-Fi problem
    - ❄️ AC problem
    - 🕐 Late check-out
  - Nhấn nút → hiện ô ghi chú (không bắt buộc) → **Send**. Gửi xong khách thấy ngay: *"Your request has been sent. The host is being notified."*
  - Thanh trạng thái: **Sent → Seen by host → In progress → Done**. Khi host chuyển sang In progress, khách thấy *"Your request is being processed"*.
  - Nút **💬 Ask the host** để hỏi bất kỳ điều gì (cũng là 1 cuộc chat).
  - Danh sách yêu cầu của khách: đang mở ở trên, đã xong ở dưới.
- Khách nhận cập nhật bằng cách tự kiểm tra mỗi 10 giây khi đang mở trang Requests, mỗi 30 giây khi ở phần Home, và ngừng khi tắt màn hình.

### Host
- Nút **🛎 Requests** có số chưa đọc ở trang My stays và trong trình chỉnh sửa.
- Hộp yêu cầu gom tất cả căn nhà, lọc theo Open / Done. Mở 1 yêu cầu sẽ thấy:
  - cuộc chat;
  - nút đổi trạng thái (In progress, Done);
  - câu trả lời nhanh: "On my way", "Within 30 minutes", "Done, please check".
- Mở yêu cầu thì khách tự thấy trạng thái **Seen**.
- Trong Stay settings có mục **Guest requests**: bật/tắt cả phần này, bật/tắt từng mẫu, sửa tên, thêm mẫu riêng.
- **Telegram**:
  - Kết nối: host bấm **Connect Telegram** → mở bot → bấm Start. Chỉ làm 1 lần.
  - Mỗi yêu cầu hoặc tin nhắn mới của khách, bot gửi: tên nhà, loại yêu cầu, ghi chú.
  - Ngay trong Telegram có nút **In progress** / **Done**, và host trả lời tin nhắn là khách nhận được.

### Kỹ thuật
- Supabase có thêm 2 bảng: `requests` (căn nhà, mã máy khách, loại, trạng thái, thời gian) và `request_messages` (người gửi, nội dung).
- Khách không đăng nhập. Mọi thao tác của khách đi qua hàm trên server, kiểm tra mã nhà và mã máy.
- Chống spam:
  - tối đa 5 yêu cầu đang mở mỗi máy;
  - 30 tin mỗi giờ;
  - tối đa 1000 ký tự mỗi tin.
- Host chỉ thấy yêu cầu của nhà mình. Supabase Realtime báo ngay lên trang host.
- Telegram dùng Supabase Edge Function:
  - 1 hàm nhận tin từ bot;
  - 1 hàm gửi tin, gọi tự động khi có tin mới của khách.
- Yêu cầu đã xong quá 90 ngày tự xóa.

### Chi phí
Miễn phí. Telegram bot miễn phí. Edge Function gói Free có 500.000 lượt gọi mỗi tháng.

### Bạn cần làm cho Telegram (5 phút)
1. Nhắn @BotFather trên Telegram → `/newbot` → đặt tên → nhận **token**.
2. Gửi token cho tôi; token chỉ để trong Supabase, không đưa lên GitHub.
3. Tạo 1 access token Supabase (Account → Access Tokens) để tôi đưa Edge Function lên.

### Thứ tự làm
- **A.** Bảng và hàm Supabase, trang Requests của khách, hộp yêu cầu của host (cập nhật ngay, chuông), mục cài đặt mẫu.
- **B.** Telegram: kết nối bot, gửi thông báo, nút trạng thái và trả lời ngay trong Telegram.
