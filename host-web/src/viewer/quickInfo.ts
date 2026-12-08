// "Quick info" for guests: what they need in the first minutes (Wi-Fi, door code, times, a note).
// Shown at the top of Home and of the FAQ tab. Calling the host / Zalo: the floating phone button.
import type { Property } from '../../../shared/types';
import { intlPhone, showPhone, unkeep, type T } from '../../../shared/i18n';
import { hasHost, perksFor, pickSrc, stayAccess } from '../../../shared/tree';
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
  if (i.wifiName || i.wifiPassword) {
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.wifi}</span>
      <div class="tcq-tx"><small>${esc(t('Wi-Fi'))}</small><div class="tcq-grid">
        ${i.wifiName ? `<div class="tcq-row"><span class="k">${esc(t('Network'))}</span><b>${esc(i.wifiName)}</b>${copyBtn(i.wifiName, t, 'copy_wifi')}</div>` : ''}
        ${i.wifiPassword ? `<div class="tcq-row"><span class="k">${esc(t('Password'))}</span><b class="mono">${esc(i.wifiPassword)}</b>${copyBtn(i.wifiPassword, t, 'copy_wifi')}</div>` : ''}
      </div></div></div>`);
  }
  if (i.doorCode) {
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.key}</span>
      <div class="tcq-tx"><small>${esc(t('Door code'))}</small><div class="tcq-row"><b class="mono big">${esc(i.doorCode)}</b>${copyBtn(i.doorCode, t, 'copy_door')}</div></div></div>`);
  }
  if (i.checkIn || i.checkOut || i.checkInDate || i.checkOutDate) {
    const cell = (label: string, d: string, tm: string) =>
      d || tm
        ? `<div><small>${esc(t(label))}</small>${d ? `<b>${esc(day(d, locale))}</b>${tm ? `<span class="tcq-hm">${esc(time(tm, locale))}</span>` : ''}` : `<b>${esc(time(tm, locale))}</b>`}</div>`
        : '';
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.clock}</span>
      <div class="tcq-tx tcq-times">
        ${cell('Check-in', i.checkInDate, i.checkIn)}
        ${cell('Check-out', i.checkOutDate, i.checkOut)}
      </div></div>`);
  }
  if (i.note.trim()) items.push(`<div class="tcq-item tcq-note"><span class="tcq-ic">${I.info}</span><p>${esc(unkeep(i.note))}</p></div>`);
  const perks = perksFor(p).filter((x) => x.text.trim());
  if (perks.length) {
    // with a booking code: only the gifts for this guest's nights; else each gift says from how many nights
    const showMin = p.codeKind !== 'booking';
    items.push(`<div class="tcq-item tcq-perks">
      <span class="tcq-ic gift">${I.gift}</span>
      <div class="tcq-tx"><small>${esc(t('Gifts for you'))}</small><ul>${perks
        .map((x) => {
          const url = /^https?:\/\//i.test(x.url.trim()) ? x.url.trim() : '';
          const txt = esc(unkeep(x.text));
          return `<li>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${txt}</a>` : txt}${showMin && x.minNights > 1 ? ` <em>${esc(t('stays of {n}+ nights', { n: x.minNights }))}</em>` : ''}</li>`;
        })
        .join('')}</ul></div></div>`);
  }
  return items.length ? `<section class="tcq">${items.join('')}</section>` : '';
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

/** The floating phone button (bottom right, pulsing). Tapping it opens Call / Zalo.
 *  Nothing is added when the host gave neither number. */
export function mountContact(shell: HTMLElement, p: Property, t: T) {
  let box: HTMLElement | null = null;
  const render = (p: Property) => {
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
    const wasOpen = box?.classList.contains('open') ?? false;
    box?.remove();
    box = null;
    if (!phone && !zalo && !email && !links.length) return;
    box = document.createElement('div');
    box.className = 'tcc' + (wasOpen ? ' open' : '');
    box.innerHTML = `
      <div class="tcc-menu" role="dialog" aria-label="${esc(t('Contact your host'))}">
        <small>${esc(t('Contact your host'))}</small>
        ${phone ? `<a class="tcc-opt call" href="tel:${esc(phone)}" data-sc="info||call_host"><span class="ic" aria-hidden="true">${I.call}</span><span class="tx"><b>${esc(t('Call'))}</b><span>${esc(showPhone(i.phone))}</span></span></a>` : ''}
        ${zalo ? `<a class="tcc-opt zalo" href="https://zalo.me/${esc(zalo)}" target="_blank" rel="noopener" data-sc="info||zalo_host"><span class="ic" aria-hidden="true"><b>Zalo</b></span><span class="tx"><b>Zalo</b><span>${esc(showPhone(i.zalo))}</span></span></a>` : ''}
        ${email ? `<a class="tcc-opt mail" href="mailto:${esc(email)}" data-sc="info||email_host"><span class="ic" aria-hidden="true">${I.mail}</span><span class="tx"><b>${esc(t('E-mail'))}</b><span>${esc(email)}</span></span></a>` : ''}
        ${links.map((l) => `<a class="tcc-opt web" href="${esc(l.url)}" target="_blank" rel="noopener" data-sc="info||social_host"><span class="ic" aria-hidden="true">${l.icon}</span><span class="tx"><b>${esc(l.name)}</b><span>${esc(l.url.replace(/^https?:\/\/(www\.)?/i, ''))}</span></span></a>`).join('')}
      </div>
      <button class="tcc-fab" aria-label="${esc(t('Contact your host'))}" aria-expanded="${wasOpen}"><span class="ring"></span><span class="ring r2"></span><span class="ph">${I.call}</span><span class="x">${I.close}</span></button>`;
    const fab = box.querySelector<HTMLButtonElement>('.tcc-fab')!;
    fab.onclick = (e) => {
      e.stopPropagation();
      const open = box!.classList.toggle('open');
      fab.setAttribute('aria-expanded', String(open));
    };
    box.querySelectorAll<HTMLElement>('.tcc-opt').forEach((a) => (a.onclick = () => close()));
    shell.appendChild(box);
  };
  // smaller while the guest scrolls (it covers less), back to full size when they stop
  let idle = 0;
  const onScroll = () => {
    if (!box || box.classList.contains('open')) return;
    box.classList.add('mini');
    clearTimeout(idle);
    idle = window.setTimeout(() => box?.classList.remove('mini'), 900);
  };
  shell.addEventListener('scroll', onScroll, { capture: true, passive: true });
  const close = () => {
    box?.classList.remove('open');
    box?.querySelector('.tcc-fab')?.setAttribute('aria-expanded', 'false');
  };
  const onDoc = (e: Event) => box && !box.contains(e.target as Node) && close();
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('click', onDoc);
  document.addEventListener('keydown', onKey);
  render(p);
  return {
    update: render,
    destroy() {
      box?.remove();
      shell.removeEventListener('scroll', onScroll, { capture: true });
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    },
  };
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
