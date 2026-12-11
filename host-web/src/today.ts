// "Today" at the top of My stays: every house on one screen. What needs doing now (open requests,
// rooms to prepare or check, links not sent yet), then who arrives and who leaves today and tomorrow.
import type { Booking } from '../../shared/types';
import type { HostRequest, PropertyRow } from './cloud';
import { bindRoomButtons, bookingState, checkoutControl, guestName, roomControl } from './bookings';
import { $, esc } from './ui';
import { hostLocale, t } from './i18n';
import { H, requestIcon } from './hicons';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (time: string) => time.slice(0, 5);
const OPEN = new Set(['new', 'seen', 'in_progress']);

export interface TodayActions {
  openRequest: (id?: string) => void;
  sendLink: (row: PropertyRow, b: Booking) => void;
  refresh: () => void;
}

export function renderToday(rows: PropertyRow[], bookings: Booking[], requests: HostRequest[], act: TodayActions) {
  const el = $('today');
  if (!rows.length) {
    el.hidden = true;
    return;
  }
  const now = Date.now();
  const today = ymd(new Date(now));
  const tomorrow = ymd(new Date(now + 86400_000));
  const in3 = ymd(new Date(now + 3 * 86400_000));
  const houseOf = (id: string) => rows.find((r) => r.id === id);
  const houseName = (id: string) => houseOf(id)?.data.name || houseOf(id)?.code || '';

  const arriving = bookings.filter((b) => b.check_in_date === today || b.check_in_date === tomorrow).sort((a, b) => a.check_in_at.localeCompare(b.check_in_at));
  const leaving = bookings.filter((b) => b.check_out_date === today).sort((a, b) => a.check_out_at.localeCompare(b.check_out_at));
  const staying = bookings.filter((b) => bookingState(b, now) === 'staying');
  const open = requests.filter((r) => OPEN.has(r.status)).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.created_at.localeCompare(b.created_at));
  const rooms = bookings.filter((b) => roomControl(b) && !b.room_ready_at);
  const checks = bookings.filter((b) => checkoutControl(b, now) && !b.room_checked_at);
  const links = bookings.filter((b) => bookingState(b, now) === 'upcoming' && b.check_in_date <= in3 && b.link_sent_at === null);

  const ago = (iso: string) => {
    const m = Math.max(1, Math.round((now - Date.parse(iso)) / 60000));
    return m < 60 ? t('{n} min', { n: m }) : m < 1440 ? t('{n} h', { n: Math.round(m / 60) }) : t('{n} d', { n: Math.round(m / 1440) });
  };
  const who = (b: Booking) => `<b>${esc(guestName(b))}</b><small>${esc(houseName(b.property_id))}</small>`;
  const day = (b: Booking, date: string, time: string) =>
    `${date === today ? t('Today') : date === tomorrow ? t('Tomorrow') : new Date(`${date}T00:00`).toLocaleDateString(hostLocale(), { weekday: 'short', day: 'numeric', month: 'short' })} ${hm(time)}`;

  const todo: string[] = [];
  for (const r of open.slice(0, 4))
    todo.push(`<button class="td-row td-req ${r.urgent ? 'urgent' : ''}" data-req="${esc(r.id)}">
      <span class="ic">${requestIcon(r.kind, r.icon)}</span>
      <span class="tx"><b>${esc(r.title)}</b><small>${esc([r.properties?.name, r.bookings?.guest_name].filter(Boolean).join(' · '))}</small></span>
      <span class="td-side">${r.status === 'new' ? `<span class="bk-chip s-new">${esc(t('New'))}</span>` : ''}<em>${esc(ago(r.created_at))}</em></span></button>`);
  if (open.length > 4) todo.push(`<button class="td-more" data-req="">${esc(t('All {n} open requests', { n: open.length }))} →</button>`);
  for (const b of rooms) todo.push(`<div class="td-row"><span class="ic">${H.broom}</span><span class="tx">${who(b)}</span><span class="td-ctl">${roomControl(b)}</span></div>`);
  for (const b of checks) todo.push(`<div class="td-row td-wrap"><span class="ic">${H.luggage}</span><span class="tx">${who(b)}</span><span class="td-ctl">${checkoutControl(b, now)}</span></div>`);
  for (const b of links)
    todo.push(`<div class="td-row"><span class="ic">${H.send}</span><span class="tx"><b>${esc(t('Send the link to {name}', { name: guestName(b) }))}</b><small>${esc(houseName(b.property_id))} · ${esc(day(b, b.check_in_date, b.check_in_time))}</small></span>
      <button class="primary small" data-link="${esc(b.id)}">${H.send}<span>${esc(t('Send'))}</span></button></div>`);

  const list = (items: Booking[], kind: 'in' | 'out') =>
    items
      .map(
        (b) => `<div class="td-row"><span class="ic">${kind === 'in' ? H.calendar : H.luggage}</span><span class="tx">${who(b)}</span>
          <span class="td-side"><em class="td-time">${esc(kind === 'in' ? day(b, b.check_in_date, b.check_in_time) : day(b, b.check_out_date, b.check_out_time))}</em></span></div>`,
      )
      .join('');

  const stat = (n: number, label: string, warn = false) => `<div class="td-stat ${warn && n ? 'warn' : ''}"><b>${n}</b><span>${esc(label)}</span></div>`;
  el.hidden = false;
  el.innerHTML = `
    <div class="td-head"><h2>${esc(t('Today'))}</h2><span class="muted">${esc(new Date(now).toLocaleDateString(hostLocale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</span></div>
    <div class="td-stats">
      ${stat(arriving.filter((b) => b.check_in_date === today).length, t('Arriving'))}
      ${stat(leaving.length, t('Leaving'))}
      ${stat(staying.length, t('Staying'))}
      ${stat(open.length, t('Open requests'), true)}
    </div>
    ${
      todo.length
        ? `<div class="td-card"><h3>${esc(t('To do'))}</h3>${todo.join('')}</div>`
        : `<div class="td-card td-calm">${H.done}<span>${esc(t('Nothing to do right now.'))}</span></div>`
    }
    ${arriving.length || leaving.length ? `<div class="td-two">
      ${arriving.length ? `<div class="td-card"><h3>${esc(t('Arriving'))}</h3>${list(arriving, 'in')}</div>` : ''}
      ${leaving.length ? `<div class="td-card"><h3>${esc(t('Leaving today'))}</h3>${list(leaving, 'out')}</div>` : ''}
    </div>` : ''}`;

  el.querySelectorAll<HTMLElement>('[data-req]').forEach((b) => (b.onclick = () => act.openRequest(b.dataset.req || undefined)));
  el.querySelectorAll<HTMLElement>('[data-link]').forEach((btn) => {
    btn.onclick = () => {
      const b = bookings.find((x) => x.id === btn.dataset.link);
      const row = b && houseOf(b.property_id);
      if (b && row) act.sendLink(row, b);
    };
  });
  bindRoomButtons(el, bookings, act.refresh);
}
