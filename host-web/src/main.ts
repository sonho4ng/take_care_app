// Host site: sign in → my stays → editor. Same page runs in the browser and inside the mobile app.
import '@fontsource-variable/inter';
import './style.css';

import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { countDescendants, normalizeProperty, defaultQuickInfo } from '../../shared/tree';
import {
  cloudConfigured,
  codeAvailable,
  cleanupGuestDocs,
  createProperty,
  deleteProperty,
  getProperty,
  getSession,
  listBookings,
  listProperties,
  listRequests,
  onAuthChange,
  sendPasswordReset,
  setNewPassword,
  signIn,
  signOut,
  signUp,
  type PropertyRow,
} from './cloud';
import { bindInbox, openInbox, startInbox, stopInbox } from './inbox';
import { bindRoomButtons, houseSummary, openBookings } from './bookings';
import { addQuestion, bindEditorActions, closeEditor, editingStayId, emptyProperty, flush, hasUnsavedChanges, openEditor, resizeViewer } from './editor';
import { openStats } from './stats';
import { isStaff, loadAccount, openTeam } from './team';
import { renderToday } from './today';
import { $, busy, esc, inApp, onTab, setTab, showScreen } from './ui';
import { fmtWhen, hostLang, hostLangChosen, initHostLang, onHostLang, setHostLang, t, tIn } from './i18n';
import { saveAccountLang } from './cloud';
import { rerenderEditor } from './editor';
import { rerenderInbox } from './inbox';
import type { HostLang } from '../../shared/i18n';
import type { Session } from '@supabase/supabase-js';
import { alertBox, confirmBox } from './dialog';
import { H, iconizeStatic } from './hicons';

const OPEN_REQUEST = 'take-care-open-request';
const CODE_RE = /^[A-Z0-9]{3,20}$/;

function countPlaces(data: unknown): number {
  try {
    return countDescendants(normalizeProperty(structuredClone(data)).root);
  } catch {
    return 0;
  }
}

// ---------------- auth ----------------
type AuthMode = 'signin' | 'signup' | 'reset' | 'newpass';
let authMode: AuthMode = 'signin';

function setAuthMode(mode: AuthMode) {
  authMode = mode;
  document.querySelectorAll<HTMLButtonElement>('#auth-tabs [data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('auth-tabs').hidden = mode === 'reset' || mode === 'newpass';
  const email = $<HTMLInputElement>('auth-email');
  const password = $<HTMLInputElement>('auth-password');
  email.closest('div')!.querySelectorAll('label')[0].hidden = mode === 'newpass';
  email.hidden = mode === 'newpass';
  email.required = mode !== 'newpass';
  password.previousElementSibling!.textContent = t(mode === 'newpass' ? 'New password' : 'Password');
  password.hidden = mode === 'reset';
  (password.previousElementSibling as HTMLElement).hidden = mode === 'reset';
  password.required = mode !== 'reset';
  password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('auth-submit').textContent = t({ signin: 'Sign in', signup: 'Create account', reset: 'Send reset link', newpass: 'Save new password' }[mode]);
  $('auth-forgot').textContent = t(mode === 'reset' ? '← Back to sign in' : 'Forgot password?');
  $('auth-forgot').hidden = mode === 'newpass' || mode === 'signup';
  authMessage(null);
}

function authMessage(text: string | null, error = false) {
  const el = $('auth-msg');
  el.hidden = !text;
  el.textContent = text ?? '';
  el.className = 'msg ' + (error ? 'err' : 'ok');
}

function bindAuth() {
  document.querySelectorAll<HTMLButtonElement>('#auth-tabs [data-mode]').forEach((b) => {
    b.onclick = () => setAuthMode(b.dataset.mode as AuthMode);
  });
  $('auth-forgot').onclick = () => setAuthMode(authMode === 'reset' ? 'signin' : 'reset');
  $<HTMLFormElement>('auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = $<HTMLInputElement>('auth-email').value.trim();
    const password = $<HTMLInputElement>('auth-password').value;
    const submit = $<HTMLButtonElement>('auth-submit');
    submit.disabled = true;
    authMessage(null);
    try {
      if (authMode === 'signin') {
        await signIn(email, password);
        await goHome();
      } else if (authMode === 'signup') {
        const needsConfirm = await signUp(email, password);
        if (needsConfirm) {
          setAuthMode('signin');
          authMessage(t('Account created. Check your email and tap the link to confirm, then sign in.'));
        } else await goHome();
      } else if (authMode === 'reset') {
        await sendPasswordReset(email);
        authMessage(t('If this email has an account, a reset link is on its way.'));
      } else {
        await setNewPassword(password);
        history.replaceState(null, '', location.pathname);
        await goHome();
      }
    } catch (err) {
      authMessage((err as Error).message, true);
    } finally {
      submit.disabled = false;
    }
  };
}

// ---------------- language ----------------
/** The host's language: from the account; asked once if never chosen. */
async function ensureHostLang(session: Session | null) {
  const fromAccount = session?.user.user_metadata?.lang;
  if (fromAccount === 'en' || fromAccount === 'vi') return setHostLang(fromAccount);
  let l: HostLang = hostLang();
  if (!hostLangChosen()) {
    showScreen('screen-lang');
    l = await new Promise<HostLang>((resolve) => {
      document.querySelectorAll<HTMLButtonElement>('[data-host-lang]').forEach((b) => {
        b.onclick = () => resolve(b.dataset.hostLang as HostLang);
      });
    });
  }
  setHostLang(l);
  void saveAccountLang(l).catch(() => {});
}

function langButton() {
  $('btn-lang').innerHTML = `${H.globe}<span>${hostLang() === 'vi' ? 'VI' : 'EN'}</span>`;
  $('btn-lang').title = t('Language');
}

function bindLang() {
  $('btn-lang').onclick = () => {
    const next: HostLang = hostLang() === 'vi' ? 'en' : 'vi';
    setHostLang(next);
    void saveAccountLang(next).catch(() => {});
  };
  onHostLang(() => {
    langButton();
    setAuthMode(authMode);
    if (!$('screen-home').hidden) void renderStays();
    rerenderEditor();
    rerenderInbox();
  });
  langButton();
}

// ---------------- my stays ----------------
async function goHome() {
  const session = await getSession();
  await ensureHostLang(session);
  await loadAccount(session);
  startInbox();
  setUrlStay(null);
  showScreen('screen-home');
  $('home-email').textContent = session?.user.email ?? '';
  await renderStays();
  const pending = sessionStorage.getItem(OPEN_REQUEST);
  if (pending !== null) {
    sessionStorage.removeItem(OPEN_REQUEST);
    openInbox(pending || undefined);
  }
}

let docsCleaned = false;
async function renderStays() {
  if (!docsCleaned) {
    docsCleaned = true;
    cleanupGuestDocs(); // passport / ID photos: deleted 7 days after check-out
  }
  const el = $('stays');
  el.innerHTML = `<p class="muted">${t('Loading…')}</p>`;
  try {
    const [rows, bookings, requests] = await Promise.all([listProperties(), listBookings().catch(() => null), listRequests().catch(() => [])]);
    if (bookings)
      renderToday(rows, bookings, requests, {
        openRequest: (id) => openInbox(id),
        sendLink: (row, b) => void openBookings(row, { send: b, onChange: refreshSoon }),
        refresh: () => void renderStays(),
      });
    if (!rows.length) {
      el.innerHTML = `<div class="empty-state">${t(isStaff() ? 'The host has no stays yet.' : 'No stays yet. Tap <b>+ New stay</b> to create your first one.')}</div>`;
      return;
    }
    el.innerHTML = rows
      .map(
        (r) => `<div class="stay-card" data-id="${r.id}">
          <div class="stay-top">
            <div class="stay-head">
              <div class="stay-name">${esc((r.data as any).name || t('(no name)'))}</div>
              <div class="stay-meta">${t('House code <b>{code}</b> · {n} items · updated {time}', { code: esc(r.code), n: countPlaces(r.data), time: fmtWhen(r.updated_at) })}</div>
            </div>
            <button class="icon-btn ghost stay-del" data-del title="${esc(t('Delete this stay'))}">${H.trash}</button>
          </div>
          ${bookings ? `<div class="stay-guest">${houseSummary(bookings.filter((b) => b.property_id === r.id))}</div>` : ''}
          <div class="stay-actions">
            <button class="primary" data-new-guest>${H.plus}<span>${t('New guest')}</span></button>
            <button data-guests>${H.users}<span>${t('Guests')}</span></button>
            <button data-open>${H.edit}<span>${t('Edit guide')}</span></button>
            <button class="icon-btn" data-stats title="${esc(t('Statistics'))}">${H.stats}</button>
          </div>
        </div>`,
      )
      .join('');
    el.querySelectorAll<HTMLElement>('.stay-card').forEach((card) => {
      const r = rows.find((x) => x.id === card.dataset.id)!;
      card.querySelector<HTMLButtonElement>('[data-open]')!.onclick = () => openStay(r);
      if (bookings) bindRoomButtons(card, bookings, () => void renderStays());
      card.querySelector<HTMLButtonElement>('[data-new-guest]')!.onclick = () => void openBookings(r, { start: 'new', onChange: refreshSoon });
      card.querySelector<HTMLButtonElement>('[data-guests]')!.onclick = () => void openBookings(r, { onChange: refreshSoon });
      card.querySelector<HTMLButtonElement>('[data-stats]')!.onclick = () => openStats({ rows, propertyId: r.id, onAddFaq: addFaqTo(rows) });
      card.querySelector<HTMLButtonElement>('[data-del]')!.onclick = async () => {
        if (!await confirmBox(t('Delete "{name}"? Guests will no longer be able to open code {code}.', { name: (r.data as any).name, code: r.code }), { danger: true })) return;
        try {
          await deleteProperty(r.id);
        } catch (e) {
          void alertBox((e as Error).message);
        }
        await renderStays();
      };
    });
  } catch (e) {
    el.innerHTML = `<p class="msg err">${esc(t('Could not load your stays: {error}', { error: (e as Error).message }))}</p>`;
  }
}

/** After a guest was added or changed: redraw the cards once the dialog is closed. */
let refreshWanted = false;
function refreshSoon() {
  refreshWanted = true;
}
new MutationObserver(() => {
  if (refreshWanted && $('bookings').hidden && !$('screen-home').hidden) {
    refreshWanted = false;
    void renderStays();
  }
}).observe(document.getElementById('bookings')!, { attributes: true, attributeFilter: ['hidden'] });

/** "+ Question" in the statistics: add it to that stay (opening its editor if needed). */
const addFaqTo = (rows: PropertyRow[]) => (propertyId: string, question: string) => {
  if (editingStayId() !== propertyId) {
    const r = rows.find((x) => x.id === propertyId);
    if (!r) return;
    openStay(r);
  }
  addQuestion(question);
};

async function showStats(propertyId: string | null) {
  try {
    await flush();
    const rows = await listProperties();
    openStats({ rows, propertyId, onAddFaq: addFaqTo(rows) });
  } catch (e) {
    void alertBox((e as Error).message);
  }
}

function openStay(r: PropertyRow) {
  setUrlStay(r.id);
  showScreen('screen-editor');
  openEditor(r);
}

/** Keep the open stay in the URL so a reload (or the app) comes back to it. */
function setUrlStay(id: string | null) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('stay', id);
  else url.searchParams.delete('stay');
  history.replaceState(null, '', url.pathname + url.search);
}

function bindHome() {
  $('btn-stats-all').onclick = () => void showStats(null);
  $('btn-team').onclick = () => void openTeam();
  $('btn-stats').onclick = () => void showStats(editingStayId());
  $('btn-signout').onclick = async () => {
    stopInbox();
    await signOut();
    setAuthMode('signin');
    showScreen('screen-auth');
  };
  $('btn-new-stay').onclick = () => {
    $<HTMLFormElement>('new-stay-form').reset();
    $('ns-msg').hidden = true;
    $('new-stay').hidden = false;
    $('ns-name').focus();
  };
  $<HTMLInputElement>('ns-code').oninput = (e) => {
    const input = e.target as HTMLInputElement;
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  };
  $<HTMLFormElement>('new-stay-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $<HTMLInputElement>('ns-name').value.trim();
    const code = $<HTMLInputElement>('ns-code').value.trim().toUpperCase();
    const fromDemo = $<HTMLInputElement>('ns-demo').checked;
    const msg = $('ns-msg');
    msg.hidden = true;
    const fail = (t: string) => {
      msg.textContent = t;
      msg.className = 'msg err';
      msg.hidden = false;
    };
    if (!CODE_RE.test(code)) return fail(t('Guest code: 3–20 letters or digits.'));
    try {
      busy(t('Creating…'));
      if (!(await codeAvailable(code))) return fail(t('Code {code} is already used. Choose another one.', { code }));
      const p = fromDemo ? { ...structuredClone(SAMPLE_PROPERTY), name, code, info: defaultQuickInfo() } : emptyProperty(name, code, hostLang());
      // built-in request buttons in the stay's language
      const tl = tIn(p.lang);
      for (const r of p.requests.presets) r.label = tl(r.label);
      if (fromDemo) p.root.name = name;
      // the host profile is the same in every stay: take it from an existing stay
      const prev = (await listProperties().catch(() => [])).find((x) => x.data.host?.name || x.data.host?.brand || x.data.host?.photo);
      if (prev?.data.host) p.host = structuredClone(prev.data.host);
      const row = await createProperty(p);
      $('new-stay').hidden = true;
      openStay(row);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      busy(null);
    }
  };
  $('btn-back').onclick = async () => {
    busy(t('Saving…'));
    try {
      await closeEditor();
    } finally {
      busy(null);
    }
    await goHome();
  };
}

// ---------------- start ----------------
async function init() {
  if (inApp) document.body.classList.add('in-app');
  iconizeStatic();
  initHostLang();
  if (!cloudConfigured) return showScreen('screen-config');

  bindAuth();
  bindLang();
  bindHome();
  bindEditorActions();
  bindInbox();
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => {
    b.onclick = () => ($(b.dataset.close!).hidden = true);
  });
  document.querySelectorAll<HTMLButtonElement>('#tabbar [data-tab]').forEach((b) => {
    b.onclick = () => setTab(b.dataset.tab as 'left' | 'view' | 'right');
  });
  // Escape closes the dialog on top (its own close button, so its clean-up runs)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.dlg:not([hidden])')) return;
    const open = [...document.querySelectorAll<HTMLElement>('.modal')].filter((m) => !m.hidden && m.getClientRects().length > 0);
    open.at(-1)?.querySelector<HTMLButtonElement>('.modal-x')?.click();
  });
  onTab((t) => {
    if (t === 'view') requestAnimationFrame(resizeViewer);
  });
  setTab('view');

  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges()) {
      void flush();
      e.preventDefault();
    }
  });
  // Save when the app goes to the background.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });

  // Telegram 'Open in Take Care' button: ?requests=<id> (kept until signed in)
  const reqParam = new URLSearchParams(location.search).get('requests');
  if (reqParam !== null) {
    sessionStorage.setItem(OPEN_REQUEST, reqParam);
    history.replaceState(null, '', location.pathname);
  }

  const recovering = location.hash.includes('type=recovery');
  onAuthChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      setAuthMode('newpass');
      showScreen('screen-auth');
    } else if (event === 'SIGNED_OUT') {
      stopInbox();
      setAuthMode('signin');
      showScreen('screen-auth');
    }
  });

  const session = await getSession();
  if (recovering) {
    setAuthMode('newpass');
    return showScreen('screen-auth');
  }
  if (!session) {
    setAuthMode('signin');
    return showScreen('screen-auth');
  }
  await ensureHostLang(session);
  await loadAccount(session);
  startInbox();
  if (sessionStorage.getItem(OPEN_REQUEST) !== null) return goHome();
  const stayId = new URLSearchParams(location.search).get('stay');
  if (stayId && !isStaff()) {
    try {
      return openStay(await getProperty(stayId));
    } catch {
      // fall through to the list
    }
  }
  await goHome();
}

void init();
