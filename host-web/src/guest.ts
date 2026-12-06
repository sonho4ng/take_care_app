// Guest view in the browser (phones included).
// Where the property comes from, in order:
//   guest.html#p=...      data packed in the link ("Quick link" from the host editor)
//   guest.html?code=ABC   stays/ABC.json published with the site ("Permanent link")
//   guest.html?demo       the demo
//   guest.html            what the host is editing in this browser, else the demo
import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { buildViewerHtml } from '../../shared/viewerHtml';
import { decodeProperty } from './shareLink';

const STORAGE_KEY = 'take-care-host-property';

function isProperty(p: any): p is Property {
  return !!p && p.version === 1 && Array.isArray(p.scenes);
}

async function load(): Promise<Property> {
  const hash = new URLSearchParams(location.hash.slice(1));
  const packed = hash.get('p');
  if (packed) {
    const p = await decodeProperty(packed).catch(() => null);
    if (isProperty(p)) return p;
    throw new Error('This link is broken. Please ask your host for a new one.');
  }

  const query = new URLSearchParams(location.search);
  const code = query.get('code')?.trim().toUpperCase();
  if (code) {
    if (code === SAMPLE_PROPERTY.code) return SAMPLE_PROPERTY;
    const res = await fetch(`stays/${encodeURIComponent(code)}.json`, { cache: 'no-cache' }).catch(() => null);
    const p = res?.ok ? await res.json().catch(() => null) : null;
    if (isProperty(p)) return p;
    throw new Error(`No stay found for code "${code}". Please check the link from your host.`);
  }

  if (query.has('demo')) return SAMPLE_PROPERTY;

  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (isProperty(p) && p.scenes.length) return p;
  } catch {
    // fall through
  }
  return SAMPLE_PROPERTY;
}

function showError(message: string) {
  const div = document.createElement('div');
  div.style.cssText = 'color:#ddd;font:16px system-ui,sans-serif;padding:40px 24px;text-align:center;';
  div.textContent = message;
  document.body.appendChild(div);
}

load().then(
  (property) => {
    const frame = document.createElement('iframe');
    frame.title = 'Guest view';
    frame.srcdoc = buildViewerHtml(property);
    document.body.appendChild(frame);
    document.title = property.name;
  },
  (err: Error) => showError(err.message),
);
