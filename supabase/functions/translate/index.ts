// Machine translation for Take Care (Google Cloud Translation, Basic v2).
//  - Host editor (signed in):  {type:'property', property_id} → translate the stay's new/changed texts into every language.
//  - Database trigger:         {type:'message', message_id}   → translate one chat message for its reader, then tell Telegram.
// Each text is translated once and kept for good (translation_cache): guests never cause a translation.
//
// Secrets: GOOGLE_TRANSLATE_KEY (without it: "placeholder mode": nothing is translated, guests read the original text),
//          INTERNAL_SECRET (same as the telegram function), TRANSLATE_MONTHLY_LIMIT (characters, default 450000).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { collectTexts } from '../_shared/stayText.ts';

const KEY = Deno.env.get('GOOGLE_TRANSLATE_KEY') ?? '';
const INTERNAL_SECRET = Deno.env.get('INTERNAL_SECRET') ?? '';
const LIMIT = Number(Deno.env.get('TRANSLATE_MONTHLY_LIMIT') ?? '450000');
const GOOGLE_API = Deno.env.get('GOOGLE_TRANSLATE_API') ?? 'https://translation.googleapis.com/language/translate/v2';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;

const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const LANGS = ['vi', 'en', 'zh', 'ko', 'ja', 'fr'];
const GOOGLE_CODE: Record<string, string> = { vi: 'vi', en: 'en', zh: 'zh-CN', ko: 'ko', ja: 'ja', fr: 'fr' };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- the translation service ----------
// `backticks` → <span translate="no">, so passwords and codes are never changed.
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
function toHtml(s: string) {
  return s
    .replace(/[&<>]/g, (c) => ESC[c])
    .replace(/`([^`\n]+)`/g, '<span translate="no">$1</span>')
    .replace(/\n/g, '<br>');
}
function fromHtml(s: string) {
  return s
    .replace(/<br\s*\/?>\s?/gi, '\n')
    .replace(/<span translate="no">([\s\S]*?)<\/span>/gi, '`$1`')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

class QuotaError extends Error {}

/** Translates texts (placeholder mode: returns them unchanged). Throws QuotaError when the monthly limit is reached. */
async function machineTranslate(texts: string[], src: string, tgt: string): Promise<string[]> {
  if (!KEY) return texts;
  const out: string[] = [];
  // Google: at most 128 texts per call; keep each call well under 30k characters
  for (let i = 0; i < texts.length; ) {
    const batch: string[] = [];
    let size = 0;
    while (i < texts.length && batch.length < 100 && (size === 0 || size + texts[i].length < 20000)) {
      size += texts[i].length;
      batch.push(texts[i++]);
    }
    const { data: ok, error } = await db.rpc('translation_reserve', { p_chars: size, p_limit: LIMIT });
    if (error) throw new Error(error.message);
    if (!ok) throw new QuotaError('Monthly translation limit reached.');
    const res = await fetch(`${GOOGLE_API}?key=${encodeURIComponent(KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: batch.map(toHtml), source: GOOGLE_CODE[src], target: GOOGLE_CODE[tgt], format: 'html' }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Google Translate ${res.status}: ${body?.error?.message ?? ''}`);
    for (const t of body.data.translations) out.push(fromHtml(t.translatedText));
  }
  return out;
}

/** Cached translations first; only missing ones go to the service (and are then cached). */
async function translateAll(texts: string[], src: string, tgt: string): Promise<{ map: Record<string, string>; missing: number }> {
  const map: Record<string, string> = {};
  if (!texts.length) return { map, missing: 0 };
  const hashes = await Promise.all(texts.map(sha256));
  const cached = new Map<string, string>();
  for (let i = 0; i < hashes.length; i += 200) {
    const { data, error } = await db
      .from('translation_cache')
      .select('hash, translated')
      .eq('src', src)
      .eq('tgt', tgt)
      .in('hash', hashes.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) cached.set(r.hash, r.translated);
  }
  const todo: number[] = [];
  texts.forEach((t, i) => {
    const hit = cached.get(hashes[i]);
    if (hit !== undefined) map[t] = hit;
    else todo.push(i);
  });
  if (!todo.length) return { map, missing: 0 };
  // placeholder mode: nothing is stored as "translated", so everything gets translated once a key is set
  if (!KEY) return { map, missing: todo.length };
  try {
    const out = await machineTranslate(todo.map((i) => texts[i]), src, tgt);
    todo.forEach((i, k) => (map[texts[i]] = out[k]));
    const rows = todo.map((i, k) => ({ src, tgt, hash: hashes[i], translated: out[k] }));
    for (let i = 0; i < rows.length; i += 500) await db.from('translation_cache').upsert(rows.slice(i, i + 500));
    return { map, missing: 0 };
  } catch (e) {
    if (e instanceof QuotaError) return { map, missing: todo.length };
    throw e;
  }
}

// ---------- a stay ----------
async function translateProperty(propertyId: string, userId: string) {
  const { data: p, error } = await db.from('properties').select('id, owner, data').eq('id', propertyId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!p || p.owner !== userId) return json({ error: 'Stay not found.' }, 404);
  const src = LANGS.includes(p.data?.lang) ? p.data.lang : 'en';
  const texts = collectTexts(p.data);
  const keep = new Set(texts);
  const { data: existing } = await db.from('property_translations').select('lang, overrides').eq('property_id', p.id);
  const result: Record<string, { total: number; missing: number }> = {};
  let limited = false;
  for (const tgt of LANGS) {
    if (tgt === src) continue;
    const { map, missing } = await translateAll(texts, src, tgt);
    if (missing && KEY) limited = true;
    // drop the host's own translations of texts that no longer exist
    const old = existing?.find((r) => r.lang === tgt)?.overrides ?? {};
    const overrides = Object.fromEntries(Object.entries(old).filter(([k]) => keep.has(k)));
    const { error: e2 } = await db
      .from('property_translations')
      .upsert({ property_id: p.id, lang: tgt, strings: map, overrides, missing, updated_at: new Date().toISOString() });
    if (e2) throw new Error(e2.message);
    result[tgt] = { total: texts.length, missing };
  }
  return json({ ok: true, source: src, langs: result, limited, placeholder: !KEY });
}

// ---------- a chat message ----------
async function translateMessage(messageId: number) {
  const { data: m } = await db
    .from('request_messages')
    .select('id, sender, body, lang, request_id, requests(owner, guest_lang, properties(lang:data->>lang))')
    .eq('id', messageId)
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const r: any = m?.requests;
  if (!m || !r) return;
  const hostLang = LANGS.includes(r.properties?.lang) ? r.properties.lang : 'en';
  const reader = m.sender === 'guest' ? hostLang : r.guest_lang;
  const src = m.lang ?? (m.sender === 'guest' ? r.guest_lang : hostLang);
  if (reader && reader !== src) {
    try {
      const { map } = await translateAll([m.body], src, reader);
      if (map[m.body] !== undefined) {
        await db.from('request_messages').update({ translated: map[m.body], tr_lang: reader }).eq('id', m.id);
      }
    } catch (e) {
      console.error('translate message', e);
    }
  }
  // then tell the host's Telegram (it shows the translation)
  if (m.sender === 'guest') {
    const { count } = await db.from('telegram_links').select('chat_id', { count: 'exact', head: true }).eq('owner', r.owner);
    if (count) {
      await fetch(`${SUPABASE_URL}/functions/v1/telegram`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-secret': INTERNAL_SECRET },
        body: JSON.stringify({ type: 'notify', message_id: m.id }),
      }).catch((e) => console.error('telegram', e));
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const body = await req.json().catch(() => null);
  try {
    if (req.headers.get('x-internal-secret')) {
      if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return json({ error: 'forbidden' }, 403);
      if (body?.type === 'message') await translateMessage(Number(body.message_id));
      return json({ ok: true });
    }
    // host editor: must be signed in
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
    if (!u?.user) return json({ error: 'Please sign in again.' }, 401);
    if (body?.type === 'property' && typeof body.property_id === 'string') return await translateProperty(body.property_id, u.user.id);
    return json({ error: 'Unknown request.' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
