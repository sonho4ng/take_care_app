import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export const DEMO_CODE = 'DEMO';

/** A typed code, or a scanned guest link like https://…/guest.html?code=ABC → "ABC". */
export function extractCode(input: string): string {
  const value = input.trim();
  if (/^https?:\/\//i.test(value)) {
    const m = value.match(/[?&]code=([^&#]+)/i);
    if (m) return decodeURIComponent(m[1]).toUpperCase();
    if (/[?&]demo\b/i.test(value)) return DEMO_CODE;
    throw new Error('This QR code is not a Take Care stay.');
  }
  return value.toUpperCase().replace(/\s+/g, '');
}

/**
 * Checks that a stay exists for this code (or guest link) and returns the code.
 * The stay itself is shown by the hosted guest page, which caches photos and data.
 */
export async function findStay(input: string): Promise<string> {
  if (!input.trim()) throw new Error('Enter your stay code.');
  const code = extractCode(input);
  if (code === DEMO_CODE) return code;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error('The app is not connected to a server yet.');

  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_stay`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_code: code }),
    });
  } catch {
    throw new Error('Could not reach the server. Check your internet connection.');
  }
  if (!res.ok) throw new Error(`Server error (${res.status}). Please try again.`);
  const p = await res.json();
  if (!p || typeof p !== 'object') throw new Error(`No stay found for code "${code}". Check the code from your host.`);
  return code;
}
