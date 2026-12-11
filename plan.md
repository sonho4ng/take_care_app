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

## 12. Nhiều ngôn ngữ và tự động dịch (đã làm, chờ key Google)

### Đã chốt
- Host soạn nội dung bằng **tiếng Anh hoặc tiếng Việt**. Giao diện trang host cũng theo lựa chọn này.
- Khách xem bằng 6 thứ tiếng: **Tiếng Việt, English, 中文 (giản thể), 한국어, 日本語, Français**.
- Dịch máy bằng **Google Cloud Translation** (Google Translate bản dành cho app; dịch vụ dùng AI để dịch, bạn đã đồng ý ngoại lệ này).
- Chat yêu cầu được **tự dịch hai chiều**, hiện **cả bản dịch và bản gốc**.
- Khách được **hỏi chọn ngôn ngữ khi mở lần đầu**; máy nhớ lựa chọn, và có nút 🌐 để đổi sau.

### Có 2 loại chữ, xử lý khác nhau
1. **Chữ cố định của app** (nút, menu, "Search", "Requests", trạng thái "In progress"…):
   - Tôi viết sẵn bản dịch 6 thứ tiếng trong code, không gọi dịch máy, nên không tốn tiền và hiện ngay.
   - Nên nhờ người bản xứ đọc lại một lượt.
2. **Chữ host gõ** (tên phòng, đồ vật, mô tả, FAQ, nhãn ảnh, lời chào, chú thích video, nút yêu cầu): dịch máy tự động.
   - Các câu hỏi FAQ mẫu, loại đồ vật và nút yêu cầu mẫu cũng được dịch sẵn trong code, nên không tốn lượt dịch.

### Host
- **Lần đăng nhập đầu**: chọn **English / Tiếng Việt**. Đổi lại được trong tài khoản.
- Nhà mới tạo mang ngôn ngữ gốc đó. Nhà cũ coi như tiếng Anh.
- **Tự dịch sau khi sửa**: hệ thống chỉ dịch những câu **mới hoặc vừa sửa**, vào một trong các lúc:
  - host ngừng sửa khoảng **30 giây**;
  - host rời trình chỉnh sửa;
  - host bấm **Dịch ngay**.
  Chờ như vậy để không dịch những câu đang gõ dở.
- Bảng **🌐 Translations** trong trình chỉnh sửa:
  - trạng thái từng thứ tiếng (✓ Đã dịch hết / ⏳ Đang dịch / ⚠ Hết lượt dịch tháng này);
  - nút **Xem thử bằng tiếng…** để mở Preview đúng thứ tiếng đó;
  - **sửa tay** một bản dịch chưa ưng. Bản sửa tay được giữ nguyên cho tới khi host đổi câu gốc.
- **Giữ nguyên, không dịch**: chữ đặt trong dấu `` ` `` (ví dụ mật khẩu Wi-Fi `sunshine2026`, mã khóa `4821`) không bị dịch.
  - Khách thấy chữ đó trong ô riêng, có nút **Copy**.
  - Trình chỉnh sửa có nút **Keep as is** để bọc phần đang chọn.

### Khách
- Lần đầu mở hiện màn hình chọn ngôn ngữ (6 nút, ghi đúng chữ của từng thứ tiếng).
- Toàn bộ trang (Home, cây, tìm kiếm, Requests) hiện bằng thứ tiếng đã chọn.
- Câu nào chưa kịp dịch thì hiện bản gốc, không bỏ trống.
- Tìm kiếm tìm được cả bằng tiếng của khách và tiếng gốc.

### Không tốn lượt dịch lặp lại (mọi thứ trừ chat)
- **Mỗi câu chỉ dịch một lần, rồi lưu vĩnh viễn** trong database (bộ nhớ dịch `translation_cache`).
  - Mỗi câu được nhận diện theo: tiếng gốc + tiếng đích + mã của câu.
  - Câu giống hệt nhau ở bất kỳ nhà nào, của bất kỳ host nào, chỉ dịch đúng 1 lần.
- **Khách mở trang không bao giờ gọi Google.** Khách chỉ đọc bản dịch đã lưu.
  - Bản dịch được lưu thêm trên máy khách, nên mở lại không tải lại.
  - Có 1.000 hay 100.000 lượt khách xem thì số lượt dịch vẫn như nhau.
- **Google chỉ được gọi khi host đổi chữ**, và chỉ cho đúng câu đổi.
- Host sửa rồi đổi lại câu cũ: lấy lại từ bộ nhớ, không tốn.
- Đổi thứ tự mục, di chuyển ghim, thêm ảnh, đổi trạng thái: không tốn gì.
- Chữ trong dấu ` (mật khẩu, mã) không gửi đi dịch.
- Chữ cố định của app, FAQ mẫu, loại đồ vật, nút yêu cầu mẫu: dịch sẵn trong code, tốn 0.
- Bản host sửa tay được lưu riêng và luôn được ưu tiên.

### Chat dịch hai chiều
- Khách gõ tiếng của mình (ví dụ tiếng Hàn); host đọc **bản dịch sang tiếng của host**, có dòng nhỏ **Original:** bên dưới.
- Host trả lời tiếng Việt; khách đọc bản tiếng Hàn kèm bản gốc.
- Tin nhắn Telegram gửi host có cả bản dịch và bản gốc.
- Trong lúc đang dịch (thường dưới 1 giây), tin nhắn hiện bản gốc trước.
- Chat là phần duy nhất dịch theo từng tin. Mỗi tin vẫn chỉ dịch **1 lần**, sang **1 thứ tiếng** của người đọc, rồi lưu cùng tin nhắn; xem lại không tốn thêm.

### Kỹ thuật
- **Một function trên Supabase (`translate`)** gọi Google Cloud Translation. API key của Google chỉ nằm trong Supabase, không bao giờ xuống máy khách.
- **Bộ nhớ dịch dùng chung** (bảng `translation_cache`, mỗi dòng gồm ngôn ngữ, mã của câu gốc, bản dịch):
  - câu nào dịch rồi thì không gửi đi dịch lại, kể cả ở nhà của host khác;
  - nhờ vậy, sửa 1 câu chỉ tốn đúng câu đó.
- **Bảng `property_translations`**: bản dịch của mỗi nhà theo từng thứ tiếng, cùng các bản host sửa tay.
  - `get_stay(code, lang)` trả về nội dung nhà kèm bản dịch đúng thứ tiếng khách chọn.
  - Bản đã tải được lưu trên máy khách như hiện nay.
- **Tin nhắn chat** có thêm ngôn ngữ người gửi và các bản dịch. Thứ tự: khách gửi → function dịch → rồi mới báo Telegram, để host nhận ngay bản đã dịch.
- **Chặn vượt mức miễn phí** (Google không tự dừng như gói miễn phí của Microsoft, nên phải tự chặn ở 3 lớp):
  - function tự đếm số ký tự đã dịch trong tháng (bảng `translation_usage`) và **dừng ở 450.000 ký tự**, dưới mức miễn phí 500.000;
  - đặt **giới hạn ký tự mỗi ngày** (quota) ngay trong Google Cloud;
  - đặt **cảnh báo ngân sách** gửi email nếu phát sinh tiền.
  - Hết lượt thì dừng dịch tới tháng sau; khách thấy bản gốc với những câu mới.
- **App Expo**: màn hình mở đầu (nhập mã, quét QR) cũng theo ngôn ngữ khách chọn.

### Chi phí (Google Cloud Translation)
- **Miễn phí 500.000 ký tự/tháng** (bản Basic).
- Một nhà trung bình khoảng 20.000–40.000 ký tự; dịch sang 5 thứ tiếng là khoảng 100.000–200.000 ký tự cho lần đầu. Sau đó chỉ tốn phần sửa.
  - Tức là khoảng **2–4 nhà mới mỗi tháng** vẫn miễn phí (ít hơn Microsoft, vốn cho 2 triệu ký tự/tháng).
  - Chat tốn rất ít: một tin khoảng 50–100 ký tự.
- Vượt mức thì **20 USD cho mỗi 1 triệu ký tự** (Microsoft khoảng 10 USD). Muốn dùng quá mức miễn phí thì bạn nâng mức chặn 450.000 lên.

### Bạn cần làm cho Google Cloud Translation (khoảng 10 phút)
1. Vào https://console.cloud.google.com, tạo project mới (ví dụ `take-care`).
2. **Billing** → gắn tài khoản thanh toán (Google bắt buộc có thẻ, kể cả khi chỉ dùng phần miễn phí).
3. **APIs & Services → Library** → bật **Cloud Translation API**.
4. **APIs & Services → Credentials → Create credentials → API key**. Sửa key: **API restrictions → Restrict key → Cloud Translation API**.
5. Gửi tôi **API key**. Tôi lưu vào Supabase, không đưa lên GitHub.
6. (Tôi sẽ hướng dẫn thêm cách đặt quota mỗi ngày và cảnh báo ngân sách khi tới phần B.)

### Thứ tự làm
- **A. Nền đa ngôn ngữ, chưa cần Google:**
  - host chọn EN/VI;
  - giao diện host bằng 2 thứ tiếng;
  - giao diện khách bằng 6 thứ tiếng;
  - màn hình chọn ngôn ngữ;
  - nhà lưu ngôn ngữ gốc.
- **B. Tự dịch nội dung:** function `translate`, bộ nhớ dịch, tự dịch sau khi sửa, bảng Translations, sửa tay, dấu `` ` `` giữ nguyên.
- **C. Dịch chat hai chiều:** hiện bản dịch và bản gốc, Telegram có cả hai.

## 13. Bộ lọc ảnh cho host + Cây mục lục và tab FAQ cho khách (đã làm)

### Bộ lọc ảnh (host, lúc tải ảnh lên)
- Sau khi chọn ảnh, host thấy màn hình **Chỉnh ảnh** với ảnh xem trước, trước khi tải lên. Có 2 tầng, bật/tắt và kéo mức độ:
  1. **Tầng 1 – Trông rộng hơn** (bộ lọc của Take Care):
     - **Nắn thẳng** các đường dọc bị nghiêng (tường, cửa) và sửa méo ống kính. Phòng trông vuông vức và rộng hơn.
     - **Làm thoáng**: nâng vùng tối ở góc phòng, giảm tối viền ảnh. Phòng trông sâu và rộng hơn.
     - Không dùng AI và không vẽ thêm phần nhà không có thật, để khách không thấy khác thực tế.
  2. **Tầng 2 – Ánh sáng**: độ sáng, độ tương phản, độ ấm (trắng/vàng), có nút **Tự động**.
- Mọi xử lý chạy ngay trên máy host, không tốn tiền. Bản đã chỉnh mới được tải lên (vẫn 3 cỡ như hiện nay).
- Có nút **Xem ảnh gốc** để so sánh, và nút **Bỏ qua** để tải ảnh gốc.

### Phía khách
- **Cây mục lục bên cạnh**: hiện toàn bộ cây (nhà → phòng → đồ vật → chi tiết), bấm vào là tới mục đó.
  - Máy tính và máy tính bảng: luôn hiện ở bên trái.
  - Điện thoại: bấm ☰ thì cây trượt ra từ bên trái.
  - Mục đang xem được tô đậm; nhánh có thể mở/đóng.
- **Thanh dưới có 3 phần: FAQ · Home · Requests** (FAQ ở bên trái).
  - **FAQ**: gom mọi câu hỏi của căn nhà vào một chỗ, chia nhóm theo phòng hoặc đồ vật, có ô tìm kiếm ở trên.
  - Mỗi câu có thể có nút **Xem trên ảnh**, dẫn tới đúng đồ vật, là tạo FAQ riêng và có option gán vào đồ vật
  - Nếu không thấy câu trả lời: có nút **Hỏi chủ nhà**, mở tab Requests.
  - Host có thể **ghim** vài câu hay hỏi (ví dụ mật khẩu Wi-Fi, cách dùng bình nóng lạnh) lên đầu tab FAQ.
- Cả 2 phần đều theo ngôn ngữ khách chọn.

## 14. Đợt 2: Thông tin nhanh và liên hệ khẩn cấp (đã làm; sau đó bỏ phần khẩn cấp, xem cuối mục 15)
Mục tiêu: trong **10 phút đầu** khi đến nơi, khách thấy ngay những gì cần mà không phải tìm.

### Phía khách: ô "Thông tin nhanh" ở đầu Trang chủ
Nằm ngay dưới tên nhà, trên ô tìm kiếm. Chỉ hiện những ô host đã điền; host không điền gì thì không hiện ô này.
- **Wi-Fi:** tên mạng và mật khẩu, mỗi thứ có nút **Copy**.
- **Mã cửa / mã két khóa:** có nút Copy.
- **Nhận phòng / trả phòng:** giờ, hiển thị theo định dạng giờ của ngôn ngữ khách (14:00 hoặc 2:00 PM).
- **Liên hệ chủ nhà:** các nút **Gọi**, **Zalo**, **WhatsApp**, theo những gì host điền.
  - Bấm Gọi là mở trình gọi điện của điện thoại.
  - Bấm Zalo / WhatsApp là mở app đó, tới đúng cuộc trò chuyện với host.
- **Khẩn cấp:** một dòng màu đỏ nhạt, bấm vào thì mở bảng:
  - số chung của Việt Nam: **113** công an, **114** cứu hỏa, **115** cấp cứu (bấm là gọi);
  - bệnh viện / phòng khám gần nhất do host điền (tên, địa chỉ, nút **Chỉ đường** mở Google Maps);
  - số của chủ nhà.
- Mật khẩu và mã giữ nguyên, không dịch. Ghi chú do host viết được dịch như mọi nội dung khác.
- Ô này cũng hiện ở đầu tab **Hỏi đáp**, vì khách hay vào đó tìm mật khẩu Wi-Fi.

### Phía host: mục "Thông tin nhanh" trong cột trái của trình chỉnh sửa
- Các ô điền:
  - Wi-Fi (tên mạng, mật khẩu);
  - mã cửa (có thể để trống);
  - giờ nhận phòng, giờ trả phòng;
  - số điện thoại, Zalo, WhatsApp (mỗi thứ có thể bỏ trống);
  - bệnh viện gần nhất (tên và địa chỉ);
  - một dòng ghi chú ngắn (ví dụ "Wi-Fi tầng 2 yếu, dùng mạng _5G").
- Ô xem thử bên phải cập nhật ngay khi gõ.
- Nhà mới tạo: mục này mở sẵn, có gợi ý điền.
- **Lưu ý cho host:** ai có mã nhà hoặc link đều thấy mã cửa. Nên đổi mã cửa sau mỗi lượt khách.

### Kỹ thuật
- Thêm `info` vào dữ liệu nhà: `{ wifiName, wifiPassword, doorCode, checkIn, checkOut, phone, zalo, whatsapp, hospitalName, hospitalAddress, note }`, mọi trường tùy chọn.
- Bộ dịch: thêm `hospitalName` và `note` vào danh sách cần dịch. Mật khẩu, mã, số điện thoại, giờ thì không dịch.
- Chữ cố định mới (Wi-Fi, Mật khẩu, Mã cửa, Nhận phòng, Trả phòng, Gọi, Khẩn cấp, Chỉ đường, Cấp cứu, Công an, Cứu hỏa…) có đủ 6 thứ tiếng.
- Không cần sửa database (dữ liệu nằm trong JSON của nhà).

## 15. Đợt 3: Dùng được khi không có mạng + bỏ màn chọn ngôn ngữ (đã làm)

### A. Không có mạng
Tình huống: khách nước ngoài chưa có SIM, Wi-Fi chưa vào được (mà mật khẩu Wi-Fi lại nằm trong app).
- **Mở được trang khi mất mạng:** lưu phần khung của trang khách (HTML, JS, CSS, font) trên máy.
  - Có mạng: luôn lấy bản mới.
  - Mất mạng: dùng bản đã lưu.
  - Hiện nay chỉ ảnh được lưu, nên mất mạng thì không mở được trang.
- **Dữ liệu nhà:** đã lưu trên máy từ trước. Mất mạng vẫn hiện, kể cả Thông tin nhanh, Hỏi đáp và tìm kiếm.
- **Ảnh:** sau lần mở đầu tiên, khi máy rảnh, tải ngầm ảnh cỡ vừa của các phòng và đồ vật để xem được khi mất mạng.
  - Giới hạn khoảng **15 MB** mỗi máy. Không tải ngầm khi điện thoại bật tiết kiệm dữ liệu.
  - Khi xong, cuối ngăn ☰ hiện dòng "✓ Đã lưu để xem khi không có mạng".
  - **Đánh đổi:** gói Free của Supabase có 5 GB băng thông/tháng. 15 MB mỗi khách thì đủ cho khoảng 300 khách mới/tháng, tính cho tất cả các nhà. Nếu cần tiết kiệm hơn: chỉ tải ngầm ảnh của các phòng (khoảng 3–5 MB).
- **Thanh báo "Đang ngoại tuyến":** một dải mỏng dưới thanh trên cùng, ghi "Không có mạng: bạn vẫn xem được hướng dẫn". Tự biến mất khi có mạng lại.
- **Yêu cầu khi mất mạng:** khách vẫn bấm gửi được.
  - Yêu cầu hiện trạng thái **"Chờ có mạng"** và tự gửi khi có mạng lại.
  - Tin nhắn chat cũng vậy.
- Video đường vào nhà và YouTube vẫn cần mạng (quá nặng để lưu).

### B. Bỏ màn chọn ngôn ngữ lúc mở lần đầu
- Lần đầu mở: **tự chọn theo ngôn ngữ của điện thoại**.
  - Nếu là một trong 6 tiếng: dùng tiếng đó.
  - Nếu không: dùng tiếng Anh.
  - Không còn màn hình chặn.
- **Vẫn đổi được ngôn ngữ trong app:**
  - ☰ → **Ngôn ngữ** (đã có);
  - nút Ngôn ngữ ở màn nhập mã (đã có);
  - lần đầu mở, đầu Trang chủ có một dải nhỏ "Đang hiển thị: English · **Đổi**". Bấm ✕ hoặc chọn xong thì dải này không hiện lại.
- Link có `?lang=` vẫn được ưu tiên (để host gửi link đúng tiếng cho khách).
- App Expo: trang khách bên trong app làm y như vậy.

### Thứ tự làm
1. Đợt 2 (Thông tin nhanh, liên hệ, khẩn cấp).
2. Đợt 3B (bỏ màn chọn ngôn ngữ): nhanh, làm ngay sau đợt 2.
3. Đợt 3A (không có mạng).

### Đã chốt
1. Kênh liên hệ: **Zalo + SMS**.
2. Số khẩn cấp: mặc định 113/114/115, host sửa/thêm/xóa tùy ý.

**Đổi sau đó (đã làm):** bỏ hẳn phần khẩn cấp (số khẩn cấp, bệnh viện) và SMS. Chỉ còn **số điện thoại + Zalo của host**, đặt trong nút điện thoại luôn nhấp nháy ở góc dưới bên phải; bấm vào hiện Gọi / Zalo. Dữ liệu cũ: số SMS được chuyển thành số điện thoại.
3. Khi mất mạng: chỉ tải sẵn **ảnh các phòng** (ảnh nhà + ảnh từng phòng, cỡ 1280 và ảnh nhỏ).

## 16. Ngày nhận/trả phòng và thời hạn của mã (đã làm; phần ngày trong Thông tin nhanh được thay bằng mục 17)
- Thông tin nhanh: nhận phòng và trả phòng có **ngày + giờ** (trước chỉ có giờ).
- Khoảng thời gian: từ **(nhận phòng − 24 giờ)** đến **(trả phòng + 4 giờ)**.
  - Thiếu giờ: nhận phòng tính từ 0:00, trả phòng tính đến hết ngày.
  - Không có ngày: không giới hạn (các nhà cũ không bị ảnh hưởng).
  - Tính theo múi giờ trên máy của host lúc nhập; lưu vào `info.activeFrom` / `info.activeUntil`.
  - Dưới ô ngày hiện khoảng thời gian và trạng thái: đang dùng được / chưa tới giờ / đã hết hạn.
- **Ngoài khoảng thời gian chỉ giấu phần bí mật, không khóa cả trang** (đổi sau góp ý UX):
  - Máy chủ (`20261210000000_stay_dates.sql`) bỏ **mã cửa** và **mật khẩu Wi-Fi** khỏi dữ liệu gửi khách. Không gửi được yêu cầu, tin nhắn.
  - Khách vẫn đọc được hướng dẫn (đường vào, ảnh, hỏi đáp) để xem trước và lưu dùng khi không có mạng. Nút gọi/Zalo host luôn còn.
  - Tab Yêu cầu ẩn đi. Ô Thông tin nhanh báo:
    - trước giờ: "Mã cửa và mật khẩu Wi-Fi sẽ hiện ở đây từ … Lúc đó hãy mở lại trang khi có mạng để lưu vào điện thoại."
    - sau giờ: "Kỳ ở của bạn đã kết thúc… Bạn vẫn gọi được cho chủ nhà."
  - Bản lưu trên máy: hết giờ (theo đồng hồ điện thoại) thì xóa bí mật khỏi bản lưu. Đang mở trang mà hết giờ thì trong vòng 1 phút bí mật tự ẩn.
  - Xem thử của host cũng hiện đúng như khách thấy lúc đó.
- **Hạn chế còn lại:** một nhà vẫn chỉ có một mã, nên khách cũ vẫn mở được trong kỳ ở của khách sau (xem mục 17).

## 17. Tách Nhà và Lượt khách: mỗi lượt một mã (đã duyệt, đã làm)

### Vấn đề
- Một nhà = một mã cố định. Host đổi ngày cho khách B thì khách A (vừa trả phòng) vẫn dùng mã đó và thấy mã cửa mới của B. Hạn mã chỉ chặn người lâu không quay lại.
- Host phải tự sửa ngày mỗi lượt, ô ngày lại nằm sâu trong editor. Quên sửa thì khách mới đến cửa không thấy mã cửa.

### Đề xuất
- **Nhà** (như hiện nay): ảnh, cây đồ vật, hỏi đáp, đường vào, Wi-Fi tên mạng, liên hệ. Sửa ít khi.
- **Lượt khách** (mới, bảng `bookings`): tên khách (tùy chọn), ngày giờ nhận/trả, **mã riêng** (tự tạo 6 ký tự, ví dụ `K7M2QP`), mã cửa riêng (tùy chọn, nếu trống dùng mã cửa của nhà).
  - Mã của lượt chỉ mở được nhà đó; phần bí mật hiện trong khoảng (nhận − 24 giờ … trả + 4 giờ) **của lượt đó**.
  - Mã của nhà (mã cũ, QR dán ở cửa) vẫn mở được hướng dẫn, nhưng **không bao giờ** thấy mã cửa / mật khẩu Wi-Fi, không gửi được yêu cầu.
  - Yêu cầu của khách gắn với lượt, nên host biết yêu cầu là của khách nào.
- **Màn "Chỗ ở của tôi":** mỗi thẻ nhà có nhãn **Đang có khách (đến 26/12) / Sắp có khách (24/12) / Trống**, và nút **+ Khách mới**.
  - Bấm vào: nhập ngày giờ (giờ mặc định lấy từ giờ nhận/trả của nhà), đổi mã cửa nếu muốn → **Tạo** → hiện link, QR và **tin nhắn mẫu** (có ngày giờ, link) để chép gửi qua Zalo/WhatsApp.
  - Danh sách lượt sắp tới / đã qua; sửa ngày, gia hạn (trả phòng muộn), hủy lượt (mã hết hiệu lực ngay).
- **Thông tin nhanh của nhà:** giờ nhận/trả mặc định (không còn ngày). Mã cửa để làm mặc định.
- **Múi giờ:** lưu theo nhà (mặc định Asia/Ho_Chi_Minh), máy chủ tự tính, không phụ thuộc máy của host.
- **24 giờ / 4 giờ:** giữ mặc định; mỗi lượt có thể sửa giờ nhận/trả (nhận sớm, trả muộn) là đủ.
- **Sửa mã nhà:** không lưu theo từng phím gõ nữa; nút "Đổi mã" có xác nhận ("link và QR cũ sẽ không dùng được").
- **Hộp Chia sẻ của nhà:** nói rõ QR dán cửa chỉ mở hướng dẫn; mã cửa/Wi-Fi gửi qua link của từng lượt.

### Dữ liệu cũ
- Ngày đang nhập trong Thông tin nhanh (mục 16) → chuyển thành một lượt khách, giữ nguyên mã hiện tại cho lượt đó để link đã gửi vẫn dùng được.

### Đã chốt
1. Mã nhà (QR dán cửa) **chỉ mở phần hướng dẫn**: không bao giờ thấy mã cửa / mật khẩu Wi-Fi, không gửi yêu cầu. Khách mở bằng mã nhà thấy dòng "Mã cửa và mật khẩu Wi-Fi nằm trong link riêng chủ nhà gửi cho bạn".
2. Lượt khách lưu **tên + số điện thoại** (đều không bắt buộc). Hộp yêu cầu của host hiện tên khách và nút gọi số đó.
3. **Một mã cửa cho cả nhà** (không có mã cửa riêng theo lượt).

### Đã làm
- Bảng `bookings` (`20261211000000_bookings.sql`): ngày giờ theo giờ địa phương của nhà (múi giờ `data.timeZone`, mặc định Asia/Ho_Chi_Minh), máy chủ tự tính khoảng (nhận − 24 giờ … trả + 4 giờ). Mã nhà và mã lượt không được trùng nhau. Yêu cầu của khách gắn với lượt.
- "Chỗ ở của tôi": mỗi thẻ nhà có dòng tình trạng (Đang có khách · đến … / Khách sắp tới · … / Chưa có khách) và các nút **+ Khách mới**, **👥 Khách**, **✏️ Sửa hướng dẫn**.
- Hộp 👥 Khách (mở từ thẻ nhà, nút 👥 Khách trong editor, hoặc hộp Mã nhà): danh sách đang ở / sắp tới, đã kết thúc 30 ngày; tạo, sửa (cảnh báo khi trùng ngày với khách khác), hủy.
  - Tạo xong chuyển ngay sang **Gửi**: tin nhắn mẫu chọn được 6 thứ tiếng (tên khách, link, mã, ngày giờ, lời nhắc mở link một lần khi có mạng), Chép tin nhắn, **Chép và mở Zalo** (khi có số điện thoại), Chia sẻ…, mã QR.
  - Mã lượt: 6 ký tự ngẫu nhiên, không có ký tự dễ nhầm (0/O, 1/I/L).
- Thông tin nhanh của nhà: chỉ còn **giờ** nhận/trả thường lệ (làm giờ mặc định khi tạo khách).
- Mã nhà: không sửa theo từng phím gõ nữa; nút **Đổi** có xác nhận.
- Hộp Chia sẻ đổi thành "Mã nhà": nói rõ chỉ mở hướng dẫn, có nút sang link riêng của khách.
- Chưa làm: chọn múi giờ trong editor (đang luôn là giờ Việt Nam); tin Telegram chưa ghi tên khách.

## 18. Tab "Xung quanh": di chuyển, quán ăn, đồ uống, vui chơi (đã làm)

### Phía khách
- Thanh dưới thành **Hỏi đáp · Trang chủ · Xung quanh · Yêu cầu**. Tab Xung quanh chỉ hiện khi host đã thêm ít nhất một địa điểm.
- 4 nhóm: **Di chuyển** (Grab/Be, thuê xe máy, taxi sân bay, trạm xe buýt…), **Quán ăn**, **Cà phê & đồ uống**, **Vui chơi**. Hàng nút lọc ở trên: Tất cả / từng nhóm.
- Mỗi địa điểm: ảnh (nếu có), tên, khoảng cách ("đi bộ 5 phút"), địa chỉ, lời giới thiệu của host, nút **Chỉ đường** (mở Google Maps: link host dán, nếu không có thì tìm theo tên + địa chỉ) và nút **Gọi** (nếu có số).
- Lời giới thiệu và khoảng cách được dịch tự động như các nội dung khác; **tên quán và địa chỉ giữ nguyên** (tên riêng).

### Phía host: nút "🗺 Xung quanh" ở cột trái (cạnh ❓ Hỏi đáp)
- Mở bảng bên phải, chia 4 nhóm. Mỗi nhóm có **+ Mới** và **+ Lấy từ chỗ ở khác**.
- **Lấy từ chỗ ở khác:** danh sách địa điểm cùng loại đã nhập ở các nhà khác của host (ghi rõ đang ở nhà nào), tích chọn (có "Chọn tất cả") → Thêm. Không phải gõ lại.
- Địa điểm lấy sang **vẫn là cùng một địa điểm**: sửa tên, mô tả, địa chỉ, link, số điện thoại, ảnh ở nhà này thì các nhà khác có địa điểm đó cũng được cập nhật (khoảng 3 giây sau khi lưu, và khi rời editor). Riêng **khoảng cách** là của từng nhà, không bị chép đè.
- Địa điểm dùng chung có dấu 🔗 và dòng "Cũng có ở: …". "Bỏ khỏi chỗ ở này" chỉ bỏ ở nhà đang sửa.

### Kỹ thuật
- Dữ liệu nằm trong JSON của nhà: `nearby: [{ id, kind: transport|eat|drink|play, name, description, distance, address, mapUrl, phone, image }]`. Cùng `id` ở nhiều nhà = cùng địa điểm.
- "Kho" địa điểm = các địa điểm trong mọi nhà của host, nên **không cần chạy SQL mới**. Ảnh địa điểm lưu ở thư mục `<user>/nearby/` (không gắn với nhà nào).
- Chép sang nhà khác dùng cùng cơ chế lưu an toàn (không đè khi nhà đó vừa được lưu ở máy khác) và gọi dịch lại cho nhà đó.
- Chưa làm: tìm kiếm ở Trang chủ chưa tìm trong địa điểm xung quanh; ảnh địa điểm chưa được tải sẵn để xem khi không có mạng (chữ thì có).

## 19. Thống kê lượt xem / lượt bấm cho host (đã duyệt, đã làm)

### Mục tiêu
Host biết khách **quan tâm gì** và **bỏ qua gì** để:
- giữ hoặc đổi các địa điểm trong tab Xung quanh (đối tác, quán, dịch vụ đưa đón…);
- biết tiện nghi / đồ vật nào khách hay mở (thường là chỗ khách lúng túng: bình nóng lạnh, máy giặt…);
- biết khách hay tìm gì mà **không thấy**, để bổ sung hướng dẫn.

### Đo những gì
| Nhóm | Lượt hiển thị (khách thấy) | Lượt bấm (khách quan tâm) |
|---|---|---|
| Xung quanh (dịch vụ, đối tác) | thẻ địa điểm hiện trên màn hình | **Chỉ đường**, **Gọi**, bấm link/ảnh |
| Tiện nghi, phòng, đồ vật | ghim/thẻ hiện ra | mở trang của nó (bấm ghim, thẻ, cây mục lục, kết quả tìm kiếm) |
| Hỏi đáp | câu hỏi hiện trong danh sách | mở câu trả lời, bấm "Xem trên ảnh" |
| Thông tin nhanh | — | bấm Copy Wi-Fi / mã cửa, bấm nút gọi / Zalo host |
| Video đường vào | — | bấm xem |
| Tìm kiếm | — | từ khóa **không có kết quả** (đã bỏ dấu, tối đa 40 ký tự) |
| Mở hướng dẫn | — | số lượt mở, theo ngôn ngữ khách, mở bằng mã nhà hay mã lượt khách |

- "Lượt hiển thị" chỉ tính khi thẻ nằm trên màn hình ít nhất 1 giây.
- Mỗi điện thoại tính **tối đa 1 lần / mục / ngày** cho mỗi loại (bấm 5 lần "Chỉ đường" cùng một quán trong ngày vẫn là 1). Như vậy con số gần với "số khách" thay vì số lần bấm.
- Không tính: bản xem thử của host, bản demo.
- Yêu cầu (nước, khăn…) đã có trong bảng `requests`, chỉ cần đếm lại, không đo thêm.

### Đánh giá "nổi bật" và "bị ngó lơ"
- **Tỉ lệ quan tâm** = lượt bấm / lượt hiển thị.
- **Nổi bật**: nhiều lượt bấm nhất và tỉ lệ cao.
- **Bị ngó lơ**: đã hiện cho ít nhất **20 khách** mà tỉ lệ dưới 5% (hoặc 0 lượt bấm). Dưới 20 lượt hiển thị thì ghi "Chưa đủ dữ liệu", để không kết luận vội.
- Địa điểm dùng chung nhiều nhà (cùng id, mục 18) có thêm số liệu **gộp tất cả các nhà**, và so sánh giữa các nhà.

### Màn hình cho host: "📊 Thống kê"
- Mở từ thẻ nhà trong "Chỗ ở của tôi" và từ editor; có thêm chế độ **tất cả chỗ ở**.
- Chọn khoảng thời gian: 7 / 30 / 90 ngày.
- Các phần:
  1. **Tổng quan**: số lượt mở, số điện thoại khác nhau, biểu đồ theo ngày, khách theo ngôn ngữ.
  2. **Xung quanh**: bảng từng địa điểm: hiển thị · chỉ đường · gọi · tỉ lệ, gắn nhãn ⭐ Nổi bật / 💤 Ít được quan tâm / Chưa đủ dữ liệu. Sắp xếp được.
  3. **Tiện nghi & đồ vật**: mục được mở nhiều nhất, mục không ai mở.
  4. **Hỏi đáp**: câu được mở nhiều nhất (gợi ý: ghim lên đầu hoặc đưa vào Thông tin nhanh).
  5. **Khách tìm mà không thấy**: danh sách từ khóa và số lần, nút **+ Thêm câu hỏi** điền sẵn từ khóa.
  6. **Yêu cầu**: loại yêu cầu nhiều nhất (từ bảng `requests`).
- Nút **Xuất CSV** để host tự xem / làm báo cáo (không gửi cho đối tác, xem mục Quyền riêng tư).

### Quyền riêng tư
- Không lưu tên, số điện thoại hay vị trí của khách. Không gắn số liệu với từng lượt khách, host chỉ thấy số tổng.
- Mỗi điện thoại có một mã ngẫu nhiên (đã có cho Yêu cầu), chỉ dùng để chặn đếm trùng và chặn spam; máy chủ không lưu mã này cùng số liệu.
- Ghi một dòng ngắn trong ☰ của khách: "Chủ nhà thấy số lượt xem chung (không có thông tin cá nhân)."
- **Không bán, không chia sẻ** số liệu cho ai khác (kể cả đối tác trong tab Xung quanh), và không làm thành gói trả phí riêng. Số liệu chỉ dùng để làm hướng dẫn tốt hơn cho chính khách: host bổ sung câu trả lời cho từ khóa tìm không thấy, viết rõ hơn chỗ khách hay mở; app gộp số mọi nhà để sửa câu hỏi mẫu.
- Sửa thêm (`20261218000000_stats_privacy.sql`):
  - bỏ `bookings.opened_at`: host không biết khách nào đã mở link; máy chủ chỉ nhớ "lượt này đã mở" trong `private.booking_opened` (host không đọc được, xoá cùng lượt khách) để đếm 1 lần, rồi cộng vào số tổng theo ngày nhận phòng;
  - từ khóa giống số điện thoại (≥ 6 chữ số) hoặc email không được gửi / lưu; host chỉ thấy từ khóa có từ 2 khách tìm;
  - host không đọc thẳng bảng `stat_daily`, chỉ qua `host_stats` (áp các luật trên);
  - lưu 6 tháng thay vì 13;
  - khách tắt được trong ☰: "Gửi số liệu ẩn danh cho chủ nhà" (tắt thì không thu thập, xoá cả phần chưa gửi); dòng ghi chú nói rõ không bán, không chia sẻ, lưu tối đa 6 tháng.

### Kỹ thuật
- Trang khách gom sự kiện, gửi **theo lô** (mỗi 20 giây, khi chuyển tab, khi đóng trang). Mất mạng thì giữ lại và gửi sau (giống Yêu cầu khi mất mạng).
- Máy chủ: một hàm `guest_track(code, token, events)`:
  - kiểm tra mã nhà / mã lượt khách còn tồn tại;
  - tối đa 50 sự kiện mỗi lần, giới hạn số lần gửi mỗi giờ của mỗi điện thoại;
  - **cộng dồn vào bảng đếm theo ngày** `stat_daily (property_id, day, item_kind, item_id, event, count)` thay vì lưu từng lượt bấm. Bảng nhỏ, hợp gói Free của Supabase.
- Từ khóa không có kết quả: bảng `stat_search (property_id, day, term, count)`.
- Host chỉ đọc số liệu của nhà mình (RLS như `properties`). Tự xóa số liệu cũ hơn 13 tháng (nay là 6 tháng, xem Quyền riêng tư).
- Cần chạy 1 file SQL mới.

### Đã chốt
1. Không làm báo cáo riêng cho đối tác (bảng chung + Xuất CSV là đủ).
2. Host chỉ xem **số tổng**, không xem theo từng khách.
3. Ngưỡng tạm: cần ít nhất 20 khách đã thấy; ⭐ Nổi bật khi ≥ 20% bấm, 💤 Ít được quan tâm khi < 5% (hằng số đầu file `host-web/src/stats.ts`).
4. Chỉ là báo cáo trên web, không gửi Telegram.

### Đã làm
- `20261212000000_stats.sql`: bảng `stat_daily` (số đếm theo ngày), hàm `guest_track` (tối đa 50 sự kiện/lần, 120 lần/giờ/điện thoại; chỉ lưu hash mã điện thoại trong 2 giờ để chặn spam), hàm `host_stats` cho host. Số liệu cũ hơn 13 tháng tự xóa.
- Trang khách: `viewer/tracker.ts` gom sự kiện theo lô, giữ lại khi mất mạng. Không chạy ở bản demo và bản xem thử. Cuối ngăn ☰ có dòng "Chủ nhà chỉ thấy số lượt xem chung, không biết bạn là ai."
- Host: nút **📊 Thống kê** ở "Chỗ ở của tôi" (tất cả chỗ ở), trên mỗi thẻ nhà và trong editor. Có chọn nhà, 7/30/90 ngày, Xuất CSV. Từ khóa không có kết quả có nút **+ Câu hỏi** (mở editor của nhà đó, thêm sẵn câu hỏi vào Hỏi đáp).

### Thứ tự làm (sau khi duyệt)
1. SQL + gửi sự kiện từ trang khách (Xung quanh, đồ vật, Hỏi đáp, tìm kiếm).
2. Màn Thống kê cho một nhà.
3. Tất cả chỗ ở, địa điểm dùng chung, Xuất CSV.

## 20. Trạng thái (status) để khách luôn thấy được chăm sóc (đã duyệt; Đợt A đã làm)

### Vì sao
- Nếu chỉ để đọc thì một file PDF làm được phần lớn việc của app. Điểm khác thật sự của web/app là **khách hỏi hoặc chờ một việc, và luôn biết việc đó đang tới đâu**.
- Nguyên tắc:
  1. Chỉ gắn trạng thái vào chỗ **khách đang chờ host làm gì đó**. Không gắn vào thông tin tĩnh (Wi-Fi, hỏi đáp).
  2. Trạng thái "đang chờ" mà bị bỏ quên còn tệ hơn không có. Vì vậy host phải đổi trạng thái gần như không mất công, và app phải nhắc khi có việc treo lâu.
  3. Trạng thái đổi thì **khách phải được báo**, kể cả khi đã đóng trang.

### Hiện có
- Yêu cầu: Đã gửi → Đã xem (tự động khi host mở) → Đang xử lý → Xong / Đã hủy. Host đổi được ngay trong Telegram (nút Đang xử lý / Xong).
- Còn thiếu: thời gian dự kiến, bước khách xác nhận, nhắc khi bị treo, báo cho khách khi trang đã đóng.

### Đợt A. Làm đủ vòng cho Yêu cầu và Sự cố (làm trước, là nền cho các đợt sau)
1. **Tách 2 loại**:
   - **Sự cố**: mất điện, mất nước / nước nóng, Wi-Fi, điều hòa, khóa cửa… Hiện màu đỏ, nằm trên cùng.
   - **Yêu cầu**: nước, khăn, dọn phòng…
2. **Thời gian dự kiến**: khi bấm "Đang xử lý", host chọn nhanh: 15 phút · 30 phút · 1 giờ · **hẹn giờ** (vd thợ đến 15:30) · không ghi. Khách thấy "Chủ nhà sẽ xử lý trong khoảng 15 phút" hoặc "Thợ sẽ đến lúc 15:30".
   - Trong Telegram: thêm các nút thời gian này dưới nút "Đang xử lý".
3. **Khách xác nhận**: khi host bấm Xong, khách thấy "Đã ổn chưa?" với 2 nút **Ổn rồi** / **Vẫn chưa được**.
   - "Vẫn chưa được" thì yêu cầu mở lại (về Đang xử lý) và host được báo ngay.
   - Khách không trả lời trong 24 giờ thì coi như ổn.
4. **Treo quá lâu**:
   - Sự cố chưa ai xem sau **10 phút**, yêu cầu thường sau **30 phút**: gửi nhắc lại cho host (Telegram).
   - Phía khách hiện thêm: "Chủ nhà chưa xem. Bạn có thể gọi trực tiếp" + nút Gọi.
   - Quá thời gian dự kiến mà chưa Xong: nhắc host "Đã quá giờ hẹn với khách".
5. **Báo cho khách khi trạng thái đổi** (kể cả khi đã đóng trang):
   - **Thông báo đẩy (web push)**: khách bật một lần khi gửi yêu cầu đầu tiên ("Nhận thông báo khi chủ nhà trả lời?"). Android dùng được ngay; iPhone chỉ được khi khách đã "Thêm vào màn hình chính", nên với iPhone app sẽ hướng dẫn việc này.
   - Trong app Expo: thông báo của app.
   - Khi trang đang mở: như hiện nay (cập nhật ngay, có số trên tab).
6. Host xem được trong Thống kê: thời gian trung bình từ lúc khách gửi đến lúc host xem / lúc xong.

### Đợt B. Lúc khách đến (đã làm, xem bên dưới)
1. **Tình trạng phòng** (cho từng lượt khách): **Đang dọn → Phòng đã sẵn sàng**.
   - Host bấm "Phòng đã sẵn sàng" ở thẻ nhà, trong hộp 👥 Khách, hoặc trong Telegram (app nhắc host vào buổi sáng ngày khách đến).
   - Phía khách, đầu Trang chủ: "Nhận phòng hôm nay lúc 14:00 · Phòng đang được dọn" → "Phòng đã sẵn sàng, bạn có thể vào". Báo cho khách (push) khi sẵn sàng.
2. **Đếm ngược**: trước ngày đến, khách thấy "Còn 2 ngày · mã cửa sẽ hiện từ 14:00 thứ Năm".
3. **Xin đổi lịch ở**: nút "Nhận phòng sớm / Trả phòng muộn / Ở thêm đêm / Gửi hành lý" (khách chọn giờ mong muốn).
   - Trạng thái: **Đang chờ chủ nhà** → **Đồng ý** (kèm giờ mới, phí nếu có) / **Không được** (kèm lý do).
   - Host đồng ý thì giờ nhận/trả của lượt khách **tự đổi**, khoảng thời gian hiện mã cửa cũng đổi theo.
   - Báo trùng lịch nếu giờ mới chạm vào lượt khách trước / sau.

### Đợt C. Trả phòng và sau khi đi (đã làm, xem bên dưới)
1. Ngày trả phòng: danh sách việc trước khi đi (do host soạn: tắt điều hòa, bỏ rác, để chìa khóa…), khách bấm **Tôi đã trả phòng**. Host được báo.
2. Host kiểm tra phòng → **Đã kiểm tra, mọi thứ ổn** (hoặc ghi chú).
3. **Tiền cọc** (nếu host có thu): Chờ kiểm tra → **Đã hoàn cọc** (số tiền, ngày). Không xử lý tiền trong app, chỉ là trạng thái.
4. **Đồ bỏ quên**: khách báo trong 7 ngày sau khi đi → Đang tìm → Đã tìm thấy → Đã gửi / Không tìm thấy.
5. Link của khách vẫn mở được phần này đến **7 ngày** sau trả phòng (mã cửa, Wi-Fi vẫn ẩn sau 4 giờ như hiện nay).

### Đợt D (sau, khi có đối tác thật). Dịch vụ đặt qua host
- Xe đón sân bay, thuê xe máy, tour… từ tab Xung quanh: nút **Nhờ chủ nhà đặt**.
- Trạng thái: Đã yêu cầu → **Đã đặt** (tài xế, biển số, giờ đón) → Đang tới → Hoàn thành.

### Kỹ thuật (tóm tắt)
- Yêu cầu: thêm loại (sự cố / yêu cầu / đổi lịch / đồ bỏ quên), thời gian dự kiến, trạng thái "khách xác nhận", lần nhắc host gần nhất.
- Lượt khách: thêm tình trạng phòng, trạng thái trả phòng, kiểm tra phòng, tiền cọc.
- Web push: cần khóa VAPID (miễn phí) và một hàm gửi thông báo trên Supabase; bảng lưu đăng ký nhận thông báo của từng điện thoại (theo lượt khách, xóa khi hết hạn link).
- Nhắc host khi treo: một tác vụ chạy mỗi 5 phút trên Supabase (pg_cron, có sẵn ở gói Free).
- Mỗi đợt cần chạy một file SQL mới.

### Cần chốt
1. Thứ tự **A → B → C → D** có được không?
2. Kênh báo cho khách: chỉ **web push + thông báo trong app** (miễn phí), hay cần thêm **Zalo / SMS** (tốn phí, cần tài khoản Zalo OA hoặc nhà mạng)?
3. Mốc nhắc host: **10 phút** cho sự cố, **30 phút** cho yêu cầu thường, có hợp không?
4. Đợt C: host của bạn có thu **tiền cọc** không? Nếu không thì bỏ phần cọc.
5. Đợt B: ai bấm "Phòng đã sẵn sàng"? Chỉ host, hay cần tài khoản riêng cho **người dọn phòng** (chỉ thấy lịch dọn và nút Sẵn sàng)?

### Đã chốt
1. Làm theo thứ tự A → B → C → D.
2. Không dùng Zalo / SMS: chỉ thông báo đẩy (web push) và thông báo trong app.
3. Nhắc 10 phút (sự cố) / 30 phút (yêu cầu thường) **chỉ là nhắc host**. Phía khách không hiện thêm dòng "chủ nhà chưa xem".
4. Không có tiền cọc: bỏ phần cọc ở Đợt C.
5. Chỉ host bấm "Phòng đã sẵn sàng" (không có tài khoản người dọn phòng).

### Đợt A: đã làm
- `20261213000000_request_care.sql`: cột `urgent`, `eta_at` / `eta_kind`, `guest_ok`, `seen_at`, `done_at`, mốc đã nhắc; hàm `guest_confirm`, `remind_hosts` (pg_cron mỗi 2 phút), bảng `push_subs` + `guest_push_subscribe`, trigger gọi function `push`.
- Khách: nhóm **"Có gì không hoạt động?"** màu đỏ ở đầu tab Yêu cầu; dòng trạng thái "Chủ nhà sẽ xử lý xong trước 14:48" / "Chủ nhà sẽ đến lúc 15:30"; sau Xong hỏi **"Mọi thứ ổn chưa?"** (Ổn rồi / Vẫn chưa được, trong 24 giờ); hỏi bật thông báo một lần sau yêu cầu đầu tiên (iPhone: hướng dẫn Thêm vào MH chính). Bấm thông báo → mở đúng yêu cầu.
- Host: sự cố 🚨 xếp đầu hộp yêu cầu; chọn thời gian dự kiến (15 / 30 phút / 1 giờ / lúc mấy giờ); thấy "Khách xác nhận đã ổn" / "Khách báo vẫn chưa được" / "đã quá giờ"; nút 🚨 cho từng mẫu yêu cầu trong 🛎 Guest requests.
- Telegram: tiêu đề 🚨 cho sự cố, nút ⏱ 15 min / 30 min / 1 h, tin nhắc "Not seen yet" và "Past the time you gave the guest".
- Thống kê: phần **Phản hồi** (thời gian trung bình đến khi xem / xong, riêng cho sự cố, tỉ lệ khách xác nhận ổn, số lần bị mở lại).
- Chưa làm: thông báo trong **app Expo** (cần tài khoản Expo/EAS để có push token). Trong app, khách vẫn thấy trạng thái khi mở app.

### Đợt B: đã làm
- `20261214000000_stay_care.sql`: lượt khách có `room_ready_at` (đổi ngày nhận phòng thì quay về "đang dọn"); yêu cầu loại `stay_change` với `change` (khách xin gì) và `decision` (host trả lời); hàm `guest_stay_status`, `guest_create_change`, `host_decide_change`; nhắc host buổi sáng ngày khách đến (từ 08:00, hoặc 3 giờ trước nếu nhận phòng sớm) trong `remind_hosts`.
- Khách, đầu Trang chủ (chỉ link riêng của khách): **"Còn 3 ngày · Nhận phòng thứ Năm từ 14:00"** → ngày đến: **"Phòng đang được dọn"** (kèm nút "Báo cho tôi khi phòng sẵn sàng") → **"Phòng đã sẵn sàng"** → trong lúc ở: "Trả phòng thứ Sáu lúc 12:00".
- Khách xin đổi lịch ngay trên thẻ đó (cả trước ngày đến, khi tab Yêu cầu chưa mở): Nhận phòng sớm / Trả phòng muộn / Ở thêm đêm / Gửi hành lý, chọn giờ (mỗi 30 phút) hoặc số đêm + ghi chú. Trạng thái: **Đang chờ chủ nhà** → **Chủ nhà đã đồng ý · Giờ trả phòng mới 15:00 · Phí 200.000đ** / **Chủ nhà chưa thể đáp ứng** + lý do (đã dịch). Tab Yêu cầu có nút dẫn về thẻ này; nút cũ "Trả phòng muộn" (không có giờ) được bỏ.
- Host: nút **✅ Báo phòng đã sẵn sàng** (↺ để trở lại "đang dọn") trên thẻ nhà và trong hộp 👥 Khách, hiện từ ngày trước khi khách đến đến 6 giờ sau giờ nhận phòng. Trong hộp yêu cầu: khung **Đồng ý** (sửa giờ / số đêm, phí) / **Không được** (lý do). Đồng ý thì giờ lượt khách đổi ngay, mã cửa hiện theo giờ mới; nếu trùng lượt khách khác thì hỏi lại trước khi lưu.
- Telegram: tin "🗓 Stay change" với nút ✅ Accept / ❌ Decline (trùng lịch → "Accept anyway"); tin "🧹 Guest arriving today" với nút ✅ Room ready.
- Thông báo đẩy cho khách: phòng sẵn sàng ("bạn có thể vào từ 14:00" nếu còn sớm), chủ nhà đồng ý / không đồng ý. Bấm vào mở Trang chủ.

### Đợt C: đã làm
- `20261215000000_checkout.sql`: lượt khách có `checked_out_at`, `room_checked_at`, `room_check_ok`, `room_check_note` (ghi chú chỉ host thấy); yêu cầu loại `lost_item` với `decision.result` (found / sent / not_found); hàm `guest_check_out`, `guest_report_lost`, `host_lost_update`; link của khách dùng được phần này đến 7 ngày sau trả phòng (mã cửa, Wi-Fi vẫn ẩn sau 4 giờ). Không có tiền cọc.
- Host soạn **danh sách việc trước khi trả phòng** trong editor (🧳 Trả phòng, có nút "Dùng gợi ý"); danh sách được dịch cho khách như các nội dung khác.
- Khách, ngày trả phòng: "Trả phòng hôm nay lúc 12:00 · Trước khi đi:" + danh sách tích được + nút **Tôi đã trả phòng**. Sau đó: "Bạn đã trả phòng lúc 11:40. Cảm ơn bạn đã ở!" và "Chủ nhà đã kiểm tra phòng: mọi thứ ổn" (có thông báo đẩy).
- **Quên đồ?** sau khi trả phòng, trong 7 ngày: khách ghi món đồ và chỗ để → Đã báo → Đang tìm → Đã tìm thấy → Đã gửi lại / Không tìm thấy, kèm lời nhắn của host (đã dịch).
- Host: thẻ nhà và hộp 👥 Khách hiện "🧳 Khách đã trả phòng lúc 11:40" (hoặc "Đã qua giờ trả phòng") với nút **✅ Đã kiểm tra phòng, mọi thứ ổn** / **⚠️ Có vấn đề** (ghi chú riêng). Hộp yêu cầu: 4 nút trạng thái cho đồ bỏ quên + lời nhắn.
- Telegram: "🧳 Guest checked out" với nút ✅ Room checked, all good; "🔎 Lost item" với nút Looking / Found / Sent back / Not found.


## 21. Bổ sung từ guide book (so với bản PDF "LOCALIA HOME – Dong Son Guide Book")

Mục 1–8 trong danh sách so sánh. Không thêm số khẩn cấp (đã quyết định bỏ).

### Đã làm
- `20261216000000_guide_extras.sql`: cột `review_rating`, `review_note`, `reviewed_at` trên lượt khách; hàm `guest_review`; bucket riêng `guest-docs` + bảng `guest_documents` + `guest_doc_slot` (khách lấy chỗ tải lên, tối đa 10 ảnh/lượt, chỉ khi link đang mở) + policy storage (khách chỉ tải lên đúng chỗ được cấp trong 15 phút, host đọc / xoá thư mục của mình); `host_doc_counts`; `guest_stay_status` thêm `reviewRating`, `idDocs`; `guest_track` thêm sự kiện nearby `website` / `book`, info `email_host` / `social_host` / `map_house` / `review_link`.
1. **Đánh giá sau kỳ ở**: sau khi trả phòng (7 ngày), thẻ "Kỳ nghỉ của bạn" hỏi 1–5 sao. 5★ → nút tới các link đánh giá host nhập (⭐ Reviews: Airbnb, Google, Booking.com, Agoda, TripAdvisor). Dưới 5★ → ô góp ý "chỉ chủ nhà xem", tạo yêu cầu loại `feedback` (host trả lời được; Telegram "⭐ Guest feedback (private)"). Hộp 👥 Khách hiện số sao và góp ý.
2. **Tiện ích thiết yếu** (Nearby): loại mới `essentials` (cửa hàng tiện lợi, ATM, đổi tiền, nhà thuốc, phòng khám).
3. **Địa điểm**: thêm giờ mở cửa, trang web / Facebook, nhãn (Michelin, Chay…), được dịch (trừ link).
4. **Ưu đãi & quà**: 🎁 Quà cho khách (điều kiện số đêm, link tuỳ chọn; link riêng chỉ hiện quà đủ điều kiện, mã nhà hiện tất cả kèm "khi ở từ N đêm"); dải ưu đãi trên địa điểm; nút **Nhờ chủ nhà đặt chỗ** (bật theo từng địa điểm) tạo yêu cầu loại `book` (Telegram "📅 Booking request").
5. **Hồ sơ chủ nhà**: tên, ảnh, thương hiệu, email, website, Facebook, Instagram; hiện dưới lời chào và trong nút liên hệ; chung cho mọi chỗ ở (sửa một nơi → chép sang các nơi khác; chỗ ở mới lấy từ chỗ ở cũ).
6. **Good to know**: khối thông tin ngắn trong tab Hỏi đáp; 8 mẫu (ổ cắm, tiền, Grab, SIM, nước máy, qua đường, tiền boa, trả giá) bằng tiếng Anh / Việt; "Từ chỗ ở khác" dùng chung id như Nearby (sửa → chép sang).
7. **Ảnh hộ chiếu / CCCD** (đăng ký tạm trú): host bật trong 🪪; khách có link riêng gửi ảnh (thu nhỏ còn 1600 px JPEG trên máy) từ 24 giờ trước nhận phòng đến khi trả phòng. Chỉ host mở được (link ký 10 phút) trong 👥 Khách → 🪪; xoá từng ảnh / tất cả; app host tự xoá ảnh của lượt khách đã trả phòng quá 7 ngày (khi mở danh sách chỗ ở); xoá lượt khách thì xoá luôn ảnh.
8. **Vị trí nhà**: link Google Maps của nhà (nút "Bản đồ" cạnh địa chỉ) và "Cách đến đây" (từ sân bay, xe buýt…) dạng mục mở ra ở Trang chủ.

### Còn lại / giới hạn
- Ảnh giấy tờ chỉ bị xoá khi host mở app (Supabase không cho xoá file storage bằng SQL). Nếu cần chắc chắn, thêm một Edge Function chạy theo lịch.
- Không có icon thương hiệu Facebook / Instagram trong bộ Lucide: dùng icon chung.

## 22. Trang khách: sửa UI / UX sau khi xem trên điện thoại (390 px)

### Đã làm
1. Trang chủ: Wi-Fi, mã cửa, ngày giờ lên ngay dưới tên + địa chỉ; sau đó thẻ "Kỳ nghỉ của bạn"; lời chào và chủ nhà xuống dưới.
2. Số điện thoại gọi được từ SIM nước ngoài: số Việt Nam thành +84 (nút gọi của chủ nhà và địa điểm), hiện dạng "+84 901 234 567".
3. Nút điện thoại nổi: chỉ rung / toả sáng 3 lần rồi đứng yên, thu nhỏ khi khách cuộn; dòng "Showing: English" không đè nút, tự tắt sau 6 giây hoặc khi khách cuộn.
4. Tab Hỏi đáp không lặp lại Wi-Fi / mã cửa / ngày giờ (đã có ở Trang chủ).
5. Mục không có ảnh: dòng gọn (icon nhỏ, tên, số mục bên trong) thay cho ô lớn trống.
6. Chấm trên ảnh nhỏ hơn (32 px), nhãn nhỏ hơn.
7. Thẻ thông tin chính nổi bật (viền màu chủ đạo, bóng rõ hơn); thẻ phụ phẳng.
8. Thanh trên cùng chỉ hiện tên nhà khi tên lớn trên trang đã cuộn khuất.
9. Chữ xám đậm hơn (#697386) cho dễ đọc ngoài nắng.
10. Nearby: khoảng cách và giờ mở cửa trên một dòng, ô icon nhỏ hơn khi không có ảnh, mép phải hàng lọc mờ dần, icon ô tô cho "Đi lại"; demo Grab có nút Website.
11. Thẻ "Kỳ nghỉ của bạn": các nút đổi giờ gập lại thành một dòng "Cần đổi giờ?".
12. Nút "No water / hot water" đổi thành "Water problem" / "Sự cố nước" (6 ngôn ngữ); chỗ ở cũ được đổi khi host mở editor (lưu và dịch lại), trừ khi host đã tự đặt tên khác. Ô nút rộng hơn để nhãn hai chữ nằm trên một dòng.
13. Nội quy mẫu viết giờ theo kiểu tiếng Anh ("from 10 PM to 7 AM"). Giờ trong chữ host tự viết vẫn giữ nguyên.

## 23. Trang host: sắp xếp lại, icon thống nhất, hộp thoại riêng

### Đã làm
1. **Lỗi nhỏ trông ẩu**: số đếm không còn dính chữ ("House rules5" → nhãn tròn bên phải); thanh trên editor ở điện thoại chỉ còn icon (không đè nút quay lại); giờ dạng 24 h, ngày trước tháng, không có giây ("hôm nay 10:50", "8 Dec, 10:50") ở trang chủ, hộp yêu cầu; nút xoá chỗ ở chuyển lên góc thẻ, màu xám, hỏi lại bằng hộp thoại đỏ "Xoá".
2. **Editor, cột trái chia 4 nhóm** theo thứ tự một kỳ ở: **Nhà** (cây phòng / đồ vật lên đầu, Cài đặt chỗ ở, Bản dịch) · **Đón khách** (Thông tin nhanh, Lời chào & đường đến, Hồ sơ chủ nhà, Nội quy, Ảnh giấy tờ) · **Khi ở** (Hỏi đáp, Gần đây, Yêu cầu, Quà, Good to know) · **Rời đi** (Trả phòng, Đánh giá). Thanh nhóm dính trên đầu khi cuộn. Mọi mục cùng một kiểu: icon, tên, số đếm / dấu ✓, mũi tên. "Cài đặt chỗ ở" tách phần lời chào, bản đồ, cách đến, video sang nhóm Đón khách.
3. **Nhập / Xuất JSON** chuyển vào menu "⋯" trên thanh editor.
4. **Icon**: bỏ emoji trên toàn trang host, dùng cùng bộ icon nét (Lucide) với trang khách: nút, cây, chấm trên ảnh, hộp yêu cầu, khách, thống kê, bản dịch, chỉnh ảnh. Emoji host tự chọn cho nút yêu cầu vẫn giữ (cũng là emoji gửi Telegram); ô emoji đổi thành nút xem trước, bấm để đổi.
5. **Hộp thoại riêng** thay cho `alert` / `confirm` / `prompt` của trình duyệt (khoảng 35 chỗ): cùng kiểu chữ, nút rõ ("Xoá", "Huỷ đặt phòng", "Bỏ"), xoá thì màu đỏ; trên điện thoại hiện từ dưới lên. Esc / bấm ra ngoài = Huỷ.
6. Thẻ chỗ ở ở trang chủ: tên + mã + cập nhật; trạng thái khách mỗi thứ một dòng (khách đã trả phòng → nút kiểm phòng; khách đang ở; dọn phòng → nút "Phòng đã sẵn sàng"); hàng nút: Khách mới (cả hàng trên điện thoại), Khách, Sửa hướng dẫn, Thống kê.
7. Chữ Inter như trang khách.

## 24. Trang khách đơn giản hơn (khách phản hồi khó dùng)

### Vấn đề
Mỗi tính năng thêm vào đều chiếm chỗ: Trang chủ có khoảng 14 khối; 3 ô tìm kiếm; 4 cách liên hệ chủ nhà (nút gọi nổi, tab Yêu cầu, "Hỏi chủ nhà", nút đổi giờ); 3 cách xem phòng (ghim, danh sách, cây ☰); nhiều lời nhắc cùng lúc.

### Nguyên tắc
Mỗi việc một chỗ; Trang chủ chỉ hiện thứ cần cho lúc này, phần còn lại xuống dưới.

### Đã làm
1. **Thanh dưới: Trang chủ · Hỏi đáp · Xung quanh · Liên hệ.** Trang chủ đứng đầu. Tab Yêu cầu đổi thành **Liên hệ**: Gọi / Zalo / email ở trên cùng, rồi nút yêu cầu và chat. Bỏ nút điện thoại nổi. Với mã nhà / ngoài ngày ở, tab Liên hệ chỉ có Gọi / Zalo. (Xung quanh vẫn là tab riêng khi host có địa điểm, vì có bộ lọc riêng.)
2. **Trang chủ** theo thứ tự: tên, địa chỉ → Thông tin nhanh (Wi-Fi, mã cửa, ngày giờ) → thẻ Kỳ nghỉ → các phòng → "Cách đến đây" → lời chào + chủ nhà → quà → "đã dịch tự động".
   - "Cách đến đây" và video đường vào gộp thành **một khối gập**. Trước ngày nhận phòng: khối này lên ngay dưới thẻ Kỳ nghỉ và mở sẵn.
   - Câu hỏi chung của nhà chỉ nằm ở tab Hỏi đáp (không lặp ở Trang chủ).
   - Quà tách khỏi ô Thông tin nhanh, xuống cuối.
3. **Một ô tìm mỗi tab**: bỏ ô tìm giữa Trang chủ (còn nút Tìm trên thanh trên cùng).
4. **☰ trên điện thoại**: bỏ cây mục lục (danh sách phòng đã làm việc đó), chỉ còn Ngôn ngữ, Rời chỗ ở này, ghi chú quyền riêng tư. Màn hình rộng vẫn có cây bên trái.
5. Dưới ảnh nhà: dòng "Bấm vào chấm trên ảnh để xem chỗ đó có gì", tự ẩn sau lần đầu khách bấm chấm.
6. Trang host: chữ hướng dẫn đổi theo (nút gọi ở tab Liên hệ; "Hiện nút yêu cầu và chat cho khách (tab Liên hệ)").

### Chưa làm / nên làm tiếp
- Nhờ 3–5 người chưa dùng bao giờ làm 5 việc (Wi-Fi, mở cửa, máy giặt, xin khăn, trả phòng) để đo lại.
- Video hướng dẫn trong `media/` quay giao diện cũ (nút gọi nổi, tab Yêu cầu): cần quay lại.

## 25. Trang khách gọn hơn: ít chữ, nhiều hình (sau §24, vẫn thấy nhiều thông tin)

### Đã làm
1. **Phòng / đồ vật = ô vuông** (3 cột trên điện thoại, 4 cột màn hình rộng): có ảnh thì ảnh phủ kín ô, tên in trên ảnh; không ảnh thì icon + tên. Bỏ dòng "5 inside · 2 Q&A".
2. **Thông tin nhanh**: 2 ô cạnh nhau (Wi-Fi: mật khẩu to, tên mạng nhỏ; Mã cửa) có nút copy, và 1 dòng ngày giờ "Nhận → Trả".
3. **Lời chào + mô tả nhà + chủ nhà** gộp thành một dòng gập (ảnh + tên chủ nhà); bấm mới hiện chữ.
4. **Quà**: chip nhỏ thay cho khung.
5. **"Bấm vào chấm"**: chip nhỏ nằm trên ảnh, ẩn sau lần bấm đầu.
6. **Trang đồ vật**: "Xem vị trí trong …" thành nút ghim nhỏ cạnh tên.
7. **Hỏi đáp**: mỗi khu vực (và Nội quy, Good to know) là một nhóm gập có số đếm; "Câu hỏi thường gặp" mở sẵn; khi tìm thì mở hết. Câu hỏi là các dòng trong một thẻ, bỏ dòng phụ (tên đồ vật) trừ khi đang tìm.
8. **Xung quanh**: Chỉ đường / Gọi / Website thành nút icon tròn cạnh tên; mô tả 2 dòng (bấm để xem hết); bỏ địa chỉ (đã có nút chỉ đường) và dòng "Chủ nhà giới thiệu".
9. **Liên hệ**: bỏ câu giải thích dưới "Cần gì không?". Tiêu đề các tab cùng cỡ (22 px).

## 26. Tối ưu thêm cho trang khách

### Đã làm
1. **Tải nhanh hơn**: trang khách không còn dùng thư viện Supabase (`host-web/src/guestApi.ts`: gọi thẳng các hàm RPC và tải ảnh giấy tờ bằng `fetch`); nhà mẫu chỉ tải khi mở demo. JS phải tải: 459 KB → 205 KB (sau nén khoảng 130 KB → 62 KB). Trang host vẫn dùng `cloud.ts`.
2. **Tên trên ảnh không còn tràn ra mép**: khi tên phải lật lên trên chấm, độ dịch vào trong bị tính lại thành 0. Giờ đo lại từ đầu mỗi lần; tên cũng được đặt lại sau hiệu ứng phóng to.
3. **Trang chủ trên điện thoại**: thanh trên cùng nằm trong suốt trên ảnh nhà (nút tròn mờ), trở lại nền trắng khi cuộn qua tên nhà. Chip "Bấm vào chấm" chuyển xuống góc dưới bên trái ảnh.
4. **Thẻ Kỳ nghỉ** ngắn hơn: một dòng phụ ngắn ("Phòng đang được dọn"); bỏ nút "Cần đổi giờ?" khỏi Trang chủ, khách xin đổi giờ từ tab Liên hệ (nút đó mở các lựa chọn ngay trên thẻ).


## 27. Trang khách: một hệ thiết kế, chuyên nghiệp hơn (đánh giá khắt khe)
- `viewer/system.css` (nạp cuối): một kiểu thẻ duy nhất (nền trắng, viền 1px, bo 14, không đổ bóng), cỡ chữ tiêu đề cố định, nhãn mục chữ hoa nhỏ, chữ tối thiểu 12px, vùng chạm ≥ 40px (dùng ::before để nới), nhãn chấm trên ảnh nền kính tối.
- Ảnh: ảnh mờ hiện trước rồi rõ dần (`--ph` = ảnh nhỏ, thêm lớp `in` khi tải xong); thêm cỡ 640 (320/640/1280/2560).
- Màn chờ dạng khung xương trong guest.html thay cho chữ "Loading".
- Trang chủ: ô có ảnh cho chỗ có ảnh, hàng chip cho chỗ không có ảnh; dòng thương hiệu host dưới tên nhà.
- Tìm kiếm: Wi-Fi/mã cửa/giờ nhận-trả phòng hiện trên cùng, có nút chép; dòng phụ không lặp lại tên.
- Báo sự cố khẩn: chạm một lần là gửi ngay; chỉ mở bảng soạn khi lỗi hoặc đang xem thử.
- Màn rộng (≥ 900px): thanh tab chuyển lên trên, ảnh giới hạn chiều cao, ô 4 cột, nội dung cột đọc 720px.

## 28. Trang host: soi kỹ như trang khách
- Phím Esc đóng hộp thoại trên cùng (qua nút đóng của nó, để phần dọn dẹp vẫn chạy).
- Điện thoại: nút trên thẻ nhà không còn xuống dòng; "Thống kê" ở đầu trang chỉ còn biểu tượng; trạng thái lưu chỉ còn dấu ✓.
- Thống kê: đoạn giải thích dài gấp lại sau một dòng "Chỉ có số tổng… Không bán, không chia sẻ."
- Nút "+ Khách mới" dùng biểu tượng như mọi nút khác; email trên thanh đầu căn giữa; nút gọi khách có khoảng cách biểu tượng–số.
- Trang khách màn rộng: bỏ thanh trống trên ảnh nhà, nút tìm/menu nổi trên ảnh như ở điện thoại.

## 29. Tab Liên hệ đẹp hơn
- Một thẻ chủ nhà ở đầu: ảnh (hoặc chữ cái đầu), tên, "Chủ nhà của bạn · thương hiệu", số điện thoại; ba nút đều nhau Gọi · Zalo · Nhắn tin (Nhắn tin = hỏi chủ nhà, thay cho nút xanh lớn bên dưới). E-mail, web, Facebook, Instagram thành chip nhỏ dưới thẻ.
- Bỏ tiêu đề "Liên hệ chủ nhà" và "Cần gì không?": thẻ chủ nhà đã nói rõ.
- "Có gì không hoạt động?" / "Yêu cầu": nhãn mục chữ hoa nhỏ; các nút thành ô biểu tượng tròn, 4 cột, chữ dưới biểu tượng (sự cố: nền đỏ nhạt).
- Khi khách không gửi yêu cầu được (mã nhà, ngoài ngày ở): chỉ thẻ chủ nhà, không có Nhắn tin.

## 30. Vận hành nhiều nhà: Hôm nay, khách quen (CRM), đồng bộ lịch, nhóm
Đánh giá trước khi làm: chăm khách 7,5/10, quản lý nhiều nhà 5,5/10, CRM 2,5/10. Làm cả 6 mục:
1. **Hôm nay**: một màn cho mọi nhà (đến / đi / đang ở / yêu cầu mở; cần làm: yêu cầu, phòng cần dọn / kiểm tra, link chưa gửi; khách đến hôm nay–mai, đi hôm nay). Nút báo phòng sẵn sàng / kiểm tra phòng chuyển hết vào đây (thẻ nhà chỉ còn một dòng ai đang ở).
2. **Đồng bộ lịch iCal** (function `ical`, cron 30 phút): đặt phòng mới → khách có mã riêng; đổi ngày → cập nhật; huỷ → xoá (chỉ tương lai); trùng ngày → bỏ qua; host xoá → không thêm lại. Bộ đọc trong `_shared/ical.ts`, có kiểm tra tự động (`tests/ical.test.ts`).
3. **Khách quen**: nhận ra qua 9 số cuối của điện thoại (≥ 8 số); hồ sơ khách (các lần ở ở mọi nhà, sao, ghi chú riêng), ghi chú từng lượt ở, "Xóa dữ liệu khách này"; tự xoá 24 tháng sau lần ở cuối; privacy.html ghi rõ.
4. **Câu trả lời nhanh** tự sửa (theo tài khoản) + **giờ nghỉ** (hồ sơ chủ nhà, chép sang mọi nhà): khách thấy giờ chủ nhà trả lời lại. Không có tin trả lời tự động giả danh chủ nhà.
5. **Tin nhắn tự động**: web push theo mốc (ngày đến 9:00, tối trước trả phòng 19:00, 2 giờ sau trả phòng). Vòng đánh giá đã có từ §21 (5★ → đánh giá công khai, < 5★ → góp ý riêng + Telegram). Link riêng không gửi tự động được (không có kênh Zalo/SMS): Hôm nay nhắc gửi, gửi xong tự đánh dấu.
6. **Nhóm**: mời bằng email, `team_owner()` trong mọi quyền truy cập (lượt khách, yêu cầu, tin nhắn, ảnh giấy tờ, Telegram); nhân viên không sửa hướng dẫn / thống kê / xoá nhà / nhóm / đồng bộ lịch.
Cần làm trên cloud: chạy `20261219000000_team_crm.sql`, deploy `ical`, deploy lại `push` và `telegram`, thêm `ical_function_url`.
