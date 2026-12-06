// Guest page (phones, browsers, and the mobile app's WebView).
//   guest.html?code=ABC   that stay (shown instantly from the phone's copy, refreshed in the background)
//   guest.html?demo       the demo
//   guest.html?preview=1  host preview: the editor sends the data with postMessage (&lang=ko to preview a language)
//   guest.html            the last stay opened on this phone, else asks for the code
// The first visit asks for a language; 🌐 changes it. Texts come translated from the server (never translated here).
import type { Property } from '../../shared/types';
import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { normalizeProperty } from '../../shared/tree';
import { DEFAULT_PRESETS } from '../../shared/requests';
import { HTML_LANG, isLang, makeT, type Lang, type T } from '../../shared/i18n';
import { GUEST_TEXT } from '../../shared/guestText';
import { applyTranslations } from '../../supabase/functions/_shared/stayText';
import { cloudConfigured, cloudRequestsApi, fetchStayLang } from './cloud';
import { demoRequestsApi, mountRequests, type RequestsApi } from './viewer/requests';
import { mountViewer } from './viewer/viewer';
import { mountFaq } from './viewer/faq';
import { pickLanguage } from './viewer/langPicker';

const LAST_KEY = 'take-care-last-code';
const LANG_KEY = 'take-care-lang';
const cacheKey = (code: string, lang: Lang) => `take-care-stay:${code}:${lang}`;
const params = new URLSearchParams(location.search);
const inApp = params.has('app') || typeof (window as any).ReactNativeWebView !== 'undefined';
const isPreview = params.has('preview');
const app = document.getElementById('app')!;

let lang: Lang = 'en';
let t: T = makeT(undefined);

function setLang(l: Lang) {
  lang = l;
  t = makeT(GUEST_TEXT[l]);
  document.documentElement.lang = HTML_LANG[l];
}

let viewer: ReturnType<typeof mountViewer> | null = null;
let requests: ReturnType<typeof mountRequests> | null = null;
let faq: ReturnType<typeof mountFaq> | null = null;
let shellFor = ''; // code the shell was built for

type Mode = 'cloud' | 'demo' | 'preview';

/** Requests tab: real for a stay from the server, simulated for the demo, inert in the host preview. */
function requestsApi(p: Property, mode: Mode): RequestsApi | null {
  if (mode === 'demo') return demoRequestsApi(t);
  if (mode === 'preview' || !cloudConfigured) return null;
  return cloudRequestsApi(p.code, lang);
}

/** The stay as this guest reads it: translated texts, and the built-in request buttons in the app's own words. */
function localize(orig: Property, tr: Record<string, string>): Property {
  const shown = lang === orig.lang ? structuredClone(orig) : applyTranslations(orig, tr);
  const vi = GUEST_TEXT.vi ?? {};
  shown.requests.presets.forEach((p, i) => {
    const d = DEFAULT_PRESETS.find((x) => x.id === p.id);
    const src = orig.requests.presets[i]?.label;
    if (d && (src === d.label || src === vi[d.label])) p.label = t(d.label);
  });
  return shown;
}

async function changeLanguage() {
  const next = await pickLanguage(lang, false);
  if (next === lang) return;
  localStorage.setItem(LANG_KEY, next);
  location.reload();
}

function show(orig: Property, tr: Record<string, string>, closeable: boolean, mode: Mode = 'cloud') {
  const p = localize(orig, tr);
  const translated = lang !== orig.lang && Object.keys(tr).length > 0;
  const wantTabs = p.requests.enabled;
  const key = `${p.code}|${wantTabs}|${mode}`;
  if (viewer && shellFor === key) {
    viewer.update(p, orig);
    requests?.update(p);
    faq?.update(p, orig);
    return;
  }
  destroyAll();
  shellFor = key;
  // tabs: FAQ · Home · Requests (Requests only when the host turned it on)
  app.innerHTML = `
    <div class="tcg">
      <div class="tcg-pane" data-pane="faq" hidden></div>
      <div class="tcg-pane" data-pane="home"></div>
      ${wantTabs ? '<div class="tcg-pane" data-pane="requests" hidden></div>' : ''}
      <nav class="tcg-tabs">
        <button data-tab="faq"><span class="i">❓</span>${t('FAQ')}</button>
        <button data-tab="home" class="on"><span class="i">🏠</span>${t('Home')}</button>
        ${wantTabs ? `<button data-tab="requests"><span class="i">🛎️</span>${t('Requests')}<b class="badge" hidden></b></button>` : ''}
      </nav>
    </div>`;
  const home = app.querySelector<HTMLElement>('[data-pane="home"]')!;
  const panes = [...app.querySelectorAll<HTMLElement>('[data-pane]')];
  const selectTab = (tab: string) => {
    app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
    for (const pane of panes) pane.hidden = pane.dataset.pane !== tab;
    requests?.setActive(tab === 'requests');
  };
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab!)));
  faq = mountFaq(app.querySelector<HTMLElement>('[data-pane="faq"]')!, p, {
    t,
    original: orig,
    onShow: (entityId, faqId) => {
      selectTab('home');
      viewer?.goTo(entityId, faqId);
    },
    onAsk: wantTabs
      ? () => {
          selectTab('requests');
          requests?.ask();
        }
      : null,
  });
  if (wantTabs) {
    const reqPane = app.querySelector<HTMLElement>('[data-pane="requests"]')!;
    const badge = app.querySelector<HTMLElement>('.badge')!;
    requests = mountRequests(reqPane, p, {
      api: requestsApi(p, mode),
      t,
      lang,
      sourceLabel: (id) => orig.requests.presets.find((x) => x.id === id)?.label,
      notice:
        mode === 'demo'
          ? t('Demo: requests stay on this phone and a pretend host answers.')
          : mode === 'preview'
            ? t('Preview: this is what guests see. Nothing is sent from here.')
            : undefined,
      onUnread: (n) => {
        badge.hidden = n === 0;
        badge.textContent = String(n);
      },
    });
  }
  viewer = mountViewer(home, p, {
    closeButton: closeable,
    useHistory: true,
    t,
    original: orig,
    note: translated ? t('Translated automatically') : undefined,
    onLanguage: mode === 'preview' ? undefined : () => void changeLanguage(),
    onClose: inApp
      ? undefined
      : () => {
          localStorage.removeItem(LAST_KEY);
          destroyAll();
          history.replaceState(null, '', location.pathname);
          askCode();
        },
  });
}

function destroyAll() {
  viewer?.destroy();
  requests?.destroy();
  faq?.destroy();
  viewer = null;
  requests = null;
  faq = null;
  shellFor = '';
}

function askCode(error?: string) {
  app.innerHTML = `
    <form class="ask">
      <div class="logo">🏠</div>
      <h1>Take Care</h1>
      <p>${t('Enter the code from your host')}</p>
      <input name="code" autocomplete="off" autocapitalize="characters" placeholder="${t('Stay code')}" required>
      <button>${t('Open')}</button>
      <p class="err" hidden></p>
      <a href="?demo">${t('Try the demo')}</a>
      <a href="#" data-lang>🌐 ${t('Language')}</a>
    </form>`;
  const form = app.querySelector('form')!;
  if (error) {
    const el = form.querySelector<HTMLElement>('.err')!;
    el.hidden = false;
    el.textContent = error;
  }
  form.querySelector<HTMLElement>('[data-lang]')!.onclick = (e) => {
    e.preventDefault();
    void changeLanguage();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const code = (form.elements.namedItem('code') as HTMLInputElement).value.trim().toUpperCase();
    location.search = '?code=' + encodeURIComponent(code);
  };
}

type Cached = { data: unknown; tr: Record<string, string> };

function readCache(code: string): { p: Property; tr: Record<string, string> } | null {
  try {
    const raw = localStorage.getItem(cacheKey(code, lang));
    if (!raw) return null;
    const c = JSON.parse(raw) as Cached;
    return { p: normalizeProperty(c.data), tr: c.tr ?? {} };
  } catch {
    return null;
  }
}

async function openStay(code: string) {
  if (code === SAMPLE_PROPERTY.code) {
    localStorage.setItem(LAST_KEY, code);
    return show(SAMPLE_PROPERTY, {}, true, 'demo');
  }
  // 1) instant: the copy saved on this phone (per language)
  const cached = readCache(code);
  if (cached) show(cached.p, cached.tr, true);
  else app.innerHTML = `<p class="loading">${t('Loading…')}</p>`;

  // 2) fresh copy from the server; re-render only if the host changed something
  if (!cloudConfigured) return cached ? undefined : askCode(t('This site is not connected to a server yet.'));
  let res: Cached | null;
  try {
    res = await fetchStayLang(code, lang);
  } catch {
    if (!cached) askCode(t('Could not reach the server. Check your internet connection and try again.'));
    return;
  }
  if (!res) {
    for (const k of Object.keys(localStorage)) if (k.startsWith(`take-care-stay:${code}`)) localStorage.removeItem(k);
    localStorage.removeItem(LAST_KEY);
    destroyAll();
    return askCode(t('No stay found for code "{code}". Please check the code from your host.', { code }));
  }
  const text = JSON.stringify(res);
  localStorage.setItem(LAST_KEY, code);
  if (text === localStorage.getItem(cacheKey(code, lang))) return;
  try {
    localStorage.removeItem(`take-care-stay:${code}`); // copy from before languages
    localStorage.setItem(cacheKey(code, lang), text);
  } catch {
    // storage full: still show it
  }
  show(normalizeProperty(res.data), res.tr ?? {}, true);
}

function startPreview() {
  // The host editor (same origin) sends the unsaved stay, and the translations of the language being previewed.
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    const p = normalizeProperty(structuredClone(e.data.property));
    const want = params.get('lang');
    setLang(isLang(want) ? want : p.lang);
    show(p, e.data.tr ?? {}, false, 'preview');
  });
  window.parent.postMessage({ type: 'preview-ready' }, location.origin);
}

// Cache photos on the phone (see public/sw.js). Not in the host preview.
if ('serviceWorker' in navigator && !isPreview && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function start() {
  if (isPreview) return startPreview();
  // language: ?lang=, else the one chosen before, else ask (first visit)
  const fromUrl = params.get('lang');
  const saved = isLang(fromUrl) ? fromUrl : localStorage.getItem(LANG_KEY);
  const l: Lang = isLang(saved) ? saved : await pickLanguage(null, true);
  localStorage.setItem(LANG_KEY, l);
  setLang(l);

  const code = (params.has('demo') ? SAMPLE_PROPERTY.code : params.get('code')?.trim().toUpperCase()) || localStorage.getItem(LAST_KEY) || '';
  if (!code) askCode();
  else void openStay(code);
}
void start();
