// Telegram bot for hosts (one bot for the whole app).
//  - Telegram webhook:  /start <code> links a chat to a host, button taps change a request's status,
//                       replying to a request message sends the answer to the guest.
//  - Database trigger:  {type:'notify', message_id} → tell the host's linked chats about a new guest message.
//  - Database (pg_cron): {type:'remind', request_id, reason: 'unseen' | 'eta'} → remind the host.
// Secrets (supabase secrets set …): TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, INTERNAL_SECRET, HOST_WEB_URL.
import { createClient } from 'npm:@supabase/supabase-js@2';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';
const INTERNAL_SECRET = Deno.env.get('INTERNAL_SECRET') ?? '';
const HOST_WEB_URL = Deno.env.get('HOST_WEB_URL') ?? '';
const API = `${Deno.env.get('TELEGRAM_API') ?? 'https://api.telegram.org'}/bot${BOT_TOKEN}`;

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const STATUS_LABEL: Record<string, string> = {
  new: 'New',
  seen: 'Seen',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled by guest',
};

async function tg(method: string, body: Record<string, unknown>) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) console.error('telegram', method, res.status, JSON.stringify(json));
  return json;
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function keyboard(requestId: string, status: string) {
  const btn = (s: string, label: string) => ({
    text: (status === s ? '✅ ' : '') + label,
    callback_data: `s:${s}:${requestId}`,
  });
  const rows: unknown[][] = [[btn('in_progress', 'In progress'), btn('done', 'Done')]];
  // expected time: marks it In progress and tells the guest "by 14:35"
  if (status !== 'done' && status !== 'cancelled')
    rows.push([15, 30, 60].map((m) => ({ text: `⏱ ${m < 60 ? `${m} min` : '1 h'}`, callback_data: `e:${m}:${requestId}` })));
  if (/^https:\/\//.test(HOST_WEB_URL)) rows.push([{ text: 'Open in Take Care', url: `${HOST_WEB_URL}?requests=${requestId}` }]);
  return { inline_keyboard: rows };
}

/** Chats linked to this host. */
async function chatsOf(owner: string): Promise<number[]> {
  const { data } = await db.from('telegram_links').select('chat_id').eq('owner', owner);
  return (data ?? []).map((r) => Number(r.chat_id));
}

async function isLinked(chatId: number, owner: string) {
  const { data } = await db.from('telegram_links').select('chat_id').eq('chat_id', chatId).eq('owner', owner).maybeSingle();
  return !!data;
}

// ---------- database → Telegram ----------
async function notify(messageId: number) {
  const { data: m } = await db
    .from('request_messages')
    .select('id, body, translated, sender, request_id, requests(id, owner, title, icon, status, urgent, properties(code, data->>name))')
    .eq('id', messageId)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const r: any = m?.requests;
  if (!m || m.sender !== 'guest' || !r) return;
  const { count } = await db.from('request_messages').select('id', { count: 'exact', head: true }).eq('request_id', r.id);
  const first = (count ?? 1) <= 1;
  const stay = r.properties?.name || r.properties?.code || 'your stay';
  const head = first
    ? r.urgent
      ? `🚨 <b>Problem reported</b> · ${esc(stay)}`
      : `🛎 <b>New request</b> · ${esc(stay)}`
    : `💬 <b>Guest message</b> · ${esc(stay)}`;
  // a translated message: the translation, then the original in small print
  const quote =
    m.body === r.title
      ? ''
      : m.translated && m.translated !== m.body
        ? `\n“${esc(m.translated)}”\n<i>Original: ${esc(m.body)}</i>`
        : `\n“${esc(m.body)}”`;
  const text = `${head}\n${esc(r.icon)} <b>${esc(r.title)}</b>${quote}\n\n<i>Reply to this message to answer the guest.</i>`;

  for (const chatId of await chatsOf(r.owner)) {
    const sent = await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: keyboard(r.id, r.status) });
    if (sent.ok) {
      await db.from('telegram_sent').upsert({ chat_id: chatId, message_id: sent.result.message_id, request_id: r.id });
    }
  }
}

/** Reminder: not seen in time, or past the expected time the host gave. */
async function remind(requestId: string, reason: string) {
  const { data: r } = await db
    .from('requests')
    .select('id, owner, title, icon, status, urgent, created_at, eta_at, properties(code, data->>name, data->>timeZone)')
    .eq('id', requestId)
    .maybeSingle();
  if (!r) return;
  if (reason === 'unseen' && r.status !== 'new') return;
  if (reason === 'eta' && r.status !== 'in_progress') return;
  // deno-lint-ignore no-explicit-any
  const p: any = r.properties;
  const stay = p?.name || p?.code || 'your stay';
  const mins = Math.round((Date.now() - Date.parse(r.created_at)) / 60000);
  const at = r.eta_at
    ? new Date(r.eta_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: p?.timeZone || 'Asia/Ho_Chi_Minh' })
    : '';
  const text =
    reason === 'unseen'
      ? `⏰ <b>Not seen yet</b> (${mins} min) · ${esc(stay)}
${r.urgent ? '🚨 ' : ''}${esc(r.icon)} <b>${esc(r.title)}</b>

<i>The guest is waiting. Tap a button or reply to this message.</i>`
      : `⏰ <b>Past the time you gave the guest</b> (${at}) · ${esc(stay)}
${esc(r.icon)} <b>${esc(r.title)}</b>

<i>Tap Done when it is sorted, or give a new time.</i>`;
  for (const chatId of await chatsOf(r.owner)) {
    const sent = await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: keyboard(r.id, r.status) });
    if (sent.ok) await db.from('telegram_sent').upsert({ chat_id: chatId, message_id: sent.result.message_id, request_id: r.id });
  }
}

// ---------- Telegram → database ----------
// deno-lint-ignore no-explicit-any
async function onUpdate(u: any) {
  if (u.callback_query) return onButton(u.callback_query);
  const msg = u.message;
  if (!msg?.chat || typeof msg.text !== 'string') return;
  const chatId: number = msg.chat.id;
  const text: string = msg.text.trim();

  if (text.startsWith('/start')) {
    const code = text.split(/\s+/)[1] ?? '';
    if (!code) {
      return tg('sendMessage', {
        chat_id: chatId,
        text: 'Hi! To get guest requests here, open Take Care → 🛎 Requests → Connect Telegram.',
      });
    }
    const { data: link } = await db.from('telegram_link_codes').select('owner, expires_at').eq('code', code).maybeSingle();
    if (!link || new Date(link.expires_at) < new Date()) {
      return tg('sendMessage', { chat_id: chatId, text: 'This link has expired. Tap Connect Telegram again in Take Care.' });
    }
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.chat.title || '';
    await db.from('telegram_links').upsert({ chat_id: chatId, owner: link.owner, name });
    await db.from('telegram_link_codes').delete().eq('code', code);
    return tg('sendMessage', {
      chat_id: chatId,
      text: '✅ Connected. Guest requests and messages will arrive here.\nReply to a request message to answer the guest. Send /stop to disconnect.',
    });
  }

  if (text === '/stop') {
    await db.from('telegram_links').delete().eq('chat_id', chatId);
    return tg('sendMessage', { chat_id: chatId, text: 'Disconnected. You will not get guest requests here any more.' });
  }

  const replyTo = msg.reply_to_message?.message_id;
  if (!replyTo) {
    return tg('sendMessage', {
      chat_id: chatId,
      text: 'To answer a guest, reply to their request message (swipe left on it, or long-press → Reply).',
    });
  }
  const { data: sent } = await db
    .from('telegram_sent')
    .select('request_id, requests(owner)')
    .eq('chat_id', chatId)
    .eq('message_id', replyTo)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const owner = (sent?.requests as any)?.owner;
  if (!sent || !owner || !(await isLinked(chatId, owner))) {
    return tg('sendMessage', { chat_id: chatId, text: 'Reply to a guest request message to answer it.' });
  }
  const { error } = await db
    .from('request_messages')
    .insert({ request_id: sent.request_id, sender: 'host', body: text.slice(0, 1000), via: 'telegram' });
  await tg('sendMessage', {
    chat_id: chatId,
    text: error ? 'Could not send. Please try again.' : '✓ Sent to the guest',
    reply_to_message_id: msg.message_id,
  });
}

// deno-lint-ignore no-explicit-any
async function onButton(q: any) {
  const [action, value, requestId] = String(q.data ?? '').split(':');
  const chatId: number | undefined = q.message?.chat?.id;
  const minutes = action === 'e' ? Number(value) : 0;
  const status = action === 'e' ? 'in_progress' : value;
  if (!chatId || !requestId || !['in_progress', 'done'].includes(status) || (action === 'e' && !(minutes > 0 && minutes <= 240)))
    return tg('answerCallbackQuery', { callback_query_id: q.id });
  const { data: r } = await db.from('requests').select('id, owner, status').eq('id', requestId).maybeSingle();
  if (!r || !(await isLinked(chatId, r.owner))) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This request is no longer available.' });
  }
  if (r.status === 'cancelled') {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'The guest cancelled this request.', show_alert: true });
  }
  if (action === 'e') {
    const eta = new Date(Date.now() + minutes * 60000).toISOString();
    await db.from('requests').update({ status, host_unread: 0, eta_at: eta, eta_kind: 'within' }).eq('id', requestId);
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: `In progress, about ${minutes} min. The guest can see it.` });
  } else {
    await db.from('requests').update({ status, host_unread: 0 }).eq('id', requestId);
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: `Marked: ${STATUS_LABEL[status]}. The guest can see it.` });
  }
  await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: keyboard(requestId, status) });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const body = await req.json().catch(() => null);
  try {
    if (req.headers.get('x-internal-secret')) {
      if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return new Response('forbidden', { status: 403 });
      if (body?.type === 'notify') await notify(Number(body.message_id));
      if (body?.type === 'remind') await remind(String(body.request_id), String(body.reason));
      return new Response('ok');
    }
    if (!WEBHOOK_SECRET || req.headers.get('x-telegram-bot-api-secret-token') !== WEBHOOK_SECRET) {
      return new Response('forbidden', { status: 403 });
    }
    await onUpdate(body);
  } catch (e) {
    console.error(e);
  }
  // Always 200 to Telegram so it does not retry forever.
  return new Response('ok');
});
