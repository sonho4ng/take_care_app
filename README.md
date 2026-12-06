# Take Care App

Tour 360° cho chỗ lưu trú: khách đi quanh nhà bằng mũi tên, xem đường từ ngoài đường vào cửa, bấm vào đồ vật (điều khiển, máy giặt...) hoặc tìm câu hỏi để biết câu trả lời.

```
take_care_app/
├─ shared/        dùng chung: kiểu dữ liệu, FAQ mẫu, nhà mẫu, viewer 360 cho khách
├─ host-web/      web cho host (máy tính): dựng tour, ghim đồ vật, viết FAQ
└─ guest-app/     app cho khách (Expo, iOS + Android)
```

## Chạy web cho host
```
cd host-web
npm install
npm run dev
```
Mở http://localhost:5173

- **Places**: thêm ảnh 360 (dán URL ảnh equirectangular). Ảnh đầu tiên là nơi khách bắt đầu.
- **➜ Add arrow to**: chọn phòng đích, rồi bấm lên ảnh chỗ đặt mũi tên.
- **📍 Add object**: chọn loại đồ vật, rồi bấm lên đồ vật trong ảnh. Câu hỏi mẫu của loại đó được thêm tự động, host sửa lại câu trả lời.
- **Way-in routes**: các bước từ ngoài đường vào cửa nhà.
- **👁 Guest preview**: xem đúng như khách thấy.
- Dữ liệu tự lưu trong trình duyệt. **Export JSON** để lấy file.

## Chạy app cho khách
```
cd guest-app
npm install
npx expo start
```
Quét QR bằng app **Expo Go** trên điện thoại, rồi bấm "Try the demo stay" (hoặc nhập mã `DEMO`).

Khách mở một căn nhà bằng cách:
- nhập mã căn nhà, hoặc
- quét QR chứa mã, hoặc quét QR chứa **URL tới file JSON** đã export từ web host (cách tạm thời cho tới khi có backend).

## Chưa làm (giai đoạn 3)
- Backend + đăng nhập host, lưu nhiều căn nhà, tải ảnh 360 lên server. Hiện tại ảnh phải là URL có sẵn trên mạng.
- Gán mã căn nhà → dữ liệu trên server (`API_URL` trong `guest-app/src/loadProperty.ts`).
- Tạo QR cho từng căn nhà trong web host.

## Đưa lên mạng (GitHub Pages)
Mỗi lần push lên nhánh `main`, GitHub Actions tự build `host-web` và đưa lên
`https://<tài-khoản>.github.io/<tên-repo>/`:
- Host (máy tính): `https://<tài-khoản>.github.io/<tên-repo>/`
- Khách (điện thoại): `https://<tài-khoản>.github.io/<tên-repo>/guest.html?code=MÃ`

Bật một lần: repo → **Settings → Pages → Source: GitHub Actions**.

### Đưa dữ liệu căn nhà tới khách (chưa có backend)
Trên web host bấm **📤 Share with guests**:
- **Permanent link** `guest.html?code=MÃ`: tải file `MÃ.json`, rồi trên github.com mở thư mục
  `host-web/public/stays/` → **Add file → Upload files** → Commit. Khoảng 1–2 phút sau link chạy.
  Sửa nhà thì upload lại file đó; link và QR giữ nguyên, in ra dán trong nhà được.
- **Quick link**: dữ liệu nằm trong link, không cần upload; sửa xong phải tạo link mới.

Lưu ý: dữ liệu host soạn chỉ lưu trong trình duyệt đang dùng. Nhớ **Export JSON** để giữ bản sao.
