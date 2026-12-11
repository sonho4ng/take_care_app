// Guest viewer: walk the entity tree (house → rooms → objects → points) on normal photos.
// Used by the guest page, the host preview and (through the guest page) the mobile app.
import './viewer.css';
import type { Entity, Img, Property } from '../../../shared/types';
import { I, typeIcon } from './icons';
import { fmtDay, fmtTime, hostSignHtml, perksHtml, quickInfoHtml, showCopied } from './quickInfo';
import { mapsUrl } from './nearby';
import { fullUrl, indexTree, pathTo, pickSrc, pinnedViewIndex, srcset, stayAccess, thumbUrl } from '../../../shared/tree';
import { KEEP_RE, searchNorm, unkeep, type T } from '../../../shared/i18n';

export interface ViewerOptions {
  /** show ✕ (leave this stay) */
  closeButton?: boolean;
  onClose?: () => void;
  /** use browser history so the phone's back button walks back */
  useHistory?: boolean;
  /** app text in the guest's language */
  t?: T;
  /** the stay as the host wrote it, when `p` is a translation (search finds both) */
  original?: Property;
  /** "Language" in the side menu: change language */
  onLanguage?: () => void;
  /** name of the current language, shown next to "Language" */
  langName?: string;
  /** locale for times (e.g. 'ko', 'zh-CN') */
  locale?: string;
  /** small note under the welcome, e.g. "Translated automatically" */
  note?: string;
  /** statistics: a place / object was opened */
  onOpen?: (entityId: string) => void;
  /** statistics: what the guest searched for, and whether something was found */
  onSearch?: (text: string, found: boolean) => void;
  /** line at the bottom of the side menu, e.g. what the host can see */
  footNote?: string;
  /** switch under the foot note: the guest can stop sending statistics */
  statsToggle?: { label: string; on: boolean; onChange: (on: boolean) => void };
  /** link to the privacy page, at the bottom of the side menu */
  privacyUrl?: string;
  /** a card kept by the page (e.g. "Your stay": countdown, room ready), shown on Home above the quick info */
  topCard?: HTMLElement | null;
}

interface Route {
  e: string; // entity id
  v?: number; // view index
  hl?: string; // child id to highlight (pulse)
  q?: string; // faq id to open
}

/** The guest has tapped a dot on a photo once: no more "tap a dot" line. */
const PIN_TAPPED = 'take-care-pin-tapped';
const pinTapped = () => {
  try {
    return localStorage.getItem(PIN_TAPPED) === '1';
  } catch {
    return false;
  }
};

/** Before the guest's check-in day (or before the door code shows): "How to get here" matters most. */
function beforeArrival(p: Property): boolean {
  const i = p.info;
  if (!i) return false;
  if (stayAccess(i) === 'early') return true;
  if (!i.checkInDate) return false;
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return today < i.checkInDate;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const norm = searchNorm;

function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

function send(msg: object) {
  const w = window as any;
  if (w.ReactNativeWebView) w.ReactNativeWebView.postMessage(JSON.stringify(msg));
}

const saveData = () => !!(navigator as any).connection?.saveData;

/** Text with `kept` parts (Wi-Fi password, door code) shown in a box with a Copy button. */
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
async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = s;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

/** Plain text (names, labels): backticks removed. */
const plain = (s: string) => esc(unkeep(s));

export function mountViewer(host: HTMLElement, initial: Property, opts: ViewerOptions = {}) {
  let p = initial;
  let orig = opts.original ?? initial;
  let index = indexTree(p.root);
  let origIndex = indexTree(orig.root);
  let route: Route = { e: p.root.id };
  const pulseTimers: number[] = [];
  let titleObserver: IntersectionObserver | null = null;
  const t: T = opts.t ?? ((s, v) => (v ? Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s) : s));

  host.classList.add('tcv');
  host.innerHTML = `
    <header class="tcv-top">
      <button class="tcv-icon" data-act="up" aria-label="${esc(t('Back'))}">${I.back}</button>
      <div class="tcv-heading"><b></b><small></small></div>
      <button class="tcv-icon" data-act="search" aria-label="${esc(t('Search'))}">${I.search}</button>
      <button class="tcv-icon" data-act="tree" aria-label="${esc(t('Menu'))}">${I.menu}</button>
    </header>
    <div class="tcv-main">
      <aside class="tcv-side" aria-label="${esc(t('Everything in this stay'))}">
        <div class="tcv-side-head"><span><b class="tcv-side-name"></b><small>${esc(t('Everything in this stay'))}</small></span><button class="tcv-icon tcv-side-x" data-act="side-close" aria-label="${esc(t('Close'))}">${I.close}</button></div>
        <nav class="tcv-tree"></nav>
        ${
          opts.onLanguage || opts.closeButton
            ? `<div class="tcv-side-foot">
          ${opts.onLanguage ? `<button data-act="lang">${I.globe}<span>${esc(t('Language'))}</span>${opts.langName ? `<em>${esc(opts.langName)}</em>` : ''}</button>` : ''}
          ${opts.closeButton ? `<button data-act="close">${I.leave}<span>${esc(t('Leave this stay'))}</span></button>` : ''}
          ${opts.footNote ? `<p class="tcv-foot-note">${esc(opts.footNote)}</p>` : ''}
          ${opts.privacyUrl ? `<a class="tcv-foot-link" href="${esc(opts.privacyUrl)}" target="_blank" rel="noopener">${I.info}<span>${esc(t('Privacy'))}</span></a>` : ''}
          ${opts.statsToggle ? `<label class="tcv-foot-toggle"><input type="checkbox" data-stats-toggle ${opts.statsToggle.on ? 'checked' : ''}><span>${esc(opts.statsToggle.label)}</span></label>` : ''}
        </div>`
            : ''
        }
      </aside>
      <div class="tcv-backdrop" data-act="side-close"></div>
      <main class="tcv-page"></main>
    </div>
    <div class="tcv-overlay" data-ov="search" hidden>
      <div class="tcv-ov-head"><label class="tcv-field">${I.search}<input type="search" placeholder="${esc(t('Search anything… wifi, remote, trash'))}" autocomplete="off"></label><button class="tcv-icon" data-act="ov-close" aria-label="${esc(t('Close'))}">${I.close}</button></div>
      <ul class="tcv-results"></ul>
    </div>
    <div class="tcv-overlay tcv-dark" data-ov="zoom" hidden>
      <div class="tcv-ov-head"><span></span><button class="tcv-icon" data-act="ov-close" aria-label="${esc(t('Close'))}">${I.close}</button></div>
      <div class="tcv-zoom"><img alt=""></div>
    </div>
    <div class="tcv-overlay tcv-dark" data-ov="video" hidden>
      <div class="tcv-ov-head"><b>${esc(t('Way in'))}</b><button class="tcv-icon" data-act="ov-close" aria-label="${esc(t('Close'))}">${I.close}</button></div>
      <div class="tcv-video"></div>
    </div>`;

  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector(sel) as T;
  const page = $('.tcv-page');
  // photos fade in over their small, blurred preview instead of popping in (load does not bubble: capture)
  const shown = (img: Element) => img.classList.add('in');
  page.addEventListener('load', (ev) => (ev.target as Element).tagName === 'IMG' && shown(ev.target as Element), true);
  page.addEventListener('error', (ev) => (ev.target as Element).tagName === 'IMG' && shown(ev.target as Element), true);

  // ---------------- navigation ----------------
  function go(r: Route, replace = false) {
    route = r;
    if (opts.useHistory) {
      const url = new URL(location.href);
      url.hash = r.e === p.root.id && r.v === undefined ? '' : `e=${r.e}${r.v !== undefined ? `&v=${r.v}` : ''}`;
      if (replace) history.replaceState({ tc: r }, '', url);
      else history.pushState({ tc: r }, '', url);
    }
    render();
  }
  // ---- zoom-in transition when going DOWN to a child ----
  let enterOrigin: string | null = null; // transform-origin for the next photo's entrance
  let zooming = false;
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function firstImageOf(id: string): Img | null {
    const c = index.get(id)?.e;
    const v = c?.views.find((x) => x.image);
    return v?.image ?? null;
  }

  /** The current photo grows into the child's pin, then the child's photo opens from that spot. */
  async function zoomInto(childId: string) {
    if (zooming) return;
    const photo = page.querySelector<HTMLElement>('.tcv-photo');
    const visible = photo && photo.getBoundingClientRect().bottom > 60;
    // A child without its own photo is shown on this same photo (pin flashing): no zoom.
    const next = firstImageOf(childId);
    if (!photo || !visible || !next || reducedMotion()) return go({ e: childId });
    zooming = true;
    const pin = photo.querySelector<HTMLElement>(`[data-pin="${CSS.escape(childId)}"]`);
    const origin = pin ? `${pin.style.left} ${pin.style.top}` : '50% 50%';

    // load the child's photo while zooming, so it is ready when the animation ends
    const ready = new Promise<void>((res) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.src = pickSrc(next, 1280);
      im.decode().then(res, res);
      setTimeout(res, 900);
    });

    page.scrollTo({ top: 0 });
    photo.style.transformOrigin = origin;
    photo.classList.add('tcv-leave');
    await Promise.all([new Promise((r) => setTimeout(r, 420)), ready]);
    enterOrigin = origin;
    zooming = false;
    go({ e: childId });
  }

  function isChildOfCurrent(id: string) {
    return index.get(id)?.parent?.id === route.e;
  }

  function onPop(ev: PopStateEvent) {
    route = (ev.state && ev.state.tc) || routeFromHash() || { e: p.root.id };
    closeOverlays();
    render();
  }
  function routeFromHash(): Route | null {
    const h = new URLSearchParams(location.hash.slice(1));
    const e = h.get('e');
    if (!e || !index.has(e)) return null;
    const v = h.get('v');
    return { e, v: v !== null ? Number(v) : undefined };
  }
  if (opts.useHistory) {
    route = routeFromHash() ?? route;
    history.replaceState({ tc: route }, '', location.href);
    window.addEventListener('popstate', onPop);
  }

  function up() {
    const cur = index.get(route.e);
    if (cur?.parent) {
      const vi = pinnedViewIndex(cur.parent, cur.e.id);
      go({ e: cur.parent.id, v: vi >= 0 ? vi : undefined, hl: cur.e.id });
    }
  }

  // ---------------- render ----------------
  function render() {
    for (const t of pulseTimers.splice(0)) clearTimeout(t);
    if (!index.has(route.e)) route = { e: p.root.id };
    const { e, parent } = index.get(route.e)!;
    const isRoot = !parent;

    // header: back · the place's name (and where it is, small) · search · menu
    $('[data-act="up"]').style.display = isRoot ? 'none' : '';
    host.classList.toggle('at-root', isRoot);
    const ids = pathTo(p.root, e.id);
    $('.tcv-heading b').textContent = unkeep(isRoot ? p.name : e.name);
    $('.tcv-heading small').textContent = isRoot
      ? ''
      : ids
          .slice(0, -1)
          .map((id, i) => (i === 0 ? unkeep(p.name) : unkeep(index.get(id)!.e.name)))
          .join(' › ');
    $('.tcv-side-name').textContent = unkeep(p.name);
    document.title = unkeep(isRoot ? p.name : `${e.name} · ${p.name}`);

    // which photo: own view, or the parent's photo where this entity is pinned
    const views = e.views.filter((v) => v.image);
    let photoOwner = e;
    let viewIdx = Math.min(Math.max(route.v ?? 0, 0), Math.max(views.length - 1, 0));
    let highlight = route.hl;
    let locationMode = false;
    if (!views.length && parent) {
      const pi = pinnedViewIndex(parent, e.id);
      if (pi >= 0) {
        photoOwner = parent;
        viewIdx = pi;
        highlight = e.id;
        locationMode = true;
      }
    }
    const ownerViews = photoOwner.views.filter((v) => v.image);
    const view = ownerViews[viewIdx];

    let html = '';
    const arriving = isRoot && beforeArrival(p);
    /** "How to get here": the host's directions and the way-in video in one block (open before arrival). */
    const arrivalHtml = (open: boolean) => {
      const text = p.arrival?.trim() ? `<p>${rich(p.arrival, t)}</p>` : '';
      let video = '';
      if (p.wayInVideo?.url) {
        const poster = p.wayInVideo.kind === 'youtube' ? `https://i.ytimg.com/vi/${youtubeId(p.wayInVideo.url)}/mqdefault.jpg` : p.wayInVideo.poster;
        video = `<button class="tcv-wayin" data-act="video" data-sc="video||open">${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : ''}<span><b class="play">${I.play}</b>${esc(t('Way in'))}${p.wayInVideo.caption ? ` — ${plain(p.wayInVideo.caption)}` : ''}</span></button>`;
      }
      if (!text && !video) return '';
      return `<details class="tcv-arrival"${open ? ' open' : ''}><summary>${I.route}<span>${esc(t('How to get here'))}</span>${I.down}</summary>${text}${video ? `<div class="tcv-arrival-video">${video}</div>` : ''}</details>`;
    };
    if (view?.image) {
      const im = view.image;
      const ratio = im.w / im.h;
      html += `<div class="tcv-photo-wrap" style="--ph:url('${esc(thumbUrl(im))}')"><div class="tcv-photo" style="aspect-ratio:${im.w}/${im.h};width:min(100%, calc(62vh * ${ratio.toFixed(4)}))">
        <img alt="${plain(view.label)}" src="${esc(pickSrc(im, 1280))}" srcset="${esc(srcset(im))}" sizes="(max-width: 900px) 100vw, 900px" decoding="async" crossorigin="anonymous" draggable="false">
        ${view.pins
          .map((pin) => {
            const c = index.get(pin.childId)?.e;
            if (!c) return '';
            const dim = locationMode && c.id !== e.id ? ' dim' : '';
            return `<button class="tcv-pin${dim}" data-pin="${c.id}" data-sv="entity|${c.id}|view" style="left:${(pin.x * 100).toFixed(2)}%;top:${(pin.y * 100).toFixed(2)}%"><span class="ic">${typeIcon(c.type)}</span><span class="lb">${plain(c.name)}</span></button>`;
          })
          .join('')}
        ${ownerViews.length > 1 ? `<div class="tcv-dots">${ownerViews.map((_, i) => `<i class="${i === viewIdx ? 'on' : ''}"></i>`).join('')}</div>` : ''}
        <button class="tcv-zoom-btn" data-act="zoom" aria-label="${esc(t('Zoom'))}">${I.zoom}</button>
        ${isRoot && view.pins.length && !pinTapped() ? `<span class="tcv-photo-hint">${I.pin}<span>${esc(t('Tap a dot to explore'))}</span></span>` : ''}
      </div></div>`;
      if (!locationMode && ownerViews.length > 1) {
        html += `<div class="tcv-views">${ownerViews
          .map(
            (v, i) =>
              `<button data-view="${i}" class="${i === viewIdx ? 'on' : ''}"><img src="${esc(thumbUrl(v.image!))}" alt="" crossorigin="anonymous" loading="lazy"><span>${v.label ? plain(v.label) : esc(t('View {n}', { n: i + 1 }))}</span></button>`,
          )
          .join('')}</div>`;
      }
    }

    html += `<section class="tcv-body">`;
    if (isRoot) {
      html += `<h1>${plain(p.name)}</h1>`;
      // the host's brand right under the name: the guide is theirs, not the app's
      const h = p.host;
      const brand = h?.brand?.trim() || '';
      const hostName = h?.name?.trim() || '';
      if (brand || hostName) {
        const av = h.photo
          ? `<img class="av" src="${esc(pickSrc(h.photo, 120))}" alt="" crossorigin="anonymous">`
          : `<span class="av">${esc((brand || hostName).slice(0, 1).toUpperCase())}</span>`;
        html += `<p class="tcv-brand">${av}<b>${esc(brand || hostName)}</b>${brand && hostName ? `<span>· ${esc(t('Your host'))} ${esc(hostName)}</span>` : ''}</p>`;
      }
      const houseMap = mapsUrl({ mapUrl: p.mapUrl ?? '', name: p.name, address: p.address });
      if (p.address || houseMap)
        html += `<p class="tcv-muted tcv-with-ic tcv-addr">${I.pin}<span>${esc(p.address)}</span>${houseMap ? `<a class="tcv-map" href="${esc(houseMap)}" target="_blank" rel="noopener" data-sc="info||map_house">${I.map}<span>${esc(t('Map'))}</span></a>` : ''}</p>`;
      // Home, one thing at a time: what guests need now (door code, Wi-Fi, dates, their stay), then the rooms,
      // then the rest (how to get here, the host's welcome, gifts). Before arrival, "How to get here" comes first.
      html += quickInfoHtml(p, t, opts.locale);
      if (opts.topCard) html += `<div class="tcv-topcard"></div>`;
      if (arriving) html += arrivalHtml(true);
    } else {
      // "where is it": a small pin button next to the name instead of a line of text
      const whereBtn =
        !locationMode && parent && pinnedViewIndex(parent, e.id) >= 0
          ? `<button class="tcv-where" data-act="where" aria-label="${esc(t('Show where it is in {place}', { place: unkeep(parent.name) }))}">${I.pin}</button>`
          : '';
      html += `<h1><span class="tcv-chip">${typeIcon(e.type)}</span><span>${plain(e.name)}</span>${whereBtn}</h1>`;
      if (locationMode) html += `<p class="tcv-muted tcv-with-ic">${I.pin}<span>${esc(t('In {place} — the flashing pin on the photo', { place: unkeep(parent!.name) }))}</span></p>`;
      if (e.description) html += `<p class="tcv-desc">${rich(e.description, t)}</p>`;
    }

    // the house's own questions live in the FAQ tab (Home stays short)
    if (e.faqs.length && !isRoot) {
      html += `<h2>${esc(t('Questions'))}</h2>${e.faqs
        .map((f) => `<details data-faq="${f.id}" data-sv="faq|${f.id}|view" data-so="faq|${f.id}|open"${f.id === route.q ? ' open' : ''}><summary><span>${plain(f.question)}</span>${I.down}</summary><div>${rich(f.answer, t)}</div></details>`)
        .join('')}`;
    }
    if (e.children.length) {
      // photos as tiles (the name on the photo); places without a photo as small chips under them.
      // When nothing has a photo, every place is an icon tile (one even grid).
      const pic = (c: Entity) => c.views.find((x) => x.image);
      const withPic = e.children.filter(pic);
      const noPic = e.children.filter((c) => !pic(c));
      const iconTile = (c: Entity) =>
        `<button class="tcv-tile" data-go="${c.id}" data-sv="entity|${c.id}|view"><span class="ph">${typeIcon(c.type)}</span><span class="nm">${plain(c.name)}</span></button>`;
      html += `<h2>${esc(t(isRoot ? 'Places' : 'Inside'))}</h2>`;
      if (withPic.length) {
        html += `<div class="tcv-tiles">${withPic
          .map((c) => `<button class="tcv-tile pic" data-go="${c.id}" data-sv="entity|${c.id}|view"><img src="${esc(thumbUrl(pic(c)!.image!))}" alt="" loading="lazy" crossorigin="anonymous"><span class="nm">${plain(c.name)}</span></button>`)
          .join('')}</div>`;
        if (noPic.length)
          html += `<div class="tcv-chipsrow">${noPic
            .map((c) => `<button class="tcv-chipbtn" data-go="${c.id}" data-sv="entity|${c.id}|view">${typeIcon(c.type)}<span>${plain(c.name)}</span></button>`)
            .join('')}</div>`;
      } else html += `<div class="tcv-tiles">${noPic.map(iconTile).join('')}</div>`;
    }
    if (!isRoot && !e.description && !e.faqs.length && !e.children.length) html += `<p class="tcv-muted">${esc(t('No details yet.'))}</p>`;
    if (isRoot) {
      if (!arriving) html += arrivalHtml(false);
      // the host, their welcome and the house description: one folded line
      const host = p.host ? hostSignHtml(p, t) : '';
      const words = [p.welcome, e.description].filter((x) => x?.trim());
      if (words.length || host)
        html += `<details class="tcv-hello"><summary>${host || `<div class="tcv-host"><span class="av">${I.chat}</span><div><b>${esc(t('From your host'))}</b></div></div>`}${words.length ? I.down : ''}</summary>${words
          .map((w) => `<p class="tcv-desc">${rich(w, t)}</p>`)
          .join('')}</details>`;
      html += perksHtml(p, t);
      if (opts.note) html += `<p class="tcv-note tcv-with-ic">${I.globe}<span>${esc(opts.note)}</span></p>`;
    }
    html += `</section>`;

    page.innerHTML = html;
    if (opts.topCard) page.querySelector('.tcv-topcard')?.replaceWith(opts.topCard);
    page.scrollTop = 0;
    // Home with a house photo: on phones the top bar floats over the photo (transparent) until the guest scrolls
    host.classList.toggle('has-hero', isRoot && !!view?.image);
    // the name is already big on the page: the top bar shows it only once the page's own title has scrolled away
    titleObserver?.disconnect();
    host.classList.remove('title-shown');
    const h1 = isRoot ? page.querySelector('.tcv-body h1') : null;
    if (h1 && 'IntersectionObserver' in window) {
      titleObserver = new IntersectionObserver(([x]) => host.classList.toggle('title-shown', !x.isIntersecting), { root: page, threshold: 0 });
      titleObserver.observe(h1);
    } else host.classList.add('title-shown');
    if (!isRoot) opts.onOpen?.(e.id);

    // entrance after a zoom-in: the new photo opens from where the pin was
    const entering = page.querySelector<HTMLElement>('.tcv-photo');
    if (enterOrigin) {
      if (entering) {
        entering.style.transformOrigin = enterOrigin;
        entering.classList.add('tcv-enter');
        entering.addEventListener(
          'animationend',
          () => {
            entering.classList.remove('tcv-enter');
            // the names were measured on the small, growing photo: place them again at full size
            if (entering.isConnected) layoutLabels(entering, highlight);
          },
          { once: true },
        );
      }
      page.querySelector('.tcv-body')?.classList.add('tcv-fade');
      enterOrigin = null;
    }

    // pins
    page.querySelectorAll<HTMLElement>('[data-pin]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const id = b.dataset.pin!;
        try {
          localStorage.setItem(PIN_TAPPED, '1');
        } catch {
          // no storage: the line just stays
        }
        if (locationMode && id === e.id) return pulse(id);
        if (isChildOfCurrent(id)) void zoomInto(id);
        else go({ e: id });
      };
    });
    if (highlight) pulse(highlight);
    // open FAQ from search
    if (route.q) page.querySelector(`[data-faq="${CSS.escape(route.q)}"]`)?.scrollIntoView({ block: 'center' });
    // view tabs + swipe
    page.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => {
      b.onclick = () => go({ e: e.id, v: Number(b.dataset.view) }, true);
    });
    const photo = page.querySelector<HTMLElement>('.tcv-photo');
    if (photo && view?.image) {
      if (!locationMode && ownerViews.length > 1) bindSwipe(photo, (dir) => {
        const next = viewIdx + dir;
        if (next >= 0 && next < ownerViews.length) go({ e: e.id, v: next }, true);
      });
      photo.querySelector<HTMLElement>('[data-act="zoom"]')!.onclick = () => openZoom(view.image!, unkeep(view.label || photoOwner.name));
    }
    if (photo) {
      layoutLabels(photo, highlight);
      labelObserver?.disconnect();
      labelObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => layoutLabels(photo, highlight)) : null;
      labelObserver?.observe(photo);
      void document.fonts?.ready.then(() => photo.isConnected && layoutLabels(photo, highlight));
    }
    preload(e, ownerViews.map((v) => v.image!), viewIdx);
    if (wide() || host.classList.contains('side-open')) renderTree();
  }

  // Pin names: keep them inside the photo and off each other (flip above, else hide the name).
  let labelObserver: ResizeObserver | null = null;
  function layoutLabels(photo: HTMLElement, first?: string) {
    if (photo.classList.contains('tcv-enter')) return; // still growing: measured again when the animation ends
    const box = photo.getBoundingClientRect();
    if (!box.width) return;
    const pins = [...photo.querySelectorAll<HTMLElement>('.tcv-pin')];
    pins.sort((a, b) => Number(b.dataset.pin === first) - Number(a.dataset.pin === first) || Number(a.classList.contains('dim')) - Number(b.classList.contains('dim')));
    // the round icons are always shown: names must not cover them either
    type Box = { l: number; t: number; r: number; b: number; own: HTMLElement | null };
    const taken: Box[] = pins.map((p) => {
      const r = p.querySelector('.ic')!.getBoundingClientRect();
      return { l: r.left - 2, t: r.top - 2, r: r.right + 2, b: r.bottom + 2, own: p };
    });
    const zb = photo.querySelector('.tcv-zoom-btn')?.getBoundingClientRect();
    if (zb) taken.push({ l: zb.left - 4, t: zb.top - 4, r: zb.right + 4, b: zb.bottom + 4, own: null });
    const hits = (a: DOMRect, own: HTMLElement) =>
      taken.some((x) => x.own !== own && a.left < x.r && a.right > x.l && a.top < x.b && a.bottom > x.t);
    for (const pin of pins) {
      const lb = pin.querySelector<HTMLElement>('.lb');
      if (!lb) continue;
      pin.classList.remove('above', 'nolb');
      lb.style.setProperty('--dx', '0px');
      const place = () => {
        // measure unshifted (a shift left from the previous try would hide that this side needs one too)
        lb.style.setProperty('--dx', '0px');
        let r = lb.getBoundingClientRect();
        const dx = r.left < box.left + 4 ? box.left + 4 - r.left : r.right > box.right - 4 ? box.right - 4 - r.right : 0;
        lb.style.setProperty('--dx', `${dx}px`);
        r = lb.getBoundingClientRect();
        return r;
      };
      let r = place();
      if (r.bottom > box.bottom - 2 || hits(r, pin)) {
        pin.classList.add('above');
        r = place();
        if (r.top < box.top + 2 || hits(r, pin)) {
          pin.classList.remove('above');
          r = place();
          if (r.bottom > box.bottom - 2 || hits(r, pin)) {
            pin.classList.add('nolb');
            continue;
          }
        }
      }
      taken.push({ l: r.left - 3, t: r.top - 2, r: r.right + 3, b: r.bottom + 2, own: null });
    }
  }

  function pulse(id: string) {
    const el = page.querySelector(`[data-pin="${CSS.escape(id)}"]`);
    if (!el) return;
    el.classList.remove('pulse');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('pulse');
    pulseTimers.push(window.setTimeout(() => el.classList.remove('pulse'), 4000));
  }

  function bindSwipe(el: HTMLElement, cb: (dir: 1 | -1) => void) {
    let x0 = 0;
    let y0 = 0;
    el.addEventListener('touchstart', (e) => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) cb(dx < 0 ? 1 : -1);
    });
  }

  // Load the other views and children's thumbnails in the background (not on data saver).
  function preload(e: Entity, imgs: Img[], current: number) {
    if (saveData()) return;
    const run = () => {
      const want = Math.min(window.innerWidth * (window.devicePixelRatio || 1), 1280);
      imgs.forEach((im, i) => {
        if (i !== current) new Image().src = pickSrc(im, want);
      });
      for (const c of e.children) {
        const v = c.views.find((x) => x.image);
        if (v) new Image().src = thumbUrl(v.image!);
      }
    };
    const ric = (window as any).requestIdleCallback as ((cb: () => void) => void) | undefined;
    if (ric) ric(run);
    else setTimeout(run, 400);
  }

  // ---------------- overlays ----------------
  function closeOverlays() {
    host.querySelectorAll<HTMLElement>('.tcv-overlay').forEach((o) => (o.hidden = true));
    $('.tcv-video').innerHTML = '';
  }
  function openOverlay(name: string) {
    closeOverlays();
    $(`[data-ov="${name}"]`).hidden = false;
  }

  function openZoom(im: Img, label: string) {
    openOverlay('zoom');
    $('[data-ov="zoom"] .tcv-ov-head span').textContent = label;
    const box = $('.tcv-zoom');
    const imgEl = box.querySelector('img')!;
    box.classList.remove('big');
    imgEl.src = pickSrc(im, 1280);
    const full = fullUrl(im);
    if (full !== imgEl.src) {
      const hi = new Image();
      hi.onload = () => (imgEl.src = full);
      hi.src = full;
    }
    imgEl.onclick = (ev) => {
      const r = imgEl.getBoundingClientRect();
      const fx = (ev.clientX - r.left) / r.width;
      const fy = (ev.clientY - r.top) / r.height;
      box.classList.toggle('big');
      if (box.classList.contains('big')) {
        box.scrollLeft = fx * imgEl.offsetWidth - box.clientWidth / 2;
        box.scrollTop = fy * imgEl.offsetHeight - box.clientHeight / 2;
      }
    };
  }

  function openVideo() {
    const v = p.wayInVideo;
    if (!v) return;
    openOverlay('video');
    const box = $('.tcv-video');
    if (v.kind === 'youtube') {
      const id = youtubeId(v.url);
      box.innerHTML = id
        ? `<iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`
        : `<p>${esc(t('This video link is not valid.'))}</p>`;
    } else {
      box.innerHTML = `<video controls playsinline autoplay preload="metadata" ${v.poster ? `poster="${esc(v.poster)}"` : ''} src="${esc(v.url)}"></video>`;
    }
    if (v.caption) box.insertAdjacentHTML('beforeend', `<p>${plain(v.caption)}</p>`);
  }

  // search: finds words in the guest's language and in the host's original
  type Hit = { e: Entity; q?: string; title: string; text: string };
  let hits: Hit[] = [];
  function buildSearch() {
    hits = [];
    index.forEach(({ e }) => {
      const o = origIndex.get(e.id)?.e;
      const oText = o && o !== e ? ` ${o.name} ${o.description}` : '';
      if (e.id !== p.root.id) hits.push({ e, title: unkeep(e.name), text: norm(`${e.name} ${e.description} ${e.type}${oText}`) });
      for (const f of e.faqs) {
        const of = o && o !== e ? o.faqs.find((x) => x.id === f.id) : undefined;
        const ofText = of ? ` ${of.question} ${of.answer} ${o!.name}` : '';
        hits.push({ e, q: f.id, title: unkeep(f.question), text: norm(`${f.question} ${f.answer} ${e.name}${ofText}`) });
      }
    });
  }
  /** Searching "wifi", "door", "check-out"…: the answer itself first (with a copy button), before any place. */
  function answers(tokens: string[]): string[] {
    const i = p.info;
    if (!i || !tokens.length) return [];
    const has = (words: string) => {
      const kw = norm(words);
      return tokens.every((x) => kw.includes(x));
    };
    const copy = (v: string, stat: string) => `<button class="tcq-copy" data-copy="${esc(v)}" data-sc="info||${stat}" aria-label="${esc(t('Copy'))}">${I.copy}</button>`;
    const row = (icon: string, label: string, value: string, sub: string, extra = '') =>
      `<li class="tcv-ans"><span class="tcv-chip">${icon}</span><span><small>${esc(label)}</small><b>${value}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${extra}</li>`;
    const out: string[] = [];
    if ((i.wifiName || i.wifiPassword) && has(`wifi wi-fi internet password network wlan mat khau mang ${t('Wi-Fi')} ${t('Password')} ${t('Network')}`)) {
      const v = i.wifiPassword || i.wifiName;
      out.push(row(I.wifi, t('Wi-Fi'), `<span class="mono">${esc(v)}</span>`, i.wifiPassword ? i.wifiName : '', copy(v, 'copy_wifi')));
    }
    if (i.doorCode && has(`door code key lock lockbox pin ma cua khoa chia ${t('Door code')}`))
      out.push(row(I.key, t('Door code'), `<span class="mono">${esc(i.doorCode)}</span>`, '', copy(i.doorCode, 'copy_door')));
    const when = (d: string, tm: string) => [d ? fmtDay(d, opts.locale) : '', tm ? fmtTime(tm, opts.locale) : ''].filter(Boolean).join(' · ');
    if ((i.checkIn || i.checkInDate) && has(`check in checkin arrive arrival time nhan phong gio den ${t('Check-in')}`))
      out.push(row(I.calendar, t('Check-in'), esc(when(i.checkInDate, i.checkIn)), ''));
    if ((i.checkOut || i.checkOutDate) && has(`check out checkout leave departure time tra phong gio di ${t('Check-out')}`))
      out.push(row(I.calendar, t('Check-out'), esc(when(i.checkOutDate, i.checkOut)), ''));
    return out;
  }
  function renderResults() {
    const input = $<HTMLInputElement>('[data-ov="search"] input');
    const tokens = norm(input.value).split(/\s+/).filter(Boolean);
    const list = $('.tcv-results');
    const ans = answers(tokens);
    // best first: the title matches, then questions, then matches only in descriptions/answers
    const score = (h: Hit) => {
      const title = norm(h.title);
      return (tokens.every((t) => title.includes(t)) ? 0 : 2) + (h.q ? 1 : 0);
    };
    const found = tokens.length
      ? hits
          .filter((h) => tokens.every((t) => h.text.includes(t)))
          .map((h, i) => ({ h, s: score(h), i }))
          .sort((a, b) => a.s - b.s || a.i - b.i)
          .map((x) => x.h)
          .slice(0, 50)
      : hits.filter((h) => h.q).slice(0, 50);
    if (tokens.length) opts.onSearch?.(input.value, found.length + ans.length > 0);
    if (!found.length && !ans.length) {
      list.innerHTML = `<li class="none">${esc(t('Nothing found. Please message your host.'))}</li>`;
      return;
    }
    // under each result: where it is (a place: its parents only, its own name is already the title)
    const sub = (h: Hit) => {
      const ids = pathTo(p.root, h.e.id).slice(1, h.q ? undefined : -1);
      return ids.map((id) => unkeep(index.get(id)!.e.name)).join(' › ');
    };
    list.innerHTML =
      ans.join('') +
      found
        .map((h, i) => {
          const s = sub(h);
          return `<li><button data-hit="${i}"><span class="tcv-chip">${h.q ? I.faq : typeIcon(h.e.type)}</span><span><b>${esc(h.title)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span></button></li>`;
        })
        .join('');
    list.querySelectorAll<HTMLElement>('[data-hit]').forEach((b) => {
      b.onclick = () => {
        const h = found[Number(b.dataset.hit)];
        closeOverlays();
        go({ e: h.e.id, q: h.q });
      };
    });
  }

  // ---------------- side tree (always shown on wide screens, a drawer on phones) ----------------
  const expanded = new Set<string>();
  const wide = () => window.matchMedia('(min-width: 900px)').matches;
  function renderTree() {
    // the way to the current place is always open
    for (const id of pathTo(p.root, route.e)) expanded.add(id);
    const walk = (e: Entity, depth: number): string => {
      const open = depth === 0 || expanded.has(e.id);
      const toggle = e.children.length && depth
        ? `<button class="tw${open ? ' open' : ''}" data-tw="${e.id}" aria-label="${open ? '−' : '+'}">${I.next}</button>`
        : '<span class="tw"></span>';
      const row = `<div class="tcv-tree-row ${e.id === route.e ? 'on' : ''}" style="padding-left:${6 + depth * 16}px">${toggle}<button data-go="${e.id}"><span class="ic">${depth ? typeIcon(e.type) : I.home}</span><span class="nm">${plain(depth ? e.name : p.name)}</span>${e.faqs.length ? `<small title="${esc(t('Questions'))}">${e.faqs.length}</small>` : ''}</button></div>`;
      return row + (open ? e.children.map((c) => walk(c, depth + 1)).join('') : '');
    };
    const tree = $('.tcv-tree');
    const top = tree.scrollTop;
    tree.innerHTML = walk(p.root, 0);
    tree.scrollTop = top;
  }
  function setSide(open: boolean) {
    host.classList.toggle('side-open', open);
    if (open) renderTree();
  }

  // ---------------- events (delegated) ----------------
  host.addEventListener('change', (ev) => {
    const box = ev.target as HTMLInputElement;
    if (box.matches?.('[data-stats-toggle]')) opts.statsToggle?.onChange(box.checked);
  });
  host.addEventListener('click', (ev) => {
    const copy = (ev.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (copy && host.contains(copy)) {
      ev.preventDefault();
      ev.stopPropagation();
      void copyText(copy.dataset.copy!).then(() => showCopied(copy, t));
      return;
    }
    const tw = (ev.target as HTMLElement).closest<HTMLElement>('[data-tw]');
    if (tw && host.contains(tw)) {
      const id = tw.dataset.tw!;
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      renderTree();
      return;
    }
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act], [data-go]');
    if (!el || !host.contains(el)) return;
    if (el.dataset.go) {
      const id = el.dataset.go;
      // cards on the page that open a child → zoom-in; breadcrumbs / tree → plain jump
      const down = el.classList.contains('tcv-card') && isChildOfCurrent(id);
      closeOverlays();
      if (el.closest('.tcv-side') && !wide()) setSide(false);
      if (down) void zoomInto(id);
      else go({ e: id });
      return;
    }
    switch (el.dataset.act) {
      case 'lang':
        if (!wide()) setSide(false);
        opts.onLanguage?.();
        break;
      case 'up':
        up();
        break;
      case 'search':
        openOverlay('search');
        renderResults();
        $<HTMLInputElement>('[data-ov="search"] input').focus();
        break;
      case 'tree':
        // phones: open the drawer; wide screens: show / hide the side tree
        if (wide()) host.classList.toggle('side-hidden');
        else setSide(!host.classList.contains('side-open'));
        break;
      case 'side-close':
        setSide(false);
        break;
      case 'video':
        openVideo();
        break;
      case 'where': {
        const cur = index.get(route.e);
        if (cur?.parent) go({ e: cur.parent.id, v: pinnedViewIndex(cur.parent, cur.e.id), hl: cur.e.id });
        break;
      }
      case 'ov-close':
        closeOverlays();
        break;
      case 'close':
        send({ type: 'close' });
        opts.onClose?.();
        break;
    }
  });
  $<HTMLInputElement>('[data-ov="search"] input').addEventListener('input', renderResults);

  buildSearch();
  render();

  return {
    /** Rooms' photos are saved on this phone: say so at the bottom of the side menu. */
    offlineReady() {
      if (host.querySelector('.tcv-offline-ok')) return;
      const side = $('.tcv-side');
      let foot = side.querySelector<HTMLElement>('.tcv-side-foot');
      if (!foot) {
        foot = document.createElement('div');
        foot.className = 'tcv-side-foot';
        side.appendChild(foot);
      }
      foot.insertAdjacentHTML('beforeend', `<p class="tcv-offline-ok">${I.done}<span>${esc(t('Saved for offline use'))}</span></p>`);
    },
    /** Open a place (and one of its questions), e.g. from the FAQ tab. */
    goTo(entityId: string, faqId?: string) {
      closeOverlays();
      setSide(false);
      if (index.has(entityId)) go({ e: entityId, q: faqId });
    },
    /** New data (e.g. host saved): keep the guest where they are if possible. */
    update(next: Property, original?: Property) {
      p = next;
      orig = original ?? next;
      index = indexTree(p.root);
      origIndex = indexTree(orig.root);
      buildSearch();
      render();
    },
    destroy() {
      window.removeEventListener('popstate', onPop);
      labelObserver?.disconnect();
      host.innerHTML = '';
      host.classList.remove('tcv');
    },
  };
}
