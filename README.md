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

## Đồng bộ web ↔ app
- Tự lưu sau mỗi lần sửa (khoảng 1 giây).
- Nếu cùng một căn nhà đang được sửa ở hai nơi, nơi lưu sau sẽ được báo "changed on another device" và tải lại bản mới nhất, không ghi đè mất dữ liệu.
- Dữ liệu 360 cũ (v1) được tự chuyển sang dạng cây khi mở.
