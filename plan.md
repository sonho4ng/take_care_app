# Take Care App: kế hoạch (bản nháp 1)

## 1. Ý tưởng
Tour 360° của căn nhà, kiểu Ricoh Tours, thêm phần **hỗ trợ khách lưu trú**:
- Khách bấm mũi tên để đi tới hoặc lùi, xoay để nhìn quanh, xem đường đi từ ngoài đường vào tới cửa nhà.
- Các đồ vật trong nhà được **ghim vị trí** trên ảnh 360 (điều khiển, máy giặt, cầu dao, bình nóng lạnh...).
- Mỗi đồ vật có sẵn **câu hỏi thường gặp** (FAQ), ví dụ "điều khiển hết pin thì pin dự phòng ở đâu?".
- Có **ô tìm kiếm dạng dropdown**: khách gõ hoặc chọn câu hỏi, app tự **chuyển tới phòng, xoay camera về đúng đồ vật**, nhấp nháy ghim đó và hiện câu trả lời.

## 2. Người dùng
| Vai trò | Làm gì |
|---|---|
| Khách | Cài app, quét QR hoặc nhập mã căn nhà, không cần đăng nhập. Xem tour, tìm câu hỏi. |
| Host | Tải ảnh 360 lên, nối các ảnh với nhau, ghim đồ vật, viết FAQ. |

## 3. Cấu trúc dữ liệu
```
Property (căn nhà)
 ├─ scenes[]          mỗi scene là 1 ảnh 360 (equirectangular, từ Ricoh Theta / Insta360...)
 │   ├─ links[]       mũi tên sang scene khác: { to, yaw, pitch }
 │   └─ hotspots[]    đồ vật: { id, name, type, yaw, pitch }
 ├─ routes[]          lộ trình có thứ tự, ví dụ "Từ đầu hẻm vào cửa": [scene1, scene2, ...]
 └─ faqs[]            { question, answer, hotspotId, tags, images? }
```
- `type` của đồ vật (remote, máy giặt, điều hòa, wifi, rác, cầu dao...) đi kèm **bộ FAQ mẫu**, nên host chỉ cần sửa lại thay vì viết từ đầu.
- Chữ hiển thị hỗ trợ nhiều ngôn ngữ (vi, en, ...).

## 4. Màn hình khách
1. Viewer 360 chiếm toàn màn hình (ưu tiên giao diện điện thoại).
2. Mũi tên trên sàn để chuyển scene. Có thanh mini-map hoặc danh sách phòng.
3. Ghim đồ vật: bấm vào thì mở thẻ gồm tên đồ vật và danh sách câu hỏi.
4. Thanh tìm kiếm ở trên: dropdown câu hỏi có sẵn, lọc khi gõ, chọn thì bay tới đồ vật.
5. Nút "Đường vào nhà": tự chạy lần lượt qua các scene của route.

## 5. Kỹ thuật (đề xuất)
- **App di động** (iOS + Android): **Expo (React Native) + TypeScript**, một mã nguồn chạy cả 2 nền tảng.
- Viewer 360: **Photo Sphere Viewer** (miễn phí, MIT) chạy trong WebView, có sẵn plugin Virtual Tour (mũi tên) và Markers (ghim).
- Khách vào căn nhà bằng cách quét QR hoặc nhập mã căn nhà ngay trong app.
- Tìm kiếm: lọc ngay trên máy (Fuse.js).
- Backend (giai đoạn 3): Supabase, gồm database, đăng nhập host và lưu ảnh. Có gói miễn phí.

## 5b. Quyết định đã chốt (2026-12-06)
- Làm **app** di động.
- Làm **dịch vụ cho nhiều host**.
- Ngôn ngữ: trước mắt chỉ **tiếng Anh** (vẫn để sẵn cấu trúc để sau này thêm ngôn ngữ khác).
- Dùng **ảnh 360 mẫu** cho bản thử đầu tiên.

## 5c. Chi phí ngoài database và server
| Khoản | Giá | Bắt buộc? |
|---|---|---|
| Apple Developer Program (đưa app lên App Store) | 99 USD/năm | Có, nếu làm iOS |
| Google Play Console | 25 USD, trả 1 lần | Có, nếu làm Android |
| Lưu ảnh 360 và băng thông tải ảnh (mỗi ảnh khoảng 5–20 MB) | Cloudflare R2: miễn phí 10 GB, không tính phí băng thông; vượt thì khoảng 0,015 USD/GB/tháng | Có, khi nhiều host |
| Tên miền (trang web cho host, link QR) | Khoảng 10–15 USD/năm | Nên có |
| Thu tiền host (Stripe) | Khoảng 2,9% + 0,3 USD mỗi giao dịch | Khi bắt đầu thu phí |
| Email (xác minh tài khoản host) | Gói miễn phí (Resend: 3.000 email/tháng) | Miễn phí lúc đầu |
| Thông báo đẩy (Expo / FCM) | Miễn phí | Miễn phí |
| Build app trên đám mây (Expo EAS) | Gói miễn phí có giới hạn số lần build; gói trả phí từ khoảng 19 USD/tháng | Không bắt buộc |
| Bản đồ | Không cần, vì đường vào nhà dùng ảnh 360 | Không |

Không cần mua API nào cho giai đoạn 1–3. Thư viện viewer 360 miễn phí.
Lưu ý: nếu bán gói cho host **ngay bên trong app iOS hoặc Android**, Apple và Google có thể lấy 15–30%. Thu tiền qua trang web dành cho host sẽ tránh được khoản này (cần kiểm tra lại chính sách của Apple và Google lúc phát hành).

## 6. Các giai đoạn
| GĐ | Nội dung | Kết quả |
|---|---|---|
| 1 MVP ✅ | App khách (Expo) + viewer 360, nhà mẫu 5 phòng từ ảnh mẫu | Xong 2026-12-06 |
| 2 ✅ | Web host: bấm vào ảnh để đặt mũi tên hoặc ghim, viết FAQ, route, xuất/nhập JSON, xem trước | Xong 2026-12-06 |
| 3 ✅ | Supabase: đăng nhập host (email + mật khẩu), nhiều căn nhà, tải ảnh 360 lên, link + QR cho từng căn, đồng bộ web ↔ app (host dùng trình chỉnh sửa web ngay trong app, chung 1 app với khách) | Xong 2026-12-06 |
| 4 | Thống kê câu hỏi khách hay tìm | Mở rộng (không dùng AI) |

## 7. Đã chốt thêm
- Host dùng **web trên máy tính**.
- **Không dùng AI.**
