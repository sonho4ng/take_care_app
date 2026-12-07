// "Quick info" for guests: what they need in the first minutes (Wi-Fi, door code, times, a note).
// Shown at the top of Home and of the FAQ tab. Calling the host / Zalo: the floating phone button.
import type { Property } from '../../../shared/types';
import { unkeep, type T } from '../../../shared/i18n';
import { stayAccess } from '../../../shared/tree';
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
        ? `<div><small>${esc(t(label))}</small><b>${esc(tm ? time(tm, locale) : day(d, locale))}</b>${tm && d ? `<small class="tcq-day">${esc(day(d, locale))}</small>` : ''}</div>`
        : '';
    items.push(`<div class="tcq-item">
      <span class="tcq-ic">${I.clock}</span>
      <div class="tcq-tx tcq-times">
        ${cell('Check-in', i.checkInDate, i.checkIn)}
        ${cell('Check-out', i.checkOutDate, i.checkOut)}
      </div></div>`);
  }
  if (i.note.trim()) items.push(`<div class="tcq-item tcq-note"><span class="tcq-ic">${I.info}</span><p>${esc(unkeep(i.note))}</p></div>`);
  return items.length ? `<section class="tcq">${items.join('')}</section>` : '';
}

/** The floating phone button (bottom right, pulsing). Tapping it opens Call / Zalo.
 *  Nothing is added when the host gave neither number. */
export function mountContact(shell: HTMLElement, p: Property, t: T) {
  let box: HTMLElement | null = null;
  const render = (p: Property) => {
    const i = p.info;
    const phone = dial(i?.phone ?? '');
    const zalo = dial(i?.zalo ?? '');
    const wasOpen = box?.classList.contains('open') ?? false;
    box?.remove();
    box = null;
    if (!phone && !zalo) return;
    box = document.createElement('div');
    box.className = 'tcc' + (wasOpen ? ' open' : '');
    box.innerHTML = `
      <div class="tcc-menu" role="dialog" aria-label="${esc(t('Contact your host'))}">
        <small>${esc(t('Contact your host'))}</small>
        ${phone ? `<a class="tcc-opt call" href="tel:${esc(phone)}" data-sc="info||call_host"><span class="ic" aria-hidden="true">${I.call}</span><span class="tx"><b>${esc(t('Call'))}</b><span>${esc(i.phone)}</span></span></a>` : ''}
        ${zalo ? `<a class="tcc-opt zalo" href="https://zalo.me/${esc(zalo)}" target="_blank" rel="noopener" data-sc="info||zalo_host"><span class="ic" aria-hidden="true"><b>Zalo</b></span><span class="tx"><b>Zalo</b><span>${esc(i.zalo)}</span></span></a>` : ''}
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
