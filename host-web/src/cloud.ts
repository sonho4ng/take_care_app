// Everything the host pages need from Supabase (login, properties, photo/video uploads, requests inbox).
// The guest page uses guestApi.ts (plain fetch, no Supabase library).
import { createClient, type Session } from '@supabase/supabase-js';
import type { Booking, Img, Property } from '../../shared/types';
import type { ChangeDecision, EtaKind, GuestRequest, RequestMessage, RequestStatus, StayChange } from '../../shared/requests';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const cloudConfigured = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = cloudConfigured
  ? createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

function sb() {
  if (!supabase) throw new Error('Supabase is not configured (see README).');
  return supabase;
}

// ---------------- auth ----------------
export async function getSession(): Promise<Session | null> {
  return supabase ? (await supabase.auth.getSession()).data.session : null;
}
export function onAuthChange(cb: (event: string, session: Session | null) => void) {
  supabase?.auth.onAuthStateChange((event, session) => cb(event, session));
}
export async function signIn(email: string, password: string) {
  const { error } = await sb().auth.signInWithPassword({ email, password });
  if (error) throw error;
}
/** Returns true when the account still needs email confirmation. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const { data, error } = await sb().auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw error;
  return !data.session;
}
export async function sendPasswordReset(email: string) {
  const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
  if (error) throw error;
}
export async function setNewPassword(password: string) {
  const { error } = await sb().auth.updateUser({ password });
  if (error) throw error;
}
export async function signOut() {
  await sb().auth.signOut();
}

// ---------------- properties ----------------
export interface PropertyRow {
  id: string;
  code: string;
  data: Property;
  updated_at: string;
}

export async function listProperties(): Promise<PropertyRow[]> {
  const { data, error } = await sb()
    .from('properties')
    .select('id, code, data, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data as PropertyRow[];
}

export async function getProperty(id: string): Promise<PropertyRow> {
  const { data, error } = await sb().from('properties').select('id, code, data, updated_at').eq('id', id).single();
  if (error) throw error;
  return data as PropertyRow;
}

export async function codeAvailable(code: string, exceptId?: string): Promise<boolean> {
  const { data, error } = await sb().rpc('code_available', { p_code: code, p_except: exceptId ?? null });
  if (error) throw error;
  return !!data;
}

export async function createProperty(p: Property): Promise<PropertyRow> {
  const { data, error } = await sb()
    .from('properties')
    .insert({ code: p.code, data: p })
    .select('id, code, data, updated_at')
    .single();
  if (error) throw friendly(error);
  return data as PropertyRow;
}

export class ConflictError extends Error {}

/**
 * Saves only if nobody saved in between (from the app or another tab);
 * otherwise throws ConflictError so the editor can reload.
 */
export async function saveProperty(row: PropertyRow, p: Property): Promise<PropertyRow> {
  const { data, error } = await sb()
    .from('properties')
    .update({ code: p.code, data: p })
    .eq('id', row.id)
    .eq('updated_at', row.updated_at)
    .select('id, code, data, updated_at');
  if (error) throw friendly(error);
  if (!data.length) throw new ConflictError('This stay was changed on another device.');
  return data[0] as PropertyRow;
}

export async function deleteProperty(id: string) {
  const { error } = await sb().from('properties').delete().eq('id', id);
  if (error) throw error;
}

// ---------------- bookings (each guest: own code and dates) ----------------
const BOOKING_BASE =
  'id, property_id, code, guest_name, guest_phone, check_in_date, check_in_time, check_out_date, check_out_time, check_in_at, check_out_at, active_from, active_until, created_at';
/** with the room status (20261214000000_stay_care.sql), check-out (20261215000000_checkout.sql),
 *  review (20261216000000_guide_extras.sql) and first open (20261217000000_stats_guests.sql);
 *  fewer columns until those files were run */
const COL_LEVELS = [
  `${BOOKING_BASE}, room_ready_at, checked_out_at, room_checked_at, room_check_ok, room_check_note, review_rating, review_note, reviewed_at, host_note, link_sent_at, source, phone_key`,
  `${BOOKING_BASE}, room_ready_at, checked_out_at, room_checked_at, room_check_ok, room_check_note, review_rating, review_note, reviewed_at`,
  `${BOOKING_BASE}, room_ready_at, checked_out_at, room_checked_at, room_check_ok, room_check_note`,
  `${BOOKING_BASE}, room_ready_at`,
  BOOKING_BASE,
];
let BOOKING_COLS = COL_LEVELS[0];
const noReadyColumn = (e: { code?: string; message: string }) => e.code === '42703' || /room_ready_at|checked_out_at|room_check|review_|host_note|link_sent_at|source|phone_key/.test(e.message);

export type BookingInput = Pick<Booking, 'code' | 'guest_name' | 'guest_phone' | 'check_in_date' | 'check_in_time' | 'check_out_date' | 'check_out_time'>;

function bookingError(error: { code?: string; message: string }): Error {
  if (/relation .*bookings.* does not exist|bookings/.test(error.message) && error.code === '42P01')
    return new Error('The database is not updated yet: run supabase/migrations/20261211000000_bookings.sql (see README).');
  if (error.code === '23514' || /Check-out must be after check-in/.test(error.message)) return new Error('Check-out must be after check-in.');
  if (error.code === '23505') return new Error('This guest code is already used. Choose another one.');
  return new Error(error.message);
}

/** Bookings of all the host's stays that end after `since` (default: 30 days ago), soonest first. */
export async function listBookings(propertyId?: string, since = new Date(Date.now() - 30 * 86400_000)): Promise<Booking[]> {
  const run = () => {
    let q = sb().from('bookings').select(BOOKING_COLS).gte('check_out_at', since.toISOString()).order('check_in_at');
    if (propertyId) q = q.eq('property_id', propertyId);
    return q;
  };
  let { data, error } = await run();
  while (error && BOOKING_COLS !== BOOKING_BASE && noReadyColumn(error)) {
    BOOKING_COLS = COL_LEVELS[COL_LEVELS.indexOf(BOOKING_COLS) + 1];
    ({ data, error } = await run());
  }
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') throw bookingError({ ...error, code: '42P01', message: 'bookings' });
    throw bookingError(error);
  }
  return (data ?? []) as unknown as Booking[];
}

/** New booking. A taken code (very rare with random codes) is reported as a 23505 error. */
export async function createBooking(propertyId: string, b: BookingInput): Promise<Booking> {
  const { data, error } = await sb().from('bookings').insert({ property_id: propertyId, ...b }).select(BOOKING_COLS).single();
  if (error) throw Object.assign(bookingError(error), { code: error.code });
  return data as unknown as Booking;
}

export async function updateBooking(id: string, b: Partial<BookingInput>): Promise<Booking> {
  const { data, error } = await sb().from('bookings').update(b).eq('id', id).select(BOOKING_COLS).single();
  if (error) throw bookingError(error);
  return data as unknown as Booking;
}

/** "Room ready" (only the host marks it; the guest sees it on Home and gets a notification), or back to "being cleaned". */
export async function setRoomReady(id: string, ready: boolean): Promise<string | null> {
  const at = ready ? new Date().toISOString() : null;
  const { error } = await sb().from('bookings').update({ room_ready_at: at }).eq('id', id);
  if (error) {
    if (noReadyColumn(error)) throw new Error('The database is not updated yet: run supabase/migrations/20261214000000_stay_care.sql (see README).');
    throw new Error(error.message);
  }
  return at;
}

/** After check-out: the host checked the room. ok = all good (the guest is told); a note is for the host only. */
export async function setRoomChecked(id: string, ok: boolean, note = ''): Promise<string> {
  const at = new Date().toISOString();
  const { error } = await sb().from('bookings').update({ room_checked_at: at, room_check_ok: ok, room_check_note: note.slice(0, 500) }).eq('id', id);
  if (error) {
    if (noReadyColumn(error)) throw new Error('The database is not updated yet: run supabase/migrations/20261215000000_checkout.sql (see README).');
    throw new Error(error.message);
  }
  return at;
}

export async function deleteBooking(id: string) {
  await deleteGuestDocs({ bookingId: id }).catch(() => undefined); // passport / ID photos first (files are not deleted with the row)
  const { error } = await sb().from('bookings').delete().eq('id', id);
  if (error) throw bookingError(error);
}

// ---------------- guests: notes, history, link sent (20261219000000_team_crm.sql) ----------------
const NOT_UPDATED = 'The database is not updated yet: run supabase/migrations/20261219000000_team_crm.sql (see README).';
const missing = (e: { code?: string; message: string }) => e.code === '42703' || e.code === '42P01' || e.code === 'PGRST202' || e.code === 'PGRST205' || /does not exist|schema cache/.test(e.message);

/** The guest's phone, as the database matches guests: the last 9 digits (8 digits or more). */
export function phoneKey(phone: string): string | null {
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-9) : null;
}

/** The host sent the guest their link (shown on Today until then). */
export async function markLinkSent(id: string): Promise<void> {
  await sb().from('bookings').update({ link_sent_at: new Date().toISOString() }).eq('id', id);
}

export async function setBookingNote(id: string, note: string): Promise<void> {
  const { error } = await sb().from('bookings').update({ host_note: note.slice(0, 2000) }).eq('id', id);
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
}

/** Every stay of one guest (same phone), newest first, all of the host's houses. */
export async function guestHistory(key: string): Promise<Booking[]> {
  const { data, error } = await sb().from('bookings').select(BOOKING_COLS).eq('phone_key', key).order('check_in_at', { ascending: false }).limit(100);
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
  return (data ?? []) as unknown as Booking[];
}

/** How many stays each of these guests has had ({} until the SQL file was run). */
export async function stayCounts(keys: string[]): Promise<Record<string, number>> {
  const uniq = [...new Set(keys.filter(Boolean))];
  if (!uniq.length) return {};
  const { data, error } = await sb().from('bookings').select('phone_key').in('phone_key', uniq).limit(5000);
  if (error) return {};
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { phone_key: string }[]) out[r.phone_key] = (out[r.phone_key] ?? 0) + 1;
  return out;
}

export async function getGuestNote(key: string): Promise<string> {
  const { data, error } = await sb().from('guest_notes').select('note').eq('phone_key', key).maybeSingle();
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
  return (data?.note as string) ?? '';
}

export async function setGuestNote(key: string, note: string): Promise<void> {
  const text = note.trim().slice(0, 2000);
  const { error } = text
    ? await sb().from('guest_notes').upsert({ phone_key: key, note: text, updated_at: new Date().toISOString() }, { onConflict: 'owner,phone_key' })
    : await sb().from('guest_notes').delete().eq('phone_key', key);
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
}

/** "Forget this guest": their past stays (with ID photos) and the note. A stay that has not ended yet is kept. */
export async function forgetGuest(key: string): Promise<number> {
  const past = (await guestHistory(key)).filter((b) => Date.parse(b.check_out_at) < Date.now());
  for (const b of past) await deleteGuestDocs({ bookingId: b.id }).catch(() => undefined);
  if (past.length) {
    const { error } = await sb().from('bookings').delete().in('id', past.map((b) => b.id));
    if (error) throw new Error(error.message);
  }
  await sb().from('guest_notes').delete().eq('phone_key', key);
  return past.length;
}

// ---------------- calendar sync (iCal) ----------------
export interface IcalFeed {
  id: string;
  property_id: string;
  url: string;
  label: string;
  last_sync_at: string | null;
  last_error: string;
  last_count: number | null;
}
export async function listFeeds(propertyId: string): Promise<IcalFeed[]> {
  const { data, error } = await sb().from('ical_feeds').select('id, property_id, url, label, last_sync_at, last_error, last_count').eq('property_id', propertyId).order('created_at');
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
  return (data ?? []) as IcalFeed[];
}
export async function addFeed(propertyId: string, url: string): Promise<void> {
  const u = url.trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\/\S+$/i.test(u)) throw new Error('Paste the calendar link (it starts with https:// or webcal://).');
  const { error } = await sb().from('ical_feeds').insert({ property_id: propertyId, url: u });
  if (error) throw new Error(error.code === '23505' ? 'This calendar is already added.' : missing(error) ? NOT_UPDATED : error.message);
}
export async function removeFeed(id: string): Promise<void> {
  const { error } = await sb().from('ical_feeds').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
export interface SyncResult {
  feed: string;
  added: number;
  updated: number;
  removed: number;
  error?: string;
}
/** Sync a stay's calendars now (the `ical` function). */
export async function syncFeeds(propertyId: string): Promise<SyncResult[]> {
  const { data, error } = await sb().functions.invoke('ical', { body: { property_id: propertyId } });
  if (error) throw new Error('Calendar sync is not set up yet: deploy the ical function (see README).');
  return ((data as { results?: SyncResult[] })?.results ?? []) as SyncResult[];
}

// ---------------- team (20261219000000_team_crm.sql) ----------------
export type TeamInfo =
  | { role: 'owner'; members: { email: string; since: string }[]; invites: string[] }
  | { role: 'staff'; owner_email: string };
/** null: the database is not updated yet (everyone is a host). */
export async function teamInfo(): Promise<TeamInfo | null> {
  const { data, error } = await sb().rpc('team_info');
  if (error) return null;
  return data as TeamInfo;
}
/** After sign-in: join a team this e-mail was invited to. */
export async function teamAccept(): Promise<'joined' | 'none' | 'has_stays'> {
  const { data, error } = await sb().rpc('team_accept');
  if (error) return 'none';
  return data as 'joined' | 'none' | 'has_stays';
}
export async function teamInvite(email: string): Promise<void> {
  const { error } = await sb().rpc('team_invite', { p_email: email });
  if (error) throw new Error(missing(error) ? NOT_UPDATED : error.message);
}
export async function teamRemove(email: string): Promise<void> {
  const { error } = await sb().rpc('team_remove', { p_email: email });
  if (error) throw new Error(error.message);
}
export async function teamLeave(): Promise<void> {
  const { error } = await sb().rpc('team_leave');
  if (error) throw new Error(error.message);
}

// ---------------- quick replies (kept on the account, the same on every device) ----------------
export async function saveQuickReplies(list: string[]): Promise<void> {
  const { error } = await sb().auth.updateUser({ data: { quickReplies: list.map((x) => x.trim().slice(0, 300)).filter(Boolean).slice(0, 12) } });
  if (error) throw new Error(error.message);
}

// ---------------- passport / ID photos (20261216000000_guide_extras.sql) ----------------
const DOCS = 'guest-docs';
export interface GuestDoc {
  id: string;
  booking_id: string;
  path: string;
  created_at: string;
}

/** Number of uploaded ID photos per booking of one stay ({} until the SQL file was run). */
export async function hostDocCounts(propertyId: string): Promise<Record<string, number>> {
  const { data, error } = await sb().rpc('host_doc_counts', { p_property: propertyId });
  if (error) return {};
  return (data ?? {}) as Record<string, number>;
}

/** The ID photos of a booking, with links that work for 10 minutes. */
export async function listGuestDocs(bookingId: string): Promise<(GuestDoc & { url: string })[]> {
  const { data, error } = await sb().from('guest_documents').select('id, booking_id, path, created_at').eq('booking_id', bookingId).order('created_at');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as GuestDoc[];
  if (!rows.length) return [];
  const { data: signed } = await sb().storage.from(DOCS).createSignedUrls(rows.map((r) => r.path), 600);
  const urls = new Map((signed ?? []).map((x) => [x.path, x.signedUrl]));
  // a handed-out place without a file (the upload failed) is left out
  return rows.filter((r) => urls.get(r.path)).map((r) => ({ ...r, url: urls.get(r.path)! }));
}

/** Delete ID photos: one, all of a booking, or all of bookings that ended more than 7 days ago. */
export async function deleteGuestDocs(which: { id?: string; bookingId?: string; endedBefore?: Date }): Promise<number> {
  let q = sb().from('guest_documents').select('id, path, booking_id, bookings!inner(check_out_at)');
  if (which.id) q = q.eq('id', which.id);
  if (which.bookingId) q = q.eq('booking_id', which.bookingId);
  if (which.endedBefore) q = q.lt('bookings.check_out_at', which.endedBefore.toISOString());
  const { data, error } = await q.limit(500);
  if (error) return 0; // database not updated yet
  const rows = (data ?? []) as unknown as GuestDoc[];
  if (!rows.length) return 0;
  await sb().storage.from(DOCS).remove(rows.map((r) => r.path));
  await sb().from('guest_documents').delete().in('id', rows.map((r) => r.id));
  return rows.length;
}

/** Done when the host app opens: ID photos are kept until 7 days after check-out. */
export function cleanupGuestDocs() {
  void deleteGuestDocs({ endedBefore: new Date(Date.now() - 7 * 86400_000) }).catch(() => undefined);
}

function friendly(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('This guest code is already used. Choose another one.');
  if (error.code === '23514') return new Error('Guest code: 3–20 letters or digits.');
  return new Error(error.message);
}

// ---------------- photos & video ----------------
const BUCKET = 'media';
const YEAR = '31536000'; // file names never change, so browsers/CDN may keep them for a year
const SIZES = [320, 640, 1280, 2560]; // thumb, small phones, medium (most phones), full (zoom)

async function userId(): Promise<string> {
  const user = (await sb().auth.getUser()).data.user;
  if (!user) throw new Error('Please sign in again.');
  return user.id;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** WebP if this browser can make it (smaller), else JPEG. */
async function encode(canvas: HTMLCanvasElement): Promise<{ blob: Blob; ext: string; type: string }> {
  const webp = await canvasBlob(canvas, 'image/webp', 0.82);
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp', type: 'image/webp' };
  const jpg = await canvasBlob(canvas, 'image/jpeg', 0.85);
  if (!jpg) throw new Error('Could not process the image.');
  return { blob: jpg, ext: 'jpg', type: 'image/jpeg' };
}

async function upload(path: string, blob: Blob, contentType: string): Promise<string> {
  const { error } = await sb().storage.from(BUCKET).upload(path, blob, { contentType, cacheControl: YEAR, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message)) throw new Error('Storage is not set up: run supabase/migrations/20261207000000_v2_media.sql in Supabase.');
    throw error;
  }
  return sb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Makes 3 sizes of a photo in the browser (no server work) and uploads them. */
export async function uploadPhoto(file: File | Blob, propertyId: string): Promise<Img> {
  const uid = await userId();
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const { width, height } = bitmap;
  const base = `${uid}/${propertyId}/${crypto.randomUUID()}`;
  const src: Img['src'] = [];
  // e.g. 4000 px wide → 320, 1280, 2560; 1000 px wide → 320, 1000
  const widths = [...new Set(SIZES.map((s) => Math.min(s, width)))];
  for (const w of widths) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = Math.round((height * w) / width);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { blob, ext, type } = await encode(canvas);
    src.push({ w, url: await upload(`${base}-${w}.${ext}`, blob, type) });
  }
  bitmap.close();
  const full = src[src.length - 1].w;
  return { w: full, h: Math.round((height * full) / width), src };
}

export const MAX_VIDEO_MB = 50;

/** Uploads the way-in video and a poster frame. */
export async function uploadVideo(file: File, propertyId: string): Promise<{ url: string; poster?: string }> {
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`The video is larger than ${MAX_VIDEO_MB} MB. Please shorten or compress it, or use a YouTube link.`);
  const uid = await userId();
  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
  const url = await upload(`${uid}/${propertyId}/${crypto.randomUUID()}.${ext}`, file, file.type || 'video/mp4');
  let poster: string | undefined;
  try {
    const frame = await videoFrame(file);
    if (frame) poster = (await uploadPhoto(frame, propertyId)).src[0].url;
  } catch {
    // poster is optional
  }
  return { url, poster };
}

/** First frame (at ~1s) of a video, as an image. */
function videoFrame(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = URL.createObjectURL(file);
    const done = (b: Blob | null) => {
      URL.revokeObjectURL(v.src);
      resolve(b);
    };
    v.onloadeddata = () => (v.currentTime = Math.min(1, v.duration / 2 || 0));
    v.onseeked = () => {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      c.toBlob(done, 'image/jpeg', 0.85);
    };
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
  });
}

// ---------------- statistics ----------------
export interface StatsResult {
  totals: { p: string; k: string; i: string; e: string; n: number }[];
  daily: { d: string; n: number }[];
  /** personal links opened, per check-in day (undefined: database not updated yet, see 20261218000000_stats_privacy.sql) */
  links?: { p: string; d: string; e: 'opened' | 'opened_before'; n: number }[];
}
/** Hosts: totals since a day for one stay (or all of them with null). */
export async function hostStats(propertyId: string | null, since: string): Promise<StatsResult> {
  const { data, error } = await sb().rpc('host_stats', { p_property: propertyId, p_since: since });
  if (error) {
    if (error.code === 'PGRST202' || /host_stats/.test(error.message))
      throw new Error('The database is not updated yet: run supabase/migrations/20261212000000_stats.sql (see README).');
    throw error;
  }
  return data as StatsResult;
}

export interface RequestStat {
  property_id: string;
  title: string;
  kind: string;
  status?: string;
  urgent?: boolean;
  created_at?: string;
  seen_at?: string | null;
  done_at?: string | null;
  guest_ok?: boolean | null;
}
/** Hosts: requests since a day (which are the most common, how fast they were handled). */
export async function requestTitlesSince(propertyId: string | null, since: string): Promise<RequestStat[]> {
  const run = async (cols: string) => {
    let q = sb().from('requests').select(cols).gte('created_at', since);
    if (propertyId) q = q.eq('property_id', propertyId);
    return q.limit(5000);
  };
  let { data, error } = await run('property_id, title, kind, status, urgent, created_at, seen_at, done_at, guest_ok');
  if (error) ({ data, error } = await run('property_id, title, kind')); // before 20261213000000_request_care.sql
  if (error) throw error;
  return (data ?? []) as unknown as RequestStat[];
}

// ---------------- guest requests: host side ----------------
export interface HostRequest {
  id: string;
  property_id: string;
  kind: string;
  title: string;
  icon: string;
  status: RequestStatus;
  host_unread: number;
  created_at: string;
  updated_at: string;
  guest_lang?: string;
  properties: { code: string; name: string | null; lang?: string | null; tz?: string | null } | null;
  bookings?: { code: string; guest_name: string; guest_phone: string; check_in_date?: string; check_in_time?: string; check_out_date?: string; check_out_time?: string } | null;
  request_messages: (RequestMessage & { via: string })[];
  urgent?: boolean;
  eta_at?: string | null;
  eta_kind?: EtaKind | null;
  guest_ok?: boolean | null;
  done_at?: string | null;
  change?: StayChange | null;
  decision?: ChangeDecision | null;
}

export async function listRequests(): Promise<HostRequest[]> {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const query = (cols: string) =>
    sb()
      .from('requests')
      .select(cols)
      .or(`status.in.(new,seen,in_progress),updated_at.gt.${since}`)
      .order('updated_at', { ascending: false })
      .order('id', { referencedTable: 'request_messages', ascending: true })
      .limit(200);
  const msgCols = 'request_messages(id, sender, body, via, created_at, lang, translated, tr_lang)';
  const care = 'urgent, eta_at, eta_kind, guest_ok, done_at';
  let { data, error } = await query(
    `id, property_id, kind, title, icon, status, host_unread, guest_lang, created_at, updated_at, ${care}, change, decision, properties(code, name:data->>name, lang:data->>lang, tz:data->>timeZone), bookings(code, guest_name, guest_phone, check_in_date, check_in_time, check_out_date, check_out_time), ${msgCols}`,
  );
  if (error) {
    // database not updated yet (20261214000000_stay_care.sql): without stay changes
    ({ data, error } = await query(
      `id, property_id, kind, title, icon, status, host_unread, guest_lang, created_at, updated_at, ${care}, properties(code, name:data->>name, lang:data->>lang, tz:data->>timeZone), bookings(code, guest_name, guest_phone), ${msgCols}`,
    ));
  }
  if (error) {
    // database not updated yet (20261213000000_request_care.sql): without urgent / expected time / guest's answer
    ({ data, error } = await query(
      `id, property_id, kind, title, icon, status, host_unread, guest_lang, created_at, updated_at, properties(code, name:data->>name, lang:data->>lang), bookings(code, guest_name, guest_phone), ${msgCols}`,
    ));
  }
  if (error) {
    // database not updated yet (20261211000000_bookings.sql): without the guest's booking
    ({ data, error } = await query(
      `id, property_id, kind, title, icon, status, host_unread, guest_lang, created_at, updated_at, properties(code, name:data->>name, lang:data->>lang), ${msgCols}`,
    ));
  }
  if (error && /does not exist/.test(error.message)) {
    // database not updated yet (20261209000000_i18n.sql): without translations
    ({ data, error } = await query(
      'id, property_id, kind, title, icon, status, host_unread, created_at, updated_at, properties(code, name:data->>name), request_messages(id, sender, body, via, created_at)',
    ));
  }
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as HostRequest[];
}

/** Yes / no to a stay change. Yes moves the booking's times. { clash } = the new times overlap another guest (nothing saved). */
export async function decideChange(
  id: string,
  ok: boolean,
  a: { time?: string; nights?: number; fee?: string; reason?: string; force?: boolean } = {},
): Promise<{ ok?: boolean; clash?: { name: string; code: string; check_in_at: string; check_out_at: string } }> {
  const { data, error } = await sb().rpc('host_decide_change', {
    p_request: id,
    p_ok: ok,
    p_time: a.time ?? null,
    p_nights: a.nights ?? null,
    p_fee: a.fee ?? '',
    p_reason: a.reason ?? '',
    p_force: a.force ?? false,
  });
  if (error) throw new Error(error.message);
  return data ?? {};
}

/** A lost item: searching / found / sent back / not found. The note goes to the guest as a message. */
export async function lostUpdate(id: string, result: 'searching' | 'found' | 'sent' | 'not_found', note = '') {
  const { error } = await sb().rpc('host_lost_update', { p_request: id, p_result: result, p_note: note });
  if (error) throw new Error(error.message);
}

export async function setRequestStatus(id: string, status: 'seen' | 'in_progress' | 'done') {
  const { error } = await sb().from('requests').update({ status, host_unread: 0 }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Expected time: "within" (done by then) or "at" (the host / a repairer comes then). null clears it. Marks the request In progress. */
export async function setRequestEta(id: string, at: Date | null, kind: EtaKind = 'within') {
  const { error } = await sb()
    .from('requests')
    .update({ status: 'in_progress', host_unread: 0, eta_at: at ? at.toISOString() : null, eta_kind: at ? kind : null })
    .eq('id', id);
  if (error) {
    if (/eta_at|eta_kind/.test(error.message)) throw new Error('The database is not updated yet: run supabase/migrations/20261213000000_request_care.sql (see README).');
    throw new Error(error.message);
  }
}

export async function markRequestRead(id: string) {
  const { error } = await sb().from('requests').update({ host_unread: 0 }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function replyRequest(id: string, body: string) {
  const { error } = await sb().from('request_messages').insert({ request_id: id, sender: 'host', body });
  if (error) throw new Error(error.message);
}

export async function deleteRequest(id: string) {
  const { error } = await sb().from('requests').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Live updates: any change to the host's requests, and each new guest message. */
export function subscribeRequests(onChange: () => void, onGuestMessage: (m: { request_id: string; body: string }) => void) {
  const ch = sb()
    .channel('host-requests')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_messages' }, (p) => {
      const m = p.new as { request_id: string; body: string; sender: string };
      if (p.eventType === 'INSERT' && m.sender === 'guest') onGuestMessage(m);
      onChange(); // UPDATE: a translation arrived
    })
    .subscribe();
  return () => void sb().removeChannel(ch);
}

// ---------------- translations (host) ----------------
export interface TranslationRow {
  lang: string;
  strings: Record<string, string>;
  overrides: Record<string, string>;
  missing: number;
  updated_at: string;
}
export interface TranslateResult {
  ok?: boolean;
  limited?: boolean;
  placeholder?: boolean;
  error?: string;
}

/** Translates the stay's new or changed texts (the server skips everything translated before). */
export async function translateStay(propertyId: string): Promise<TranslateResult> {
  const { data, error } = await sb().functions.invoke('translate', { body: { type: 'property', property_id: propertyId } });
  if (error) {
    let msg = error.message;
    try {
      msg = (await (error as any).context?.json())?.error ?? msg;
    } catch {
      // keep the first message
    }
    throw new Error(msg);
  }
  return data as TranslateResult;
}

export async function listTranslations(propertyId: string): Promise<TranslationRow[]> {
  const { data, error } = await sb()
    .from('property_translations')
    .select('lang, strings, overrides, missing, updated_at')
    .eq('property_id', propertyId);
  if (error) throw new Error(error.message);
  return (data ?? []) as TranslationRow[];
}

/** The host's own translations for one language. */
export async function saveOverrides(propertyId: string, lang: string, overrides: Record<string, string>, exists: boolean) {
  const q = exists
    ? sb().from('property_translations').update({ overrides }).eq('property_id', propertyId).eq('lang', lang)
    : sb().from('property_translations').insert({ property_id: propertyId, lang, overrides });
  const { error } = await q;
  if (error) throw new Error(error.message);
}

/** The host's language, kept in the account (so every device uses it). */
export async function saveAccountLang(lang: string) {
  const { error } = await sb().auth.updateUser({ data: { lang } });
  if (error) throw new Error(error.message);
}

// ---------------- Telegram ----------------
export const TELEGRAM_BOT = (import.meta.env.VITE_TELEGRAM_BOT as string | undefined) ?? '';

export async function telegramLink(): Promise<string> {
  const { data, error } = await sb().rpc('telegram_link_code');
  if (error) throw new Error(error.message);
  return `https://t.me/${TELEGRAM_BOT}?start=${data}`;
}

export async function listTelegramChats(): Promise<{ chat_id: number; name: string }[]> {
  const { data, error } = await sb().from('telegram_links').select('chat_id, name').order('created_at');
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function removeTelegramChat(chatId: number) {
  const { error } = await sb().from('telegram_links').delete().eq('chat_id', chatId);
  if (error) throw new Error(error.message);
}
