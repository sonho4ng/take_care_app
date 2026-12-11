// Guests of a stay (bookings): each gets a personal code and link that shows the door code and
// Wi-Fi password from 24 h before check-in to 4 h after check-out. The house code only opens the guide.
import QRCode from 'qrcode';
import type { Booking, Property } from '../../shared/types';
import { LANGS, type Lang } from '../../shared/i18n';
import { newBookingCode } from '../../shared/tree';
import { createBooking, deleteBooking, deleteGuestDocs, hostDocCounts, listBookings, listGuestDocs, setRoomChecked, setRoomReady, updateBooking, type BookingInput, type PropertyRow } from './cloud';
import { guestPageUrl } from './shareLink';
import { $, busy, esc } from './ui';
import { fmtWhen, hostLang, hostLocale as hostLocaleOf, t } from './i18n';
import { H } from './hicons';
import { alertBox, confirmBox, promptBox } from './dialog';

// ---------- state of a booking ----------
export type BookingState = 'upcoming' | 'staying' | 'leaving' | 'past';

export function bookingState(b: Booking, now = Date.now()): BookingState {
  if (now > Date.parse(b.active_until)) return 'past';
  if (now < Date.parse(b.check_in_at)) return 'upcoming';
  if (now <= Date.parse(b.check_out_at)) return 'staying';
  return 'leaving'; // checked out, link still open for 4 h
}

const STATE_LABEL: Record<BookingState, string> = {
  upcoming: 'Upcoming',
  staying: 'Staying now',
  leaving: 'Just checked out',
  past: 'Ended',
};

const hostLocale = hostLocaleOf;
const hm = (time: string) => time.slice(0, 5);

/** "Thu 24 Dec, 14:00" from the house's local date and time. */
function when(date: string, time: string, locale = hostLocale()) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
const range = (b: Booking) => `${when(b.check_in_date, b.check_in_time)} → ${when(b.check_out_date, b.check_out_time)}`;
const guestLabel = (b: Booking) => b.guest_name || t('Guest without a name');

// ---------- room status (only the host marks it ready) ----------
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Room status matters from the day before arrival until a few hours after check-in. */
function roomMatters(b: Booking, now = Date.now()) {
  if (b.room_ready_at === undefined) return false; // database not updated yet
  const st = bookingState(b, now);
  const tomorrow = ymd(new Date(now + 86400_000));
  if (st === 'upcoming') return b.check_in_date <= tomorrow;
  return st === 'staying' && now < Date.parse(b.check_in_at) + 6 * 3600_000;
}

/** "Being cleaned [Mark room ready]" or "Room ready 10:42 [undo]"; '' when it does not matter now. */
export function roomControl(b: Booking): string {
  if (!roomMatters(b)) return '';
  if (b.room_ready_at) {
    const at = new Date(b.room_ready_at).toLocaleTimeString(hostLocale(), { hour: '2-digit', minute: '2-digit' });
    return `<div class="room-st ready"><span class="rs-t">${H.done}<span>${esc(t('Room ready'))} · ${esc(at)}</span></span><button class="small icon-btn ghost" data-unready="${b.id}" title="${esc(t('Back to “being cleaned”'))}">${H.undo}</button></div>`;
  }
  return `<div class="room-st cleaning"><span class="rs-t">${H.broom}<span>${esc(t('Being cleaned'))}</span></span><button class="primary small" data-ready="${b.id}">${H.check} ${esc(t('Mark room ready'))}</button></div>`;
}

/** After check-out (the guest tapped it, or the time has passed), for 2 days: check the room. */
export function checkoutControl(b: Booking, now = Date.now(), who = ''): string {
  if (b.checked_out_at === undefined) return ''; // database not updated yet
  const out = Date.parse(b.check_out_at);
  if (!b.checked_out_at && now < out) return '';
  if (now > out + 2 * 86400_000) return '';
  const hmOf = (iso: string) => new Date(iso).toLocaleTimeString(hostLocale(), { hour: '2-digit', minute: '2-digit' });
  const name = who ? `<b>${esc(who)}</b> · ` : '';
  if (b.room_checked_at)
    return b.room_check_ok
      ? `<div class="room-st ready"><span class="rs-t">${H.done}<span>${name}${esc(t('Room checked, all good'))} · ${esc(hmOf(b.room_checked_at))}</span></span></div>`
      : `<div class="room-st problem"><span class="rs-t">${H.alert}<span>${name}${esc(t('Room checked'))}${b.room_check_note ? `: ${esc(b.room_check_note)}` : ''}</span></span></div>`;
  const what = b.checked_out_at
    ? `${H.luggage}<span>${name}${esc(t('Checked out at {time}', { time: hmOf(b.checked_out_at) }))}</span>`
    : `${H.waiting}<span>${name}${esc(t('Check-out time passed (the guest did not tap it)'))}</span>`;
  return `<div class="room-st out"><span class="rs-t">${what}</span>
    <span class="rs-b"><button class="primary small" data-checked-ok="${b.id}">${H.check} ${esc(t('Room checked, all good'))}</button>
    <button class="small" data-checked-bad="${b.id}">${H.alert} ${esc(t('Problem'))}</button></span></div>`;
}

/** Clicks on the room buttons inside `el`. The guest sees it on Home and gets a notification. */
export function bindRoomButtons(el: HTMLElement, bookings: Booking[], after: () => void) {
  el.querySelectorAll<HTMLButtonElement>('[data-checked-ok], [data-checked-bad]').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const ok = !!btn.dataset.checkedOk;
      const id = btn.dataset.checkedOk ?? btn.dataset.checkedBad!;
      const b = bookings.find((x) => x.id === id);
      if (!b) return;
      let note = '';
      if (!ok) {
        const n = await promptBox(t('What is the problem? (a note for you only, the guest does not see it)'), { multiline: true });
        if (n === null) return;
        note = n.trim();
      }
      btn.disabled = true;
      try {
        b.room_checked_at = await setRoomChecked(id, ok, note);
        b.room_check_ok = ok;
        b.room_check_note = note;
        after();
      } catch (err) {
        void alertBox((err as Error).message);
        btn.disabled = false;
      }
    };
  });
  el.querySelectorAll<HTMLButtonElement>('[data-ready], [data-unready]').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const id = btn.dataset.ready ?? btn.dataset.unready!;
      const b = bookings.find((x) => x.id === id);
      if (!b) return;
      if (btn.dataset.unready && !await confirmBox(t('Show the room as “being cleaned” again?'))) return;
      btn.disabled = true;
      try {
        b.room_ready_at = await setRoomReady(id, !!btn.dataset.ready);
        after();
      } catch (err) {
        void alertBox((err as Error).message);
        btn.disabled = false;
      }
    };
  });
}

/** One line for the house card in "My stays": who is there now, or who comes next. */
export function houseSummary(bookings: Booking[]): string {
  const now = Date.now();
  // a guest has left and the room is not checked yet: first
  const left = bookings.find((b) => !b.room_checked_at && checkoutControl(b, now));
  const leftLine = left ? checkoutControl(left, now, guestLabel(left)) : '';
  return leftLine + nowLine(bookings, now);
}

function nowLine(bookings: Booking[], now: number): string {
  const staying = bookings.find((b) => bookingState(b, now) === 'staying');
  if (staying)
    return `<div class="stay-now"><span class="bk-chip s-staying">${esc(t('Guest staying'))}</span><span><b>${esc(guestLabel(staying))}</b> · ${esc(t('until {date}', { date: when(staying.check_out_date, staying.check_out_time) }))}</span></div>${roomControl(staying)}`;
  const next = bookings.filter((b) => bookingState(b, now) === 'upcoming').sort((a, b) => a.check_in_at.localeCompare(b.check_in_at))[0];
  if (next)
    return `<div class="stay-now"><span class="bk-chip s-upcoming">${esc(t('Next guest'))}</span><span><b>${esc(guestLabel(next))}</b> · ${esc(when(next.check_in_date, next.check_in_time))}</span></div>${roomControl(next)}`;
  return `<div class="stay-now"><span class="bk-chip s-past">${esc(t('No guest'))}</span></div>`;
}

// ---------- the message sent to the guest ----------
const MSG_LOCALE: Record<Lang, string> = { vi: 'vi-VN', en: 'en-GB', zh: 'zh-CN', ko: 'ko-KR', ja: 'ja-JP', fr: 'fr-FR' };

type MsgVars = { name: string; house: string; link: string; code: string; in: string; out: string };
const MESSAGES: Record<Lang, (v: MsgVars) => string> = {
  vi: (v) =>
    `${v.name ? `Chào ${v.name}!` : 'Chào bạn!'}\nĐây là hướng dẫn chỗ ở ${v.house}: ${v.link}\n(mã: ${v.code})\nNhận phòng: ${v.in}\nTrả phòng: ${v.out}\n\nMã cửa và mật khẩu Wi-Fi sẽ hiện trong link từ 24 giờ trước giờ nhận phòng. Bạn nhớ mở link một lần khi có mạng để xem được cả khi mất mạng.`,
  en: (v) =>
    `${v.name ? `Hi ${v.name}!` : 'Hi!'}\nHere is the guide to ${v.house}: ${v.link}\n(code: ${v.code})\nCheck-in: ${v.in}\nCheck-out: ${v.out}\n\nThe door code and Wi-Fi password appear in the link from 24 hours before check-in. Open it once while you have internet so it also works offline.`,
  zh: (v) =>
    `${v.name ? `${v.name}，您好！` : '您好！'}\n这是 ${v.house} 的入住指南：${v.link}\n（代码：${v.code}）\n入住：${v.in}\n退房：${v.out}\n\n门锁密码和 Wi-Fi 密码会在入住前 24 小时显示在链接中。请在有网络时打开一次链接，这样没有网络时也能查看。`,
  ko: (v) =>
    `${v.name ? `${v.name}님, 안녕하세요!` : '안녕하세요!'}\n${v.house} 숙소 안내입니다: ${v.link}\n(코드: ${v.code})\n체크인: ${v.in}\n체크아웃: ${v.out}\n\n도어 코드와 Wi-Fi 비밀번호는 체크인 24시간 전부터 링크에 표시됩니다. 인터넷이 될 때 링크를 한 번 열어 두시면 오프라인에서도 볼 수 있습니다.`,
  ja: (v) =>
    `${v.name ? `${v.name}様、こんにちは！` : 'こんにちは！'}\n${v.house} のご案内です：${v.link}\n（コード：${v.code}）\nチェックイン：${v.in}\nチェックアウト：${v.out}\n\nドアの暗証番号と Wi-Fi パスワードは、チェックインの24時間前からリンク内に表示されます。インターネットにつながっている時に一度リンクを開いておくと、オフラインでも見られます。`,
  fr: (v) =>
    `${v.name ? `Bonjour ${v.name} !` : 'Bonjour !'}\nVoici le guide de ${v.house} : ${v.link}\n(code : ${v.code})\nArrivée : ${v.in}\nDépart : ${v.out}\n\nLe code de la porte et le mot de passe Wi-Fi apparaissent dans le lien 24 heures avant l’arrivée. Ouvrez-le une fois avec Internet pour qu’il marche aussi hors ligne.`,
};

const guestUrl = (b: Booking) => `${guestPageUrl()}?code=${encodeURIComponent(b.code)}`;

function message(b: Booking, p: Property, lang: Lang): string {
  const loc = MSG_LOCALE[lang];
  return MESSAGES[lang]({
    name: b.guest_name,
    house: p.name,
    link: `${guestUrl(b)}&lang=${lang}`,
    code: b.code,
    in: when(b.check_in_date, b.check_in_time, loc),
    out: when(b.check_out_date, b.check_out_time, loc),
  });
}

// ---------- the dialog ----------
let house: PropertyRow;
let list: Booking[] = [];
let onChange: (() => void) | undefined;
let msgLang: Lang = 'en';
let docCounts: Record<string, number> = {};
const card = () => $('bookings-card');

/** Opens the guests of a stay. `start: 'new'` goes straight to the new-guest form. */
export async function openBookings(row: PropertyRow, opts: { start?: 'new'; onChange?: () => void } = {}) {
  house = row;
  onChange = opts.onChange;
  msgLang = hostLang();
  $('bookings').hidden = false;
  card().innerHTML = `<p class="muted">${t('Loading…')}</p>`;
  try {
    [list, docCounts] = await Promise.all([listBookings(row.id), hostDocCounts(row.id)]);
  } catch (e) {
    card().innerHTML = `${closeBtn()}<h2>${t('Guests')}</h2><p class="msg err">${esc((e as Error).message)}</p>`;
    bindClose();
    return;
  }
  if (opts.start === 'new') renderForm(null);
  else renderList();
}

const closeBtn = () => `<button type="button" class="modal-x" data-bk-close title="${esc(t('Close'))}">${H.close}</button>`;
function bindClose() {
  card().querySelector<HTMLElement>('[data-bk-close]')!.onclick = () => ($('bookings').hidden = true);
}

function renderList() {
  const now = Date.now();
  const current = list.filter((b) => bookingState(b, now) !== 'past');
  const past = list.filter((b) => bookingState(b, now) === 'past').reverse();
  const rowHtml = (b: Booking) => {
    const st = bookingState(b, now);
    return `<div class="bk-row" data-id="${b.id}">
      <div class="bk-main">
        <div><b>${esc(guestLabel(b))}</b> <span class="bk-chip s-${st}">${esc(t(STATE_LABEL[st]))}</span></div>
        <div class="muted small">${esc(range(b))}</div>
        <div class="muted small">${t('Code')} <b class="mono">${esc(b.code)}</b>${b.guest_phone ? ` · ${esc(b.guest_phone)}` : ''}</div>
        ${roomControl(b) ? `<div class="bk-room">${roomControl(b)}</div>` : ''}
        ${checkoutControl(b) ? `<div class="bk-room">${checkoutControl(b)}</div>` : ''}
        ${
          b.review_rating
            ? `<div class="bk-review"><span class="stars">${'★'.repeat(b.review_rating)}${'☆'.repeat(5 - b.review_rating)}</span>${b.review_note ? ` <span class="muted small">“${esc(b.review_note)}”</span>` : ''}${b.review_rating < 5 ? ` <span class="muted small">(${t('private feedback')})</span>` : ''}</div>`
            : ''
        }
        ${docCounts[b.id] ? `<button class="small bk-docs" data-docs>${H.idCard} ${t('{n} ID photos', { n: docCounts[b.id] })}</button>` : ''}
      </div>
      <div class="bk-act">
        ${st === 'past' ? '' : `<button class="primary small" data-send>${H.send} ${t('Send')}</button>`}
        <button class="small icon-btn" data-edit title="${esc(t('Edit'))}">${H.edit}</button>
        <button class="small danger icon-btn" data-del title="${esc(t('Delete'))}">${H.trash}</button>
      </div>
    </div>`;
  };
  card().innerHTML = `${closeBtn()}
    <h2>${t('Guests')} · ${esc(house.data.name || house.code)}</h2>
    <p class="muted small">${t('Each guest gets a personal link. It shows the door code and Wi-Fi password from 24 h before check-in to 4 h after check-out; requests work in that time too. The house code {code} only opens the guide.', { code: `<b>${esc(house.code)}</b>` })}</p>
    <button class="primary wide" data-new>${H.plus}<span>${t('New guest')}</span></button>
    <div class="bk-list">${current.length ? current.map(rowHtml).join('') : `<div class="empty-state">${t('No upcoming guests.')}</div>`}</div>
    ${past.length ? `<details class="bk-past"><summary>${t('Ended in the last 30 days ({n})', { n: past.length })}</summary><div class="bk-list">${past.map(rowHtml).join('')}</div></details>` : ''}`;
  bindClose();
  bindRoomButtons(card(), list, () => {
    onChange?.();
    renderList();
  });
  card().querySelector<HTMLElement>('[data-new]')!.onclick = () => renderForm(null);
  card().querySelectorAll<HTMLElement>('.bk-row').forEach((el) => {
    const b = list.find((x) => x.id === el.dataset.id)!;
    el.querySelector<HTMLElement>('[data-send]')?.addEventListener('click', () => void renderSend(b));
    el.querySelector<HTMLElement>('[data-edit]')!.onclick = () => renderForm(b);
    el.querySelector<HTMLElement>('[data-docs]')?.addEventListener('click', () => void renderDocs(b));
    el.querySelector<HTMLElement>('[data-del]')!.onclick = async () => {
      const msg =
        bookingState(b) === 'past'
          ? t('Delete this booking of {name}?', { name: guestLabel(b) })
          : t('Cancel the booking of {name}? Their link stops working right away.', { name: guestLabel(b) });
      if (!await confirmBox(msg, { danger: true, ok: bookingState(b) === 'past' ? t('Delete') : t('Cancel booking') })) return;
      try {
        busy(t('Saving…'));
        await deleteBooking(b.id);
        list = list.filter((x) => x.id !== b.id);
        onChange?.();
        renderList();
      } catch (e) {
        void alertBox((e as Error).message);
      } finally {
        busy(null);
      }
    };
  });
}

/** Passport / ID photos of one booking (links valid for 10 minutes). */
async function renderDocs(b: Booking) {
  card().innerHTML = `${closeBtn()}<p class="muted">${t('Loading…')}</p>`;
  bindClose();
  let docs: Awaited<ReturnType<typeof listGuestDocs>> = [];
  try {
    docs = await listGuestDocs(b.id);
  } catch (e) {
    void alertBox((e as Error).message);
  }
  docCounts[b.id] = docs.length;
  card().innerHTML = `${closeBtn()}
    <button class="small" data-back>← ${t('Back')}</button>
    <h2>${esc(guestLabel(b))}</h2>
    <p class="muted small">${t('Only you can see these photos. They are deleted automatically 7 days after check-out.')}</p>
    <div class="bk-docgrid">${
      docs.length
        ? docs
            .map(
              (d) => `<div class="bk-doc"><a href="${esc(d.url)}" target="_blank" rel="noopener"><img src="${esc(d.url)}" alt=""></a>
                <button class="small danger" data-doc-del="${esc(d.id)}">${t('Delete')}</button></div>`,
            )
            .join('')
        : `<div class="empty-state">${t('No photos.')}</div>`
    }</div>
    ${docs.length > 1 ? `<button class="small danger" data-doc-all>${t('Delete all')}</button>` : ''}`;
  bindClose();
  card().querySelector<HTMLElement>('[data-back]')!.onclick = () => renderList();
  card().querySelectorAll<HTMLElement>('[data-doc-del]').forEach((x) => {
    x.onclick = async () => {
      if (!await confirmBox(t('Delete this photo?'), { danger: true })) return;
      await deleteGuestDocs({ id: x.dataset.docDel });
      void renderDocs(b);
    };
  });
  card().querySelector<HTMLElement>('[data-doc-all]')?.addEventListener('click', async () => {
    if (!await confirmBox(t('Delete all photos of {name}?', { name: guestLabel(b) }), { danger: true })) return;
    await deleteGuestDocs({ bookingId: b.id });
    void renderDocs(b);
  });
}

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const today = () => {
  const x = new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

function renderForm(b: Booking | null) {
  const info = house.data.info;
  const inDate = b?.check_in_date ?? today();
  const v = {
    name: b?.guest_name ?? '',
    phone: b?.guest_phone ?? '',
    inDate,
    inTime: hm(b?.check_in_time ?? (info?.checkIn || '14:00')),
    outDate: b?.check_out_date ?? addDays(inDate, 1),
    outTime: hm(b?.check_out_time ?? (info?.checkOut || '12:00')),
  };
  card().innerHTML = `${closeBtn()}
    <h2>${b ? esc(guestLabel(b)) : t('New guest')}</h2>
    <form id="bk-form">
      <div class="bk-two">
        <div><label>${t('Guest name')}</label><input name="name" maxlength="80" value="${esc(v.name)}" placeholder="${esc(t('optional'))}"></div>
        <div><label>${t('Guest phone')}</label><input name="phone" type="tel" maxlength="30" value="${esc(v.phone)}" placeholder="${esc(t('optional'))}"></div>
      </div>
      <div class="bk-two">
        <div><label>${t('Check-in')}</label><input name="inDate" type="date" required value="${v.inDate}"><input name="inTime" type="time" required value="${v.inTime}"></div>
        <div><label>${t('Check-out')}</label><input name="outDate" type="date" required value="${v.outDate}"><input name="outTime" type="time" required value="${v.outTime}"></div>
      </div>
      <p class="muted small" id="bk-window"></p>
      <p class="msg err" id="bk-err" hidden></p>
      <div class="row">
        <button type="button" data-back>← ${t('All guests')}</button>
        <button class="primary" type="submit">${b ? t('Save') : t('Create and send')}</button>
      </div>
    </form>`;
  bindClose();
  const form = $<HTMLFormElement>('bk-form');
  const f = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
  const err = $('bk-err');
  const showWindow = () => {
    const a = `${f('inDate').value}T${f('inTime').value}`;
    const z = `${f('outDate').value}T${f('outTime').value}`;
    if (!f('inDate').value || !f('outDate').value) return ($('bk-window').textContent = '');
    if (z <= a) {
      $('bk-window').textContent = t('Check-out must be after check-in.');
      return;
    }
    const open = new Date(`${a}:00`).getTime() - 24 * 3600e3;
    const close = new Date(`${z}:00`).getTime() + 4 * 3600e3;
    const fmt = (ms: number) => new Date(ms).toLocaleString(hostLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    $('bk-window').innerHTML = esc(t('The guest sees the door code and Wi-Fi password from {from} to {until}.', { from: fmt(open), until: fmt(close) }));
  };
  f('inDate').oninput = () => {
    if (f('inDate').value && f('outDate').value <= f('inDate').value) f('outDate').value = addDays(f('inDate').value, 1);
    showWindow();
  };
  for (const n of ['inTime', 'outDate', 'outTime']) f(n).oninput = showWindow;
  showWindow();
  form.querySelector<HTMLElement>('[data-back]')!.onclick = () => renderList();
  form.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    const input: Omit<BookingInput, 'code'> = {
      guest_name: f('name').value.trim(),
      guest_phone: f('phone').value.trim(),
      check_in_date: f('inDate').value,
      check_in_time: f('inTime').value,
      check_out_date: f('outDate').value,
      check_out_time: f('outTime').value,
    };
    const a = `${input.check_in_date}T${input.check_in_time}`;
    const z = `${input.check_out_date}T${input.check_out_time}`;
    if (z <= a) {
      err.textContent = t('Check-out must be after check-in.');
      err.hidden = false;
      return;
    }
    // two guests at the same time in one house is usually a typo
    const clash = list.find(
      (x) => x.id !== b?.id && `${x.check_in_date}T${hm(x.check_in_time)}` < z && a < `${x.check_out_date}T${hm(x.check_out_time)}`,
    );
    if (clash && !await confirmBox(t('These dates overlap with {name} ({dates}). Save anyway?', { name: guestLabel(clash), dates: range(clash) }))) return;
    try {
      busy(t('Saving…'));
      let saved: Booking;
      if (b) saved = await updateBooking(b.id, input);
      else {
        for (let i = 0; ; i++) {
          try {
            saved = await createBooking(house.id, { ...input, code: newBookingCode() });
            break;
          } catch (e) {
            if ((e as { code?: string }).code !== '23505' || i >= 4) throw e;
          }
        }
      }
      list = [...list.filter((x) => x.id !== saved.id), saved].sort((x, y) => x.check_in_at.localeCompare(y.check_in_at));
      onChange?.();
      busy(null);
      if (b) renderList();
      else await renderSend(saved);
    } catch (e2) {
      err.textContent = (e2 as Error).message;
      err.hidden = false;
    } finally {
      busy(null);
    }
  };
}

async function renderSend(b: Booking) {
  const url = guestUrl(b);
  const zalo = b.guest_phone.replace(/[^\d]/g, '').replace(/^84/, '0');
  card().innerHTML = `${closeBtn()}
    <h2>${t('Send to {name}', { name: esc(guestLabel(b)) })}</h2>
    <p class="muted small">${esc(range(b))} · ${t('Code')} <b class="mono">${esc(b.code)}</b></p>
    <label>${t('Message language')}</label>
    <select id="bk-lang">${LANGS.map((l) => `<option value="${l.code}"${l.code === msgLang ? ' selected' : ''}>${l.name}</option>`).join('')}</select>
    <textarea id="bk-msg" rows="9"></textarea>
    <div class="row bk-send-btns">
      <button class="primary" id="bk-copy">${t('Copy message')}</button>
      ${zalo ? `<a class="btn-link" id="bk-zalo" href="https://zalo.me/${esc(zalo)}" target="_blank" rel="noopener">${t('Copy and open Zalo')}</a>` : ''}
      ${'share' in navigator ? `<button id="bk-share">${t('Share…')}</button>` : ''}
      <a class="btn-link" href="${esc(url)}" target="_blank" rel="noopener">${t('Open link')}</a>
    </div>
    <div class="qr" id="bk-qr"></div>
    <p class="muted small">${t('The guest can also scan this QR code or type the code in the Take Care app.')}</p>
    <button data-back>← ${t('All guests')}</button>`;
  bindClose();
  const msg = $<HTMLTextAreaElement>('bk-msg');
  const fill = () => (msg.value = message(b, house.data, msgLang));
  fill();
  $<HTMLSelectElement>('bk-lang').onchange = (e) => {
    msgLang = (e.target as HTMLSelectElement).value as Lang;
    fill();
  };
  const copy = async () => {
    await navigator.clipboard.writeText(msg.value).catch(() => msg.select());
    $('bk-copy').textContent = t('Copied ✓');
    setTimeout(() => ($('bk-copy').textContent = t('Copy message')), 1500);
  };
  $('bk-copy').onclick = () => void copy();
  const z = document.getElementById('bk-zalo');
  if (z) z.onclick = () => void copy(); // the link still opens Zalo; the guest's chat gets the message by paste
  const s = document.getElementById('bk-share');
  if (s) s.onclick = () => void navigator.share({ text: msg.value }).catch(() => {});
  card().querySelector<HTMLElement>('[data-back]')!.onclick = () => renderList();
  const img = document.createElement('img');
  img.alt = t('QR code');
  img.src = await QRCode.toDataURL(url, { margin: 1, width: 360 });
  $('bk-qr').replaceChildren(img);
}
