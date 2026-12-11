// Guest page (phones, browsers, and the mobile app's WebView).
//   guest.html?code=ABC   that stay (shown instantly from the phone's copy, refreshed in the background)
//   guest.html?demo       the demo
//   guest.html?preview=1  host preview: the editor sends the data with postMessage (&lang=ko to preview a language)
//   guest.html            the last stay opened on this phone, else asks for the code
// The first visit asks for a language; 🌐 changes it. Texts come translated from the server (never translated here).
import '@fontsource-variable/inter';
import type { Property } from '../../shared/types';
import { lockedStay, normalizeProperty, pickSrc, stayAccess, thumbUrl } from '../../shared/tree';
import { DEFAULT_PRESETS } from '../../shared/requests';
import { HTML_LANG, LANGS, guessLang, isLang, makeT, unkeep, type Lang, type T } from '../../shared/i18n';
import { GUEST_TEXT } from '../../shared/guestText';
import { applyTranslations } from '../../supabase/functions/_shared/stayText';
import { VAPID_PUBLIC_KEY, cloudConfigured, cloudRequestsApi, cloudStayApi, fetchStayLang, hostSignedIn, trackStats } from './guestApi';
import { makePush } from './viewer/push';
import { demoStayApi, mountStayCard } from './viewer/stayCard';
import { setStatsEnabled, startTracker, statsEnabled, type Tracker } from './viewer/tracker';
import { demoRequestsApi, mountRequests, type RequestsApi } from './viewer/requests';
import { mountViewer } from './viewer/viewer';
import { mountFaq } from './viewer/faq';
import { hasNearby, mountNearby } from './viewer/nearby';
import { pickLanguage } from './viewer/langPicker';
import { I } from './viewer/icons';
import { contactHtml } from './viewer/quickInfo';
import './viewer/system.css'; // last: the one design system for guest pages (overrides the modules' own styles)

const LAST_KEY = 'take-care-last-code';
/** the demo stay's code (its data is loaded only when someone opens the demo) */
const DEMO_CODE = 'DEMO';
const LANG_KEY = 'take-care-lang';
const cacheKey = (code: string, lang: Lang) => `take-care-stay:${code}:${lang}`;
const params = new URLSearchParams(location.search);
const inApp = params.has('app') || typeof (window as any).ReactNativeWebView !== 'undefined';
const isPreview = params.has('preview');
const app = document.getElementById('app')!;

let lang: Lang = 'en';
/** ?tab=requests (&request=id): open the Requests tab (a tapped notification) */
let openFromLink = params.get('tab') === 'requests' ? params.get('request') || '1' : '';
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open-home') {
    // room ready / a stay change answered: the card on Home
    app.querySelector<HTMLElement>('[data-tab="home"]')?.click();
    stayCard?.refresh();
    return;
  }
  if (e.data?.type !== 'open-request') return;
  app.querySelector<HTMLElement>('[data-tab="requests"]')?.click();
  if (e.data.request) requests?.openRequest(e.data.request);
});
/** first visit: the language was taken from the phone, so tell the guest once and offer to change it */
let langHint = false;
let t: T = makeT(undefined);

function setLang(l: Lang) {
  lang = l;
  t = makeT(GUEST_TEXT[l]);
  document.documentElement.lang = HTML_LANG[l];
}

let viewer: ReturnType<typeof mountViewer> | null = null;
let requests: ReturnType<typeof mountRequests> | null = null;
let faq: ReturnType<typeof mountFaq> | null = null;
let nearby: ReturnType<typeof mountNearby> | null = null;
let stayCard: ReturnType<typeof mountStayCard> | null = null;
let shellFor = ''; // code the shell was built for
/** statistics for the host (real stays only: not the demo, not the host preview) */
let tracker: Tracker | null = null;
let trackerFor = '';
const onSearch = (text: string, found: boolean) => (found ? tracker?.cancelMiss() : tracker?.searchMiss(text));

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

// ---------- the stay's own colour ----------
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
function luminance(c: number[]) {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const darkenTo = (c: number[], max: number) => {
  let x = c;
  for (let i = 0; i < 40 && luminance(x) > max; i++) x = x.map((v) => v * 0.92);
  return x;
};
const mixWhite = (c: number[], w: number) => c.map((v) => v + (255 - v) * w);
/** Guest pages use the host's colour (buttons, pins, highlights), made dark enough for white text. */
function applyAccent(hex: string | undefined) {
  const st = document.documentElement.style;
  const keys = ['--tc-accent', '--tc-accent-ink', '--tc-accent-soft', '--tc-accent-line'];
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return keys.forEach((k) => st.removeProperty(k));
  const c = darkenTo(hexRgb(hex), 0.2);
  st.setProperty('--tc-accent', rgbHex(c));
  st.setProperty('--tc-accent-ink', rgbHex(darkenTo(c, 0.13)));
  st.setProperty('--tc-accent-soft', rgbHex(mixWhite(c, 0.9)));
  st.setProperty('--tc-accent-line', rgbHex(mixWhite(c, 0.7)));
}

/** What is on screen, to hide the secrets when the stay's time is up while the page is open. */
let shown: { args: Parameters<typeof show>; access: ReturnType<typeof stayAccess> } | null = null;
setInterval(() => {
  if (shown && stayAccess(shown.args[0].info) !== shown.access) show(...shown.args);
}, 60_000);

function show(full: Property, tr: Record<string, string>, closeable: boolean, mode: Mode = 'cloud') {
  const access = stayAccess(full.info);
  if (mode === 'cloud' && cloudConfigured && trackerFor !== full.code) {
    tracker?.stop();
    trackerFor = full.code;
    // a signed-in host opening a guest's link (to check it) is not a guest: nothing is sent
    tracker = startTracker(full.code, app, async (events) => {
      if (hostSignedIn()) return;
      await trackStats(full.code, events);
    });
  }
  const kind = full.codeKind === 'booking' ? 'booking' : 'house';
  tracker?.track('open', lang, kind); // once a day: guests per day
  tracker?.track('guest', lang, kind); // once for this code: how many guests
  shown = { args: [full, tr, closeable, mode], access };
  // outside the stay's dates: no door code / Wi-Fi password, no requests (the server refuses them too);
  // the guide and the call button stay, so guests can read ahead and reach their host
  const orig = lockedStay(full);
  const p = localize(orig, tr);
  applyAccent(orig.accent);
  const translated = lang !== orig.lang && Object.keys(tr).length > 0;
  // the house code (QR at the door) opens the guide only: requests need the guest's personal link
  const wantTabs = p.requests.enabled && access === 'open' && orig.codeKind !== 'house';
  const wantNearby = hasNearby(p);
  // one place to reach the host: Call / Zalo on top, then the request buttons and the chat (when allowed)
  const wantContact = wantTabs || !!contactHtml(p, t);
  // "Your stay" on Home (countdown, room ready, stay changes): a guest's personal link, or the demo
  const wantCard = (mode === 'cloud' && cloudConfigured && orig.codeKind === 'booking') || mode === 'demo';
  const key = `${p.code}|${wantTabs}|${wantNearby}|${wantContact}|${wantCard}|${mode}`;
  if (viewer && shellFor === key) {
    viewer.update(p, orig);
    requests?.update(p);
    faq?.update(p, orig);
    nearby?.update(p);
    if (!wantTabs) contactOnly(p);
    return;
  }
  destroyAll();
  shellFor = key;
  // tabs: Home · FAQ · Nearby · Contact (Nearby when the host added places; Contact = call / Zalo + requests and chat)
  app.innerHTML = `
    <div class="tcg">
      <div class="tcg-pane" data-pane="home"></div>
      <div class="tcg-pane" data-pane="faq" hidden></div>
      ${wantNearby ? '<div class="tcg-pane" data-pane="nearby" hidden></div>' : ''}
      ${wantContact ? '<div class="tcg-pane" data-pane="requests" hidden></div>' : ''}
      <div class="tcg-offline" ${navigator.onLine === false ? '' : 'hidden'} role="status">${I.offline}<span>${t('You are offline. You can still read this guide.')}</span></div>
      <nav class="tcg-tabs">
        <button data-tab="home" class="on">${I.home}<span>${t('Home')}</span></button>
        <button data-tab="faq">${I.faq}<span>${t('FAQ')}</span></button>
        ${wantNearby ? `<button data-tab="nearby">${I.nearby}<span>${t('Nearby')}</span></button>` : ''}
        ${wantContact ? `<button data-tab="requests">${I.chat}<span>${t('Contact')}</span><b class="badge" hidden></b></button>` : ''}
      </nav>
    </div>`;
  const home = app.querySelector<HTMLElement>('[data-pane="home"]')!;
  const panes = [...app.querySelectorAll<HTMLElement>('[data-pane]')];
  const selectTab = (tab: string) => {
    app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
    for (const pane of panes) pane.hidden = pane.dataset.pane !== tab;
    requests?.setActive(tab === 'requests');
    app.querySelector<HTMLElement>('.tcg-hint')?.remove(); // the hint is for the first screen only
  };
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab!)));
  // notifications (the host answered, the room is ready): real stays in a browser (the app's WebView cannot get web push)
  const cloudApi = mode === 'cloud' && cloudConfigured ? cloudRequestsApi(p.code, lang) : null;
  const push = cloudApi && !inApp ? makePush(VAPID_PUBLIC_KEY, (sub) => cloudApi.subscribePush!(sub)) : null;
  if (wantCard) {
    stayCard = mountStayCard({
      api: mode === 'demo' ? demoStayApi(p.info.checkIn || '14:00', p.info.checkOut || '12:00') : cloudStayApi(p.code, lang),
      t,
      lang,
      locale: HTML_LANG[lang],
      canAsk: p.requests.enabled,
      checklist: p.checkoutItems ?? [],
      reviewLinks: p.reviewLinks,
      idDocs: p.idDocs,
      privacyUrl: `privacy.html?lang=${lang}`,
      push,
      cacheKey: `take-care-staystatus:${p.code}`,
      // a stay change was accepted: the times (and when the door code shows) moved
      onTimesChanged: mode === 'cloud' ? () => void openStay(p.code) : undefined,
    });
  }
  faq = mountFaq(app.querySelector<HTMLElement>('[data-pane="faq"]')!, p, {
    t,
    locale: HTML_LANG[lang],
    original: orig,
    onSearch,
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
  if (wantNearby)
    nearby = mountNearby(app.querySelector<HTMLElement>('[data-pane="nearby"]')!, p, {
      t,
      // "Ask host to book": a request with the place's name (as the host wrote it)
      onBook: wantTabs
        ? (n) => {
            selectTab('requests');
            requests?.book(unkeep(orig.nearby.find((x) => x.id === n.id)?.name || n.name));
          }
        : undefined,
    });
  if (wantTabs) {
    const reqPane = app.querySelector<HTMLElement>('[data-pane="requests"]')!;
    const badge = app.querySelector<HTMLElement>('.badge')!;
    const api = requestsApi(p, mode);
    requests = mountRequests(reqPane, p, {
      api,
      // notifications when the host answers: real stays in a browser (the app's WebView cannot get web push)
      push,
      t,
      lang,
      sourceLabel: (id) => orig.requests.presets.find((x) => x.id === id)?.label,
      notice:
        mode === 'demo'
          ? t('Demo: requests stay on this phone and a pretend host answers.')
          : mode === 'preview'
            ? t('Preview: this is what guests see. Nothing is sent from here.')
            : undefined,
      top: (x) => contactHtml(x, t, true, HTML_LANG[lang]),
      onStayChange: stayCard
        ? () => {
            selectTab('home');
            viewer?.goTo(p.root.id);
            stayCard?.focus();
          }
        : undefined,
      onUnread: (n) => {
        badge.hidden = n === 0;
        badge.textContent = String(n);
      },
    });
  } else if (wantContact) contactOnly(p);
  // opened from a notification: straight to that request
  if (wantTabs && openFromLink) {
    selectTab('requests');
    if (openFromLink !== '1') requests?.openRequest(openFromLink);
    openFromLink = '';
  }
  if (langHint && mode !== 'preview') showLangHint();
  if (mode !== 'preview') void saveForOffline(orig);
  viewer = mountViewer(home, p, {
    closeButton: closeable,
    useHistory: true,
    t,
    original: orig,
    note: translated ? t('Translated automatically') : undefined,
    onOpen: (id) => tracker?.track('entity', id, 'open'),
    onSearch,
    footNote: mode === 'cloud' ? t('Your host sees only totals, never what you did. Nothing is sold or shared with anyone else. Kept 6 months at most.') : undefined,
    privacyUrl: mode === 'preview' ? undefined : `privacy.html?lang=${lang}`,
    statsToggle:
      mode === 'cloud'
        ? { label: t('Send anonymous totals to your host'), on: statsEnabled(), onChange: (on) => setStatsEnabled(on) }
        : undefined,
    topCard: stayCard?.el ?? null,
    onLanguage: mode === 'preview' ? undefined : () => void changeLanguage(),
    langName: LANGS.find((l) => l.code === lang)?.name,
    locale: HTML_LANG[lang],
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

/** The Contact tab when requests are not open (house code, outside the stay's dates, turned off): Call / Zalo only. */
function contactOnly(p: Property) {
  const pane = app.querySelector<HTMLElement>('[data-pane="requests"]');
  if (!pane) return;
  pane.innerHTML = `<div class="tcr"><div class="tcr-page"><div class="tcr-body">${contactHtml(p, t, false, HTML_LANG[lang])}</div></div></div>`;
}

/** "Showing: English · Change", once, above the tab bar. */
function showLangHint() {
  langHint = false;
  const shell = app.querySelector<HTMLElement>('.tcg');
  if (!shell) return;
  const name = LANGS.find((l) => l.code === lang)?.name ?? lang;
  const box = document.createElement('div');
  box.className = 'tcg-hint';
  box.setAttribute('role', 'status');
  box.innerHTML = `${I.globe}<span>${t('Showing: {lang}', { lang: name })}</span><button data-change>${t('Change')}</button><button class="x" data-x aria-label="${t('Close')}">${I.close}</button>`;
  const hide = () => {
    box.classList.add('out');
    setTimeout(() => box.remove(), 250);
  };
  box.querySelector<HTMLElement>('[data-change]')!.onclick = () => {
    hide();
    void changeLanguage();
  };
  box.querySelector<HTMLElement>('[data-x]')!.onclick = hide;
  setTimeout(hide, 6000);
  // gone as soon as the guest starts reading
  shell.addEventListener('scroll', () => box.isConnected && hide(), { capture: true, once: true });
  shell.appendChild(box);
}

// ---------- offline ----------
/** Keep the rooms' photos on the phone (the house photos + each room's photos), so the guide works
 *  without a connection. Only the rooms, to save the host's bandwidth; once per version of the stay. */
async function saveForOffline(p: Property) {
  const sw = 'serviceWorker' in navigator ? navigator.serviceWorker.controller : null;
  if (!sw || navigator.onLine === false || (navigator as any).connection?.saveData) return;
  const urls = new Set<string>();
  const add = (e: Property['root']) =>
    e.views.forEach((v) => {
      if (!v.image) return;
      urls.add(pickSrc(v.image, 1280));
      urls.add(thumbUrl(v.image));
    });
  add(p.root);
  p.root.children.forEach(add);
  let h = 2166136261; // FNV-1a of the photo list: saved again only when the rooms' photos change
  for (const ch of [...urls].join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const sig = (h >>> 0).toString(36);
  const key = `take-care-offline:${p.code}`;
  const done = () => viewer?.offlineReady();
  if (localStorage.getItem(key) === sig) return done();
  await new Promise((r) => setTimeout(r, 2500)); // after the page has settled
  let failed = 0;
  for (const u of urls) {
    try {
      const res = await fetch(u, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) failed++;
      await res.arrayBuffer();
    } catch {
      failed++;
    }
  }
  if (failed) return;
  localStorage.setItem(key, sig);
  done();
}

window.addEventListener('online', () => app.querySelector<HTMLElement>('.tcg-offline')?.setAttribute('hidden', ''));
window.addEventListener('offline', () => app.querySelector<HTMLElement>('.tcg-offline')?.removeAttribute('hidden'));

function destroyAll() {
  shown = null;
  viewer?.destroy();
  requests?.destroy();
  faq?.destroy();
  nearby?.destroy();
  nearby = null;
  stayCard?.destroy();
  stayCard = null;
  viewer = null;
  requests = null;
  faq = null;
  shellFor = '';
}

function askCode(error?: string) {
  applyAccent(undefined);
  document.title = 'Take Care';
  app.innerHTML = `
    <main class="ask">
      <div class="ask-card">
        <div class="ask-mark">${I.home}</div>
        <h1>Take Care</h1>
        <p class="lead">${t('Enter the code from your host')}</p>
        <form>
          <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${t('Stay code')}" aria-label="${t('Stay code')}" required>
          <button class="go">${t('Open')}</button>
          <p class="err" hidden></p>
        </form>
        <div class="ask-links">
          <a href="?demo">${I.play}${t('Try the demo')}</a>
          <button type="button" data-lang>${I.globe}${t('Language')}</button>
        </div>
      </div>
    </main>`;
  const form = app.querySelector('form')!;
  const ask = app.querySelector<HTMLElement>('.ask')!;
  if (error) {
    const el = form.querySelector<HTMLElement>('.err')!;
    el.hidden = false;
    el.textContent = error;
  }
  ask.querySelector<HTMLElement>('[data-lang]')!.onclick = (e) => {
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
    const full = normalizeProperty(c.data);
    const p = lockedStay(full);
    // the stay's time is up: do not keep its door code / Wi-Fi password on this phone
    if (p !== full) localStorage.setItem(cacheKey(code, lang), JSON.stringify({ ...c, data: p }));
    return { p, tr: c.tr ?? {} };
  } catch {
    return null;
  }
}

async function openStay(code: string) {
  if (code === DEMO_CODE) {
    const { SAMPLE_PROPERTY } = await import('../../shared/sampleProperty');
    localStorage.setItem(LAST_KEY, code);
    // the demo stay: arrival today, 2 nights (as the demo "Your stay" card)
    const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const demo = structuredClone(SAMPLE_PROPERTY);
    demo.info.checkInDate = ymd(now);
    demo.info.checkOutDate = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2));
    return show(demo, {}, true, 'demo');
  }
  // 1) instant: the copy saved on this phone (per language)
  const cached = readCache(code);
  if (cached) show(cached.p, cached.tr, true);
  // the shape of the page while it loads (photo, name, info tiles, rooms) instead of a spinner
  else
    app.innerHTML = `<div class="sk" role="status" aria-label="${t('Loading…')}"><div class="sk-hero"></div><div class="sk-body"><i class="w70"></i><i class="w40"></i><div class="sk-row"><b></b><b></b></div><i class="w30"></i><div class="sk-row three"><b></b><b></b><b></b></div></div></div>`;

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

// Cache photos and the page itself on the phone (see public/sw.js). Not in the host preview.
if ('serviceWorker' in navigator && !isPreview && (location.protocol === 'https:' || (import.meta.env.PROD && location.hostname === 'localhost'))) {
  navigator.serviceWorker
    .register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      // the files of this version of the page, so it opens without a connection next time
      setTimeout(() => {
        const urls = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.startsWith(location.origin) && u.includes('/assets/'));
        reg.active?.postMessage({ type: 'cache-shell', urls: [new URL('guest.html', location.href).href, ...urls] });
      }, 3000);
    })
    .catch(() => {});
}

/** Portrait only. Installed app (PWA): lock the screen; in a browser: cover the page when a phone is turned sideways. */
function portraitOnly() {
  const box = document.createElement('div');
  box.className = 'tc-rotate';
  box.setAttribute('role', 'alert');
  box.innerHTML = `<div class="ph">${I.phone}</div><b>${t('Please turn your phone upright')}</b><p>${t('This guide is made for portrait mode.')}</p>`;
  document.body.appendChild(box);
  const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  o?.lock?.('portrait').catch(() => {});
}

async function start() {
  if (isPreview) return startPreview();
  // language: ?lang=, else the one chosen before, else the phone's language (no question asked;
  // the guest can change it any time: ☰ → Language)
  const fromUrl = params.get('lang');
  const saved = isLang(fromUrl) ? fromUrl : localStorage.getItem(LANG_KEY);
  const l: Lang = isLang(saved) ? saved : guessLang();
  langHint = !isLang(saved);
  localStorage.setItem(LANG_KEY, l);
  setLang(l);
  portraitOnly();

  const code = (params.has('demo') ? DEMO_CODE : params.get('code')?.trim().toUpperCase()) || localStorage.getItem(LAST_KEY) || '';
  if (!code) askCode();
  else void openStay(code);
}
void start();
