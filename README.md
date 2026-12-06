# Take Care App

Tour 360° cho chỗ lưu trú. Khách đi quanh nhà bằng mũi tên, xem đường từ ngoài đường vào tới cửa, bấm vào đồ vật (điều khiển, máy giặt...) hoặc tìm câu hỏi để xem câu trả lời.
Host đăng nhập trên **web** hoặc trong **app**, tải ảnh 360 lên và soạn nội dung. Dữ liệu lưu trên Supabase nên web và app luôn giống nhau.

```
take_care_app/
├─ shared/      dùng chung: kiểu dữ liệu, FAQ mẫu, nhà mẫu, viewer 360 cho khách
├─ host-web/    web: trang host (đăng nhập, My stays, trình chỉnh sửa) + trang khách guest.html
├─ guest-app/   app Expo (iOS + Android): khách nhập mã/quét QR; nút "I'm a host" mở trang host trong app
└─ supabase/    database, quyền truy cập, nơi lưu ảnh (migrations/)
```

## 1. Tạo Supabase (một lần)
1. Tạo tài khoản và project tại https://supabase.com (gói Free).
2. **SQL Editor** → dán toàn bộ file `supabase/migrations/20261206000000_init.sql` → **Run**.
3. **Authentication → URL Configuration**:
   - Site URL: địa chỉ web host, ví dụ `https://<tài-khoản>.github.io/take-care-app/`
   - Redirect URLs: thêm địa chỉ đó và `http://localhost:5173/`
4. **Project Settings → API**: chép **Project URL** và **anon public key**. Hai giá trị này được phép công khai; quyền truy cập do database kiểm soát.

## 2. Chạy web trên máy
```
cd host-web
copy .env.example .env.local      (rồi điền 2 giá trị Supabase)
npm install
npm run dev
```
- Host: http://localhost:5173/ (tạo tài khoản → **+ New stay** → thêm ảnh 360 → mũi tên, đồ vật, FAQ). Mọi thay đổi tự lưu.
- Khách: http://localhost:5173/guest.html?code=MÃ

## 3. Chạy app
```
cd guest-app
copy .env.example .env.local      (điền Supabase + địa chỉ web host)
npm install
npx expo start
```
Quét QR bằng **Expo Go**.
- Khách: nhập mã căn nhà hoặc quét QR mà host chia sẻ.
- Host: bấm **I'm a host**, đăng nhập bằng cùng tài khoản; thấy đúng các căn nhà như trên web.

## 4. Đưa web lên GitHub Pages
- Repo → **Settings → Pages → Source: GitHub Actions**.
- Repo → **Settings → Secrets and variables → Actions → Variables**: thêm `SUPABASE_URL` và `SUPABASE_ANON_KEY`.
- Mỗi lần push lên `main`, web tự build và đưa lên `https://<tài-khoản>.github.io/<tên-repo>/`.

## Đồng bộ web ↔ app
- Dữ liệu lưu trên Supabase, tự lưu sau mỗi lần sửa (khoảng 1 giây).
- Nếu cùng một căn nhà đang được sửa ở hai nơi, nơi lưu sau sẽ được báo "changed on another device" và tải lại bản mới nhất, nên không bị ghi đè mất dữ liệu.
- Mã căn nhà là duy nhất trên toàn hệ thống. Khách chỉ đọc được căn nhà khi biết mã, không xem được danh sách.

## Ảnh 360
- Định dạng equirectangular (rộng gấp đôi cao), ví dụ ảnh JPG từ Ricoh Theta hoặc Insta360.
- Ảnh rộng hơn 8192 px sẽ tự thu nhỏ trước khi tải lên, vì nhiều điện thoại không hiển thị được ảnh quá lớn.
- Tối đa 50 MB mỗi ảnh. Gói Free của Supabase có 1 GB lưu trữ.
