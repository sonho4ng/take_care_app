// "Quick info" for guests: what they need in the first minutes (Wi-Fi, door code, times,
// contacting the host, emergency numbers). Shown at the top of Home and of the FAQ tab.
import type { EmergencyNumber, Property } from '../../../shared/types';
import { unkeep, type T } from '../../../shared/i18n';
import { I } from './icons';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
/** Phone number for links: digits and a leading +. */
const dial = (s: string) => s.replace(/[^\d+]/g, '');

const BUILTIN: Record<string, string> = { police: 'Police', fire: 'Fire', ambulance: 'Ambulance' };
/** Name of an emergency number in the guest's language (the host's own name when they wrote one). */
export const emergencyLabel = (n: EmergencyNumber, t: T) => n.label.trim() || (BUILTIN[n.id] ? t(BUILTIN[n.id]) : n.number);

/** "14:00" in the guest's way of writing times (14:00 / 2:00 PM). */
function time(v: string, locale?: string) {
  const m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return v;
  return new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

const copyBtn = (v: string, t: T) => `<button class="tcq-copy" data-copy="${esc(v)}" aria-label="${esc(t('Copy'))}">${I.copy}</button>`;

/** The card, or '' when the host filled in nothing. */
export function quickInfoHtml(p: Property, t: T, locale?: string): string {
  const i = p.info;
  if (!i) return '';
  const items: string[] = [];
  const numbers = i.emergency.filter((n) => n.number.trim());

  if (i.wifiName || i.wifiPassword) {
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.wifi}</span>
      <div class="tcq-tx"><small>${esc(t('Wi-Fi'))}</small><div class="tcq-grid">
        ${i.wifiName ? `<div class="tcq-row"><span class="k">${esc(t('Network'))}</span><b>${esc(i.wifiName)}</b>${copyBtn(i.wifiName, t)}</div>` : ''}
        ${i.wifiPassword ? `<div class="tcq-row"><span class="k">${esc(t('Password'))}</span><b class="mono">${esc(i.wifiPassword)}</b>${copyBtn(i.wifiPassword, t)}</div>` : ''}
      </div></div></div>`);
  }
  if (i.doorCode) {
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.key}</span>
      <div class="tcq-tx"><small>${esc(t('Door code'))}</small><div class="tcq-row"><b class="mono big">${esc(i.doorCode)}</b>${copyBtn(i.doorCode, t)}</div></div></div>`);
  }
  if (i.checkIn || i.checkOut) {
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.clock}</span>
      <div class="tcq-tx tcq-times">
        ${i.checkIn ? `<div><small>${esc(t('Check-in'))}</small><b>${esc(time(i.checkIn, locale))}</b></div>` : ''}
        ${i.checkOut ? `<div><small>${esc(t('Check-out'))}</small><b>${esc(time(i.checkOut, locale))}</b></div>` : ''}
      </div></div>`);
  }
  if (i.zalo || i.sms) {
    items.push(`<div class="tcq-item tcq-contact">
      <div class="tcq-tx"><small>${esc(t('Contact your host'))}</small>
        <div class="tcq-btns">
          ${i.zalo ? `<a class="tcq-btn zalo" href="https://zalo.me/${esc(dial(i.zalo))}" target="_blank" rel="noopener"><b class="z">Z</b>Zalo</a>` : ''}
          ${i.sms ? `<a class="tcq-btn" href="sms:${esc(dial(i.sms))}">${I.sms}${esc(t('SMS'))}</a>` : ''}
        </div>
      </div></div>`);
  }
  if (i.note.trim()) items.push(`<div class="tcq-item tcq-note"><span class="tcq-ic">${I.info}</span><p>${esc(unkeep(i.note))}</p></div>`);
  if (numbers.length || i.hospitalName || i.hospitalAddress) {
    items.push(`<button class="tcq-item tcq-sos" data-act="sos">
      <span class="tcq-ic">${I.siren}</span>
      <span class="tcq-tx"><b>${esc(t('Emergency'))}</b><small>${numbers
        .slice(0, 3)
        .map((n) => esc(`${emergencyLabel(n, t)} ${n.number}`))
        .join(' · ')}</small></span>${I.next}</button>`);
  }
  return items.length ? `<section class="tcq">${items.join('')}</section>` : '';
}

/** Emergency numbers (tap to call) and the nearest hospital, in a sheet over the page. */
export function openEmergency(p: Property, t: T) {
  const i = p.info;
  const numbers = i.emergency.filter((n) => n.number.trim());
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(unkeep(`${i.hospitalName} ${i.hospitalAddress}`).trim())}`;
  const box = document.createElement('div');
  box.className = 'tcq-sheet';
  box.innerHTML = `
    <div class="tcq-sheet-bg" data-x></div>
    <div class="tcq-sheet-card" role="dialog" aria-modal="true" aria-label="${esc(t('Emergency'))}">
      <div class="tcq-sheet-head"><span class="tcq-ic">${I.siren}</span><b>${esc(t('Emergency'))}</b><button class="tcq-x" data-x aria-label="${esc(t('Close'))}">${I.close}</button></div>
      ${numbers
        .map(
          (n) => `<a class="tcq-call" href="tel:${esc(dial(n.number))}"><span class="nm">${esc(emergencyLabel(n, t))}</span><b>${esc(n.number)}</b><span class="go">${I.call}${esc(t('Call'))}</span></a>`,
        )
        .join('')}
      ${
        i.hospitalName || i.hospitalAddress
          ? `<div class="tcq-hosp"><span class="tcq-ic">${I.hospital}</span><div class="tcq-tx"><small>${esc(t('Nearest hospital'))}</small>${i.hospitalName ? `<b>${esc(unkeep(i.hospitalName))}</b>` : ''}${i.hospitalAddress ? `<span>${esc(i.hospitalAddress)}</span>` : ''}</div><a class="tcq-btn" href="${esc(maps)}" target="_blank" rel="noopener">${I.directions}${esc(t('Directions'))}</a></div>`
          : ''
      }
    </div>`;
  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  box.querySelectorAll<HTMLElement>('[data-x]').forEach((x) => (x.onclick = close));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(box);
}

/** Feedback after copying: the copy icon turns into a tick; text buttons say "Copied". */
export function showCopied(btn: HTMLElement, t: T) {
  if (btn.classList.contains('tcq-copy')) {
    btn.classList.add('done');
    btn.innerHTML = I.check;
    setTimeout(() => {
      btn.classList.remove('done');
      btn.innerHTML = I.copy;
    }, 1500);
    return;
  }
  btn.textContent = t('Copied');
  setTimeout(() => (btn.textContent = t('Copy')), 1500);
}
