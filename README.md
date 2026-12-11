# Take Care App

Hướng dẫn sử dụng chỗ lưu trú dạng **cây**: ảnh toàn cảnh ngôi nhà → các phòng → đồ vật (TV, tủ lạnh, máy giặt…) → từng điểm trên đồ vật (nút bấm, ngăn bột giặt…).
Mỗi mục có tối đa 6 ảnh thường (6 "view"), các ghim trên ảnh trỏ xuống mục con, kèm mô tả và FAQ. Khách bấm vào ghim thì ảnh phóng to (zoom in) vào mục đó.
Khách còn có phần **🛎 Requests**: bấm 1 nút để xin nước, khăn tắm, báo mất điện…, hoặc hỏi host. Mỗi yêu cầu là 1 cuộc chat có trạng thái (Sent → Seen → In progress → Done). Host nhận ngay trên web/app và qua **Telegram**.
Host đăng nhập trên **web** hoặc trong **app** để soạn nội dung. Dữ liệu lưu trên Supabase nên web và app luôn giống nhau.

```
take_care_app/
├─ shared/      dùng chung: kiểu dữ liệu (cây entity), mẫu câu hỏi, nhà mẫu
├─ host-web/    web: trang host (đăng nhập, My stays, trình chỉnh sửa) + trang khách guest.html
├─ guest-app/   app Expo: khách nhập mã/quét QR (mở trang khách bên trong app); "I'm a host" mở trang host
└─ supabase/    database, quyền truy cập, nơi lưu ảnh/video (migrations/)
```

## 1. Tạo Supabase (một lần)
1. Tạo project tại https://supabase.com (gói Free).
2. **SQL Editor** → lần lượt dán và **Run** từng file trong `supabase/migrations/` theo thứ tự tên:
   - `20261206000000_init.sql` (bảng, quyền truy cập)
   - `20261207000000_v2_media.sql` (nơi lưu ảnh thường và video cho bản v2)
   - `20261208000000_requests.sql` (yêu cầu của khách, chat, Telegram)
   - `20261209000000_i18n.sql` (nhiều ngôn ngữ: bản dịch, bộ nhớ dịch, dịch chat)
   - `20261210000000_stay_dates.sql` (ngày nhận/trả phòng: khách chỉ thấy mã cửa, mật khẩu Wi-Fi và gửi được yêu cầu từ 24 giờ trước nhận phòng đến 4 giờ sau trả phòng)
   - `20261211000000_bookings.sql` (lượt khách: mỗi khách một mã riêng; mã nhà chỉ mở phần hướng dẫn)
   - `20261212000000_stats.sql` (thống kê cho host: khách xem / bấm gì, tìm gì mà không thấy; chỉ lưu số tổng theo ngày)
   - `20261213000000_request_care.sql` (sự cố, thời gian dự kiến, khách xác nhận "ổn / vẫn chưa được", nhắc host qua Telegram, thông báo đẩy cho khách). Trước khi chạy: **Database → Extensions → bật `pg_cron`** (để nhắc host)
   - `20261214000000_stay_care.sql` (lúc khách đến: "Phòng đang được dọn → Phòng đã sẵn sàng", đếm ngược, xin nhận phòng sớm / trả phòng muộn / ở thêm đêm / gửi hành lý; host đồng ý thì giờ của lượt khách tự đổi). Sau khi chạy file này, **deploy lại** hai function `telegram` và `push` (lệnh ở mục 4 và 5)
   - `20261215000000_checkout.sql` (trả phòng: danh sách việc trước khi đi, nút "Tôi đã trả phòng", host kiểm tra phòng, đồ bỏ quên trong 7 ngày). Sau khi chạy, **deploy lại** `telegram` và `push`
   - `20261216000000_guide_extras.sql` (bổ sung từ guide book: khách chấm sao sau khi trả phòng (5★ → link Airbnb/Google/Booking, ít hơn → góp ý riêng cho host), ảnh hộ chiếu / CCCD để đăng ký tạm trú (bucket riêng `guest-docs`, chỉ host xem, tự xoá 7 ngày sau trả phòng), thống kê mới). Sau khi chạy, **deploy lại** `telegram` và `translate`
   - `20261217000000_stats_guests.sql` (thống kê đếm theo khách thay vì theo ngày; ghi lúc khách mở link riêng lần đầu, để host thấy "7/9 khách đã mở link, 5 khách mở trước khi đến")
   - `20261218000000_stats_privacy.sql` (thống kê chỉ còn số tổng: bỏ cột `opened_at` trên lượt khách, host không còn biết *khách nào* đã mở link; không lưu từ khóa giống số điện thoại / email, từ khóa chỉ hiện khi có từ 2 khách tìm; host chỉ đọc qua `host_stats`; lưu 6 tháng thay vì 13)
   - `20261219000000_team_crm.sql` (nhóm: lễ tân / dọn phòng / đồng quản lý mời bằng email; khách quen nhận ra qua số điện thoại, ghi chú riêng về khách và từng lượt ở, tự xoá 24 tháng sau lần ở cuối; đồng bộ lịch iCal từ Airbnb / Booking.com mỗi 30 phút; thông báo đẩy tự động theo mốc: ngày đến, tối trước khi trả phòng, sau khi trả phòng). Sau khi chạy: **deploy `ical`, deploy lại `push` và `telegram`** (mục "Hôm nay, khách quen, đồng bộ lịch, nhóm")
3. **Authentication → URL Configuration**: Site URL = địa chỉ web host; Redirect URLs thêm địa chỉ đó và `http://localhost:5173/`.
4. Thử nghiệm chưa có SMTP riêng: **Authentication → Sign In / Providers → Email** → tắt **Confirm email**.
5. Điền Project URL + publishable key vào `host-web/.env.production` và `guest-app/.env`. Hai giá trị này được phép công khai.

## 2. Chạy web trên máy
```
cd host-web
npm install
npm run dev
```
- Host: http://localhost:5173/ → **+ New stay** → thêm ảnh toàn cảnh → bấm lên ảnh để ghim phòng → mở phòng, thêm ảnh, ghim đồ vật…
- Khách: http://localhost:5173/guest.html?code=MÃ (hoặc `?demo` để xem nhà mẫu)

## 3. Chạy app
```
cd guest-app
npm install
npx expo start
```
Quét QR bằng **Expo Go**. App mở trang khách đã đưa lên GitHub Pages (`EXPO_PUBLIC_HOST_WEB_URL`), nên sửa web xong là app có ngay, không cần build lại app.

## 4. GitHub Pages
Repo → **Settings → Pages → Source: GitHub Actions**. Mỗi lần push lên `main`, web tự build và đưa lên `https://<tài-khoản>.github.io/<tên-repo>/`.

## Ảnh, video và tốc độ
- Ảnh thường bất kỳ (JPG/PNG/HEIC đã chuyển sang JPG). Mỗi ảnh được thu nhỏ ngay trên máy host thành 3 cỡ (320, 1280, 2560 px, WebP). Khách chỉ tải cỡ vừa màn hình; cỡ lớn chỉ tải khi phóng to ảnh.
- Tên file không bao giờ đổi, cache 1 năm, cộng thêm service worker. Mở lại một view đã xem thì không tải lại gì.
- Dữ liệu căn nhà được lưu trên máy khách: mở lại hiện ngay bản cũ, rồi cập nhật nếu host có sửa.
- Đường vào nhà: 1 video tùy chọn, tải file lên (tối đa 50 MB) hoặc dán link YouTube. Video chỉ tải khi khách bấm xem.
- Gói Free của Supabase: 1 GB lưu trữ, 5 GB băng thông/tháng.

## Yêu cầu của khách và Telegram
- Khách không đăng nhập: mỗi máy có 1 mã bí mật, chỉ thấy yêu cầu của mình. Tối đa 5 yêu cầu đang mở mỗi máy, 30 tin/giờ.
- Host: nút **🛎 Requests** (có số đỏ) ở My stays và trong trình chỉnh sửa. Mở yêu cầu thì khách thấy **Seen**; bấm **In progress** / **Done** hoặc trả lời.
- Mẫu nút yêu cầu: Stay settings → **🛎 Guest requests** (bật/tắt, sửa, thêm).
- Telegram: 1 bot chung (@MessageforHostbot). Mỗi host bấm **🔔 Notifications → Connect Telegram → Start** một lần. Trong Telegram: bấm In progress / Done, hoặc reply tin nhắn để trả lời khách.
- Phần chạy Telegram nằm ở `supabase/functions/telegram`. Đưa lên Supabase (một lần):
  ```
  npx supabase functions deploy telegram --project-ref <project-ref> --no-verify-jwt
  npx supabase secrets set --project-ref <project-ref> TELEGRAM_BOT_TOKEN=… TELEGRAM_WEBHOOK_SECRET=… INTERNAL_SECRET=… HOST_WEB_URL=https://<tài-khoản>.github.io/<repo>/
  ```
  Trong SQL Editor, cho database biết địa chỉ function:
  ```sql
  insert into private.settings values
    ('telegram_function_url', 'https://<project-ref>.supabase.co/functions/v1/telegram'),
    ('internal_secret', '<INTERNAL_SECRET>');
  ```
  Báo Telegram gửi tin tới function: mở `https://api.telegram.org/bot<TOKEN>/setWebhook?url=<địa chỉ function>&secret_token=<TELEGRAM_WEBHOOK_SECRET>`.
- Token bot và các secret **không** để trong git.

### Sự cố, thời gian dự kiến, nhắc host, thông báo cho khách
- Nút có 🚨 (mặc định: điện, nước, Wi-Fi, điều hòa) là **sự cố**: khách thấy màu đỏ trong tab Liên hệ; host thấy ở đầu hộp yêu cầu và trong Telegram (🚨 Problem reported). Đổi trong 🛎 Guest requests.
- Host chọn **thời gian dự kiến** (15 phút / 30 phút / 1 giờ / hoặc lúc mấy giờ) trong hộp yêu cầu hoặc bằng nút ⏱ trong Telegram. Khách thấy "Chủ nhà sẽ xử lý xong trước 14:35".
- Host bấm **Done** → khách được hỏi **"Mọi thứ ổn chưa?"** (trong 24 giờ). "Vẫn chưa được" thì yêu cầu mở lại và host được báo như một tin nhắn mới.
- **Nhắc host** qua Telegram (cần `pg_cron`): sự cố chưa xem sau 10 phút, yêu cầu thường sau 30 phút, và khi đã quá thời gian dự kiến. Chỉ nhắc host, khách không thấy gì thêm.
- **Thông báo đẩy cho khách** (web push, miễn phí) khi host xem / xử lý / xong / nhắn. Android dùng được ngay trong trình duyệt; iPhone cần "Thêm vào MH chính" (trang tự hướng dẫn). Trong app Expo chưa có (cần tài khoản Expo/EAS). Cài một lần:
  ```
  npx web-push generate-vapid-keys
  npx supabase functions deploy push --project-ref <project-ref> --no-verify-jwt
  npx supabase secrets set --project-ref <project-ref> VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:<email của bạn>
  ```
  Thêm `VITE_VAPID_PUBLIC_KEY=<public key>` vào `host-web/.env.production` (khóa công khai, được phép để trong git). Trong SQL Editor:
  ```sql
  insert into private.settings values ('push_function_url', 'https://<project-ref>.supabase.co/functions/v1/push');
  ```
  Chưa cài thì mọi thứ khác vẫn chạy, chỉ là khách không nhận thông báo khi đã đóng trang.
- Telegram function có thay đổi (nút ⏱, 🚨, nhắc host): cần deploy lại `telegram`.

## Hôm nay, khách quen, đồng bộ lịch, nhóm
- **Hôm nay** (đầu trang Chỗ ở của tôi): mọi nhà trên một màn: số khách đến / đi / đang ở / yêu cầu đang mở; **Cần làm**: yêu cầu đang mở (sự cố trước), phòng cần báo sẵn sàng, phòng cần kiểm tra sau trả phòng, khách sắp đến (≤ 3 ngày) mà chưa gửi link; rồi danh sách khách đến (hôm nay, ngày mai) và đi hôm nay.
- **Khách quen**: cùng số điện thoại (8 số trở lên, so 9 số cuối) = cùng một khách ở mọi nhà. Danh sách khách hiện "Khách quen · lần 3"; bấm tên khách → hồ sơ: các lần ở, sao, ghi chú riêng về khách, nút "Xóa dữ liệu khách này". Mỗi lượt ở có thêm ghi chú riêng. Lượt ở và ghi chú tự xoá 24 tháng sau lần ở cuối (cron hằng ngày).
- **Đồng bộ lịch** (Khách → "Đồng bộ với Airbnb, Booking.com…"): dán link iCal (.ics) của nhà. Mỗi 30 phút, đặt phòng mới thành khách có link riêng (giờ nhận/trả = giờ thường của nhà; tên trống nếu lịch không có, ghi chú = nguồn + link đặt phòng + 4 số cuối điện thoại của Airbnb); đổi ngày thì cập nhật; đặt phòng tương lai biến khỏi lịch (huỷ) thì xoá; trùng ngày với khách đã có thì bỏ qua (khi Airbnb và Booking đồng bộ chéo); khách host đã xoá thì không thêm lại. Ngày "Airbnb (Not available)" / "Blocked" không phải khách. Cài một lần:
  ```
  npx supabase functions deploy ical --project-ref <project-ref>
  ```
  ```sql
  insert into private.settings values ('ical_function_url', 'https://<project-ref>.supabase.co/functions/v1/ical')
  on conflict (key) do update set value = excluded.value;
  ```
  (`ical` cần JWT khi host bấm "Đồng bộ ngay"; cron gọi bằng `x-internal-secret` giống `push`.)
- **Tin nhắn tự động** (web push, khách đã bật thông báo): ngày đến từ 9:00 "Chào mừng, nhận phòng từ 14:00…", tối trước ngày trả phòng từ 19:00 "Ngày mai trả phòng lúc 11:00…", 2 giờ sau trả phòng "Cảm ơn… kỳ nghỉ thế nào?" (mở trang chấm sao: 5★ → link đánh giá công khai, ít hơn → góp ý riêng cho host). Link riêng thì host vẫn tự gửi (Zalo / tin nhắn): Hôm nay nhắc khách nào chưa được gửi.
- **Nhóm** (nút Nhóm): host mời bằng email; người đó tạo tài khoản / đăng nhập bằng email ấy là vào nhóm. Nhân viên thấy chỗ ở, khách, yêu cầu, ảnh giấy tờ; báo phòng sẵn sàng, trả lời khách, kết nối Telegram riêng (nhận mọi thông báo của host). Không sửa hướng dẫn, không xem thống kê, không xoá chỗ ở, không quản lý nhóm, không đồng bộ lịch. Một tài khoản nhân viên chỉ thuộc một nhóm và không có chỗ ở riêng.
- **Câu trả lời nhanh** trong hộp yêu cầu: bấm ✎ để sửa (mỗi dòng một câu, tối đa 12), lưu theo tài khoản.
- **Giờ nghỉ** (Hướng dẫn → Chủ nhà): ví dụ 22:00 → 07:00. Trong giờ đó, thẻ chủ nhà ở tab Liên hệ hiện "Trả lời từ 7:00", và khách vừa nhắn thấy "Chủ nhà đang nghỉ, sẽ trả lời từ 7:00. Việc khẩn xin gọi điện."
- Kiểm tra tự động (bộ đọc iCal): `cd host-web && npm test`.

## Nhiều ngôn ngữ
- Host chọn **English / Tiếng Việt** ở lần đăng nhập đầu (nút 🌐 ở My stays để đổi). Trang host theo ngôn ngữ đó; nhà mới được soạn bằng ngôn ngữ đó.
- Khách không phải chọn ngôn ngữ: lần đầu mở, trang theo ngôn ngữ của điện thoại (nếu là 1 trong 6 thứ tiếng: Tiếng Việt, English, 中文, 한국어, 日本語, Français; không thì English) và hiện một lần dòng nhắc "Đang hiển thị: … · Đổi". Đổi bất cứ lúc nào ở ☰ → Ngôn ngữ.
- Chữ cố định của app được dịch sẵn trong code (`shared/guestText.ts`, `host-web/src/hostText.ts`); nên nhờ người bản xứ đọc lại.
- Chữ host viết được dịch máy (Google Cloud Translation) **một lần rồi lưu** (bảng `translation_cache`, dùng chung cho mọi nhà). Khách không bao giờ làm phát sinh lượt dịch.
  - Chỉ câu mới hoặc vừa sửa mới được dịch, khoảng 30 giây sau khi host ngừng gõ, khi rời trình chỉnh sửa, hoặc khi bấm **Dịch ngay**.
  - Trình chỉnh sửa có bảng **🌐 Translations**: xem thử từng thứ tiếng, sửa tay bản dịch.
  - Chữ trong dấu `` ` `` (mật khẩu, mã khóa) không bị dịch; khách thấy ô có nút Copy.
- Chat: mỗi tin dịch một lần sang tiếng của người đọc, hiện cả bản dịch và bản gốc (cả trong Telegram).
- **Chưa có key Google**: mọi thứ vẫn chạy, khách thấy nguyên văn host viết. Có key thì những câu chưa dịch sẽ được dịch ở lần sửa kế tiếp (hoặc bấm Dịch ngay).
- Đưa phần dịch lên Supabase (một lần):
  ```
  npx supabase functions deploy translate --project-ref <project-ref> --no-verify-jwt
  ```
  Trong SQL Editor:
  ```sql
  insert into private.settings values ('translate_function_url', 'https://<project-ref>.supabase.co/functions/v1/translate');
  ```
  Khi có key Google:
  ```
  npx supabase secrets set --project-ref <project-ref> GOOGLE_TRANSLATE_KEY=…
  ```
  Giới hạn mặc định 450.000 ký tự/tháng (dưới mức miễn phí 500.000). Đổi bằng secret `TRANSLATE_MONTHLY_LIMIT`.

## Chỉnh ảnh, cây mục lục, tab Hỏi đáp
- Chọn ảnh xong, host thấy màn hình **Chỉnh ảnh** (chạy ngay trên máy, không AI, không thêm gì vào ảnh):
  - Tầng 1 *Trông rộng hơn*: sửa méo ống kính, nắn thẳng tường, làm sáng góc tối.
  - Tầng 2 *Ánh sáng*: độ sáng, tương phản, độ ấm, nút Tự động.
  - Giữ nút 👁 để so với ảnh gốc; **Dùng ảnh gốc** để bỏ qua.
- Khách: cây mục lục luôn hiện bên trái trên màn hình rộng. Trên điện thoại không có cây (danh sách phòng ở Trang chủ thay cho nó); ☰ chỉ còn Ngôn ngữ, Rời chỗ ở này và ghi chú quyền riêng tư.
- Thanh dưới: **Trang chủ · Hỏi đáp · Xung quanh · Liên hệ** (Xung quanh chỉ khi host có địa điểm). Tab Hỏi đáp gom mọi câu hỏi theo khu vực, có ô tìm, nút *Xem trên ảnh* và *Hỏi chủ nhà*. Host bấm ☆ cạnh câu hỏi để đưa nó lên đầu tab.
- Host soạn FAQ ở mục **❓ Hỏi đáp** (cột trái): tạo câu hỏi riêng, rồi tùy chọn **Gán vào** một khu vực/đồ vật. Câu đã gán có nút *Xem trên ảnh* dẫn tới đúng đồ vật; câu không gán nằm ở nhóm *Chung*. Vẫn thêm được câu hỏi ngay trong từng đồ vật như trước.

## Giao diện khách
- Một bộ biểu tượng nét đơn (Lucide, giấy phép ISC) thay cho emoji, nên trông giống nhau trên mọi máy. Nút yêu cầu do host tự thêm vẫn dùng emoji host chọn.
- Font Inter (đi kèm web, có đủ dấu tiếng Việt; chữ Hoa/Hàn/Nhật dùng font của máy).
- **Màu trang khách**: Stay settings → chọn 1 trong 8 màu hoặc màu bất kỳ. Nút, ghim, chỗ đang chọn đổi theo màu đó; màu quá sáng được tự làm đậm để chữ trắng vẫn dễ đọc.
- Tên trên ảnh tự tránh mép ảnh và tránh đè nhau; không đủ chỗ thì ẩn tên (bấm vào ghim vẫn mở được).
- Thanh trên cùng: nút quay lại, tên nơi đang xem (dòng nhỏ: nằm trong đâu), Tìm, ☰. Ngôn ngữ và "Rời chỗ ở này" ở cuối ngăn ☰.
- Chỉ dùng màn hình dọc: app và web đã cài (PWA) khóa dọc; trên trình duyệt, xoay ngang điện thoại sẽ hiện lời nhắc xoay dọc.

## Thông tin nhanh và nút gọi chủ nhà
- Host điền ở mục **Thông tin nhanh** (cột trái trình chỉnh sửa): Wi-Fi (tên, mật khẩu), mã cửa, giờ nhận/trả phòng, số điện thoại, Zalo, ghi chú ngắn.
- Khách thấy ô này ở đầu Trang chủ và đầu tab Hỏi đáp: nút copy cho Wi-Fi/mã cửa, giờ theo cách viết của khách (14:00 / 2:00 PM). Ghi chú được dịch như chữ khác.
- Số điện thoại, Zalo, email nằm ở **đầu tab Liên hệ** (nút Gọi / Zalo lớn), ngay trên các nút yêu cầu và chat. Đây là chỗ duy nhất để liên hệ host. Mã nhà hoặc ngoài ngày ở: tab Liên hệ chỉ có Gọi / Zalo. Host không điền gì và tắt yêu cầu thì không có tab.

## Khi không có mạng
- Trang khách (bản build, qua https) có service worker (`host-web/public/sw.js`): lần mở có mạng sẽ lưu trang, và tải sẵn **ảnh nhà + ảnh các phòng** (chỉ làm lại khi ảnh phòng đổi). Trang báo "Đã lưu để dùng khi không có mạng".
- Mất mạng: trang vẫn mở, hiện thanh "Bạn đang không có mạng…", xem được các phòng. Ảnh đồ vật bên trong chưa xem thì không có.
- Yêu cầu / tin nhắn gửi lúc mất mạng được giữ trên máy ("Chờ có mạng") và tự gửi khi có mạng lại.

## Đồng bộ web ↔ app
- Tự lưu sau mỗi lần sửa (khoảng 1 giây).
- Nếu cùng một căn nhà đang được sửa ở hai nơi, nơi lưu sau sẽ được báo "changed on another device" và tải lại bản mới nhất, không ghi đè mất dữ liệu.
- Dữ liệu 360 cũ (v1) được tự chuyển sang dạng cây khi mở.
