// Guest "Requests" tab: one-tap requests (water, towels, power problem…) and questions to the host.
// Each request is a small chat with a status: Sent → Seen → In progress → Done.
import './requests.css';
import type { GuestRequest, RequestPreset, RequestStatus } from '../../../shared/requests';
import { CHANGE_KIND, QUESTION_KIND, STATUS_STEPS, STATUS_TEXT, awaitingConfirm, isOpen, isUrgentPreset } from '../../../shared/requests';
import type { Push, PushState } from './push';
import type { Property } from '../../../shared/types';
import { unkeep, type Lang, type T } from '../../../shared/i18n';
import { I, requestIcon } from './icons';
import { changeLines } from './stayCard';
import { hostAwayUntil } from '../../../shared/tree';
import { fmtTime } from './quickInfo';

export interface RequestsApi {
  /** All requests of this phone for this stay. readId: the thread being viewed (clears its unread badge). */
  list(readId?: string): Promise<GuestRequest[]>;
  create(kind: string, title: string, icon: string, note: string): Promise<string>;
  send(requestId: string, body: string): Promise<void>;
  cancel(requestId: string): Promise<void>;
  /** after Done: all good (true) or still not working (false, reopens it) */
  confirm?(requestId: string, ok: boolean): Promise<void>;
  /** this phone wants push notifications about its requests */
  subscribePush?(sub: PushSubscriptionJSON): Promise<void>;
}

interface Options {
  api: RequestsApi | null; // null: preview (nothing is sent)
  notice?: string; // small note at the top (e.g. demo)
  onUnread?: (n: number) => void;
  t?: T; // app text in the guest's language
  lang?: Lang; // the guest's language (shows host replies translated into it)
  /** title sent to the host for a request button: the label as the host wrote it */
  sourceLabel?: (presetId: string) => string | undefined;
  /** push notifications (null: not offered, e.g. in the app or the preview) */
  push?: Push | null;
  /** "Early check-in, late check-out…": go to the stay card on Home */
  onStayChange?: () => void;
  /** shown first (Call / Zalo: the Contact tab is the one place to reach the host) */
  top?: (p: Property) => string;
}

const PUSH_DISMISSED = 'take-care-push-dismissed';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** No connection (offline, or the request could not reach the server at all). */
const isNetErr = (e: unknown) =>
  (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed|network request failed/i.test(String((e as Error)?.message ?? e));

/** Requests and messages written while offline: sent as soon as the phone is back online. */
interface Outbox {
  creates: { tmp: string; kind: string; title: string; icon: string; note: string; at: string }[];
  messages: { requestId: string; body: string; at: string }[];
}

const CHIP: Record<RequestStatus, string> = {
  new: 'Sent',
  seen: 'Seen',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
};

export function mountRequests(host: HTMLElement, initial: Property, opts: Options) {
  let property = initial;
  const t: T = opts.t ?? ((s, v) => (v ? Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s) : s));
  const locale = opts.lang === 'zh' ? 'zh-CN' : opts.lang;
  const ago = (iso: string) => {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return t('just now');
    if (s < 3600) return t('{n} min ago', { n: Math.floor(s / 60) });
    if (s < 86400) return t('{n} h ago', { n: Math.floor(s / 3600) });
    return new Date(iso).toLocaleDateString(locale);
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  /** Request title in the guest's language: request buttons by their id, questions as "Question". */
  const titleOf = (r: GuestRequest) => {
    if (r.kind === QUESTION_KIND) return t('Question');
    if (r.kind === 'feedback') return `${t('Your feedback')} ${/(\d)\/5/.exec(r.title)?.[1] ?? ''}/5 ★`;
    const ch = changeLines(r, t, locale);
    if (ch) return ch.title;
    const p = property.requests.presets.find((x) => x.id === r.kind);
    return unkeep(p?.label || r.title);
  };
  /** A message as the guest reads it: host replies translated, with the original below. */
  const shown = (m: GuestRequest['messages'][number]) =>
    m.sender === 'host' && m.translated && m.tr_lang === opts.lang && m.translated !== m.body
      ? { text: m.translated, original: m.body }
      : { text: m.body, original: '' };
  const errText = (e: unknown) => t((e as Error).message);
  let items: GuestRequest[] = [];
  let loaded = false;
  let openId: string | null = null; // thread being viewed
  let justSent: string | null = null;
  let active = false; // tab visible
  let timer = 0;
  let destroyed = false;
  let error = '';
  let pushState: PushState = 'unsupported';
  const refreshPush = async () => {
    if (!opts.push) return;
    const before = pushState;
    pushState = await opts.push.state().catch((): PushState => 'unsupported');
    if (pushState !== before) render();
  };
  if (opts.push) void refreshPush().then(() => opts.push?.sync());
  /** "In progress · by 14:35" / "at 15:30" */
  const etaText = (r: GuestRequest) =>
    r.status === 'in_progress' && r.eta_at
      ? t(r.eta_kind === 'at' ? 'Your host will come at {time}.' : 'Your host will take care of it by {time}.', { time: time(r.eta_at) })
      : '';
  /** What the guest needs to know now, in one line. */
  const iconOf = (r: GuestRequest) => changeLines(r, t, locale)?.icon ?? requestIcon(r.kind, r.icon);
  const statusLine = (r: GuestRequest) => {
    const ch = changeLines(r, t, locale);
    if (ch?.status) return ch.status;
    if (awaitingConfirm(r)) return t('Is everything OK now?');
    const eta = etaText(r); // a new time from the host comes before "still not working"
    if (eta) return eta;
    if (r.status === 'in_progress' && r.guest_ok === false) return t('You said it is still not working. Your host has been told.');
    return t(STATUS_TEXT[r.status]);
  };
  /** Ask once for notifications (after the first request). */
  const pushCard = () => {
    if (!opts.push || !items.length || localStorage.getItem(PUSH_DISMISSED)) return '';
    if (pushState === 'off')
      return `<div class="tcr-push">${I.bell}<span>${esc(t('Get a notification when your host answers?'))}</span>
        <button class="tcr-btn primary" data-push-on>${esc(t('Turn on'))}</button><button class="tcr-x" data-push-x aria-label="${esc(t('Not now'))}">${I.close}</button></div>`;
    if (pushState === 'ios-home')
      return `<div class="tcr-push">${I.bell}<span>${esc(t('On iPhone: tap Share, then "Add to Home Screen", and open Take Care from there to get notifications.'))}</span>
        <button class="tcr-x" data-push-x aria-label="${esc(t('Not now'))}">${I.close}</button></div>`;
    return '';
  };
  const bindPush = () => {
    page.querySelector<HTMLElement>('[data-push-x]')?.addEventListener('click', () => {
      localStorage.setItem(PUSH_DISMISSED, '1');
      render();
    });
    page.querySelector<HTMLElement>('[data-push-on]')?.addEventListener('click', async () => {
      try {
        pushState = (await opts.push?.enable()) ?? 'unsupported';
      } catch {
        pushState = 'off';
        alert(t('Could not reach the server. Check your internet connection.'));
      }
      if (pushState === 'blocked') alert(t('Notifications are blocked in your browser settings.'));
      render();
    });
  };

  // ---------- offline outbox ----------
  const outboxKey = () => `take-care-outbox:${property.code}`;
  const readOutbox = (): Outbox => {
    try {
      const o = JSON.parse(localStorage.getItem(outboxKey()) || 'null');
      return o && Array.isArray(o.creates) && Array.isArray(o.messages) ? o : { creates: [], messages: [] };
    } catch {
      return { creates: [], messages: [] };
    }
  };
  const writeOutbox = (o: Outbox) => {
    if (o.creates.length || o.messages.length) localStorage.setItem(outboxKey(), JSON.stringify(o));
    else localStorage.removeItem(outboxKey());
  };
  let flushing = false;
  /** Send what was written offline. */
  async function flush() {
    if (!opts.api || flushing || navigator.onLine === false) return;
    const o = readOutbox();
    if (!o.creates.length && !o.messages.length) return;
    flushing = true;
    try {
      while (o.creates.length) {
        const c = o.creates[0];
        await opts.api.create(c.kind, c.title, c.icon, c.note);
        o.creates.shift();
        writeOutbox(o);
      }
      while (o.messages.length) {
        const m = o.messages[0];
        await opts.api.send(m.requestId, m.body);
        o.messages.shift();
        writeOutbox(o);
      }
    } catch (e) {
      if (!isNetErr(e)) {
        // the server refused it (e.g. too many open requests): drop it and say why
        if (o.creates.length) o.creates.shift();
        else o.messages.shift();
        writeOutbox(o);
        error = errText(e);
      }
    } finally {
      flushing = false;
    }
  }
  const onOnline = () => void flush().then(refresh);
  window.addEventListener('online', onOnline);

  host.innerHTML = `<div class="tcr"><div class="tcr-page"></div><div class="tcr-sheet" hidden></div></div>`;
  const page = host.querySelector<HTMLElement>('.tcr-page')!;
  const sheet = host.querySelector<HTMLElement>('.tcr-sheet')!;

  const presets = () => property.requests.presets.filter((p) => p.enabled && p.label.trim());

  async function refresh() {
    if (!opts.api || destroyed) return;
    await flush();
    try {
      items = await opts.api.list(active && openId ? openId : undefined);
      if (active && openId) items = items.map((r) => (r.id === openId ? { ...r, guest_unread: 0 } : r));
      error = '';
    } catch (e) {
      error = t('Could not reach the server. Check your internet connection.');
    }
    loaded = true;
    opts.onUnread?.(items.reduce((n, r) => n + (r.guest_unread > 0 ? 1 : 0), 0));
    render();
  }

  function schedule() {
    clearTimeout(timer);
    if (destroyed || !opts.api || document.visibilityState !== 'visible') return;
    timer = window.setTimeout(async () => {
      await refresh();
      schedule();
    }, active ? 10_000 : 30_000);
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') void refresh().then(schedule);
    else clearTimeout(timer);
  }
  document.addEventListener('visibilitychange', onVisibility);

  // ---------- rendering ----------
  function render() {
    const keep = page.querySelector<HTMLTextAreaElement>('.tcr-input textarea');
    const draft = keep?.value ?? '';
    const hadFocus = keep && document.activeElement === keep;
    if (openId) renderThread();
    else renderList();
    const ta = page.querySelector<HTMLTextAreaElement>('.tcr-input textarea');
    if (ta && draft) ta.value = draft;
    if (ta && hadFocus) ta.focus();
  }

  function renderList() {
    // problems first, then waiting for "Is everything OK now?", then the rest
    const open = items
      .filter((r) => isOpen(r.status) || awaitingConfirm(r))
      .sort((a, b) => Number(!!b.urgent && isOpen(b.status)) - Number(!!a.urgent && isOpen(a.status)) || Number(awaitingConfirm(b)) - Number(awaitingConfirm(a)));
    const closed = items.filter((r) => !isOpen(r.status) && !awaitingConfirm(r));
    const card = (r: GuestRequest) => {
      const last = r.messages[r.messages.length - 1];
      const fromHost = [...r.messages].reverse().find((m) => m.sender === 'host');
      const special = awaitingConfirm(r) || etaText(r) || (r.status === 'in_progress' && r.guest_ok === false) || !!changeLines(r, t, locale)?.status;
      const line = special
        ? statusLine(r)
        : fromHost
          ? `${t('Host')}: ${shown(fromHost).text}`
          : last && last.body !== r.title
            ? last.body
            : t(STATUS_TEXT[r.status]);
      return `<button class="tcr-card ${r.guest_unread ? 'unread' : ''} ${r.urgent ? 'urgent' : ''} ${awaitingConfirm(r) ? 'ask' : ''}" data-open="${r.id}">
        <span class="ic">${iconOf(r)}</span>
        <span class="tx">
          <b>${esc(titleOf(r))}</b>
          <small>${esc(line)}</small>
        </span>
        <span class="side"><span class="chip s-${r.status}">${esc(t(CHIP[r.status]))}</span><em>${esc(ago(r.updated_at))}</em></span>
      </button>`;
    };
    const presetBtn = (p: RequestPreset) =>
      `<button class="tcr-preset ${isUrgentPreset(p) ? 'urgent' : ''}" data-preset="${esc(p.id)}"><span class="ic">${requestIcon(p.id, p.icon)}</span><span class="nm">${esc(unkeep(p.label)).replace(/(\S)-(\S)/g, '$1‑$2') /* no line break at "check-out" */}</span></button>`;
    const problems = presets().filter(isUrgentPreset);
    const others = presets().filter((p) => !isUrgentPreset(p));
    const pending = readOutbox();
    const waitCard = (c: Outbox['creates'][number]) => `<div class="tcr-card waiting">
        <span class="ic">${requestIcon(c.kind, c.icon)}</span>
        <span class="tx"><b>${esc(c.kind === QUESTION_KIND ? t('Question') : unkeep(property.requests.presets.find((x) => x.id === c.kind)?.label || c.title))}</b><small>${esc(c.note || t('Will be sent when you are back online.'))}</small></span>
        <span class="side"><span class="chip s-wait">${esc(t('Waiting for connection'))}</span></span>
      </div>`;
    const topHtml = opts.top?.(property) ?? '';
    page.innerHTML = `
      <div class="tcr-body">
        ${opts.notice ? `<p class="tcr-notice">${I.info}<span>${esc(opts.notice)}</span></p>` : ''}
        ${pending.creates.length || pending.messages.length ? `<p class="tcr-notice wait">${I.offline}<span>${esc(t('Will be sent when you are back online.'))}</span></p>` : ''}
        ${topHtml || `<h1>${esc(t('Contact your host'))}</h1>`}
        ${pushCard()}
        ${
          problems.length
            ? `<h3 class="tcr-sub danger">${I.alert}<span>${esc(t('Something not working?'))}</span></h3><div class="tcr-grid">${problems.map(presetBtn).join('')}</div>
               ${others.length ? `<h3 class="tcr-sub">${esc(t('Requests'))}</h3>` : ''}`
            : ''
        }
        ${others.length ? `<div class="tcr-grid">${others.map(presetBtn).join('')}</div>` : ''}
        ${topHtml.includes('data-ask') ? '' : `<button class="tcr-ask" data-ask>${I.chat}<span>${esc(t('Ask the host a question'))}</span></button>`}
        ${opts.onStayChange ? `<button class="tcr-ask alt" data-stay>${I.clock}<span>${esc(t('Early check-in, late check-out, luggage…'))}</span></button>` : ''}
        ${error ? `<p class="tcr-error">${esc(error)}</p>` : ''}
        ${open.length || pending.creates.length ? `<h2>${esc(t('Your requests'))}</h2><div class="tcr-list">${pending.creates.map(waitCard).join('')}${open.map(card).join('')}</div>` : ''}
        ${closed.length ? `<h2>${esc(t('Earlier'))}</h2><div class="tcr-list">${closed.map(card).join('')}</div>` : ''}
        ${!loaded && opts.api ? `<p class="tcr-muted">${esc(t('Loading…'))}</p>` : ''}
      </div>`;
    page.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) => {
      b.onclick = () => compose(presets().find((p) => p.id === b.dataset.preset) ?? null);
    });
    page.querySelector<HTMLElement>('[data-ask]')!.onclick = () => compose(null);
    page.querySelector<HTMLElement>('[data-stay]')?.addEventListener('click', () => opts.onStayChange?.());
    bindPush();
    page.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => {
      b.onclick = () => openThread(b.dataset.open!);
    });
  }

  /** Quiet hours: the guest's last message waits for an answer → when the host answers again (and call for something urgent). */
  function awayNote(r: GuestRequest): string {
    if (!isOpen(r.status) || r.messages.at(-1)?.sender !== 'guest') return '';
    const until = hostAwayUntil(property.host, property.timeZone ?? '');
    if (!until) return '';
    return `<div class="tcr-away">${I.moon}<span>${esc(t('Your host is resting now and will answer from {time}. For something urgent, please call.', { time: fmtTime(until, locale) }))}</span></div>`;
  }

  function renderThread() {
    const r = items.find((x) => x.id === openId);
    if (!r) {
      openId = null;
      return renderList();
    }
    // a stay change: Sent → Seen → Answered
    const stepList = r.kind === CHANGE_KIND ? STATUS_STEPS.filter((s) => s.status !== 'in_progress').map((s) => (s.status === 'done' ? { ...s, label: 'Answered' } : s)) : STATUS_STEPS;
    const stepIdx = stepList.findIndex((s) => s.status === (r.kind === CHANGE_KIND && r.status === 'in_progress' ? 'seen' : r.status));
    const steps =
      r.status === 'cancelled'
        ? `<div class="tcr-cancelled">${esc(t('This request was cancelled.'))}</div>`
        : `<ol class="tcr-steps">${stepList.map(
            (s, i) => `<li class="${i < stepIdx ? 'done' : i === stepIdx ? 'now' : ''}"><i></i><span>${esc(t(s.label))}</span></li>`,
          ).join('')}</ol>`;
    page.innerHTML = `
      <div class="tcr-thread">
        <div class="tcr-thead">
          <button class="tcr-back" data-back aria-label="${esc(t('Back'))}">${I.back}</button>
          <span class="ic">${iconOf(r)}</span>
          <b>${esc(titleOf(r))}</b>
        </div>
        <div class="tcr-scroll">
          ${steps}
          ${
            justSent === r.id && r.status === 'new'
              ? `<div class="tcr-banner">${I.done}<span>${esc(t('Your request has been sent. The host is being notified.'))}</span></div>`
              : r.status === 'cancelled'
                ? ''
                : `<p class="tcr-status s-${r.status}">${esc(awaitingConfirm(r) ? t(STATUS_TEXT.done) : statusLine(r))}</p>`
          }
          ${
            awaitingConfirm(r)
              ? `<div class="tcr-confirm"><b>${esc(t('Is everything OK now?'))}</b><div class="tcr-row">
                  <button class="tcr-btn primary" data-ok="1">${I.check}${esc(t('Yes, all good'))}</button>
                  <button class="tcr-btn" data-ok="0">${esc(t('Still not working'))}</button></div></div>`
              : r.status === 'done' && r.guest_ok
                ? `<p class="tcr-status s-done">${esc(t('Thanks! Glad it is sorted.'))}</p>`
                : ''
          }
          ${justSent === r.id ? pushCard() : ''}
          ${awayNote(r)}
          <div class="tcr-msgs">
            ${r.messages
              .map((m) => {
                const x = shown(m);
                return `<div class="tcr-msg ${m.sender}">
                  <div class="bubble">${esc(x.text)}${x.original ? `<span class="orig">${esc(t('Original'))}: ${esc(x.original)}</span>` : ''}</div>
                  <small>${m.sender === 'host' ? esc(t('Host')) + ' · ' : ''}${time(m.created_at)}</small>
                </div>`;
              })
              .join('')}
            ${readOutbox()
              .messages.filter((m) => m.requestId === r.id)
              .map((m) => `<div class="tcr-msg guest waiting"><div class="bubble">${esc(m.body)}</div><small>${esc(t('Waiting for connection'))}</small></div>`)
              .join('')}
          </div>
          ${isOpen(r.status) ? `<button class="tcr-cancel" data-cancel>${esc(t('Cancel this request'))}</button>` : ''}
        </div>
        <form class="tcr-input">
          <textarea rows="1" maxlength="1000" placeholder="${esc(t('Write to the host…'))}"></textarea>
          <button class="send" aria-label="${esc(t('Send'))}">${I.send}</button>
        </form>
      </div>`;
    page.querySelector<HTMLElement>('[data-back]')!.onclick = () => {
      openId = null;
      justSent = null;
      render();
    };
    const scroll = page.querySelector<HTMLElement>('.tcr-scroll')!;
    scroll.scrollTop = scroll.scrollHeight;
    const form = page.querySelector<HTMLFormElement>('.tcr-input')!;
    const ta = form.querySelector('textarea')!;
    ta.oninput = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      if (!body) return;
      if (!opts.api) return alert(t('This is a preview. Messages are not sent.'));
      const btn = form.querySelector<HTMLButtonElement>('.send')!;
      btn.disabled = true;
      try {
        if (navigator.onLine === false) throw new Error('Failed to fetch');
        await opts.api.send(r.id, body);
        ta.value = '';
        await refresh();
      } catch (err) {
        if (isNetErr(err)) {
          const o = readOutbox();
          o.messages.push({ requestId: r.id, body, at: new Date().toISOString() });
          writeOutbox(o);
          ta.value = '';
          render();
        } else alert(errText(err));
      } finally {
        btn.disabled = false;
      }
    };
    bindPush();
    page.querySelectorAll<HTMLElement>('[data-ok]').forEach((b) => {
      b.onclick = async () => {
        if (!opts.api?.confirm) return alert(t('This is a preview. Messages are not sent.'));
        const ok = b.dataset.ok === '1';
        try {
          await opts.api.confirm(r.id, ok);
          await refresh();
        } catch (err) {
          alert(isNetErr(err) ? t('Could not reach the server. Check your internet connection.') : errText(err));
        }
      };
    });
    const cancel = page.querySelector<HTMLElement>('[data-cancel]');
    if (cancel)
      cancel.onclick = async () => {
        if (!opts.api || !confirm(t('Cancel this request?'))) return;
        try {
          await opts.api.cancel(r.id);
          await refresh();
        } catch (err) {
          alert(errText(err));
        }
      };
  }

  function openThread(id: string) {
    openId = id;
    justSent = null;
    const r = items.find((x) => x.id === id);
    if (r) r.guest_unread = 0;
    opts.onUnread?.(items.reduce((n, x) => n + (x.guest_unread > 0 ? 1 : 0), 0));
    render();
    void refresh();
  }

  // ---------- compose ----------
  /** custom: a request from elsewhere (e.g. "Ask host to book" on a Nearby place) */
  function compose(preset: RequestPreset | null, custom?: { kind: string; title: string; icon: string; placeholder: string }) {
    if (custom) preset = { id: custom.kind, label: custom.title, icon: custom.icon, enabled: true } as RequestPreset;
    const isQuestion = !preset;
    // a problem (no power, no water…): one tap sends it; the guest adds details in the chat that opens
    const oneTap = !!preset && !custom && isUrgentPreset(preset);
    sheet.hidden = oneTap;
    sheet.innerHTML = `
      <div class="tcr-sheet-bg" data-x></div>
      <form class="tcr-sheet-card">
        <div class="tcr-sheet-title"><span class="ic">${requestIcon(preset?.id ?? QUESTION_KIND, preset?.icon)}</span>${esc(preset ? unkeep(preset.label) : t('Ask the host'))}</div>
        <textarea maxlength="1000" rows="3" placeholder="${esc(custom ? custom.placeholder : t(isQuestion ? 'Your question…' : 'Add a note (optional), e.g. how many, when…'))}" ${isQuestion ? 'required' : ''}></textarea>
        <p class="tcr-error" hidden></p>
        <div class="tcr-row">
          <button type="button" class="tcr-btn" data-x>${esc(t('Cancel'))}</button>
          <button class="tcr-btn primary">${esc(t('Send'))}</button>
        </div>
      </form>`;
    const form = sheet.querySelector<HTMLFormElement>('form')!;
    const ta = form.querySelector('textarea')!;
    const err = form.querySelector<HTMLElement>('.tcr-error')!;
    sheet.querySelectorAll<HTMLElement>('[data-x]').forEach((b) => (b.onclick = closeSheet));
    if (!oneTap) setTimeout(() => ta.focus(), 50);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const note = ta.value.trim();
      if (isQuestion && !note) return;
      if (!opts.api) {
        sheet.hidden = false;
        err.hidden = false;
        err.textContent = t('This is a preview. Requests are not sent.');
        return;
      }
      const btn = form.querySelector<HTMLButtonElement>('.primary')!;
      btn.disabled = true;
      btn.textContent = t('Sending…');
      try {
        if (navigator.onLine === false) throw new Error('Failed to fetch');
        const id = await opts.api.create(
          preset?.id ?? QUESTION_KIND,
          preset ? (custom ? custom.title : (opts.sourceLabel?.(preset.id) ?? preset.label)) : 'Question',
          preset?.icon ?? '💬',
          note,
        );
        closeSheet();
        openId = id;
        justSent = id;
        await refresh();
      } catch (ex) {
        if (isNetErr(ex)) {
          const o = readOutbox();
          o.creates.push({
            tmp: 'w' + Date.now(),
            kind: preset?.id ?? QUESTION_KIND,
            title: preset ? (custom ? custom.title : (opts.sourceLabel?.(preset.id) ?? preset.label)) : 'Question',
            icon: preset?.icon ?? '💬',
            note,
            at: new Date().toISOString(),
          });
          writeOutbox(o);
          closeSheet();
          openId = null;
          render();
          return;
        }
        sheet.hidden = false; // a one-tap problem that could not be sent: show why, with the Send button
        err.hidden = false;
        err.textContent = errText(ex);
        btn.disabled = false;
        btn.textContent = t('Send');
      }
    };
    if (oneTap) form.requestSubmit();
  }

  function closeSheet() {
    sheet.hidden = true;
    sheet.innerHTML = '';
  }

  render();
  void refresh().then(schedule);

  return {
    update(p: Property) {
      property = p;
      render();
    },
    /** Open one request (e.g. from a notification). */
    openRequest(id: string) {
      openId = id;
      justSent = null;
      render();
      void refresh();
    },
    /** "Ask host to book" a Nearby place: a request titled with the place's name. */
    book(placeName: string) {
      openId = null;
      render();
      compose(null, { kind: 'book', title: placeName.slice(0, 80), icon: '📅', placeholder: t('When, and for how many people?') });
    },
    /** Open "Ask the host" (from the FAQ tab). */
    ask() {
      openId = null;
      render();
      compose(null);
    },
    /** Tab shown / hidden: poll faster while it is shown. */
    setActive(on: boolean) {
      active = on;
      if (on) void refresh();
      schedule();
    },
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      host.innerHTML = '';
    },
  };
}

/** Demo stay: requests stay on this phone, and a pretend host answers. */
export function demoRequestsApi(t: T = (s) => s): RequestsApi {
  const KEY = 'take-care-demo-requests';
  const load = (): GuestRequest[] => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  };
  const save = (l: GuestRequest[]) => sessionStorage.setItem(KEY, JSON.stringify(l));
  let n = Date.now();
  const now = () => new Date().toISOString();
  const host = (id: string, status: RequestStatus, body: string | null, delay: number, etaMin = 0) =>
    setTimeout(() => {
      const l = load();
      const r = l.find((x) => x.id === id);
      if (!r || r.status === 'cancelled') return;
      r.status = status;
      r.updated_at = now();
      if (etaMin) {
        r.eta_at = new Date(Date.now() + etaMin * 60000).toISOString();
        r.eta_kind = 'within';
      }
      if (status === 'done') {
        r.done_at = now();
        r.guest_ok = null;
      }
      r.guest_unread++;
      if (body) r.messages.push({ id: ++n, sender: 'host', body, created_at: now() });
      save(l);
    }, delay);
  return {
    async list(readId) {
      const l = load();
      for (const r of l) if (r.id === readId) r.guest_unread = 0;
      save(l);
      return l.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    },
    async create(kind, title, icon, note) {
      const id = 'demo' + ++n;
      const l = load();
      l.push({
        id,
        kind,
        title,
        icon,
        status: 'new',
        guest_unread: 0,
        created_at: now(),
        updated_at: now(),
        messages: [{ id: ++n, sender: 'guest', body: note || title, created_at: now() }],
      });
      save(l);
      host(id, 'seen', null, 4000);
      host(id, 'in_progress', t('Got it! I will bring it in about 15 minutes.'), 9000, 15);
      host(id, 'done', null, 25000);
      return id;
    },
    async send(requestId, body) {
      const l = load();
      l.find((r) => r.id === requestId)?.messages.push({ id: ++n, sender: 'guest', body, created_at: now() });
      save(l);
    },
    async cancel(requestId) {
      const l = load();
      const r = l.find((x) => x.id === requestId);
      if (r) r.status = 'cancelled';
      save(l);
    },
    async confirm(requestId, ok) {
      const l = load();
      const r = l.find((x) => x.id === requestId);
      if (!r || r.status !== 'done') return;
      r.guest_ok = ok;
      if (!ok) {
        r.status = 'in_progress';
        r.eta_at = null;
        r.messages.push({ id: ++n, sender: 'guest', body: '↩️ ' + t('Still not working'), created_at: now() });
        host(requestId, 'in_progress', t('Sorry! I am coming to check it now.'), 5000, 10);
      }
      r.updated_at = now();
      save(l);
    },
  };
}
