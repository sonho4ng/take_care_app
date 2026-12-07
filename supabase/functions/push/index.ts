// Push notifications to guests (web push), called by the database (see 20261213000000_request_care.sql):
//   { request_id, event: 'seen' | 'in_progress' | 'eta' | 'done' | 'message' }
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
  },
  vi: {
    seen: 'Chủ nhà đã xem yêu cầu của bạn.',
    in_progress: 'Chủ nhà đang xử lý yêu cầu của bạn.',
    eta_within: 'Chủ nhà sẽ xử lý xong trước {time}.',
    eta_at: 'Chủ nhà sẽ đến lúc {time}.',
    done: 'Đã xong. Mọi thứ ổn chưa?',
    message: 'Chủ nhà vừa nhắn cho bạn.',
  },
  zh: {
    seen: '房东已查看您的请求。',
    in_progress: '房东正在处理您的请求。',
    eta_within: '房东将在 {time} 前处理好。',
    eta_at: '房东将于 {time} 到达。',
    done: '已完成。现在一切正常吗？',
    message: '房东给您发了新消息。',
  },
  ko: {
    seen: '호스트가 요청을 확인했습니다.',
    in_progress: '호스트가 요청을 처리하고 있습니다.',
    eta_within: '호스트가 {time}까지 처리할 예정입니다.',
    eta_at: '호스트가 {time}에 방문할 예정입니다.',
    done: '완료되었습니다. 이제 괜찮으신가요?',
    message: '호스트에게서 새 메시지가 왔습니다.',
  },
  ja: {
    seen: 'ホストがリクエストを確認しました。',
    in_progress: 'ホストがリクエストに対応中です。',
    eta_within: 'ホストが {time} までに対応します。',
    eta_at: 'ホストが {time} に伺います。',
    done: '対応が完了しました。問題は解決しましたか？',
    message: 'ホストから新しいメッセージがあります。',
  },
  fr: {
    seen: 'Votre hôte a vu votre demande.',
    in_progress: 'Votre hôte s’occupe de votre demande.',
    eta_within: 'Votre hôte s’en occupe d’ici {time}.',
    eta_at: 'Votre hôte passera à {time}.',
    done: 'C’est fait. Tout va bien maintenant ?',
    message: 'Nouveau message de votre hôte.',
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
    const payload = JSON.stringify({ title: prop?.name || 'Take Care', body, tag: `req-${q.id}`, code, request: q.id });
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: 'high' });
    } catch (e) {
      // deno-lint-ignore no-explicit-any
      const status = (e as any)?.statusCode;
      if (status === 404 || status === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint); // unsubscribed / expired
      else console.error('push', status, String(e));
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    if (body?.request_id) await send(String(body.request_id), String(body.event ?? 'message'));
  } catch (e) {
    console.error(e);
  }
  return new Response('ok');
});
