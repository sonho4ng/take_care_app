// Calendar sync: bookings from the iCal export of Airbnb, Booking.com, VRBO… (see 20261219000000_team_crm.sql).
//   { property_id }  from the host page (signed in): sync that stay's calendars now
//   { all: true }    from the database every 30 minutes (x-internal-secret): sync every calendar
// New reservations become bookings with their own guest code (times: the stay's usual check-in / check-out);
// changed dates are updated; a future reservation that left the calendar (cancelled) is removed;
// a reservation that is already there (same dates, e.g. from another calendar or typed by the host) is skipped;
// a synced booking the host deleted is not brought back.
// Secrets: INTERNAL_SECRET (same as the database's private.settings 'internal_secret').
import { createClient } from 'npm:@supabase/supabase-js@2';
import { feedLabel, guestName, hostNote, isBlock, parseIcal } from '../_shared/ical.ts';

const INTERNAL_SECRET = Deno.env.get('INTERNAL_SECRET') ?? '';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

interface Feed {
  id: string;
  property_id: string;
  url: string;
  label: string;
}
interface Result {
  feed: string;
  added: number;
  updated: number;
  removed: number;
  error?: string;
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}
const hhmm = (v: unknown, dflt: string) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? v : dflt);

async function syncFeed(feed: Feed): Promise<Result> {
  const r: Result = { feed: feed.id, added: 0, updated: 0, removed: 0 };
  try {
    const res = await fetch(feed.url, { headers: { 'User-Agent': 'TakeCare-calendar-sync/1.0', Accept: 'text/calendar, */*' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`The calendar answered ${res.status}.`);
    const events = parseIcal((await res.text()).slice(0, 2_000_000));
    if (!events) throw new Error('This link is not a calendar (.ics).');

    const { data: prop } = await db.from('properties').select('id, data').eq('id', feed.property_id).single();
    if (!prop) throw new Error('Stay not found.');
    const tz = (prop.data?.timeZone as string) || 'Asia/Ho_Chi_Minh';
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const inTime = hhmm(prop.data?.info?.checkIn, '14:00');
    const outTime = hhmm(prop.data?.info?.checkOut, '12:00');
    const label = feedLabel(feed.url, feed.label);
    const prefix = `${feed.id.slice(0, 8)}:`;

    const { data: existing, error } = await db
      .from('bookings')
      .select('id, external_uid, check_in_date, check_out_date, check_in_at')
      .eq('property_id', feed.property_id)
      .gte('check_out_date', today);
    if (error) throw new Error(error.message);
    const seen = new Set<string>();

    for (const e of events) {
      if (isBlock(e) || e.end < today || e.end <= e.start) continue;
      const uid = (prefix + e.uid).slice(0, 300);
      seen.add(uid);
      const mine = existing?.find((b) => b.external_uid === uid);
      if (mine) {
        if (mine.check_in_date !== e.start || mine.check_out_date !== e.end) {
          const { error: ue } = await db.from('bookings').update({ check_in_date: e.start, check_out_date: e.end }).eq('id', mine.id);
          if (!ue) r.updated++;
        }
        continue;
      }
      if (existing?.some((b) => b.check_in_date === e.start && b.check_out_date === e.end)) continue; // already there
      const { data: ignored } = await db.rpc('ical_is_ignored', { p_property: feed.property_id, p_uid: uid });
      if (ignored) continue;
      for (let i = 0; i < 5; i++) {
        const { error: ie } = await db.from('bookings').insert({
          property_id: feed.property_id,
          code: newCode(),
          guest_name: guestName(e),
          check_in_date: e.start,
          check_in_time: inTime,
          check_out_date: e.end,
          check_out_time: outTime,
          source: 'ical',
          external_uid: uid,
          host_note: hostNote(e, label),
        });
        if (!ie) {
          r.added++;
          break;
        }
        if (ie.code !== '23505' || /external_uid/.test(ie.message)) break; // only a taken guest code is tried again
      }
    }
    // cancelled: a future synced reservation no longer in this calendar
    const gone = (existing ?? []).filter((b) => b.external_uid?.startsWith(prefix) && !seen.has(b.external_uid) && Date.parse(b.check_in_at) > Date.now());
    if (gone.length) {
      const { error: de } = await db.from('bookings').delete().in('id', gone.map((b) => b.id));
      if (!de) r.removed = gone.length;
    }
    await db.from('ical_feeds').update({ last_sync_at: new Date().toISOString(), last_error: '', last_count: events.length }).eq('id', feed.id);
  } catch (e) {
    r.error = e instanceof Error ? e.message : String(e);
    await db.from('ical_feeds').update({ last_sync_at: new Date().toISOString(), last_error: r.error.slice(0, 300) }).eq('id', feed.id);
  }
  return r;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const body = await req.json().catch(() => ({}));

  // every calendar (the database, every 30 minutes)
  if (body?.all) {
    if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) return json({ error: 'forbidden' }, 403);
    const { data: feeds } = await db.from('ical_feeds').select('id, property_id, url, label');
    const results: Result[] = [];
    for (const f of feeds ?? []) results.push(await syncFeed(f));
    return json({ results });
  }

  // one stay, now (the host)
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!u?.user) return json({ error: 'Please sign in again.' }, 401);
  const propertyId = String(body?.property_id ?? '');
  const { data: prop } = await db.from('properties').select('id').eq('id', propertyId).eq('owner', u.user.id).maybeSingle();
  if (!prop) return json({ error: 'Stay not found.' }, 404);
  const { data: feeds } = await db.from('ical_feeds').select('id, property_id, url, label').eq('property_id', propertyId);
  const results: Result[] = [];
  for (const f of feeds ?? []) results.push(await syncFeed(f));
  return json({ results });
});
