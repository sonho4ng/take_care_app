import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';

// Where hosts' properties will live once the backend exists (phase 3).
// Until then: the demo code works offline, and a QR code / input can hold
// a URL to a JSON file exported from the host editor.
export const API_URL = '';

function validate(p: any): Property {
  if (!p || p.version !== 1 || !Array.isArray(p.scenes)) throw new Error('This is not a valid stay.');
  return p as Property;
}

/** Accepts a stay code (e.g. "DEMO") or a URL to a property JSON file. */
export async function loadProperty(input: string): Promise<Property> {
  const value = input.trim();
  if (!value) throw new Error('Enter your stay code.');

  if (/^https?:\/\//i.test(value)) {
    const res = await fetch(value);
    if (!res.ok) throw new Error(`Could not load the stay (HTTP ${res.status}).`);
    return validate(await res.json());
  }

  const code = value.toUpperCase().replace(/\s+/g, '');
  if (code === SAMPLE_PROPERTY.code) return SAMPLE_PROPERTY;

  if (API_URL) {
    const res = await fetch(`${API_URL}/properties/${encodeURIComponent(code)}`);
    if (res.ok) return validate(await res.json());
  }
  throw new Error(`No stay found for code "${code}". Check the code from your host.`);
}
