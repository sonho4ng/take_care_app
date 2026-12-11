// Host "Requests" inbox: guest requests and questions from all stays, live.
// New guest messages: chime + browser notification + red badge. Telegram is set up from here too.
import { CHANGE_KIND, HOST_STATUS_LABEL, LOST_KIND, isOpen } from '../../shared/requests';
import { editQuickReplies, quickReplies } from './team';
import {
  TELEGRAM_BOT,
  decideChange,
  deleteRequest,
  lostUpdate,
  listRequests,
  listTelegramChats,
  markRequestRead,
  removeTelegramChat,
  replyRequest,
  setRequestEta,
  setRequestStatus,
  subscribeRequests,
  telegramLink,
  type HostRequest,
} from './cloud';
import { $, esc, inApp, showScreen, type ScreenId } from './ui';
import { fmtWhen, hostLang, hostLocale, t } from './i18n';
import { LANGS } from '../../shared/i18n';
import type { RequestMessage } from '../../shared/requests';
import { H, requestIcon } from './hicons';
import { CHANGE_ICONS } from './viewer/icons';
import { alertBox, confirmBox } from './dialog';

const locale = hostLocale;
/** A message as the host reads it: guest messages translated into the stay's language, with the original. */
function shownMsg(r: HostRequest, m: RequestMessage) {
  const reader = r.properties?.lang ?? 'en';
  return m.sender === 'guest' && m.translated && m.tr_lang === reader && m.translated !== m.body
    ? { text: m.translated, original: m.body }
    : { text: m.body, original: '' };
}
const langName = (code?: string) => LANGS.find((l) => l.code === code)?.name ?? '';

/** Redraw in the new language. */
export function rerenderInbox() {
  updateBadges();
  if (visible()) render();
}

let rows: HostRequest[] = [];
let filter: 'open' | 'closed' = 'open';
let selected: string | null = null;
let back: ScreenId = 'screen-home';
let unsubscribe: (() => void) | null = null;
let reloadTimer = 0;
let pollTimer = 0;
let started = false;
const SOUND_KEY = 'take-care-sound';

const visible = () => !$('screen-requests').hidden;

// ---------------- start / stop (after sign in / sign out) ----------------
export function startInbox() {
  if (started) return;
  started = true;
  unsubscribe = subscribeRequests(scheduleReload, onGuestMessage);
  void reload();
  // safety net if the live connection drops
  pollTimer = window.setInterval(() => document.visibilityState === 'visible' && void reload(), 60_000);
}

export function stopInbox() {
  started = false;
  unsubscribe?.();
  unsubscribe = null;
  clearInterval(pollTimer);
  rows = [];
  selected = null;
  updateBadges();
}

function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = window.setTimeout(() => void reload(), 250);
}

async function reload() {
  try {
    rows = await listRequests();
  } catch (e) {
    if (visible()) $('req-list').innerHTML = `<p class="msg err">${esc((e as Error).message)}</p>`;
    return;
  }
  // The open thread is being read: keep it read.
  const cur = rows.find((r) => r.id === selected);
  if (cur && visible() && document.visibilityState === 'visible' && cur.host_unread > 0) {
    cur.host_unread = 0;
    void markRequestRead(cur.id).catch(() => {});
  }
  updateBadges();
  if (visible()) render();
}

function unreadCount() {
  return rows.filter((r) => r.host_unread > 0 || r.status === 'new').length;
}

function updateBadges() {
  const n = unreadCount();
  document.querySelectorAll<HTMLElement>('.req-badge').forEach((b) => {
    b.hidden = n === 0;
    b.textContent = String(n);
  });
  document.title = (n ? `(${n}) ` : '') + 'Take Care Host';
}

// ---------------- alerts ----------------
function onGuestMessage(m: { request_id: string; body: string }) {
  if (localStorage.getItem(SOUND_KEY) !== 'off') chime();
  const reading = visible() && selected === m.request_id && document.visibilityState === 'visible';
  if (!reading && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const n = new Notification(t('Guest request'), { body: m.body, tag: m.request_id });
      n.onclick = () => {
        window.focus();
        openInbox(m.request_id);
        n.close();
      };
    } catch {
      // some mobile browsers only allow notifications from a service worker
    }
  }
}

let audio: AudioContext | null = null;
function chime() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35);
      o.connect(g).connect(audio!.destination);
      o.start(t + i * 0.18);
      o.stop(t + i * 0.18 + 0.4);
    });
  } catch {
    // no sound before the first click on the page (browser rule)
  }
}

// ---------------- screen ----------------
export function openInbox(requestId?: string) {
  const cur = document.querySelector<HTMLElement>('.screen:not([hidden])');
  if (cur && cur.id !== 'screen-requests') back = cur.id as ScreenId;
  showScreen('screen-requests');
  if (requestId) {
    selected = requestId;
    filter = 'open';
  }
  render();
  void reload().then(() => selected && openThread(selected));
}

export function bindInbox() {
  document.querySelectorAll<HTMLElement>('[data-open-requests]').forEach((b) => (b.onclick = () => openInbox()));
  $('req-back').onclick = () => {
    selected = null;
    document.body.classList.remove('req-thread-open');
    showScreen(back);
  };
  document.querySelectorAll<HTMLButtonElement>('#req-filter [data-f]').forEach((b) => {
    b.onclick = () => {
      filter = b.dataset.f as 'open' | 'closed';
      render();
    };
  });
  $('btn-alerts').onclick = openAlerts;
}

function render() {
  document.querySelectorAll<HTMLButtonElement>('#req-filter [data-f]').forEach((b) => b.classList.toggle('active', b.dataset.f === filter));
  const openN = rows.filter((r) => isOpen(r.status)).length;
  $('req-count-open').textContent = openN ? String(openN) : '';
  // open: problems first; then the newest
  const list = rows
    .filter((r) => (filter === 'open' ? isOpen(r.status) : !isOpen(r.status)))
    .sort((a, b) => (filter === 'open' ? Number(!!b.urgent) - Number(!!a.urgent) : 0) || b.updated_at.localeCompare(a.updated_at));
  $('req-list').innerHTML = list.length
    ? list
        .map((r) => {
          const last = r.request_messages[r.request_messages.length - 1];
          const unread = r.host_unread > 0 || r.status === 'new';
          return `<button class="req-item ${r.id === selected ? 'sel' : ''} ${unread ? 'unread' : ''} ${r.urgent && isOpen(r.status) ? 'urgent' : ''}" data-id="${r.id}">
            <span class="ic">${reqIcon(r)}</span>
            <span class="tx">
              <b>${r.urgent ? `<span class="inl urgent">${H.urgent}</span>` : ''}${esc(r.title)}</b>
              ${extraLine(r) ? `<small class="extra">${extraLine(r)}</small>` : ''}
              <small>${esc(stayName(r))}</small>
              <small class="last">${last ? (last.sender === 'host' ? esc(t('You')) + ': ' : '') + esc(shownMsg(r, last).text) : ''}</small>
            </span>
            <span class="side"><span class="req-chip s-${r.status}">${esc(t(HOST_STATUS_LABEL[r.status]))}</span><em>${ago(r.updated_at)}</em></span>
          </button>`;
        })
        .join('')
    : `<div class="empty-state">${t(filter === 'open' ? 'No open requests. New guest requests appear here right away.' : 'Nothing finished in the last 30 days.')}</div>`;
  $('req-list')
    .querySelectorAll<HTMLElement>('.req-item')
    .forEach((el) => (el.onclick = () => openThread(el.dataset.id!)));
  renderThread();
}

const hm = (iso: string, r: HostRequest) =>
  new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', timeZone: r.properties?.tz || 'Asia/Ho_Chi_Minh' });

/** A stay change: the host's answer in one line ("✅ Accepted · 11:00 · fee 200,000đ"). */
function changeLine(r: HostRequest): string {
  const d = r.decision;
  if (!d) return '';
  if (!d.ok) return `<span class="inl no">${H.no}</span>${esc(t('Declined'))}`;
  const parts = [`<span class="inl ok">${H.done}</span>${esc(t('Accepted'))}`];
  if (d.time) parts.push(esc(d.time));
  if (d.nights) parts.push(esc(t('+{n} night(s)', { n: d.nights })));
  if (d.fee) parts.push(esc(t('Fee: {fee}', { fee: d.fee })));
  return parts.join(' · ');
}

/** "Thu 24/12 14:00" from the booking's local date and time. */
function bookingWhen(date?: string, time?: string) {
  if (!date) return time?.slice(0, 5) ?? '';
  const [y, m, d] = date.split('-').map(Number);
  return `${new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'numeric' })} ${time?.slice(0, 5) ?? ''}`;
}

/** Yes / no for a stay change (early check-in, late check-out, extra night, luggage). */
function changeBox(r: HostRequest): string {
  const c = r.change;
  if (!c) return '';
  const b = r.bookings;
  const now = b?.check_in_date
    ? `<p class="muted small">${esc(t('This guest now: check-in {in} · check-out {out}', { in: bookingWhen(b.check_in_date, b.check_in_time), out: bookingWhen(b.check_out_date, b.check_out_time) }))}</p>`
    : '';
  if (!isOpen(r.status)) return `<div class="req-change">${now}<p class="req-change-done">${changeLine(r) || esc(t(HOST_STATUS_LABEL[r.status]))}</p></div>`;
  const field =
    c.type === 'extra_night'
      ? `<label>${t('Nights')} <input type="number" id="ch-nights" min="1" max="14" value="${c.nights ?? 1}"></label>`
      : `<label>${t('Time')} <input type="time" id="ch-time" value="${esc(c.time ?? '')}"></label>`;
  return `<div class="req-change">
    ${now}
    <div class="req-change-row">
      ${field}
      <input id="ch-fee" maxlength="60" placeholder="${esc(t('Fee, if any (e.g. 200,000đ)'))}">
      <button class="primary" id="ch-yes">${H.check} ${t('Accept')}</button>
    </div>
    <div class="req-change-row">
      <input id="ch-reason" maxlength="500" placeholder="${esc(t('Reason (optional, the guest sees it translated)'))}">
      <button id="ch-no">${H.close} ${t('Decline')}</button>
    </div>
    <p class="muted small">${t('Accept changes this guest’s times right away: the door code and Wi-Fi password follow the new times.')}</p>
  </div>`;
}

const LOST_STEPS: { v: 'searching' | 'found' | 'sent' | 'not_found'; label: string; icon: string }[] = [
  { v: 'searching', label: 'Looking for it', icon: H.find },
  { v: 'found', label: 'Found', icon: H.done },
  { v: 'sent', label: 'Sent back', icon: H.parcel },
  { v: 'not_found', label: 'Not found', icon: H.no },
];
const lostNow = (r: HostRequest) => r.decision?.result ?? (r.status === 'in_progress' ? 'searching' : '');

/** A lost item: where it stands, with a note for the guest (translated for them). */
function lostBox(r: HostRequest): string {
  const now = lostNow(r);
  return `<div class="req-change">
    <div class="req-change-row">${LOST_STEPS.map((x) => `<button class="st ${now === x.v ? 'on' : ''}" data-lost="${x.v}" ${r.status === 'cancelled' ? 'disabled' : ''}>${x.icon} ${esc(t(x.label))}</button>`).join('')}</div>
    <div class="req-change-row"><input id="lost-note" maxlength="500" placeholder="${esc(t('Note for the guest (optional), e.g. how you will send it'))}"></div>
    <p class="muted small">${t('The guest sees each step on their page and gets a notification.')}</p>
  </div>`;
}

/** Expected time / the guest's answer after Done, in one short line ('' when nothing to say). */
function extraLine(r: HostRequest): string {
  if (r.kind === CHANGE_KIND) return changeLine(r);
  if (r.kind === LOST_KIND) {
    const x = LOST_STEPS.find((s) => s.v === lostNow(r));
    return x ? `<span class="inl">${x.icon}</span>${esc(t(x.label))}` : '';
  }
  const reopened = r.status === 'in_progress' && r.guest_ok === false ? `<span class="inl urgent">${H.undo}</span>${esc(t('Guest says it is still not working'))}` : '';
  if (r.status === 'in_progress' && r.eta_at) {
    const late = Date.parse(r.eta_at) < Date.now();
    const eta = `<span class="inl${late ? ' urgent' : ''}">${H.clock}</span>${esc(t(r.eta_kind === 'at' ? 'At {time}' : 'By {time}', { time: hm(r.eta_at, r) }))}${late ? ` · <b class="late">${esc(t('past the time'))}</b>` : ''}`;
    return reopened ? `${reopened} · ${eta}` : eta;
  }
  if (reopened) return reopened;
  if (r.status === 'done' && r.guest_ok === true) return `<span class="inl ok">${H.thumbsUp}</span>${esc(t('Guest confirmed it is OK'))}`;
  if (r.status === 'done' && r.guest_ok == null) return `<span class="inl">${H.waiting}</span>${esc(t('Waiting for the guest to confirm'))}`;
  return '';
}

/** "Seaside Villa · Anna" (the booking's guest), or the house code for older requests. */
function stayName(r: HostRequest) {
  if (!r.properties) return '';
  const house = r.properties.name || t('Stay');
  const b = r.bookings;
  return b ? `${house} · ${b.guest_name || t('Guest')} (${b.code})` : `${house} · ${r.properties.code}`;
}

/** Line icon of a request (the host's own emoji for their own buttons). */
const reqIcon = (r: HostRequest) => (r.kind === CHANGE_KIND && r.change ? (CHANGE_ICONS[r.change.type] ?? H.calendar) : requestIcon(r.kind, r.icon));

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('now');
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}

function openThread(id: string) {
  selected = id;
  document.body.classList.add('req-thread-open');
  const r = rows.find((x) => x.id === id);
  if (r) {
    if (!isOpen(r.status) && filter === 'open') filter = 'closed';
    // Opening it tells the guest "Seen".
    if (r.status === 'new') {
      r.status = 'seen';
      r.host_unread = 0;
      void setRequestStatus(id, 'seen').catch(() => {});
    } else if (r.host_unread > 0) {
      r.host_unread = 0;
      void markRequestRead(id).catch(() => {});
    }
    updateBadges();
  }
  render();
}

function renderThread() {
  const el = $('req-thread');
  const r = rows.find((x) => x.id === selected);
  if (!r) {
    el.innerHTML = `<div class="req-empty">${t('Choose a request on the left.')}</div>`;
    return;
  }
  const draft = el.querySelector<HTMLTextAreaElement>('#req-text')?.value ?? '';
  const statusBtn = (s: 'in_progress' | 'done', label: string) =>
    `<button class="st ${r.status === s ? 'on' : ''}" data-status="${s}" ${r.status === 'cancelled' ? 'disabled' : ''}>${label}</button>`;
  el.innerHTML = `
    <div class="req-thead">
      <button class="mobile-only icon-btn" id="req-list-back" title="${esc(t('Back'))}">${H.back}</button>
      <span class="ic">${reqIcon(r)}</span>
      <div class="tt"><b>${esc(r.title)}</b><small>${esc(stayName(r))} · ${fmtWhen(r.created_at)}${r.guest_lang && r.guest_lang !== (r.properties?.lang ?? 'en') ? ` · ${esc(t('Guest reads {lang}', { lang: langName(r.guest_lang) }))}` : ''}</small></div>
      ${r.bookings?.guest_phone ? `<a class="btn-link small" href="tel:${esc(r.bookings.guest_phone.replace(/[^\d+]/g, ''))}">${H.call} ${esc(r.bookings.guest_phone)}</a>` : ''}
      <span class="req-chip s-${r.status}">${esc(t(HOST_STATUS_LABEL[r.status]))}</span>
    </div>
    ${
      r.kind === CHANGE_KIND
        ? changeBox(r)
        : r.kind === LOST_KIND
          ? lostBox(r)
          : `<div class="req-status-row">
      ${statusBtn('in_progress', H.wrench + ' ' + esc(t('In progress')))}
      ${statusBtn('done', H.check + ' ' + esc(t('Done')))}
      <span class="muted">${t('The guest sees the status right away.')}</span>
    </div>`
    }
    ${
      r.kind === CHANGE_KIND || r.kind === LOST_KIND
        ? ''
        : isOpen(r.status)
        ? `<div class="req-eta">
      <span class="req-eta-l"><span class="inl">${H.clock}</span>${t('Expected time')}:</span>
      ${[15, 30, 60].map((m) => `<button class="small" data-eta="${m}">${m < 60 ? t('{n} min', { n: m }) : t('1 hour')}</button>`).join('')}
      <label class="small">${t('or at')} <input type="time" id="req-eta-at"></label>
      ${r.eta_at ? `<button class="small" data-eta="0">${t('Clear')}</button>` : ''}
      ${extraLine(r) ? `<span class="req-eta-now">${extraLine(r)}</span>` : ''}
    </div>`
        : extraLine(r)
          ? `<div class="req-eta"><span class="req-eta-now">${extraLine(r)}</span></div>`
          : ''
    }
    <div class="req-msgs" id="req-msgs">
      ${r.request_messages
        .map((m) => {
          const x = shownMsg(r, m);
          return `<div class="req-msg ${m.sender}">
            <div class="bubble">${esc(x.text)}${x.original ? `<span class="orig">${esc(t('Original'))}: ${esc(x.original)}</span>` : ''}</div>
            <small>${m.sender === 'guest' ? esc(t('Guest')) : esc(t('You')) + (m.via === 'telegram' ? ' (Telegram)' : '')} · ${new Date(m.created_at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</small>
          </div>`;
        })
        .join('')}
      ${r.status === 'cancelled' ? `<p class="muted center">${t('The guest cancelled this request.')}</p>` : ''}
    </div>
    <div class="req-quick">${quickReplies().map((q) => `<button data-quick="${esc(q)}">${esc(q)}</button>`).join('')}<button class="req-quick-edit" data-quick-edit title="${esc(t('Edit quick replies'))}">${H.edit}</button></div>
    <form class="req-reply" id="req-reply">
      <textarea id="req-text" rows="2" maxlength="1000" placeholder="${esc(t(r.guest_lang && r.guest_lang !== (r.properties?.lang ?? 'en') ? 'Reply to the guest… (translated for them automatically)' : 'Reply to the guest…'))}"></textarea>
      <button class="primary">${t('Send')}</button>
    </form>
    <button class="link-danger" id="req-delete">${t('Delete this request')}</button>`;
  const ta = $<HTMLTextAreaElement>('req-text');
  ta.value = draft;
  const msgs = $('req-msgs');
  msgs.scrollTop = msgs.scrollHeight;
  el.querySelector<HTMLElement>('#req-list-back')!.onclick = () => {
    selected = null;
    document.body.classList.remove('req-thread-open');
    render();
  };
  const decide = async (ok: boolean) => {
    const v = (id: string) => el.querySelector<HTMLInputElement>('#' + id)?.value.trim() ?? '';
    const a = { time: v('ch-time') || undefined, nights: v('ch-nights') ? Number(v('ch-nights')) : undefined, fee: v('ch-fee'), reason: v('ch-reason') };
    if (ok && r.change?.type !== 'extra_night' && !a.time) return void alertBox(t('Choose a time.'));
    try {
      let res = await decideChange(r.id, ok, a);
      if (res.clash) {
        const c = res.clash;
        const fmt = (iso: string) => new Date(iso).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
        if (!await confirmBox(t('The new times overlap with {name} ({dates}). Accept anyway?', { name: c.name || c.code, dates: `${fmt(c.check_in_at)} → ${fmt(c.check_out_at)}` }))) return;
        res = await decideChange(r.id, ok, { ...a, force: true });
      }
      await reload();
    } catch (e) {
      void alertBox((e as Error).message);
    }
  };
  el.querySelectorAll<HTMLButtonElement>('[data-lost]').forEach((b) => {
    b.onclick = async () => {
      try {
        await lostUpdate(r.id, b.dataset.lost as 'searching' | 'found' | 'sent' | 'not_found', el.querySelector<HTMLInputElement>('#lost-note')?.value.trim() ?? '');
        await reload();
      } catch (e) {
        void alertBox((e as Error).message);
      }
    };
  });
  el.querySelector<HTMLButtonElement>('#ch-yes')?.addEventListener('click', () => void decide(true));
  el.querySelector<HTMLButtonElement>('#ch-no')?.addEventListener('click', () => void decide(false));
  el.querySelectorAll<HTMLButtonElement>('[data-status]').forEach((b) => {
    b.onclick = async () => {
      const s = b.dataset.status as 'in_progress' | 'done';
      try {
        await setRequestStatus(r.id, s);
        r.status = s;
        render();
      } catch (e) {
        void alertBox((e as Error).message);
      }
    };
  });
  const setEta = async (at: Date | null, kind: 'within' | 'at' = 'within') => {
    try {
      await setRequestEta(r.id, at, kind);
      r.status = 'in_progress';
      r.eta_at = at ? at.toISOString() : null;
      r.eta_kind = at ? kind : null;
      r.guest_ok = null;
      render();
    } catch (e) {
      void alertBox((e as Error).message);
    }
  };
  el.querySelectorAll<HTMLButtonElement>('[data-eta]').forEach((b) => {
    b.onclick = () => {
      const m = Number(b.dataset.eta);
      void setEta(m ? new Date(Date.now() + m * 60000) : null);
    };
  });
  const etaAt = el.querySelector<HTMLInputElement>('#req-eta-at');
  if (etaAt)
    etaAt.onchange = () => {
      const [h, m] = etaAt.value.split(':').map(Number);
      if (Number.isNaN(h)) return;
      // the time on this computer, today (tomorrow if it has passed)
      const at = new Date();
      at.setHours(h, m, 0, 0);
      if (at.getTime() < Date.now() - 5 * 60000) at.setDate(at.getDate() + 1);
      void setEta(at, 'at');
    };
  el.querySelector<HTMLElement>('[data-quick-edit]')!.onclick = async () => {
    if (await editQuickReplies()) {
      const keep = ta.value;
      renderThread();
      const t2 = document.getElementById('req-text') as HTMLTextAreaElement | null;
      if (t2) t2.value = keep;
    }
  };
  el.querySelectorAll<HTMLButtonElement>('[data-quick]').forEach((b) => {
    b.onclick = () => {
      ta.value = b.dataset.quick!;
      ta.focus();
    };
  });
  ta.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $<HTMLFormElement>('req-reply').requestSubmit();
  };
  $<HTMLFormElement>('req-reply').onsubmit = async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    const btn = el.querySelector<HTMLButtonElement>('.req-reply button')!;
    btn.disabled = true;
    try {
      await replyRequest(r.id, body);
      ta.value = '';
      await reload();
    } catch (err) {
      void alertBox((err as Error).message);
    } finally {
      btn.disabled = false;
    }
  };
  $('req-delete').onclick = async () => {
    if (!await confirmBox(t('Delete this request and its messages?'), { danger: true })) return;
    try {
      await deleteRequest(r.id);
      selected = null;
      document.body.classList.remove('req-thread-open');
      await reload();
    } catch (err) {
      void alertBox((err as Error).message);
    }
  };
}

// ---------------- notifications settings ----------------
async function openAlerts() {
  $('alerts').hidden = false;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const sound = localStorage.getItem(SOUND_KEY) !== 'off';
  $('alerts-body').innerHTML = `
    <h3>Telegram</h3>
    <p class="muted">${t('Get every guest request on your phone, even when this page is closed. Tap <b>In progress</b> / <b>Done</b> or reply right in Telegram.')}</p>
    <div id="tg-chats"><p class="muted">${t('Loading…')}</p></div>
    ${TELEGRAM_BOT ? `<button class="primary" id="tg-connect">${t('Connect Telegram')}</button>` : `<p class="msg err">${t('Telegram bot is not set up on this site.')}</p>`}
    <p class="muted small" id="tg-hint" hidden>${t('Telegram opened in a new tab: tap <b>Start</b> there. This list updates by itself.')}</p>
    <h3>${t('On this computer')}</h3>
    <label class="check"><input type="checkbox" id="al-sound" ${sound ? 'checked' : ''}> ${t('Play a sound for new requests')}</label>
    ${
      perm === 'granted'
        ? `<p class="muted"><span class="inl ok">${H.done}</span>${t('Browser notifications are on (while this page is open).')}</p>`
        : perm === 'denied'
          ? `<p class="muted">${t('Browser notifications are blocked. Allow them in the browser’s site settings.')}</p>`
          : perm === 'unsupported'
            ? ''
            : `<button id="al-notify">${t('Turn on browser notifications')}</button>`
    }`;
  $<HTMLInputElement>('al-sound').onchange = (e) => {
    const on = (e.target as HTMLInputElement).checked;
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    if (on) chime();
  };
  const n = document.getElementById('al-notify');
  if (n)
    n.onclick = async () => {
      await Notification.requestPermission();
      void openAlerts();
    };
  const connect = document.getElementById('tg-connect');
  if (connect)
    connect.onclick = async () => {
      // In the mobile app the link goes to the Telegram app; on a computer, a new tab.
      const win = inApp ? null : window.open('', '_blank');
      try {
        const url = await telegramLink();
        if (win) win.location.href = url;
        else location.href = url;
        $('tg-hint').hidden = false;
        watchChats();
      } catch (e) {
        win?.close();
        void alertBox((e as Error).message);
      }
    };
  await renderChats();
}

let watch = 0;
function watchChats() {
  clearInterval(watch);
  let n = 0;
  watch = window.setInterval(async () => {
    if ($('alerts').hidden || ++n > 60) return clearInterval(watch);
    await renderChats();
  }, 3000);
}

async function renderChats() {
  const el = document.getElementById('tg-chats');
  if (!el) return;
  try {
    const chats = await listTelegramChats();
    el.innerHTML = chats.length
      ? `<ul class="tg-list">${chats
          .map((c) => `<li><span><span class="inl ok">${H.done}</span>${esc(c.name || 'Telegram chat')}</span> <button class="link-danger" data-rm="${c.chat_id}">${t('Disconnect')}</button></li>`)
          .join('')}</ul>`
      : `<p class="muted">${t('Not connected yet.')}</p>`;
    el.querySelectorAll<HTMLElement>('[data-rm]').forEach((b) => {
      b.onclick = async () => {
        await removeTelegramChat(Number(b.dataset.rm));
        await renderChats();
      };
    });
  } catch (e) {
    el.innerHTML = `<p class="msg err">${esc((e as Error).message)}</p>`;
  }
}
