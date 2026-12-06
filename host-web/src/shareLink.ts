// Pack a whole property into a URL-safe string (deflate + base64url), so a guest
// link can carry the data without a backend.
import type { Property } from '../../shared/types';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function encodeProperty(p: Property): Promise<string> {
  const stream = new Blob([JSON.stringify(p)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export async function decodeProperty(s: string): Promise<Property> {
  const stream = new Blob([fromBase64Url(s)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}

/** URL of guest.html next to the current page (works on localhost and on GitHub Pages). */
export function guestPageUrl(): string {
  return new URL('guest.html', location.href).href.split('#')[0].split('?')[0];
}
