// "Your stay" card at the top of the guest's Home (booking codes only):
//   - before arrival: a countdown ("3 days to go · check-in Thu 24 Dec from 14:00");
//   - arrival day: "your room is being cleaned" → "your room is ready" (only the host marks it ready);
//   - during the stay: when check-out is;
//   - stay changes: early check-in / late check-out / extra night / luggage, with the host's answer.
import './stayCard.css';
import type { ChangeDecision, ChangeType, GuestRequest, RequestStatus, StayChange } from '../../../shared/requests';
import { CHANGE_KIND, halfHours } from '../../../shared/requests';
import type { T } from '../../../shared/i18n';
import type { Push, PushState } from './push';
import { CHANGE_ICONS, I } from './icons';

export interface StayStatus {
  access: 'open' | 'early' | 'expired';
  checkInDate: string; // house's local date
  checkIn: string; // 'HH:MM'
  checkOutDate: string;
  checkOut: string;
  checkInAt: string; // ISO
  checkOutAt: string;
  activeFrom: string;
  activeUntil: string;
  tz: string;
  roomReadyAt: string | null;
  changes: ChangeItem[];
}

export interface ChangeItem {
  id: string;
  status: RequestStatus;
  change: StayChange;
  decision: ChangeDecision | null;
  updated_at: string;
  /** the host's last message (a "no" usually says why), translated for the guest */
  reply?: { body: string; translated?: string | null; tr_lang?: string | null } | null;
}

export interface StayApi {
  status(): Promise<StayStatus | null>;
  createChange(change: StayChange, note: string): Promise<string>;
  cancel(requestId: string): Promise<void>;
}

interface Options {
  api: StayApi;
  t: T;
  lang: string;
  locale?: string;
  /** stay changes can be asked (requests turned on for this stay) */
  canAsk: boolean;
  push?: Push | null;
  /** key for the copy kept on the phone */
  cacheKey: string;
  /** the booking's times changed (a stay change was accepted): reload the stay */
  onTimesChanged?: () => void;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const isNetErr = (e: unknown) =>
  navigator.onLine === false || /failed to fetch|networkerror|load failed|network request failed/i.test(String((e as Error)?.message ?? e));

const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const clampHm = (m: number) => hhmm(Math.max(0, Math.min(23 * 60 + 30, m)));

/** Date and time now in the house's time zone: ['2026-12-24', '13:05']. */
function houseNow(tz: string): [string, string] {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const g = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
    return [`${g('year')}-${g('month')}-${g('day')}`, `${g('hour')}:${g('minute')}`];
  } catch {
    const d = new Date();
    return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, hhmm(d.getHours() * 60 + d.getMinutes())];
  }
}
const dayNum = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86400_000;

/** Words for times and dates in the guest's language. */
export function stayWords(t: T, locale?: string) {
  const time = (hm: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(hm ?? '');
    return m ? new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) : hm;
  };
  const day = (date: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }) : date;
  };
  /** "Early check-in at 11:00" */
  const changeTitle = (c: StayChange) => {
    switch (c.type) {
      case 'early_checkin':
        return t('Early check-in at {time}', { time: time(c.time ?? '') });
      case 'late_checkout':
        return t('Late check-out at {time}', { time: time(c.time ?? '') });
      case 'extra_night':
        return c.nights === 1 ? t('1 more night') : t('{n} more nights', { n: c.nights ?? 1 });
      default:
        return c.when === 'before'
          ? t('Drop luggage before check-in, at {time}', { time: time(c.time ?? '') })
          : t('Leave luggage after check-out, until {time}', { time: time(c.time ?? '') });
    }
  };
  /** The host's answer in one line: "Your host said yes · New check-out time: 15:00 · Fee: 200.000đ". */
  const changeAnswer = (c: StayChange, d: ChangeDecision | null | undefined, newOutDate?: string) => {
    if (!d) return '';
    if (!d.ok) return t('Your host cannot do this.');
    const parts = [t('Your host said yes.')];
    if (c.type === 'early_checkin') parts.push(t('New check-in time: {time}', { time: time(d.time ?? c.time ?? '') }));
    if (c.type === 'late_checkout') parts.push(t('New check-out time: {time}', { time: time(d.time ?? c.time ?? '') }));
    if (c.type === 'extra_night' && newOutDate) parts.push(t('New check-out date: {date}', { date: day(newOutDate) }));
    if (c.type === 'luggage')
      parts.push(c.when === 'before' ? t('Drop your luggage at {time}.', { time: time(d.time ?? c.time ?? '') }) : t('You can leave your luggage until {time}.', { time: time(d.time ?? c.time ?? '') }));
    if (d.fee) parts.push(t('Fee: {fee}', { fee: d.fee }));
    return parts.length > 1 ? `${parts[0]} ${parts.slice(1).join(' · ')}` : parts[0];
  };
  return { time, day, changeTitle, changeAnswer };
}

/** For the Requests tab: a stay change's title and status line, in the guest's language. */
export function changeLines(r: GuestRequest, t: T, locale?: string) {
  if (r.kind !== CHANGE_KIND || !r.change) return null;
  const w = stayWords(t, locale);
  const status = r.status === 'done' ? w.changeAnswer(r.change, r.decision) : r.status === 'cancelled' ? '' : t('Waiting for your host');
  return { title: w.changeTitle(r.change), status, icon: CHANGE_ICONS[r.change.type] ?? I.clock };
}

export function mountStayCard(opts: Options) {
  const { t, api } = opts;
  const w = stayWords(t, opts.locale);
  const el = document.createElement('section');
  el.className = 'tcs';
  let s: StayStatus | null = null;
  try {
    s = JSON.parse(localStorage.getItem(opts.cacheKey) || 'null');
  } catch {
    s = null;
  }
  let form: { type: ChangeType } | null = null;
  let error = '';
  let busy = false;
  let timer = 0;
  let destroyed = false;
  let pushState: PushState = 'unsupported';
  const readPush = async () => {
    if (!opts.push) return;
    const before = pushState;
    pushState = await opts.push.state().catch((): PushState => 'unsupported');
    if (before !== pushState) render();
  };
  void readPush();

  /** Which changes can still be asked now (and are not already waiting for the host). */
  function available(st: StayStatus): ChangeType[] {
    const now = Date.now();
    const inAt = Date.parse(st.checkInAt);
    const outAt = Date.parse(st.checkOutAt);
    const pending = new Set(st.changes.filter((c) => c.status !== 'done' && c.status !== 'cancelled').map((c) => c.change.type));
    const out: ChangeType[] = [];
    if (now < inAt && earlyTimes(st).length) out.push('early_checkin');
    if (now < outAt && lateTimes(st).length) out.push('late_checkout');
    if (now < outAt) out.push('extra_night');
    if ((now < inAt && luggageBefore(st).length) || (now < outAt && luggageAfter(st).length)) out.push('luggage');
    return out.filter((x) => !pending.has(x));
  }
  /** Times not yet passed on that day (house time). */
  const notPast = (st: StayStatus, date: string, list: string[]) => {
    const [today, nowHm] = houseNow(st.tz);
    return date === today ? list.filter((x) => x > nowHm) : date < today ? [] : list;
  };
  const earlyTimes = (st: StayStatus) =>
    notPast(st, st.checkInDate, halfHours(clampHm(Math.max(6 * 60, mins(st.checkIn) - 6 * 60)), clampHm(mins(st.checkIn) - 30)));
  const lateTimes = (st: StayStatus) => halfHours(clampHm(mins(st.checkOut) + 30), clampHm(Math.min(mins(st.checkOut) + 8 * 60, 23 * 60 + 30)));
  const luggageBefore = (st: StayStatus) => notPast(st, st.checkInDate, halfHours('06:00', clampHm(mins(st.checkIn) - 30)));
  const luggageAfter = (st: StayStatus) => halfHours(clampHm(mins(st.checkOut) + 30), '23:30');

  /** The line at the top: countdown / cleaning / ready / check-out. */
  function head(st: StayStatus): { tone: string; icon: string; title: string; sub: string } | null {
    const now = Date.now();
    const inAt = Date.parse(st.checkInAt);
    const outAt = Date.parse(st.checkOutAt);
    const [today] = houseNow(st.tz);
    const days = dayNum(st.checkInDate) - dayNum(today);
    const ready = !!st.roomReadyAt;
    if (now < inAt && days > 1)
      return { tone: 'wait', icon: I.calendar, title: t('{n} days to go', { n: days }), sub: t('Check-in {date} from {time}', { date: w.day(st.checkInDate), time: w.time(st.checkIn) }) };
    if (now < inAt && days === 1) return { tone: 'wait', icon: I.calendar, title: t('See you tomorrow!'), sub: t('Check-in tomorrow from {time}', { time: w.time(st.checkIn) }) };
    if (now < inAt)
      return ready
        ? { tone: 'ok', icon: I.sparkles, title: t('Your room is ready'), sub: t('You can go in from {time}.', { time: w.time(st.checkIn) }) }
        : { tone: 'clean', icon: I.broom, title: t('Check-in today from {time}', { time: w.time(st.checkIn) }), sub: t('Your room is being cleaned. You will see here when it is ready.') };
    // arrived: ready / still being cleaned (for the first hours)
    if (now < Math.min(outAt, inAt + 6 * 3600_000))
      return ready
        ? { tone: 'ok', icon: I.sparkles, title: t('Your room is ready'), sub: t('You can go in. Welcome!') }
        : { tone: 'clean', icon: I.broom, title: t('Your room is being cleaned'), sub: t('Your host will mark it ready here as soon as it is done.') };
    if (now < outAt) return { tone: 'plain', icon: I.checkOut, title: t('Check-out {date} at {time}', { date: w.day(st.checkOutDate), time: w.time(st.checkOut) }), sub: '' };
    return null;
  }

  function render() {
    if (destroyed) return;
    const st = s;
    if (!st) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const h = head(st);
    const can = opts.canAsk && st.access !== 'expired' ? available(st) : [];
    const changes = st.changes.filter((c) => c.status !== 'cancelled');
    if (!h && !changes.length && !can.length) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.hidden = false;
    const showPush = h?.tone === 'clean' && opts.push && pushState === 'off';
    const label: Record<ChangeType, string> = {
      early_checkin: t('Early check-in'),
      late_checkout: t('Late check-out'),
      extra_night: t('Extra night'),
      luggage: t('Luggage storage'),
    };
    const row = (c: ChangeItem) => {
      const waiting = c.status !== 'done';
      const answer = waiting ? '' : w.changeAnswer(c.change, c.decision, st.checkOutDate);
      const reply = !waiting && c.decision && !c.decision.ok && c.reply ? (c.reply.tr_lang === opts.lang && c.reply.translated ? c.reply.translated : c.reply.body) : '';
      const tone = waiting ? 'wait' : c.decision?.ok ? 'ok' : 'no';
      return `<div class="tcs-change ${tone}">
        <span class="ic">${CHANGE_ICONS[c.change.type] ?? I.clock}</span>
        <div class="tx"><b>${esc(w.changeTitle(c.change))}</b>
          <small>${esc(waiting ? t('Waiting for your host') : answer)}</small>
          ${reply ? `<small class="reply">“${esc(reply)}”</small>` : ''}
        </div>
        ${waiting ? `<button class="tcs-link" data-tcs-cancel="${esc(c.id)}">${esc(t('Cancel'))}</button>` : `<span class="dot">${c.decision?.ok ? I.check : I.close}</span>`}
      </div>`;
    };
    el.innerHTML = `
      ${h ? `<div class="tcs-head ${h.tone}"><span class="ic">${h.icon}</span><div><b>${esc(h.title)}</b>${h.sub ? `<small>${esc(h.sub)}</small>` : ''}</div></div>` : ''}
      ${showPush ? `<button class="tcs-push" data-tcs-push>${I.bell}<span>${esc(t('Notify me when the room is ready'))}</span></button>` : ''}
      ${changes.length ? `<div class="tcs-changes">${changes.map(row).join('')}</div>` : ''}
      ${
        can.length && !form
          ? `<div class="tcs-ask"><small>${esc(t('Need a different time?'))}</small><div class="tcs-chips">${can
              .map((x) => `<button data-tcs-type="${x}">${CHANGE_ICONS[x]}<span>${esc(label[x])}</span></button>`)
              .join('')}</div></div>`
          : ''
      }
      ${form ? formHtml(st, form.type, label[form.type]) : ''}
      ${error ? `<p class="tcs-err">${esc(error)}</p>` : ''}`;
    bind(st);
  }

  function formHtml(st: StayStatus, type: ChangeType, title: string) {
    const opt = (list: string[], pick?: string) =>
      list.map((x) => `<option value="${x}"${x === pick ? ' selected' : ''}>${esc(w.time(x))}</option>`).join('');
    let body = '';
    if (type === 'early_checkin') {
      const list = earlyTimes(st);
      body = `<label>${esc(t('What time would you like to check in? (usually {time})', { time: w.time(st.checkIn) }))}</label>
        <select name="time">${opt(list, list[Math.max(0, list.length - 4)])}</select>`;
    } else if (type === 'late_checkout') {
      const list = lateTimes(st);
      body = `<label>${esc(t('What time would you like to check out? (usually {time})', { time: w.time(st.checkOut) }))}</label>
        <select name="time">${opt(list, list[Math.min(list.length - 1, 3)])}</select>`;
    } else if (type === 'extra_night') {
      body = `<label>${esc(t('How many more nights?'))}</label>
        <select name="nights">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${esc(n === 1 ? t('1 more night') : t('{n} more nights', { n }))}</option>`).join('')}</select>`;
    } else {
      const before = Date.now() < Date.parse(st.checkInAt) ? luggageBefore(st) : [];
      const after = luggageAfter(st);
      body = `
        ${before.length ? `<label class="tcs-radio"><input type="radio" name="when" value="before" checked> ${esc(t('Before check-in: drop it at'))}</label><select name="time-before">${opt(before, before[Math.max(0, before.length - 4)])}</select>` : ''}
        ${after.length ? `<label class="tcs-radio"><input type="radio" name="when" value="after" ${before.length ? '' : 'checked'}> ${esc(t('After check-out: leave it until'))}</label><select name="time-after">${opt(after, after[Math.min(after.length - 1, 5)])}</select>` : ''}`;
    }
    return `<form class="tcs-form">
      <b class="tt">${CHANGE_ICONS[type]}<span>${esc(title)}</span></b>
      ${body}
      <textarea name="note" rows="2" maxlength="1000" placeholder="${esc(t('Add a note (optional)'))}"></textarea>
      <p class="tcs-muted">${esc(t('Your host will answer here. Nothing changes until they say yes.'))}</p>
      <div class="tcs-row"><button type="button" class="tcs-btn" data-tcs-close>${esc(t('Cancel'))}</button><button class="tcs-btn primary" ${busy ? 'disabled' : ''}>${esc(busy ? t('Sending…') : t('Send'))}</button></div>
    </form>`;
  }

  function bind(st: StayStatus) {
    el.querySelectorAll<HTMLElement>('[data-tcs-type]').forEach((b) => {
      b.onclick = () => {
        form = { type: b.dataset.tcsType as ChangeType };
        error = '';
        render();
        el.querySelector('.tcs-form')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
    });
    el.querySelector<HTMLElement>('[data-tcs-close]')?.addEventListener('click', () => {
      form = null;
      error = '';
      render();
    });
    el.querySelector<HTMLElement>('[data-tcs-push]')?.addEventListener('click', async () => {
      try {
        pushState = (await opts.push?.enable()) ?? 'unsupported';
      } catch {
        pushState = 'off';
        alert(t('Could not reach the server. Check your internet connection.'));
      }
      if (pushState === 'blocked') alert(t('Notifications are blocked in your browser settings.'));
      if (pushState === 'ios-home') alert(t('On iPhone: tap Share, then "Add to Home Screen", and open Take Care from there to get notifications.'));
      render();
    });
    el.querySelectorAll<HTMLElement>('[data-tcs-cancel]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(t('Cancel this request?'))) return;
        try {
          await api.cancel(b.dataset.tcsCancel!);
          await refresh();
        } catch (e) {
          alert(isNetErr(e) ? t('Could not reach the server. Check your internet connection.') : t((e as Error).message));
        }
      };
    });
    const f = el.querySelector<HTMLFormElement>('.tcs-form');
    if (f && form) {
      const type = form.type;
      f.onsubmit = async (e) => {
        e.preventDefault();
        const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
        const change: StayChange = { type };
        if (type === 'extra_night') change.nights = Number(v('nights'));
        else if (type === 'luggage') {
          change.when = (f.querySelector<HTMLInputElement>('input[name="when"]:checked')?.value as 'before' | 'after') ?? 'after';
          change.time = v(change.when === 'before' ? 'time-before' : 'time-after');
        } else change.time = v('time');
        if (type !== 'extra_night' && !change.time) return;
        busy = true;
        error = '';
        render();
        try {
          await api.createChange(change, v('note').trim());
          form = null;
          await refresh();
        } catch (ex) {
          error = isNetErr(ex) ? t('Could not reach the server. Check your internet connection.') : t((ex as Error).message);
        } finally {
          busy = false;
          render();
        }
      };
    }
    void st;
  }

  const times = (x: StayStatus | null) => (x ? [x.checkInDate, x.checkIn, x.checkOutDate, x.checkOut].join('|') : '');
  async function refresh() {
    if (destroyed) return;
    try {
      const next = await api.status();
      const moved = s && next && times(s) !== times(next);
      s = next;
      try {
        if (next) localStorage.setItem(opts.cacheKey, JSON.stringify(next));
        else localStorage.removeItem(opts.cacheKey);
      } catch {
        // storage full
      }
      if (moved) opts.onTimesChanged?.();
    } catch {
      // offline: keep the copy on this phone
    }
    if (!form) render(); // do not wipe a form being filled in
  }

  /** Faster while something is about to change (a change waiting for the host, the room not ready yet). */
  function schedule() {
    clearTimeout(timer);
    if (destroyed || document.visibilityState !== 'visible') return;
    const h = s ? head(s) : null;
    const waiting = !!s?.changes.some((c) => c.status !== 'done' && c.status !== 'cancelled');
    timer = window.setTimeout(async () => {
      await refresh();
      schedule();
    }, waiting || h?.tone === 'clean' ? 20_000 : 60_000);
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') void refresh().then(schedule);
    else clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', onVisible);
  render();
  void refresh().then(schedule);

  return {
    el,
    refresh: () => void refresh(),
    /** From the Requests tab: show the stay change buttons. */
    focus() {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    },
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      el.remove();
    },
  };
}

/** Demo stay: arrival today, the room is cleaned in 20 seconds, and the pretend host says yes to every change. */
export function demoStayApi(checkIn = '14:00', checkOut = '12:00'): StayApi {
  const KEY = 'take-care-demo-stay';
  const d = new Date();
  const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2);
  const at = (date: Date, hm: string) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), mins(hm) / 60, mins(hm) % 60).toISOString();
  // check-in later today so the demo shows "being cleaned" → "ready"
  const ci = clampHm(Math.max(mins(checkIn), Math.ceil((d.getHours() * 60 + d.getMinutes() + 90) / 30) * 30));
  const load = (): StayStatus => {
    try {
      const x = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (x) return x;
    } catch {
      // new demo
    }
    const st: StayStatus = {
      access: 'open',
      checkInDate: ymd(d),
      checkIn: ci,
      checkOutDate: ymd(out),
      checkOut,
      checkInAt: at(d, ci),
      checkOutAt: at(out, checkOut),
      activeFrom: '',
      activeUntil: '',
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      roomReadyAt: null,
      changes: [],
    };
    sessionStorage.setItem(KEY, JSON.stringify(st));
    setTimeout(() => {
      const s = load();
      s.roomReadyAt = new Date().toISOString();
      save(s);
    }, 20_000);
    return st;
  };
  const save = (s: StayStatus) => sessionStorage.setItem(KEY, JSON.stringify(s));
  return {
    async status() {
      return load();
    },
    async createChange(change, _note) {
      const s = load();
      const id = 'demo-change-' + Date.now();
      s.changes.unshift({ id, status: 'new', change, decision: null, updated_at: new Date().toISOString() });
      save(s);
      setTimeout(() => {
        const x = load();
        const c = x.changes.find((y) => y.id === id);
        if (!c || c.status === 'cancelled') return;
        c.status = 'done';
        c.decision = { ok: true, time: change.time, nights: change.nights, fee: change.type === 'luggage' ? undefined : '200.000đ' };
        c.updated_at = new Date().toISOString();
        if (change.type === 'early_checkin' && change.time) x.checkIn = change.time;
        if (change.type === 'late_checkout' && change.time) x.checkOut = change.time;
        if (change.type === 'extra_night') {
          const [y, m, dd] = x.checkOutDate.split('-').map(Number);
          x.checkOutDate = ymd(new Date(y, m - 1, dd + (change.nights ?? 1)));
        }
        const [iy, im, id2] = x.checkInDate.split('-').map(Number);
        const [oy, om, od] = x.checkOutDate.split('-').map(Number);
        x.checkInAt = at(new Date(iy, im - 1, id2), x.checkIn);
        x.checkOutAt = at(new Date(oy, om - 1, od), x.checkOut);
        save(x);
      }, 8000);
      return id;
    },
    async cancel(id) {
      const s = load();
      const c = s.changes.find((x) => x.id === id);
      if (c) c.status = 'cancelled';
      save(s);
    },
  };
}
