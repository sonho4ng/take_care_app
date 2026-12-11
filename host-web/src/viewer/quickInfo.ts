// "Quick info" for guests: what they need in the first minutes (Wi-Fi, door code, times, a note).
// Shown at the top of Home. Calling the host / Zalo: the Contact tab (contactHtml).
import type { Property } from '../../../shared/types';
import { intlPhone, showPhone, unkeep, type T } from '../../../shared/i18n';
import { hasHost, hostAwayUntil, perksFor, pickSrc, stayAccess } from '../../../shared/tree';
import { I } from './icons';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
/** Phone number for links: digits and a leading +. */
const dial = (s: string) => s.replace(/[^\d+]/g, '');

/** "14:00" in the guest's way of writing times (14:00 / 2:00 PM). */
function time(v: string, locale?: string) {
  const m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return v;
  return new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/** "2026-12-24" as a short date in the guest's language (Thu, 24 Dec). */
function day(v: string, locale?: string) {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** For other screens (search answers): dates and times written the guest's way. */
export const fmtDay = (v: string, locale?: string) => day(v, locale);
export const fmtTime = (v: string, locale?: string) => time(v, locale);

const copyBtn = (v: string, t: T, stat = '') =>
  `<button class="tcq-copy" data-copy="${esc(v)}"${stat ? ` data-sc="info||${stat}"` : ''} aria-label="${esc(t('Copy'))}">${I.copy}</button>`;

/** The card, or '' when the host filled in nothing. */
export function quickInfoHtml(p: Property, t: T, locale?: string): string {
  const i = p.info;
  if (!i) return '';
  const items: string[] = [];
  // outside the stay's dates the door code and Wi-Fi password are not sent: say when they come
  const access = stayAccess(i);
  if (p.secretsHidden && p.codeKind === 'house') {
    items.push(`<div class="tcq-item tcq-lock"><span class="tcq-ic">${I.key}</span><p>${esc(t('This is the house guide. Your door code and Wi-Fi password are in the personal link your host sends you.'))}</p></div>`);
  } else if (p.secretsHidden && access !== 'open') {
    const when = (iso: string) =>
      new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const msg =
      access === 'early'
        ? t('The door code and Wi-Fi password appear here from {date}. Open this page again then, with internet, to save them on your phone.', { date: when(i.activeFrom) })
        : t('Your stay has ended, so the door code and Wi-Fi password are no longer shown. You can still call your host.');
    items.push(`<div class="tcq-item tcq-lock"><span class="tcq-ic">${I.key}</span><p>${esc(msg)}</p></div>`);
  }
  // Wi-Fi and door code: two tiles side by side (tap the copy button); dates on one line under them
  const tiles: string[] = [];
  if (i.wifiName || i.wifiPassword) {
    const v = i.wifiPassword || i.wifiName;
    tiles.push(`<div class="tcq-tile">
      <span class="tcq-tl">${I.wifi}<small>${esc(t('Wi-Fi'))}</small>${copyBtn(v, t, 'copy_wifi')}</span>
      <b class="${i.wifiPassword ? 'mono' : ''}">${esc(v)}</b>
      ${i.wifiPassword && i.wifiName ? `<span class="tcq-sub">${esc(i.wifiName)}</span>` : ''}
    </div>`);
  }
  if (i.doorCode)
    tiles.push(`<div class="tcq-tile">
      <span class="tcq-tl">${I.key}<small>${esc(t('Door code'))}</small>${copyBtn(i.doorCode, t, 'copy_door')}</span>
      <b class="mono big">${esc(i.doorCode)}</b>
    </div>`);
  if (tiles.length) items.push(`<div class="tcq-tiles${tiles.length === 1 ? ' one' : ''}">${tiles.join('')}</div>`);
  if (i.checkIn || i.checkOut || i.checkInDate || i.checkOutDate) {
    const when = (d: string, tm: string) =>
      [d ? esc(day(d, locale)) : '', tm ? `<em>${esc(time(tm, locale))}</em>` : ''].filter(Boolean).join(' ');
    items.push(`<div class="tcq-dates">${I.calendar}
      <span><small>${esc(t('Check-in'))}</small>${when(i.checkInDate, i.checkIn)}</span>
      ${I.next}
      <span><small>${esc(t('Check-out'))}</small>${when(i.checkOutDate, i.checkOut)}</span>
    </div>`);
  }
  if (i.note.trim()) items.push(`<div class="tcq-item tcq-note"><span class="tcq-ic">${I.info}</span><p>${esc(unkeep(i.note))}</p></div>`);
  return items.length ? `<section class="tcq tcq2">${items.join('')}</section>` : '';
}

/** Gifts for the guest (some only for longer stays): a quiet card near the bottom of Home. */
export function perksHtml(p: Property, t: T): string {
  const perks = perksFor(p).filter((x) => x.text.trim());
  if (!perks.length) return '';
  // with a booking code: only the gifts for this guest's nights; else each gift says from how many nights
  const showMin = p.codeKind !== 'booking';
  return `<div class="tcv-gifts">${perks
    .map((x) => {
      const url = /^https?:\/\//i.test(x.url.trim()) ? x.url.trim() : '';
      const txt = `${I.gift}<span>${esc(unkeep(x.text))}${showMin && x.minNights > 1 ? ` <em>${esc(t('stays of {n}+ nights', { n: x.minNights }))}</em>` : ''}</span>`;
      return url ? `<a class="tcv-gift" href="${esc(url)}" target="_blank" rel="noopener">${txt}</a>` : `<span class="tcv-gift">${txt}</span>`;
    })
    .join('')}</div>`;
}

/** The host under the welcome: photo (or initial), name, brand. */
export function hostSignHtml(p: Property, t: T): string {
  const h = p.host;
  if (!h || !hasHost(h)) return '';
  const name = h.name.trim() || h.brand.trim();
  const av = h.photo ? `<img class="av" src="${esc(pickSrc(h.photo, 120))}" alt="" loading="lazy">` : `<span class="av">${esc(name.slice(0, 1).toUpperCase())}</span>`;
  const sub = h.name.trim() && h.brand.trim() ? `${t('Your host')} · ${h.brand}` : t('Your host');
  return `<div class="tcv-host">${av}<div><b>${esc(name)}</b><small>${esc(sub)}</small></div></div>`;
}

/** A link the guest can open: http(s), or "facebook.com/x" → https://… */
const web = (u: string) => {
  const x = (u ?? '').trim();
  if (/^https?:\/\//i.test(x)) return x;
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(x) ? 'https://' + x : '';
};
/** Instagram / Facebook: a link or just the name ("@lan.homes"). */
const social = (u: string, base: string) => {
  const x = (u ?? '').trim();
  if (!x) return '';
  return web(x) || base + x.replace(/^@/, '');
};

/** "Contact your host": one card with the host (photo, name, brand) and the ways to reach them:
 *  Call · Zalo · Message (Message only on the Contact tab, where requests can be sent: `ask`).
 *  E-mail and links sit under it as small chips. '' when there is nothing to show. */
export function contactHtml(p: Property, t: T, ask = false, locale?: string): string {
  const i = p.info;
  const phone = intlPhone(i?.phone ?? '');
  const zalo = dial(i?.zalo ?? '');
  const h = p.host;
  const email = /^[^\s@]+@[^\s@]+$/.test(h?.email?.trim() ?? '') ? h.email.trim() : '';
  const links = [
    { url: web(h?.website ?? ''), name: t('Website'), icon: I.globe },
    { url: social(h?.facebook ?? '', 'https://facebook.com/'), name: 'Facebook', icon: I.social },
    { url: social(h?.instagram ?? '', 'https://instagram.com/'), name: 'Instagram', icon: I.social },
  ].filter((x) => x.url);
  if (!phone && !zalo && !email && !links.length && !ask) return '';
  const name = h?.name?.trim() || h?.brand?.trim() || '';
  const brand = h?.name?.trim() && h?.brand?.trim() ? h.brand.trim() : '';
  const av = h?.photo
    ? `<img class="av" src="${esc(pickSrc(h.photo, 120))}" alt="">`
    : `<span class="av">${name ? esc(name.slice(0, 1).toUpperCase()) : I.chat}</span>`;
  const number = showPhone(i?.phone || i?.zalo || '');
  const away = hostAwayUntil(h, p.timeZone ?? '');
  const acts = [
    phone ? `<a class="tcc-act call" href="tel:${esc(phone)}" data-sc="info||call_host"><span class="ic" aria-hidden="true">${I.call}</span><span>${esc(t('Call'))}</span></a>` : '',
    zalo ? `<a class="tcc-act zalo" href="https://zalo.me/${esc(zalo)}" target="_blank" rel="noopener" data-sc="info||zalo_host"><span class="ic" aria-hidden="true"><b>Zalo</b></span><span>Zalo</span></a>` : '',
    ask ? `<button type="button" class="tcc-act msg" data-ask><span class="ic" aria-hidden="true">${I.chat}</span><span>${esc(t('Message'))}</span></button>` : '',
  ].filter(Boolean);
  const chips = [
    email ? `<a class="tcc-chip" href="mailto:${esc(email)}" data-sc="info||email_host">${I.mail}<span>${esc(email)}</span></a>` : '',
    ...links.map((l) => `<a class="tcc-chip" href="${esc(l.url)}" target="_blank" rel="noopener" data-sc="info||social_host">${l.icon}<span>${esc(l.name)}</span></a>`),
  ].filter(Boolean);
  return `<section class="tcc-host" aria-label="${esc(t('Contact your host'))}">
      <div class="tcc-who">${av}<div><b>${esc(name || t('Your host'))}</b><small>${esc(name ? [t('Your host'), brand].filter(Boolean).join(' · ') : '')}</small>${number ? `<small class="num">${esc(number)}</small>` : ''}${away ? `<small class="away">${I.moon}<span>${esc(t('Answers from {time}', { time: fmtTime(away, locale) }))}</span></small>` : ''}</div></div>
      ${acts.length ? `<div class="tcc-acts n${acts.length}">${acts.join('')}</div>` : ''}
      ${chips.length ? `<div class="tcc-chips">${chips.join('')}</div>` : ''}
    </section>`;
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
