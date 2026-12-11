// Push notifications to guests (web push), called by the database (see 20261213000000_request_care.sql):
//   { request_id, event: 'seen' | 'in_progress' | 'eta' | 'done' | 'message' | 'change_ok' | 'change_no' }
//   { booking_id, event: 'ready' | 'checked' }   (the host marked the room ready / checked it after check-out)
//   { booking_id, event: 'arrival' | 'checkout_eve' | 'thanks' }   (the stay's milestones, sent by push_milestones())
//   lost items: event 'lost_searching' | 'lost_found' | 'lost_sent' | 'lost_not_found'
// The notification says only what changed, in the guest's language (no message text: it may not be translated yet).
// Secrets (supabase secrets set …): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), INTERNAL_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const INTERNAL_SECRET = Deno.env.get('INTERNAL_SECRET') ?? '';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:host@example.com', Deno.env.get('VAPID_PUBLIC_KEY') ?? '', Deno.env.get('VAPID_PRIVATE_KEY') ?? '');

type Lang = 'vi' | 'en' | 'zh' | 'ko' | 'ja' | 'fr';
const TEXT: Record<Lang, Record<string, string>> = {
  en: {
    seen: 'Your host has seen your request.',
    in_progress: 'Your host is working on your request.',
    eta_within: 'Your host will take care of it by {time}.',
    eta_at: 'Your host will come at {time}.',
    done: 'Done. Is everything OK now?',
    message: 'New message from your host.',
    ready: 'Your room is ready. Welcome!',
    ready_from: 'Your room is ready. You can go in from {time}.',
    arrival: 'Welcome! Check-in is from {time}. Your door code and Wi-Fi are in your guide.',
    checkout_eve: 'Check-out is tomorrow at {time}. Tap to see the check-out list.',
    thanks: 'Thank you for staying with us! How was your stay?',
    change_ok: 'Your host said yes to your request. Tap to see the details.',
    change_no: 'Your host could not accept your request.',
    checked: 'Your host has checked the room: all good. Thank you for staying!',
    lost_searching: 'Your host is looking for your item.',
    lost_found: 'Good news: your host found your item.',
    lost_sent: 'Your host has sent your item back.',
    lost_not_found: 'Sorry, your host could not find your item.',
  },
  vi: {
    seen: 'Chủ nhà đã xem yêu cầu của bạn.',
    in_progress: 'Chủ nhà đang xử lý yêu cầu của bạn.',
    eta_within: 'Chủ nhà sẽ xử lý xong trước {time}.',
    eta_at: 'Chủ nhà sẽ đến lúc {time}.',
    done: 'Đã xong. Mọi thứ ổn chưa?',
    message: 'Chủ nhà vừa nhắn cho bạn.',
    ready: 'Phòng của bạn đã sẵn sàng. Chào mừng bạn!',
    ready_from: 'Phòng của bạn đã sẵn sàng. Bạn có thể vào từ {time}.',
    arrival: 'Chào mừng bạn! Nhận phòng từ {time}. Mã cửa và Wi-Fi có trong hướng dẫn.',
    checkout_eve: 'Ngày mai trả phòng lúc {time}. Bấm để xem việc cần làm khi trả phòng.',
    thanks: 'Cảm ơn bạn đã ở cùng chúng tôi! Kỳ nghỉ của bạn thế nào?',
    change_ok: 'Chủ nhà đã đồng ý yêu cầu của bạn. Bấm để xem chi tiết.',
    change_no: 'Chủ nhà chưa thể đáp ứng yêu cầu của bạn.',
    checked: 'Chủ nhà đã kiểm tra phòng: mọi thứ ổn. Cảm ơn bạn đã ở!',
    lost_searching: 'Chủ nhà đang tìm đồ cho bạn.',
    lost_found: 'Tin vui: chủ nhà đã tìm thấy đồ của bạn.',
    lost_sent: 'Chủ nhà đã gửi đồ lại cho bạn.',
    lost_not_found: 'Rất tiếc, chủ nhà không tìm thấy đồ của bạn.',
  },
  zh: {
    seen: '房东已查看您的请求。',
    in_progress: '房东正在处理您的请求。',
    eta_within: '房东将在 {time} 前处理好。',
    eta_at: '房东将于 {time} 到达。',
    done: '已完成。现在一切正常吗？',
    message: '房东给您发了新消息。',
    ready: '您的房间已准备好。欢迎入住！',
    ready_from: '您的房间已准备好，{time} 起可以入住。',
    arrival: '欢迎！{time} 起可以入住。门锁密码和 Wi-Fi 在入住指南里。',
    checkout_eve: '明天 {time} 退房。点击查看退房事项。',
    thanks: '感谢您的入住！这次住得怎么样？',
    change_ok: '房东已同意您的请求。点击查看详情。',
    change_no: '房东无法满足您的请求。',
    checked: '房东已检查房间，一切正常。感谢您的入住！',
    lost_searching: '房东正在帮您寻找物品。',
    lost_found: '好消息：房东找到了您的物品。',
    lost_sent: '房东已将您的物品寄回。',
    lost_not_found: '抱歉，房东没有找到您的物品。',
  },
  ko: {
    seen: '호스트가 요청을 확인했습니다.',
    in_progress: '호스트가 요청을 처리하고 있습니다.',
    eta_within: '호스트가 {time}까지 처리할 예정입니다.',
    eta_at: '호스트가 {time}에 방문할 예정입니다.',
    done: '완료되었습니다. 이제 괜찮으신가요?',
    message: '호스트에게서 새 메시지가 왔습니다.',
    ready: '객실이 준비되었습니다. 환영합니다!',
    ready_from: '객실이 준비되었습니다. {time}부터 입실하실 수 있습니다.',
    arrival: '환영합니다! {time}부터 체크인하실 수 있습니다. 도어 코드와 Wi-Fi는 안내서에 있습니다.',
    checkout_eve: '내일 {time}에 체크아웃입니다. 체크아웃 목록을 확인하세요.',
    thanks: '머물러 주셔서 감사합니다! 숙박은 어떠셨나요?',
    change_ok: '호스트가 요청을 수락했습니다. 눌러서 자세히 보세요.',
    change_no: '호스트가 요청을 수락하지 못했습니다.',
    checked: '호스트가 객실을 확인했습니다. 모두 괜찮습니다. 머물러 주셔서 감사합니다!',
    lost_searching: '호스트가 물건을 찾고 있습니다.',
    lost_found: '좋은 소식: 호스트가 물건을 찾았습니다.',
    lost_sent: '호스트가 물건을 보내 드렸습니다.',
    lost_not_found: '죄송합니다. 호스트가 물건을 찾지 못했습니다.',
  },
  ja: {
    seen: 'ホストがリクエストを確認しました。',
    in_progress: 'ホストがリクエストに対応中です。',
    eta_within: 'ホストが {time} までに対応します。',
    eta_at: 'ホストが {time} に伺います。',
    done: '対応が完了しました。問題は解決しましたか？',
    message: 'ホストから新しいメッセージがあります。',
    ready: 'お部屋の準備ができました。ようこそ！',
    ready_from: 'お部屋の準備ができました。{time} から入室できます。',
    arrival: 'ようこそ！{time} からチェックインできます。ドアの暗証番号と Wi-Fi はガイドにあります。',
    checkout_eve: '明日 {time} にチェックアウトです。チェックアウトの項目を確認してください。',
    thanks: 'ご滞在ありがとうございました！いかがでしたか？',
    change_ok: 'ホストがリクエストを承認しました。タップして詳細を確認してください。',
    change_no: 'ホストはリクエストに応じられませんでした。',
    checked: 'ホストがお部屋を確認しました。問題ありません。ご滞在ありがとうございました！',
    lost_searching: 'ホストがお忘れ物を探しています。',
    lost_found: 'お知らせ：ホストがお忘れ物を見つけました。',
    lost_sent: 'ホストがお忘れ物を発送しました。',
    lost_not_found: '申し訳ありません。お忘れ物は見つかりませんでした。',
  },
  fr: {
    seen: 'Votre hôte a vu votre demande.',
    in_progress: 'Votre hôte s’occupe de votre demande.',
    eta_within: 'Votre hôte s’en occupe d’ici {time}.',
    eta_at: 'Votre hôte passera à {time}.',
    done: 'C’est fait. Tout va bien maintenant ?',
    message: 'Nouveau message de votre hôte.',
    ready: 'Votre logement est prêt. Bienvenue !',
    ready_from: 'Votre logement est prêt. Vous pouvez entrer à partir de {time}.',
    arrival: "Bienvenue ! L'arrivée est possible à partir de {time}. Le code de la porte et le Wi-Fi sont dans votre guide.",
    checkout_eve: 'Le départ est demain à {time}. Touchez pour voir la liste de départ.',
    thanks: 'Merci pour votre séjour ! Comment cela s’est-il passé ?',
    change_ok: 'Votre hôte a accepté votre demande. Touchez pour voir les détails.',
    change_no: 'Votre hôte ne peut pas accepter votre demande.',
    checked: 'Votre hôte a vérifié le logement : tout va bien. Merci pour votre séjour !',
    lost_searching: 'Votre hôte cherche votre objet.',
    lost_found: 'Bonne nouvelle : votre hôte a retrouvé votre objet.',
    lost_sent: 'Votre hôte vous a renvoyé votre objet.',
    lost_not_found: 'Désolé, votre hôte n’a pas retrouvé votre objet.',
  },
};
const LOCALE: Record<Lang, string> = { vi: 'vi-VN', en: 'en-GB', zh: 'zh-CN', ko: 'ko-KR', ja: 'ja-JP', fr: 'fr-FR' };

async function send(requestId: string, event: string) {
  const { data: q } = await db
    .from('requests')
    .select('id, booking_id, guest_token, eta_at, eta_kind, bookings(code), properties(data->>name, data->>timeZone)')
    .eq('id', requestId)
    .maybeSingle();
  if (!q?.booking_id) return;
  const { data: subs } = await db.from('push_subs').select('endpoint, p256dh, auth, lang').eq('booking_id', q.booking_id).eq('guest_token', q.guest_token);
  // deno-lint-ignore no-explicit-any
  const prop: any = q.properties;
  // deno-lint-ignore no-explicit-any
  const code: string = (q.bookings as any)?.code ?? '';
  for (const s of subs ?? []) {
    const lang = (s.lang in TEXT ? s.lang : 'en') as Lang;
    let key = event;
    let time = '';
    if (event === 'eta' || (event === 'in_progress' && q.eta_at)) {
      key = q.eta_kind === 'at' ? 'eta_at' : 'eta_within';
      time = new Date(q.eta_at).toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit', timeZone: prop?.timeZone || 'Asia/Ho_Chi_Minh' });
    }
    const body = (TEXT[lang][key] ?? TEXT[lang].message).replace('{time}', time);
    const isChange = event === 'change_ok' || event === 'change_no' || event.startsWith('lost_');
    await deliver(s, { title: prop?.name || 'Take Care', body, tag: `req-${q.id}`, code, request: isChange ? '' : q.id });
  }
}

// deno-lint-ignore no-explicit-any
async function deliver(s: { endpoint: string; p256dh: string; auth: string }, msg: Record<string, any>) {
  try {
    await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 6 * 3600, urgency: 'high' });
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const status = (e as any)?.statusCode;
    if (status === 404 || status === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint); // unsubscribed / expired
    else console.error('push', status, String(e));
  }
}

/** Room ready / room checked: every phone of this booking. Before check-in time: "you can go in from 14:00". */
async function sendBooking(bookingId: string, event: string) {
  if (!['ready', 'checked', 'arrival', 'checkout_eve', 'thanks'].includes(event)) return;
  const { data: b } = await db
    .from('bookings')
    .select('id, code, check_in_at, check_out_at, room_ready_at, properties(data->>name, data->>timeZone)')
    .eq('id', bookingId)
    .maybeSingle();
  if (!b || (event === 'ready' && !b.room_ready_at)) return;
  // deno-lint-ignore no-explicit-any
  const prop: any = b.properties;
  const { data: subs } = await db.from('push_subs').select('endpoint, p256dh, auth, lang').eq('booking_id', b.id);
  const early = Date.now() < Date.parse(b.check_in_at);
  for (const s of subs ?? []) {
    const lang = (s.lang in TEXT ? s.lang : 'en') as Lang;
    const at = event === 'checkout_eve' ? b.check_out_at : b.check_in_at;
    const time = new Date(at).toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit', timeZone: prop?.timeZone || 'Asia/Ho_Chi_Minh' });
    // the stay's milestones (20261219000000_team_crm.sql: arrival day, the evening before check-out, after check-out)
    const key = event === 'ready' ? (early ? 'ready_from' : 'ready') : event;
    const body = TEXT[lang][key].replace('{time}', time);
    await deliver(s, { title: prop?.name || 'Take Care', body, tag: `${event}-${b.id}`, code: b.code, request: '' });
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    if (body?.request_id) await send(String(body.request_id), String(body.event ?? 'message'));
    else if (body?.booking_id) await sendBooking(String(body.booking_id), String(body.event ?? ''));
  } catch (e) {
    console.error(e);
  }
  return new Response('ok');
});
