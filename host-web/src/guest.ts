// Guest page (phones, browsers, and the mobile app's WebView).
//   guest.html?code=ABC   that stay (shown instantly from the phone's copy, refreshed in the background)
//   guest.html?demo       the demo
//   guest.html?preview=1  host preview: the editor sends the data with postMessage
//   guest.html            the last stay opened on this phone, else asks for the code
import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { normalizeProperty } from '../../shared/tree';
import { cloudConfigured, fetchStay } from './cloud';
import { mountViewer } from './viewer/viewer';

const LAST_KEY = 'take-care-last-code';
const cacheKey = (code: string) => `take-care-stay:${code}`;
const params = new URLSearchParams(location.search);
const inApp = params.has('app') || typeof (window as any).ReactNativeWebView !== 'undefined';
const app = document.getElementById('app')!;

let viewer: ReturnType<typeof mountViewer> | null = null;

function show(p: Property, closeable: boolean) {
  if (viewer) return viewer.update(p);
  app.replaceChildren();
  viewer = mountViewer(app, p, {
    closeButton: closeable,
    useHistory: true,
    onClose: inApp
      ? undefined
      : () => {
          localStorage.removeItem(LAST_KEY);
          viewer?.destroy();
          viewer = null;
          history.replaceState(null, '', location.pathname);
          askCode();
        },
  });
}

function askCode(error?: string) {
  app.innerHTML = `
    <form class="ask">
      <div class="logo">🏠</div>
      <h1>Take Care</h1>
      <p>Enter the code from your host</p>
      <input name="code" autocomplete="off" autocapitalize="characters" placeholder="Stay code" required>
      <button>Open</button>
      <p class="err" hidden></p>
      <a href="?demo">Try the demo</a>
    </form>`;
  const form = app.querySelector('form')!;
  if (error) {
    const el = form.querySelector<HTMLElement>('.err')!;
    el.hidden = false;
    el.textContent = error;
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const code = (form.elements.namedItem('code') as HTMLInputElement).value.trim().toUpperCase();
    location.search = '?code=' + encodeURIComponent(code);
  };
}

function readCache(code: string): Property | null {
  try {
    const raw = localStorage.getItem(cacheKey(code));
    return raw ? normalizeProperty(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

async function openStay(code: string) {
  if (code === SAMPLE_PROPERTY.code) {
    localStorage.setItem(LAST_KEY, code);
    return show(SAMPLE_PROPERTY, true);
  }
  // 1) instant: the copy saved on this phone
  const cached = readCache(code);
  if (cached) show(cached, true);
  else app.innerHTML = '<p class="loading">Loading…</p>';

  // 2) fresh copy from the server; re-render only if the host changed something
  if (!cloudConfigured) return cached ? undefined : askCode('This site is not connected to a server yet.');
  let raw: unknown;
  try {
    raw = await fetchStay(code);
  } catch {
    if (!cached) askCode('Could not reach the server. Check your internet connection and try again.');
    return;
  }
  if (!raw) {
    localStorage.removeItem(cacheKey(code));
    localStorage.removeItem(LAST_KEY);
    viewer?.destroy();
    viewer = null;
    return askCode(`No stay found for code "${code}". Please check the code from your host.`);
  }
  const text = JSON.stringify(raw);
  localStorage.setItem(LAST_KEY, code);
  if (text === localStorage.getItem(cacheKey(code))) return;
  try {
    localStorage.setItem(cacheKey(code), text);
  } catch {
    // storage full: still show it
  }
  show(normalizeProperty(raw), true);
}

function startPreview() {
  // The host editor (same origin) sends the unsaved stay.
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    show(normalizeProperty(structuredClone(e.data.property)), false);
  });
  window.parent.postMessage({ type: 'preview-ready' }, location.origin);
}

// Cache photos on the phone (see public/sw.js). Not in the host preview.
if ('serviceWorker' in navigator && !params.has('preview') && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (params.has('preview')) startPreview();
else {
  const code = (params.has('demo') ? SAMPLE_PROPERTY.code : params.get('code')?.trim().toUpperCase()) || localStorage.getItem(LAST_KEY) || '';
  if (!code) askCode();
  else void openStay(code);
}
