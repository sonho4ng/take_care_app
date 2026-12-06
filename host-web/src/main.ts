// Host site: sign in → my stays → editor. Same page runs in the browser and inside the mobile app.
import './style.css';

import { SAMPLE_PROPERTY } from '../../shared/sampleProperty';
import { countDescendants, normalizeProperty } from '../../shared/tree';
import {
  cloudConfigured,
  codeAvailable,
  createProperty,
  deleteProperty,
  getProperty,
  getSession,
  listProperties,
  onAuthChange,
  sendPasswordReset,
  setNewPassword,
  signIn,
  signOut,
  signUp,
  type PropertyRow,
} from './cloud';
import { bindInbox, openInbox, startInbox, stopInbox } from './inbox';
import { bindEditorActions, closeEditor, emptyProperty, flush, hasUnsavedChanges, openEditor, resizeViewer } from './editor';
import { $, busy, esc, inApp, onTab, setTab, showScreen } from './ui';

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
  password.previousElementSibling!.textContent = mode === 'newpass' ? 'New password' : 'Password';
  password.hidden = mode === 'reset';
  (password.previousElementSibling as HTMLElement).hidden = mode === 'reset';
  password.required = mode !== 'reset';
  password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('auth-submit').textContent = { signin: 'Sign in', signup: 'Create account', reset: 'Send reset link', newpass: 'Save new password' }[mode];
  $('auth-forgot').textContent = mode === 'reset' ? '← Back to sign in' : 'Forgot password?';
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
          authMessage('Account created. Check your email and tap the link to confirm, then sign in.');
        } else await goHome();
      } else if (authMode === 'reset') {
        await sendPasswordReset(email);
        authMessage('If this email has an account, a reset link is on its way.');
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

// ---------------- my stays ----------------
async function goHome() {
  startInbox();
  setUrlStay(null);
  showScreen('screen-home');
  const session = await getSession();
  $('home-email').textContent = session?.user.email ?? '';
  await renderStays();
  const pending = sessionStorage.getItem(OPEN_REQUEST);
  if (pending !== null) {
    sessionStorage.removeItem(OPEN_REQUEST);
    openInbox(pending || undefined);
  }
}

async function renderStays() {
  const el = $('stays');
  el.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const rows = await listProperties();
    if (!rows.length) {
      el.innerHTML = '<div class="empty-state">No stays yet. Tap <b>+ New stay</b> to create your first one.</div>';
      return;
    }
    el.innerHTML = rows
      .map(
        (r) => `<div class="stay-card" data-id="${r.id}">
          <div class="stay-main">
            <div class="stay-name">${esc((r.data as any).name || '(no name)')}</div>
            <div class="muted">Code <b>${esc(r.code)}</b> · ${countPlaces(r.data)} items · updated ${new Date(r.updated_at).toLocaleString()}</div>
          </div>
          <div class="stay-actions">
            <button class="primary" data-open>Open</button>
            <button class="danger" data-del>Delete</button>
          </div>
        </div>`,
      )
      .join('');
    el.querySelectorAll<HTMLElement>('.stay-card').forEach((card) => {
      const r = rows.find((x) => x.id === card.dataset.id)!;
      card.querySelector<HTMLButtonElement>('[data-open]')!.onclick = () => openStay(r);
      card.querySelector<HTMLButtonElement>('[data-del]')!.onclick = async () => {
        if (!confirm(`Delete "${(r.data as any).name}"? Guests will no longer be able to open code ${r.code}.`)) return;
        try {
          await deleteProperty(r.id);
        } catch (e) {
          alert((e as Error).message);
        }
        await renderStays();
      };
    });
  } catch (e) {
    el.innerHTML = `<p class="msg err">Could not load your stays: ${esc((e as Error).message)}</p>`;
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
    if (!CODE_RE.test(code)) return fail('Guest code: 3–20 letters or digits.');
    try {
      busy('Creating…');
      if (!(await codeAvailable(code))) return fail(`Code ${code} is already used. Choose another one.`);
      const p = fromDemo ? { ...structuredClone(SAMPLE_PROPERTY), name, code } : emptyProperty(name, code);
      if (fromDemo) p.root.name = name;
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
    busy('Saving…');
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
  if (!cloudConfigured) return showScreen('screen-config');

  bindAuth();
  bindHome();
  bindEditorActions();
  bindInbox();
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => {
    b.onclick = () => ($(b.dataset.close!).hidden = true);
  });
  document.querySelectorAll<HTMLButtonElement>('#tabbar [data-tab]').forEach((b) => {
    b.onclick = () => setTab(b.dataset.tab as 'left' | 'view' | 'right');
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
  startInbox();
  if (sessionStorage.getItem(OPEN_REQUEST) !== null) return goHome();
  const stayId = new URLSearchParams(location.search).get('stay');
  if (stayId) {
    try {
      return openStay(await getProperty(stayId));
    } catch {
      // fall through to the list
    }
  }
  await goHome();
}

void init();
