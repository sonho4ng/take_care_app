import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

function isProperty(p: any): p is Property {
  return !!p && p.version === 1 && Array.isArray(p.scenes);
}

/** A typed code, or a scanned guest link like https://…/guest.html?code=ABC → "ABC". */
export function extractCode(input: string): string {
  const value = input.trim();
  if (/^https?:\/\//i.test(value)) {
    const m = value.match(/[?&]code=([^&#]+)/i);
    if (m) return decodeURIComponent(m[1]).toUpperCase();
    if (/[?&]demo\b/i.test(value)) return SAMPLE_PROPERTY.code;
    throw new Error('This QR code is not a Take Care stay.');
  }
  return value.toUpperCase().replace(/\s+/g, '');
}

/** Loads a stay by code (or guest link) from Supabase. */
export async function loadProperty(input: string): Promise<Property> {
  if (!input.trim()) throw new Error('Enter your stay code.');
  const code = extractCode(input);
  if (code === SAMPLE_PROPERTY.code) return SAMPLE_PROPERTY;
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
  if (!isProperty(p)) throw new Error(`No stay found for code "${code}". Check the code from your host.`);
  return p;
}
