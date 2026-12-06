// Guest page (phones and browsers): guest.html?code=ABC shows that stay from Supabase.
//   guest.html?code=DEMO or ?demo  → the demo
//   guest.html                     → asks for the code
import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { buildViewerHtml } from '../../shared/viewerHtml';
import { cloudConfigured, fetchStay } from './cloud';

function isProperty(p: any): p is Property {
  return !!p && p.version === 1 && Array.isArray(p.scenes);
}

async function load(code: string): Promise<Property> {
  if (code === SAMPLE_PROPERTY.code) return SAMPLE_PROPERTY;
  if (!cloudConfigured) throw new Error('This site is not connected to a server yet.');
  const p = await fetchStay(code).catch(() => {
    throw new Error('Could not reach the server. Check your internet connection and try again.');
  });
  if (!isProperty(p)) throw new Error(`No stay found for code "${code}". Please check the code from your host.`);
  return p;
}

function show(property: Property) {
  document.body.replaceChildren();
  const frame = document.createElement('iframe');
  frame.title = property.name;
  frame.srcdoc = buildViewerHtml(property, { closeButton: true });
  document.body.appendChild(frame);
  document.title = property.name;
}

function askCode(error?: string) {
  document.body.innerHTML = `
    <form class="ask">
      <div class="logo">🏠</div>
      <h1>Take Care</h1>
      <p>Enter the code from your host</p>
      <input name="code" autocomplete="off" autocapitalize="characters" placeholder="Stay code" required>
      <button>Open</button>
      <p class="err" ${error ? '' : 'hidden'}></p>
      <a href="?demo">Try the demo</a>
    </form>`;
  const form = document.querySelector('form')!;
  if (error) form.querySelector('.err')!.textContent = error;
  form.onsubmit = (e) => {
    e.preventDefault();
    const code = (form.elements.namedItem('code') as HTMLInputElement).value.trim().toUpperCase();
    location.search = '?code=' + encodeURIComponent(code);
  };
}

// Remember the last stay, so the home-screen icon opens it directly.
const LAST_KEY = 'take-care-last-code';
const params = new URLSearchParams(location.search);
const code =
  (params.has('demo') ? SAMPLE_PROPERTY.code : params.get('code')?.trim().toUpperCase()) ||
  localStorage.getItem(LAST_KEY) ||
  '';

// ✕ in the viewer: leave this stay and enter another code.
window.addEventListener('message', (e) => {
  if (e.data?.type !== 'close') return;
  localStorage.removeItem(LAST_KEY);
  history.replaceState(null, '', location.pathname);
  askCode();
});

if (!code) askCode();
else {
  document.body.innerHTML = '<p class="loading">Loading…</p>';
  load(code).then(
    (p) => {
      localStorage.setItem(LAST_KEY, code);
      show(p);
    },
    (e: Error) => {
      localStorage.removeItem(LAST_KEY);
      askCode(e.message);
    },
  );
}
