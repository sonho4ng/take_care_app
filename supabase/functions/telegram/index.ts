// Telegram bot for hosts (one bot for the whole app).
//  - Telegram webhook:  /start <code> links a chat to a host, button taps change a request's status,
//                       replying to a request message sends the answer to the guest.
//  - Database trigger:  {type:'notify', message_id} → tell the host's linked chats about a new guest message.
//  - Database (pg_cron): {type:'remind', request_id, reason: 'unseen' | 'eta'} → remind the host.
//  - Database (pg_cron): {type:'ready', booking_id} → arrival day, the room is not marked ready yet.
//  - Stay changes (early check-in, late check-out…): ✅ Accept / ❌ Decline buttons (accept moves the booking).
//  - Database trigger: {type:'checkout', booking_id} → the guest tapped "I have checked out" (button: room checked).
//  - Lost items: 🔍 Looking / ✅ Found / 📦 Sent back / ❌ Not found buttons.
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

/** A stay change: accept (the time the guest asked, no fee) or decline. Other times / a fee: in Take Care. */
function changeKeyboard(requestId: string, clash = false) {
  const rows: unknown[][] = [
    clash
      ? [{ text: '✅ Accept anyway', callback_data: `c:okf:${requestId}` }, { text: '❌ Decline', callback_data: `c:no:${requestId}` }]
      : [{ text: '✅ Accept', callback_data: `c:ok:${requestId}` }, { text: '❌ Decline', callback_data: `c:no:${requestId}` }],
  ];
  if (/^https:\/\//.test(HOST_WEB_URL)) rows.push([{ text: 'Other time / fee: open Take Care', url: `${HOST_WEB_URL}?requests=${requestId}` }]);
  return { inline_keyboard: rows };
}
/** A lost item: what the host did about it (the guest sees it and gets a notification). */
function lostKeyboard(requestId: string, result = '') {
  const b = (v: string, label: string) => ({ text: (result === v ? '✅ ' : '') + label, callback_data: `l:${v}:${requestId}` });
  return {
    inline_keyboard: [
      [b('searching', '🔍 Looking'), b('found', '✅ Found')],
      [b('sent', '📦 Sent back'), b('not_found', '❌ Not found')],
    ],
  };
}
const keyboardFor = (r: { id: string; status: string; kind?: string; decision?: { result?: string } | null }) =>
  r.kind === 'stay_change'
    ? r.status === 'done' || r.status === 'cancelled'
      ? { inline_keyboard: [] }
      : changeKeyboard(r.id)
    : r.kind === 'lost_item'
      ? lostKeyboard(r.id, r.decision?.result ?? (r.status === 'in_progress' ? 'searching' : ''))
      : keyboard(r.id, r.status);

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
    .select('id, body, translated, sender, request_id, requests(id, owner, kind, title, icon, status, urgent, decision, properties(code, data->>name), bookings(guest_name, code))')
    .eq('id', messageId)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const r: any = m?.requests;
  if (!m || m.sender !== 'guest' || !r) return;
  const { count } = await db.from('request_messages').select('id', { count: 'exact', head: true }).eq('request_id', r.id);
  const first = (count ?? 1) <= 1;
  const stay = r.properties?.name || r.properties?.code || 'your stay';
  const guest = r.bookings ? ` · ${esc(r.bookings.guest_name || r.bookings.code)}` : '';
  const head = first
    ? r.kind === 'stay_change'
      ? `🗓 <b>Stay change</b> · ${esc(stay)}${guest}`
      : r.kind === 'lost_item'
        ? `🔎 <b>Lost item</b> · ${esc(stay)}${guest}`
      : r.kind === 'feedback'
        ? `⭐ <b>Guest feedback</b> (private) · ${esc(stay)}${guest}`
      : r.kind === 'book'
        ? `📅 <b>Booking request</b> · ${esc(stay)}${guest}`
      : r.urgent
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
    const sent = await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: keyboardFor(r) });
    if (sent.ok) {
      await db.from('telegram_sent').upsert({ chat_id: chatId, message_id: sent.result.message_id, request_id: r.id });
    }
  }
}

/** Reminder: not seen in time, or past the expected time the host gave. */
async function remind(requestId: string, reason: string) {
  const { data: r } = await db
    .from('requests')
    .select('id, owner, kind, title, icon, status, urgent, decision, created_at, eta_at, properties(code, data->>name, data->>timeZone)')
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
    const sent = await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: keyboardFor(r) });
    if (sent.ok) await db.from('telegram_sent').upsert({ chat_id: chatId, message_id: sent.result.message_id, request_id: r.id });
  }
}

/** The guest tapped "I have checked out". */
async function checkoutNotice(bookingId: string) {
  const { data: b } = await db
    .from('bookings')
    .select('id, owner, code, guest_name, checked_out_at, room_checked_at, properties(code, data->>name, data->>timeZone)')
    .eq('id', bookingId)
    .maybeSingle();
  if (!b?.checked_out_at || b.room_checked_at) return;
  // deno-lint-ignore no-explicit-any
  const p: any = b.properties;
  const stay = p?.name || p?.code || 'your stay';
  const at = new Date(b.checked_out_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: p?.timeZone || 'Asia/Ho_Chi_Minh' });
  const text = `🧳 <b>Guest checked out</b> (${at}) · ${esc(stay)}
${esc(b.guest_name || b.code)}

<i>Check the room, then tap the button: the guest is told it is all good. A problem? Write a note in Take Care (only you see it).</i>`;
  for (const chatId of await chatsOf(b.owner)) {
    await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '✅ Room checked, all good', callback_data: `k:1:${b.id}` }]] } });
  }
}

/** Morning of the arrival day: the room is not marked ready yet. */
async function readyReminder(bookingId: string) {
  const { data: b } = await db
    .from('bookings')
    .select('id, owner, code, guest_name, check_in_at, room_ready_at, properties(code, data->>name, data->>timeZone)')
    .eq('id', bookingId)
    .maybeSingle();
  if (!b || b.room_ready_at) return;
  // deno-lint-ignore no-explicit-any
  const p: any = b.properties;
  const stay = p?.name || p?.code || 'your stay';
  const at = new Date(b.check_in_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: p?.timeZone || 'Asia/Ho_Chi_Minh' });
  const text = `🧹 <b>Guest arriving today</b> · ${esc(stay)}
${esc(b.guest_name || b.code)} · check-in ${at}

<i>The guest sees "Your room is being cleaned". Tap when it is ready: they get a notification.</i>`;
  for (const chatId of await chatsOf(b.owner)) {
    await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '✅ Room ready', callback_data: `r:1:${b.id}` }]] } });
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
    const { data: link } = await db.from('telegram_link_codes').select('*').eq('code', code).maybeSingle();
    if (!link || new Date(link.expires_at) < new Date()) {
      return tg('sendMessage', { chat_id: chatId, text: 'This link has expired. Tap Connect Telegram again in Take Care.' });
    }
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.chat.title || '';
    // added_by: who linked it (a staff member links their chat to the host's team; 20261219000000_team_crm.sql)
    await db.from('telegram_links').upsert({ chat_id: chatId, owner: link.owner, name, ...(link.added_by ? { added_by: link.added_by } : {}) });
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
  if (action === 'r') return onRoomReady(q, requestId);
  if (action === 'c') return onChange(q, value, requestId);
  if (action === 'k') return onRoomChecked(q, requestId);
  if (action === 'l') return onLost(q, value, requestId);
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

// deno-lint-ignore no-explicit-any
async function onRoomReady(q: any, bookingId: string) {
  const chatId: number | undefined = q.message?.chat?.id;
  const { data: b } = await db.from('bookings').select('id, owner, room_ready_at').eq('id', bookingId).maybeSingle();
  if (!chatId || !b || !(await isLinked(chatId, b.owner))) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This booking is no longer available.' });
  }
  if (!b.room_ready_at) await db.from('bookings').update({ room_ready_at: new Date().toISOString() }).eq('id', bookingId);
  await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Room marked ready. The guest has been told.' });
  await tg('editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: q.message.message_id,
    reply_markup: { inline_keyboard: [[{ text: '✅ Marked ready', callback_data: `r:1:${bookingId}` }]] },
  });
}

// deno-lint-ignore no-explicit-any
async function onRoomChecked(q: any, bookingId: string) {
  const chatId: number | undefined = q.message?.chat?.id;
  const { data: b } = await db.from('bookings').select('id, owner, room_checked_at').eq('id', bookingId).maybeSingle();
  if (!chatId || !b || !(await isLinked(chatId, b.owner))) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This booking is no longer available.' });
  }
  if (!b.room_checked_at) await db.from('bookings').update({ room_checked_at: new Date().toISOString(), room_check_ok: true }).eq('id', bookingId);
  await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Marked: room checked, all good. The guest has been told.' });
  await tg('editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: q.message.message_id,
    reply_markup: { inline_keyboard: [[{ text: '✅ Checked', callback_data: `k:1:${bookingId}` }]] },
  });
}

// deno-lint-ignore no-explicit-any
async function onLost(q: any, result: string, requestId: string) {
  const chatId: number | undefined = q.message?.chat?.id;
  const { data: r } = await db.from('requests').select('id, owner, status').eq('id', requestId).maybeSingle();
  if (!chatId || !r || !(await isLinked(chatId, r.owner))) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This request is no longer available.' });
  }
  const { error } = await db.rpc('lost_update', { p_request: requestId, p_result: result, p_note: '' });
  if (error) return tg('answerCallbackQuery', { callback_query_id: q.id, text: error.message, show_alert: true });
  await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: lostKeyboard(requestId, result) });
  await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Saved. The guest can see it. Reply to this message to add details.' });
}

/** ✅ Accept (the guest's time, no fee) / ❌ Decline a stay change. Overlap with another guest: ask again. */
// deno-lint-ignore no-explicit-any
async function onChange(q: any, value: string, requestId: string) {
  const chatId: number | undefined = q.message?.chat?.id;
  const { data: r } = await db.from('requests').select('id, owner, status').eq('id', requestId).maybeSingle();
  if (!chatId || !r || !(await isLinked(chatId, r.owner))) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This request is no longer available.' });
  }
  const done = { inline_keyboard: [] };
  if (r.status === 'cancelled' || r.status === 'done') {
    await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: done });
    return tg('answerCallbackQuery', {
      callback_query_id: q.id,
      text: r.status === 'cancelled' ? 'The guest cancelled this request.' : 'Already answered.',
      show_alert: true,
    });
  }
  const ok = value !== 'no';
  const { data, error } = await db.rpc('decide_change', { p_request: requestId, p_ok: ok, p_force: value === 'okf' });
  if (error) return tg('answerCallbackQuery', { callback_query_id: q.id, text: error.message, show_alert: true });
  if (data?.clash) {
    const c = data.clash;
    const { data: tzRow } = await db.from('requests').select('properties(data->>timeZone)').eq('id', requestId).maybeSingle();
    // deno-lint-ignore no-explicit-any
    const tz = (tzRow?.properties as any)?.timeZone || 'Asia/Ho_Chi_Minh';
    const f = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz });
    await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: changeKeyboard(requestId, true) });
    return tg('answerCallbackQuery', {
      callback_query_id: q.id,
      text: `This overlaps with ${c.name || c.code} (${f(c.check_in_at)} → ${f(c.check_out_at)}). Tap "Accept anyway" to save it.`,
      show_alert: true,
    });
  }
  await tg('editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: q.message.message_id,
    reply_markup: { inline_keyboard: [[{ text: ok ? '✅ Accepted' : '❌ Declined', callback_data: 'x' }]] },
  });
  await tg('answerCallbackQuery', {
    callback_query_id: q.id,
    text: ok ? 'Accepted. The guest’s times are updated.' : 'Declined. Reply to this message to tell the guest why.',
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const body = await req.json().catch(() => null);
  try {
    if (req.headers.get('x-internal-secret')) {
      if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return new Response('forbidden', { status: 403 });
      if (body?.type === 'notify') await notify(Number(body.message_id));
      if (body?.type === 'remind') await remind(String(body.request_id), String(body.reason));
      if (body?.type === 'ready') await readyReminder(String(body.booking_id));
      if (body?.type === 'checkout') await checkoutNotice(String(body.booking_id));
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
