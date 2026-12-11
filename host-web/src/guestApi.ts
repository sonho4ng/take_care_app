// What the guest page needs from the server, with plain fetch (no Supabase library: about 200 KB less for guests,
// who often open the page on a roaming SIM). Guests never sign in: every call goes through a database function
// (rpc) that checks the stay code and this phone's secret token. The host pages use cloud.ts.
import type { GuestRequest } from '../../shared/requests';
import type { RequestsApi } from './viewer/requests';
import type { StayApi, StayStatus } from './viewer/stayCard';

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const cloudConfigured = !!(URL_ && KEY);

/** Public key for web push (VITE_VAPID_PUBLIC_KEY); '' = push is not set up. */
export const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';

const DOCS = 'guest-docs';

/** An error from the server, with PostgREST's code (e.g. PGRST202: the function does not exist yet). */
class ServerError extends Error {
  constructor(
    message: string,
    public code = '',
  ) {
    super(message);
  }
}

const headers = (extra: Record<string, string> = {}) => ({ apikey: KEY!, Authorization: `Bearer ${KEY}`, ...extra });

/** Call a database function as a guest. */
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!cloudConfigured) throw new ServerError('Supabase is not configured (see README).');
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ServerError(body?.message ?? `${res.status} ${res.statusText}`, body?.code ?? '');
  return body as T;
}

/** A host signed in on this browser (Supabase keeps the session as sb-<project>-auth-token): not a guest. */
export function hostSignedIn(): boolean {
  if (!URL_) return false;
  try {
    const ref = new URL(URL_).hostname.split('.')[0];
    return !!localStorage.getItem(`sb-${ref}-auth-token`);
  } catch {
    return false;
  }
}

// ---------------- the stay ----------------
/** The stay plus its translations into `lang` ({ data, tr }), or null if the code does not exist.
 *  Outside the stay's dates the server leaves out the door code and Wi-Fi password. */
export async function fetchStayLang(code: string, lang: string): Promise<{ data: unknown; tr: Record<string, string> } | null> {
  try {
    return (await rpc<{ data: unknown; tr: Record<string, string> } | null>('get_stay_lang', { p_code: code, p_lang: lang })) ?? null;
  } catch (e) {
    // database not updated yet (20261209000000_i18n.sql): the stay without translations
    if ((e as ServerError).code === 'PGRST202' || /get_stay_lang/.test((e as Error).message)) {
      const raw = await rpc<unknown>('get_stay', { p_code: code });
      return raw ? { data: raw, tr: {} } : null;
    }
    throw e;
  }
}

// ---------------- statistics ----------------
/** A batch of view / tap events (see viewer/tracker.ts). Silently ignored before the database is updated. */
export async function trackStats(code: string, events: { k: string; i: string; e: string }[]) {
  try {
    await rpc<void>('guest_track', { p_code: code, p_token: guestToken(), p_events: events });
  } catch (e) {
    if ((e as ServerError).code !== 'PGRST202') throw e;
  }
}

// ---------------- requests and the stay card ----------------
const TOKEN_KEY = 'take-care-guest-token';

/** Secret id of this phone, so a guest only ever sees their own requests. */
export function guestToken(): string {
  let t = localStorage.getItem(TOKEN_KEY);
  if (!t || !/^[0-9a-f-]{36}$/.test(t)) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    t = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    localStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}

export function cloudRequestsApi(code: string, lang?: string): RequestsApi {
  const call = <T>(fn: string, args: Record<string, unknown>) => rpc<T>(fn, { p_code: code, p_token: guestToken(), ...args });
  return {
    list: async (readId) => (await call<GuestRequest[]>('guest_requests', readId ? { p_read: readId } : {})) ?? [],
    create: (kind, title, icon, note) =>
      call<string>('guest_create_request', { p_kind: kind, p_title: title, p_icon: icon, p_note: note, ...(lang ? { p_lang: lang } : {}) }).catch(
        (e: Error) => {
          // database not updated yet: send without the language
          if (lang && /guest_create_request|p_lang/.test(e.message)) return call<string>('guest_create_request', { p_kind: kind, p_title: title, p_icon: icon, p_note: note });
          throw e;
        },
      ),
    send: (requestId, body) => call<void>('guest_send_message', { p_request: requestId, p_body: body }),
    cancel: (requestId) => call<void>('guest_cancel_request', { p_request: requestId }),
    confirm: (requestId, ok) => call<void>('guest_confirm', { p_request: requestId, p_ok: ok }),
    subscribePush: (sub) => call<void>('guest_push_subscribe', { p_sub: sub, p_lang: lang ?? 'en' }),
  };
}

/** A photo of a passport / ID, made smaller in the browser (longest side 1600 px, JPEG). */
async function idPhotoBlob(file: File | Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the photo.'))), 'image/jpeg', 0.85));
}

/** The guest's booking: times, room status, stay changes (20261214000000_stay_care.sql). */
export function cloudStayApi(code: string, lang?: string): StayApi {
  const call = <T>(fn: string, args: Record<string, unknown>) => rpc<T>(fn, { p_code: code, p_token: guestToken(), ...args });
  return {
    status: async () => {
      try {
        return await call<StayStatus | null>('guest_stay_status', {});
      } catch (e) {
        // database not updated yet: no card
        if (/guest_stay_status|schema cache|does not exist/i.test((e as Error).message)) return null;
        throw e;
      }
    },
    createChange: (change, note) => call<string>('guest_create_change', { p_change: change, p_note: note, p_lang: lang ?? 'en' }),
    cancel: (requestId) => call<void>('guest_cancel_request', { p_request: requestId }),
    checkOut: () => call<void>('guest_check_out', {}),
    reportLost: (note) => call<string>('guest_report_lost', { p_note: note, p_lang: lang ?? 'en' }),
    review: (rating, note) => call<void>('guest_review', { p_rating: rating, p_note: note, p_lang: lang ?? 'en' }),
    uploadId: async (file) => {
      const blob = await idPhotoBlob(file);
      // the server hands out one place to upload to (15 minutes), the storage policy only allows that place
      const path = await call<string>('guest_doc_slot', {});
      const res = await fetch(`${URL_}/storage/v1/object/${DOCS}/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }),
        body: blob,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `${res.status} ${res.statusText}`);
    },
  };
}
