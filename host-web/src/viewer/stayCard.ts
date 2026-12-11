// "Your stay" card at the top of the guest's Home (booking codes only):
//   - before arrival: a countdown ("3 days to go · check-in Thu 24 Dec from 14:00");
//   - arrival day: "your room is being cleaned" → "your room is ready" (only the host marks it ready);
//   - during the stay: when check-out is;
//   - stay changes: early check-in / late check-out / extra night / luggage, with the host's answer;
//   - check-out day: the host's checklist and "I have checked out"; then the room check and lost items (7 days).
import './stayCard.css';
import type { ChangeDecision, ChangeType, GuestRequest, RequestStatus, StayChange } from '../../../shared/requests';
import { CHANGE_KIND, LOST_KIND, halfHours } from '../../../shared/requests';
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
  /** the guest tapped "I have checked out" */
  checkedOutAt?: string | null;
  /** the host checked the room after check-out (ok: all good) */
  roomCheckedAt?: string | null;
  roomCheckOk?: boolean | null;
  /** the guest's stars after the stay (null: not yet) */
  reviewRating?: number | null;
  /** passport / ID photos uploaded for this booking */
  idDocs?: number;
  /** stay changes and lost items of this phone */
  changes: ChangeItem[];
}

export interface ChangeItem {
  id: string;
  kind?: string; // 'stay_change' (default) | 'lost_item'
  /** the guest's own words (a lost item: what and where) */
  note?: string | null;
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
  checkOut(): Promise<void>;
  reportLost(note: string): Promise<string>;
  /** stars after the stay; under 5 (or a note) goes to the host only */
  review?(rating: number, note: string): Promise<void>;
  /** a passport / ID photo for the residence registration */
  uploadId?(file: File): Promise<void>;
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
  /** the host's check-out checklist, in the guest's language */
  checklist: string[];
  /** the booking's times changed (a stay change was accepted): reload the stay */
  onTimesChanged?: () => void;
  /** where happy guests leave a review (Airbnb, Google, Booking…) */
  reviewLinks?: { name: string; url: string }[];
  /** the host asks for passport / ID photos (note: the host's words, translated) */
  idDocs?: { enabled: boolean; note: string } | null;
  /** the privacy page (linked from the ID photos consent) */
  privacyUrl?: string;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const isNetErr = (e: unknown) =>
  navigator.onLine === false || /failed to fetch|networkerror|load failed|network request failed/i.test(String((e as Error)?.message ?? e));

const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const clampHm = (m: number) => hhmm(Math.max(0, Math.min(23 * 60 + 30, m)));

/** A moment as 'HH:MM' in the house's time zone. */
function houseTime(st: { tz: string }, ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: st.tz || 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    return hhmm(d.getHours() * 60 + d.getMinutes());
  }
}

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
  if (r.kind === LOST_KIND) {
    const x = r.decision?.result;
    const status =
      x === 'found' ? t('Your host found it.') : x === 'sent' ? t('Your host has sent it back.') : x === 'not_found' ? t('Sorry, your host could not find it.') : r.status === 'in_progress' ? t('Your host is looking for it.') : t('Reported. Your host will look for it.');
    return { title: t('Lost item'), status, icon: I.search };
  }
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
  let form: { type: ChangeType | 'lost' } | null = null;
  const TICKS = `${opts.cacheKey}:ticks`;
  const ticks = new Set<number>(JSON.parse(localStorage.getItem(TICKS) || '[]') as number[]);
  const isLost = (c: ChangeItem) => c.kind === LOST_KIND;
  /** after check-out (tapped, or the time has passed) */
  const leftAt = (st: StayStatus) => (st.checkedOutAt ? Date.parse(st.checkedOutAt) : Date.parse(st.checkOutAt));
  const isAfter = (st: StayStatus) => !!st.checkedOutAt || Date.now() >= Date.parse(st.checkOutAt);
  const lostOpen = (st: StayStatus) => isAfter(st) && Date.now() < Date.parse(st.checkOutAt) + 7 * 86400_000;
  /** check-out day: the checklist and "I have checked out" (until the link's 4 hours after check-out) */
  const checkoutTime = (st: StayStatus) =>
    !st.checkedOutAt && Date.now() >= Date.parse(st.checkInAt) && Date.now() <= Date.parse(st.checkOutAt) + 4 * 3600_000 && (houseNow(st.tz)[0] >= st.checkOutDate || Date.now() >= Date.parse(st.checkOutAt) - 12 * 3600_000);
  let error = '';
  let busy = false;
  /** stars picked, before the note is sent (under 5) */
  let stars = 0;
  let idBusy = false;
  let idSent = 0; // photos sent from this phone since the last refresh
  let idConsent = false; // the guest ticked "I agree" (asked before every first photo on this page)
  let askOpen = false; // the stay change buttons: shown when the guest comes from the Contact tab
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
    if (st.checkedOutAt) return [];
    const pending = new Set(st.changes.filter((c) => !isLost(c) && c.status !== 'done' && c.status !== 'cancelled').map((c) => c.change.type));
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
    // after check-out: thank you, and the host's room check
    if (isAfter(st)) {
      if (now > outAt + 7 * 86400_000) return null;
      const checked = st.roomCheckedAt ? t(st.roomCheckOk ? 'Your host has checked the room: all good.' : 'Your host has checked the room.') : '';
      return st.checkedOutAt
        ? { tone: 'ok', icon: I.done, title: t('You checked out at {time}. Thank you for staying!', { time: w.time(houseTime(st, leftAt(st))) }), sub: checked }
        : { tone: 'plain', icon: I.checkOut, title: t('Your stay has ended. Thank you for staying!'), sub: checked };
    }
    if (now >= inAt && houseNow(st.tz)[0] === st.checkOutDate)
      return { tone: 'out', icon: I.checkOut, title: t('Check-out today at {time}', { time: w.time(st.checkOut) }), sub: opts.checklist.length ? t('Before you go:') : '' };
    if (now < inAt && days > 1)
      return { tone: 'wait', icon: I.calendar, title: t('{n} days to go', { n: days }), sub: t('Check-in {date} from {time}', { date: w.day(st.checkInDate), time: w.time(st.checkIn) }) };
    if (now < inAt && days === 1) return { tone: 'wait', icon: I.calendar, title: t('See you tomorrow!'), sub: t('Check-in tomorrow from {time}', { time: w.time(st.checkIn) }) };
    if (now < inAt)
      return ready
        ? { tone: 'ok', icon: I.sparkles, title: t('Your room is ready'), sub: t('You can go in from {time}.', { time: w.time(st.checkIn) }) }
        : { tone: 'clean', icon: I.broom, title: t('Check-in today from {time}', { time: w.time(st.checkIn) }), sub: t('Your room is being cleaned') };
    // arrived: ready / still being cleaned (for the first hours)
    if (now < Math.min(outAt, inAt + 6 * 3600_000))
      return ready
        ? { tone: 'ok', icon: I.sparkles, title: t('Your room is ready'), sub: t('You can go in. Welcome!') }
        : { tone: 'clean', icon: I.broom, title: t('Your room is being cleaned'), sub: '' };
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
    const all = st.changes.filter((c) => c.status !== 'cancelled');
    const changes = all.filter((c) => !isLost(c));
    const lost = all.filter(isLost);
    const showCheckout = checkoutTime(st);
    const showLost = lostOpen(st);
    const showReview = !!api.review && lostOpen(st);
    const showIds = !!(opts.idDocs?.enabled && api.uploadId) && st.access !== 'expired' && !isAfter(st);
    if (!h && !changes.length && !can.length && !lost.length && !showCheckout && !showReview && !showIds) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.hidden = false;
    const lostWaiting = lost.some((c) => c.status !== 'done');
    const showPush = (h?.tone === 'clean' || lostWaiting) && opts.push && pushState === 'off';
    const checklist = opts.checklist.filter((x) => x.trim());
    const lostRow = (c: ChangeItem) => {
      const r = c.decision?.result;
      const line =
        r === 'found'
          ? t('Your host found it.')
          : r === 'sent'
            ? t('Your host has sent it back.')
            : r === 'not_found'
              ? t('Sorry, your host could not find it.')
              : c.status === 'in_progress'
                ? t('Your host is looking for it.')
                : t('Reported. Your host will look for it.');
      const reply = c.reply ? (c.reply.tr_lang === opts.lang && c.reply.translated ? c.reply.translated : c.reply.body) : '';
      const tone = r === 'not_found' ? 'no' : r ? 'ok' : 'wait';
      return `<div class="tcs-change ${tone}">
        <span class="ic">${I.search}</span>
        <div class="tx"><b>${esc(c.note || t('Lost item'))}</b><small>${esc(line)}</small>${reply ? `<small class="reply">“${esc(reply)}”</small>` : ''}</div>
      </div>`;
    };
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
      ${
        showCheckout
          ? `<div class="tcs-out">
              ${checklist.length ? `<ul class="tcs-list">${checklist.map((x, i) => `<li><label><input type="checkbox" data-tcs-tick="${i}" ${ticks.has(i) ? 'checked' : ''}><span>${esc(x)}</span></label></li>`).join('')}</ul>` : ''}
              <button class="tcs-btn primary wide" data-tcs-checkout ${busy ? 'disabled' : ''}>${I.checkOut}<span>${esc(t('I have checked out'))}</span></button>
            </div>`
          : ''
      }
      ${showReview ? reviewHtml(st) : ''}
      ${showIds ? idsHtml(st) : ''}
      ${showPush ? `<button class="tcs-push" data-tcs-push>${I.bell}<span>${esc(t(lostWaiting ? 'Notify me when my host answers' : 'Notify me when the room is ready'))}</span></button>` : ''}
      ${lost.length ? `<div class="tcs-changes">${lost.map(lostRow).join('')}</div>` : ''}
      ${showLost && !form ? `<div class="tcs-ask"><div class="tcs-chips"><button data-tcs-lost>${I.search}<span>${esc(t('Forgot something?'))}</span></button></div></div>` : ''}
      ${changes.length ? `<div class="tcs-changes">${changes.map(row).join('')}</div>` : ''}
      ${
        can.length && !form
          ? askOpen
            ? `<div class="tcs-ask"><small>${esc(t('Need a different time?'))}</small><div class="tcs-chips">${can
                .map((x) => `<button data-tcs-type="${x}">${CHANGE_ICONS[x]}<span>${esc(label[x])}</span></button>`)
                .join('')}</div></div>`
            : '' // Home stays short: the guest asks from the Contact tab ("Early check-in, late check-out…"), which opens this
          : ''
      }
      ${form ? (form.type === 'lost' ? lostFormHtml() : formHtml(st, form.type, label[form.type])) : ''}
      ${error ? `<p class="tcs-err">${esc(error)}</p>` : ''}`;
    bind(st);
  }

  /** After the stay: stars; 5 → review links, fewer → a private note for the host. */
  function reviewHtml(st: StayStatus) {
    const rated = st.reviewRating ?? null;
    const links = (opts.reviewLinks ?? []).filter((l) => /^https?:\/\//i.test(l.url));
    if (rated === 5)
      return links.length
        ? `<div class="tcs-review"><b>${esc(t('Thank you! Would you share your stay in a review?'))}</b>
            <div class="tcs-links">${links.map((l) => `<a class="tcs-btn" href="${esc(l.url)}" target="_blank" rel="noopener" data-sc="info|review|review_link">${I.star}<span>${esc(l.name || t('Leave a review'))}</span></a>`).join('')}</div></div>`
        : `<div class="tcs-review"><b>${esc(t('Thank you for your rating!'))}</b></div>`;
    if (rated) return `<div class="tcs-review"><b>${esc(t('Thank you! Your host will read your feedback.'))}</b></div>`;
    const starRow = [1, 2, 3, 4, 5]
      .map((n) => `<button type="button" class="tcs-star ${n <= stars ? 'on' : ''}" data-tcs-star="${n}" aria-label="${n}/5">${I.star}</button>`)
      .join('');
    return `<div class="tcs-review">
      <b>${esc(t('How was your stay?'))}</b>
      <div class="tcs-stars">${starRow}</div>
      ${
        stars && stars < 5
          ? `<form class="tcs-form tcs-fb" data-review>
              <textarea name="note" rows="3" maxlength="1000" placeholder="${esc(t('What could we do better?'))}"></textarea>
              <p class="tcs-muted">${esc(t('Only your host will see this.'))}</p>
              <div class="tcs-row"><button class="tcs-btn primary" ${busy ? 'disabled' : ''}>${esc(busy ? t('Sending…') : t('Send'))}</button></div>
            </form>`
          : ''
      }
    </div>`;
  }

  /** Passport / ID photos for the residence registration. */
  function idsHtml(st: StayStatus) {
    const n = Math.max(st.idDocs ?? 0, idSent);
    const note = opts.idDocs?.note?.trim() || t('Your host needs a photo of the passport or ID of each guest for the residence registration.');
    return `<div class="tcs-ids">
      <div class="tcs-ids-h"><span class="ic">${I.idCard}</span><div><b>${esc(t('Passport / ID for registration'))}</b><small>${esc(note)}</small></div></div>
      ${n ? `<p class="tcs-ok">${I.check}<span>${esc(n === 1 ? t('1 photo sent') : t('{n} photos sent', { n }))}</span></p>` : ''}
      ${
        n
          ? ''
          : `<label class="tcs-consent"><input type="checkbox" data-tcs-consent ${idConsent ? 'checked' : ''}><span>${esc(t('I agree to send photos of our passports / IDs to my host for the residence registration.'))}${opts.privacyUrl ? ` <a href="${esc(opts.privacyUrl)}" target="_blank" rel="noopener">${esc(t('Privacy'))}</a>` : ''}</span></label>`
      }
      <label class="tcs-btn wide ${idBusy ? 'busy' : ''} ${n || idConsent ? '' : 'off'}">${I.camera}<span>${esc(idBusy ? t('Sending…') : n ? t('Add another photo') : t('Send a photo'))}</span>
        <input type="file" accept="image/*" multiple hidden data-tcs-id ${idBusy || !(n || idConsent) ? 'disabled' : ''}></label>
      <p class="tcs-muted">${esc(t('Only your host can see these photos. They are deleted after your stay.'))}</p>
    </div>`;
  }

  function lostFormHtml() {
    return `<form class="tcs-form" data-lost>
      <b class="tt">${I.search}<span>${esc(t('Forgot something?'))}</span></b>
      <textarea name="note" rows="3" maxlength="1000" required placeholder="${esc(t('What did you leave, and where? e.g. a black phone charger, next to the bed'))}"></textarea>
      <p class="tcs-muted">${esc(t('Your host will look for it and answer here.'))}</p>
      <div class="tcs-row"><button type="button" class="tcs-btn" data-tcs-close>${esc(t('Cancel'))}</button><button class="tcs-btn primary" ${busy ? 'disabled' : ''}>${esc(busy ? t('Sending…') : t('Send'))}</button></div>
    </form>`;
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

  async function sendReview(rating: number, note: string) {
    if (!api.review || !s) return;
    busy = true;
    render();
    try {
      await api.review(rating, note);
      s = { ...s, reviewRating: rating };
      localStorage.setItem(opts.cacheKey, JSON.stringify(s));
      void refresh();
    } catch (ex) {
      error = isNetErr(ex) ? t('Could not reach the server. Check your internet connection.') : t((ex as Error).message);
    } finally {
      busy = false;
      render();
    }
  }

  function bind(st: StayStatus) {
    el.querySelector<HTMLElement>('[data-tcs-more]')?.addEventListener('click', () => {
      askOpen = true;
      render();
    });
    el.querySelectorAll<HTMLElement>('[data-tcs-type]').forEach((b) => {
      b.onclick = () => {
        form = { type: b.dataset.tcsType as ChangeType };
        error = '';
        render();
        el.querySelector('.tcs-form')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
    });
    el.querySelectorAll<HTMLInputElement>('[data-tcs-tick]').forEach((c) => {
      c.onchange = () => {
        const i = Number(c.dataset.tcsTick);
        if (c.checked) ticks.add(i);
        else ticks.delete(i);
        localStorage.setItem(TICKS, JSON.stringify([...ticks]));
      };
    });
    el.querySelector<HTMLElement>('[data-tcs-checkout]')?.addEventListener('click', async () => {
      if (!confirm(t('Have you left the house? Your host will be told.'))) return;
      busy = true;
      render();
      try {
        await api.checkOut();
        localStorage.removeItem(TICKS);
        await refresh();
      } catch (e) {
        error = isNetErr(e) ? t('Could not reach the server. Check your internet connection.') : t((e as Error).message);
      } finally {
        busy = false;
        render();
      }
    });
    el.querySelectorAll<HTMLElement>('[data-tcs-star]').forEach((b) => {
      b.onclick = async () => {
        stars = Number(b.dataset.tcsStar);
        error = '';
        if (stars < 5) {
          render();
          el.querySelector<HTMLTextAreaElement>('[data-review] textarea')?.focus();
          return;
        }
        await sendReview(5, '');
      };
    });
    const rf = el.querySelector<HTMLFormElement>('[data-review]');
    if (rf)
      rf.onsubmit = (e) => {
        e.preventDefault();
        void sendReview(stars, (rf.elements.namedItem('note') as HTMLTextAreaElement).value.trim());
      };
    el.querySelector<HTMLInputElement>('[data-tcs-consent]')?.addEventListener('change', (e) => {
      idConsent = (e.target as HTMLInputElement).checked;
      render();
    });
    el.querySelector<HTMLInputElement>('[data-tcs-id]')?.addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const files = [...(input.files ?? [])].slice(0, 10);
      if (!files.length || !api.uploadId) return;
      idBusy = true;
      error = '';
      render();
      try {
        for (const f of files) {
          await api.uploadId(f);
          idSent = Math.max(idSent, st.idDocs ?? 0) + 1;
        }
        await refresh();
      } catch (ex) {
        error = isNetErr(ex) ? t('Could not reach the server. Check your internet connection.') : t((ex as Error).message);
      } finally {
        idBusy = false;
        render();
      }
    });
    el.querySelector<HTMLElement>('[data-tcs-lost]')?.addEventListener('click', () => {
      form = { type: 'lost' };
      error = '';
      render();
      el.querySelector<HTMLTextAreaElement>('.tcs-form textarea')?.focus();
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
    const f = el.querySelector<HTMLFormElement>('.tcs-form:not([data-review])');
    if (f && form?.type === 'lost') {
      f.onsubmit = async (e) => {
        e.preventDefault();
        const note = (f.elements.namedItem('note') as HTMLTextAreaElement).value.trim();
        if (!note) return;
        busy = true;
        error = '';
        render();
        try {
          await api.reportLost(note);
          form = null;
          await refresh();
        } catch (ex) {
          error = isNetErr(ex) ? t('Could not reach the server. Check your internet connection.') : t((ex as Error).message);
        } finally {
          busy = false;
          render();
        }
      };
    } else if (f && form) {
      const type = form.type as ChangeType;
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
    schedule(); // the next check: sooner while something is about to change
  }

  /** Faster while something is about to change (a change waiting for the host, the room not ready yet). */
  function schedule() {
    clearTimeout(timer);
    if (destroyed || document.visibilityState !== 'visible') return;
    const h = s ? head(s) : null;
    const waiting = !!s?.changes.some((c) => c.status !== 'done' && c.status !== 'cancelled') || (!!s?.checkedOutAt && !s.roomCheckedAt);
    timer = window.setTimeout(() => void refresh(), waiting || h?.tone === 'clean' ? 20_000 : 60_000);
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') void refresh();
    else clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', onVisible);
  render();
  void refresh();

  return {
    el,
    refresh: () => void refresh(),
    /** From the Requests tab: show the stay change buttons. */
    focus() {
      askOpen = true;
      render();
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
    async checkOut() {
      const s = load();
      s.checkedOutAt = new Date().toISOString();
      save(s);
      setTimeout(() => {
        const x = load();
        x.roomCheckedAt = new Date().toISOString();
        x.roomCheckOk = true;
        save(x);
      }, 10_000);
    },
    async reportLost(note) {
      const s = load();
      const id = 'demo-lost-' + Date.now();
      s.changes.unshift({ id, kind: LOST_KIND, note, status: 'new', change: { type: 'luggage' }, decision: null, updated_at: new Date().toISOString() });
      save(s);
      setTimeout(() => {
        const x = load();
        const c = x.changes.find((y) => y.id === id);
        if (!c) return;
        c.status = 'in_progress';
        c.decision = { result: 'found' };
        c.reply = { body: 'Found it next to the bed. I can post it to you.' };
        save(x);
      }, 8000);
      return id;
    },
    async review(rating) {
      const s = load();
      s.reviewRating = rating;
      save(s);
    },
    async uploadId() {
      await new Promise((r) => setTimeout(r, 600));
      const s = load();
      s.idDocs = (s.idDocs ?? 0) + 1;
      save(s);
    },
  };
}
