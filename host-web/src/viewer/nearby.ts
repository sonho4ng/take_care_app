// Guest "Nearby" tab: how to get around, places to eat and drink, things to do — picked by the host.
// Each place: photo, name, distance, the host's words, and buttons for directions (Google Maps) and calling.
import type { NearbyKind, NearbyPlace, Property } from '../../../shared/types';
import { NEARBY_KINDS } from '../../../shared/types';
import { pickSrc } from '../../../shared/tree';
import { KEEP_RE, intlPhone, unkeep, type T } from '../../../shared/i18n';
import { I } from './icons';
import { showCopied } from './quickInfo';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const NEARBY_TITLE: Record<NearbyKind, string> = {
  transport: 'Getting around',
  essentials: 'Essentials',
  eat: 'Places to eat',
  drink: 'Places to drink',
  play: 'Things to do',
};
export const NEARBY_ICON: Record<NearbyKind, string> = { transport: I.transport, essentials: I.essentials, eat: I.eat, drink: I.drink, play: I.fun };

function rich(s: string, t: T): string {
  let out = '';
  let last = 0;
  for (const m of s.matchAll(KEEP_RE)) {
    out += esc(s.slice(last, m.index));
    out += `<span class="tcv-keep"><code>${esc(m[1])}</code><button data-copy="${esc(m[1])}">${esc(t('Copy'))}</button></span>`;
    last = m.index! + m[0].length;
  }
  return out + esc(s.slice(last));
}

/** Google Maps: the host's link, else a search for the name and address (nothing when there is no address). */
export function mapsUrl(n: Pick<NearbyPlace, 'mapUrl' | 'name' | 'address'>): string {
  const u = n.mapUrl.trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (!n.address.trim()) return '';
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([unkeep(n.name), n.address].filter((x) => x.trim()).join(', '));
}

export const hasNearby = (p: Property) => p.nearby.some((n) => n.name.trim() || n.description.trim());

/** A web link the guest can open (http(s) only; "facebook.com/x" gets https://). */
export function webUrl(u: string): string {
  const x = u.trim();
  if (!x) return '';
  if (/^https?:\/\//i.test(x)) return x;
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(x) ? 'https://' + x : '';
}

export function mountNearby(host: HTMLElement, initial: Property, opts: { t: T; onBook?: (n: NearbyPlace) => void }) {
  let p = initial;
  let kind: NearbyKind | 'all' = 'all';
  const { t } = opts;

  host.innerHTML = `<div class="tcf tcn">
      <header class="tcf-head">
        <h1>${esc(t('Nearby'))}</h1>
        <div class="tcn-chips" role="tablist"></div>
      </header>
      <div class="tcf-body"></div>
    </div>`;
  const chips = host.querySelector<HTMLElement>('.tcn-chips')!;
  const body = host.querySelector<HTMLElement>('.tcf-body')!;

  const card = (n: NearbyPlace) => {
    const map = mapsUrl(n);
    const phone = intlPhone(n.phone);
    const web = webUrl(n.website);
    const book = n.bookable && opts.onBook;
    const tags = n.tags.filter((x) => x.trim());
    // one line: distance · opening hours (the address on its own line, shortened)
    const meta = [n.distance ? `${I.pin}<span>${esc(unkeep(n.distance))}</span>` : '', n.hours.trim() ? `${I.hours}<span>${esc(unkeep(n.hours))}</span>` : ''].filter(Boolean);
    return `<article class="tcn-card" data-sv="nearby|${n.id}|view">
        ${n.offer.trim() ? `<div class="tcn-offer">${I.offer}<span>${esc(unkeep(n.offer))}</span></div>` : ''}
        <div class="tcn-top">
          ${n.image ? `<img src="${esc(pickSrc(n.image, 320))}" alt="" loading="lazy" crossorigin="anonymous">` : `<span class="tcn-ph sm">${NEARBY_ICON[n.kind]}</span>`}
          <div class="tcn-tx">
            <b>${esc(unkeep(n.name))}</b>
            ${meta.length ? `<small class="tcn-meta">${meta.join('<i aria-hidden="true">·</i>')}</small>` : ''}
          </div>
          ${
            map || phone || web
              ? `<div class="tcn-icons">
            ${map ? `<a href="${esc(map)}" target="_blank" rel="noopener" data-sc="nearby|${n.id}|directions" aria-label="${esc(t('Directions'))}" title="${esc(t('Directions'))}">${I.directions}</a>` : ''}
            ${phone ? `<a href="tel:${esc(phone)}" data-sc="nearby|${n.id}|call" aria-label="${esc(t('Call'))}" title="${esc(t('Call'))}">${I.call}</a>` : ''}
            ${web ? `<a href="${esc(web)}" target="_blank" rel="noopener" data-sc="nearby|${n.id}|website" aria-label="${esc(t('Website'))}" title="${esc(t('Website'))}">${I.external}</a>` : ''}
          </div>`
              : ''
          }
        </div>
        ${tags.length ? `<div class="tcn-tags">${tags.map((x) => `<span>${esc(unkeep(x))}</span>`).join('')}</div>` : ''}
        ${n.description ? `<p class="tcn-desc" data-more>${rich(n.description, t)}</p>` : ''}
        ${book ? `<div class="tcn-acts"><button class="tcn-book" data-book="${esc(n.id)}" data-sc="nearby|${n.id}|book">${I.book}<span>${esc(t('Ask host to book'))}</span></button></div>` : ''}
      </article>`;
  };

  function render() {
    const shown = p.nearby.filter((n) => n.name.trim() || n.description.trim());
    const kinds = NEARBY_KINDS.filter((k) => shown.some((n) => n.kind === k));
    if (kind !== 'all' && !kinds.includes(kind)) kind = 'all';
    chips.hidden = kinds.length < 2;
    chips.innerHTML = [
      `<button data-kind="all" class="${kind === 'all' ? 'on' : ''}">${esc(t('All'))}</button>`,
      ...kinds.map((k) => `<button data-kind="${k}" class="${kind === k ? 'on' : ''}">${NEARBY_ICON[k]}<span>${esc(t(NEARBY_TITLE[k]))}</span></button>`),
    ].join('');
    body.innerHTML =
      kinds
        .filter((k) => kind === 'all' || kind === k)
        .map(
          (k) =>
            `<section class="tcf-group"><h2><span class="tcv-chip">${NEARBY_ICON[k]}</span>${esc(t(NEARBY_TITLE[k]))}</h2>${shown
              .filter((n) => n.kind === k)
              .map(card)
              .join('')}</section>`,
        )
        .join('') || `<p class="tcf-none">${esc(t('No details yet.'))}</p>`;
  }

  host.addEventListener('click', (ev) => {
    const el = ev.target as HTMLElement;
    const copy = el.closest<HTMLElement>('[data-copy]');
    if (copy) {
      ev.preventDefault();
      void navigator.clipboard?.writeText(copy.dataset.copy!).catch(() => {});
      showCopied(copy, t);
      return;
    }
    // descriptions show 2 lines; a tap shows the rest
    const more = el.closest<HTMLElement>('[data-more]');
    if (more && !el.closest('a, button')) return void more.classList.toggle('open');
    const book = el.closest<HTMLElement>('[data-book]');
    if (book) {
      const n = p.nearby.find((x) => x.id === book.dataset.book);
      if (n) opts.onBook?.(n);
      return;
    }
    const chip = el.closest<HTMLElement>('[data-kind]');
    if (chip) {
      kind = chip.dataset.kind as NearbyKind | 'all';
      render();
      body.scrollTop = 0;
    }
  });

  render();
  return {
    update(next: Property) {
      p = next;
      render();
    },
    destroy() {
      host.innerHTML = '';
    },
  };
}
