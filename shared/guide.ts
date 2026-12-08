// Ready-made "Good to know" blocks for foreign guests (the host edits them; guests read them translated).
import type { HostLang } from './i18n';

export interface TipTemplate {
  title: string;
  text: string;
}

export const TIP_TEMPLATES: Record<HostLang, TipTemplate[]> = {
  en: [
    { title: 'Power sockets', text: 'Sockets are 220 V, 50 Hz, type A and C (two flat or two round pins). Bring an adapter if your plug is different.' },
    { title: 'Money and ATMs', text: 'The currency is the Vietnamese dong (VND). Small shops, markets and street food take cash only. Banks and gold shops change money at good rates.' },
    { title: 'Taxis: Grab and Be', text: 'Grab and Be work like Uber: the price is shown before you book, you can pay cash or by card. Use them for cars and motorbike taxis.' },
    { title: 'SIM card and mobile data', text: 'Tourist SIM cards (Viettel, Vinaphone, Mobifone) are sold at the airport and in phone shops. Bring your passport.' },
    { title: 'Tap water', text: 'Do not drink tap water. Use bottled or filtered water, also for brushing your teeth if you prefer.' },
    { title: 'Crossing the street', text: 'Walk slowly and steadily, do not run or stop suddenly: motorbikes will go around you.' },
    { title: 'Tipping', text: 'Tipping is not expected but always welcome, e.g. 20,000–50,000 VND for good service.' },
    { title: 'Markets and bargaining', text: 'In markets and small shops prices can be discussed. Smile, ask the price first, and offer a bit less.' },
  ],
  vi: [
    { title: 'Ổ cắm điện', text: 'Điện 220 V, 50 Hz, ổ cắm loại A và C (hai chân dẹt hoặc hai chân tròn). Hãy mang theo bộ chuyển đổi nếu phích cắm của bạn khác.' },
    { title: 'Tiền và cây ATM', text: 'Tiền tệ là Việt Nam đồng (VND). Cửa hàng nhỏ, chợ và quán ăn vỉa hè chỉ nhận tiền mặt. Ngân hàng và tiệm vàng đổi tiền với tỷ giá tốt.' },
    { title: 'Gọi xe: Grab và Be', text: 'Grab và Be giống như Uber: giá hiện trước khi đặt, trả bằng tiền mặt hoặc thẻ. Dùng để gọi ô tô và xe ôm.' },
    { title: 'SIM và dữ liệu di động', text: 'SIM du lịch (Viettel, Vinaphone, Mobifone) bán ở sân bay và các cửa hàng điện thoại. Nhớ mang hộ chiếu.' },
    { title: 'Nước máy', text: 'Không uống nước máy. Hãy dùng nước đóng chai hoặc nước lọc.' },
    { title: 'Qua đường', text: 'Đi chậm và đều, đừng chạy hay dừng đột ngột: xe máy sẽ tránh bạn.' },
    { title: 'Tiền boa', text: 'Không bắt buộc tiền boa nhưng luôn được hoan nghênh, ví dụ 20.000–50.000 VND khi phục vụ tốt.' },
    { title: 'Chợ và trả giá', text: 'Ở chợ và cửa hàng nhỏ có thể trả giá. Hãy mỉm cười, hỏi giá trước và trả thấp hơn một chút.' },
  ],
};

/** Review sites the host can add with one tap (the link is filled in by the host). */
export const REVIEW_SITES = ['Airbnb', 'Google', 'Booking.com', 'Agoda', 'TripAdvisor'];
