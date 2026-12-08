// "📊 Statistics": what guests look at and tap, so the host sees what stands out and what is ignored.
// Numbers are totals only (each phone counts once per item per day; see 20261212000000_stats.sql).
import type { Entity, NearbyKind } from '../../shared/types';
import { LANGS } from '../../shared/i18n';
import { walk } from '../../shared/tree';
import { hostStats, requestTitlesSince, type PropertyRow, type RequestStat, type StatsResult } from './cloud';
import { $, esc } from './ui';
import { H, NEARBY_ICON } from './hicons';
import { hostLang, t } from './i18n';

// "Stands out" / "ignored": provisional thresholds, easy to change.
const MIN_VIEWS = 20; // below this: not enough data yet
const HIGH = 0.2; // ≥ 20 % of the guests who saw it tapped it
const LOW = 0.05; // < 5 %

const KIND_ICON = NEARBY_ICON;
const PERIODS = [7, 30, 90];

interface Opts {
  rows: PropertyRow[];
  /** null: all stays */
  propertyId: string | null;
  /** "+ Add a question" next to a search that found nothing */
  onAddFaq?: (propertyId: string, question: string) => void;
}

let opts: Opts;
let period = 30;
let propertyId: string | null = null;
let data: { stats: StatsResult; requests: RequestStat[] } | null = null;
let error = '';
let loadSeq = 0;

const card = () => $('stats-card');

export function openStats(o: Opts) {
  opts = o;
  propertyId = o.propertyId;
  $('stats').hidden = false;
  void load();
}

function sinceDay(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - (days - 1));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function load() {
  const seq = ++loadSeq;
  data = null;
  error = '';
  render();
  try {
    const since = sinceDay(period);
    const [stats, requests] = await Promise.all([hostStats(propertyId, since), requestTitlesSince(propertyId, since).catch(() => [])]);
    if (seq !== loadSeq) return;
    data = { stats, requests };
  } catch (e) {
    if (seq !== loadSeq) return;
    error = (e as Error).message;
  }
  render();
}

// ---------- numbers ----------
type Count = Record<string, number>; // event → count
/** totals per "kind|id" (summed over the stays shown) */
function totals(s: StatsResult) {
  const m = new Map<string, Count>();
  for (const x of s.totals) {
    const key = `${x.k}|${x.i}`;
    const c = m.get(key) ?? {};
    c[x.e] = (c[x.e] ?? 0) + x.n;
    m.set(key, c);
  }
  return m;
}
/** search misses keep their stay (so a question can be added to that stay) */
function misses(s: StatsResult) {
  const m = new Map<string, { term: string; p: string; n: number }>();
  for (const x of s.totals)
    if (x.k === 'search') {
      const key = `${x.p}|${x.i}`;
      const v = m.get(key) ?? { term: x.i, p: x.p, n: 0 };
      v.n += x.n;
      m.set(key, v);
    }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

const pct = (r: number) => `${Math.round(r * 100)}%`;
function label(views: number, clicks: number): string {
  if (views < MIN_VIEWS) return `<span class="st-tag none">${esc(t('Not enough data'))}</span>`;
  const r = clicks / views;
  if (r >= HIGH) return `<span class="st-tag hot">${H.star}${esc(t('Stands out'))}</span>`;
  if (r < LOW) return `<span class="st-tag cold">${H.ignored}${esc(t('Ignored'))}</span>`;
  return '';
}
const rate = (views: number, clicks: number) => (views ? pct(Math.min(1, clicks / views)) : '—');

// ---------- render ----------
function render() {
  const rows = opts.rows;
  const shown = propertyId ? rows.filter((r) => r.id === propertyId) : rows;
  const head = `
    <button type="button" class="modal-x" data-st-close title="${esc(t('Close'))}">${H.close}</button>
    <h2>${t('Statistics')}</h2>
    <p class="muted small">${esc(t('Each phone counts once per item per day, so the numbers are close to the number of guests. Your own preview and the demo are not counted.'))}</p>
    <div class="row wrap st-filters">
      <select id="st-stay"><option value="">${esc(t('All stays'))}</option>${rows
        .map((r) => `<option value="${r.id}" ${r.id === propertyId ? 'selected' : ''}>${esc(r.data.name || r.code)}</option>`)
        .join('')}</select>
      <div class="seg">${PERIODS.map((d) => `<button data-days="${d}" class="${d === period ? 'active' : ''}">${esc(t('{n} days', { n: d }))}</button>`).join('')}</div>
      <button id="st-csv" class="small" ${data ? '' : 'disabled'}>⬇ ${t('Export CSV')}</button>
    </div>`;

  let body = '';
  if (error) body = `<p class="msg err">${esc(error)}</p>`;
  else if (!data) body = `<p class="muted">${t('Loading…')}</p>`;
  else body = sections(shown, data);

  card().innerHTML = head + body;
  card().querySelector<HTMLElement>('[data-st-close]')!.onclick = () => ($('stats').hidden = true);
  $<HTMLSelectElement>('st-stay').onchange = (e) => {
    propertyId = (e.target as HTMLSelectElement).value || null;
    void load();
  };
  card().querySelectorAll<HTMLElement>('[data-days]').forEach((b) => {
    b.onclick = () => {
      period = Number(b.dataset.days);
      void load();
    };
  });
  $('st-csv').onclick = () => data && exportCsv(shown, data);
  card().querySelectorAll<HTMLElement>('[data-add-faq]').forEach((b) => {
    b.onclick = () => {
      $('stats').hidden = true;
      opts.onAddFaq?.(b.dataset.p!, b.dataset.addFaq!);
    };
  });
}

function sections(shown: PropertyRow[], d: NonNullable<typeof data>): string {
  const tot = totals(d.stats);
  const get = (k: string, i: string) => tot.get(`${k}|${i}`) ?? {};
  const many = shown.length > 1;
  const stayName = (r: PropertyRow) => r.data.name || r.code;
  let html = '';

  // 1. overview
  let opens = 0;
  let viaBooking = 0;
  const byLang = new Map<string, number>();
  for (const x of d.stats.totals)
    if (x.k === 'open') {
      opens += x.n;
      if (x.e === 'booking') viaBooking += x.n;
      byLang.set(x.i, (byLang.get(x.i) ?? 0) + x.n);
    }
  const info = get('info', '');
  const tile = (n: number, text: string) => `<div class="st-tile"><b>${n}</b><span>${esc(text)}</span></div>`;
  html += `<h3>${t('Summary')}</h3>
    <div class="st-tiles">
      ${tile(opens, t('Guide opened'))}
      ${tile(viaBooking, t('…with a guest’s personal link'))}
      ${tile(info.copy_wifi ?? 0, t('Copied the Wi-Fi'))}
      ${tile(info.copy_door ?? 0, t('Copied the door code'))}
      ${tile((info.call_host ?? 0) + (info.zalo_host ?? 0), t('Called you / Zalo'))}
      ${info.email_host || info.social_host ? tile((info.email_host ?? 0) + (info.social_host ?? 0), t('E-mail / social links')) : ''}
      ${info.map_house ? tile(info.map_house, t('Opened the house map')) : ''}
      ${info.review_link ? tile(info.review_link, t('Opened a review link')) : ''}
      ${tile(get('video', '').open ?? 0, t('Watched the way-in video'))}
    </div>
    ${chart(d.stats.daily)}
    ${byLang.size ? `<p class="muted small">${esc(t('Guest languages'))}: ${[...byLang.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([l, n]) => `${esc(LANGS.find((x) => x.code === l)?.name ?? l)} ${n}`)
      .join(' · ')}</p>` : ''}`;

  // 2. nearby (a place shared by several stays is one row with the totals of all of them)
  const places = new Map<string, { name: string; kind: NearbyKind; stays: string[] }>();
  for (const r of shown)
    for (const n of r.data.nearby ?? []) {
      const p = places.get(n.id) ?? { name: n.name, kind: n.kind, stays: [] };
      p.stays.push(stayName(r));
      places.set(n.id, p);
    }
  if (places.size) {
    const list = [...places.entries()]
      .map(([id, p]) => {
        const c = get('nearby', id);
        const views = c.view ?? 0;
        const clicks = (c.directions ?? 0) + (c.call ?? 0) + (c.website ?? 0) + (c.book ?? 0);
        return { id, p, views, dir: c.directions ?? 0, call: c.call ?? 0, web: c.website ?? 0, book: c.book ?? 0, clicks };
      })
      .sort((a, b) => b.clicks - a.clicks || b.views - a.views);
    html += `<h3>${t('Nearby')}</h3>
      <table class="st-table"><thead><tr><th>${t('Place')}</th><th>${t('Seen')}</th><th>${t('Directions')}</th><th>${t('Call')}</th><th>${t('Website')}</th><th>${t('Book')}</th><th>${t('Rate')}</th><th></th></tr></thead><tbody>
      ${list
        .map(
          (x) => `<tr><td><span class="inl">${KIND_ICON[x.p.kind]}</span>${esc(x.p.name || t('New place'))}${many ? `<small>${esc(x.p.stays.join(', '))}</small>` : ''}</td>
            <td>${x.views}</td><td>${x.dir}</td><td>${x.call}</td><td>${x.web}</td><td>${x.book}</td><td>${rate(x.views, x.clicks)}</td><td>${label(x.views, x.clicks)}</td></tr>`,
        )
        .join('')}</tbody></table>`;
  }

  // 3. rooms, amenities, objects
  const ents: { e: Entity; stay: string }[] = [];
  const faqs: { q: string; pinned: boolean; id: string; stay: string; where: string }[] = [];
  for (const r of shown)
    walk(r.data.root, (e, _parent, depth) => {
      if (depth) ents.push({ e, stay: stayName(r) });
      for (const f of e.faqs) if (f.question.trim()) faqs.push({ q: f.question, pinned: !!f.pinned, id: f.id, stay: stayName(r), where: depth ? e.name : '' });
    });
  if (ents.length) {
    const list = ents
      .map((x) => {
        const c = get('entity', x.e.id);
        return { ...x, views: c.view ?? 0, opens: c.open ?? 0 };
      })
      .sort((a, b) => b.opens - a.opens || b.views - a.views);
    html += `<h3>${t('Rooms, amenities and objects')}</h3>
      <p class="muted small">${esc(t('Often opened: guests need it (or find it hard to use). Seen but never opened: maybe not interesting, or the name is unclear.'))}</p>
      <table class="st-table"><thead><tr><th>${t('Item')}</th><th>${t('Seen')}</th><th>${t('Opened')}</th><th>${t('Rate')}</th><th></th></tr></thead><tbody>
      ${list
        .map(
          (x) => `<tr><td>${esc(x.e.name)}${many ? `<small>${esc(x.stay)}</small>` : ''}</td><td>${x.views}</td><td>${x.opens}</td><td>${rate(x.views, x.opens)}</td><td>${label(x.views, x.opens)}</td></tr>`,
        )
        .join('')}</tbody></table>`;
  }

  // 4. questions
  if (faqs.length) {
    const list = faqs
      .map((x) => {
        const c = get('faq', x.id);
        return { ...x, views: c.view ?? 0, opens: c.open ?? 0, show: c.show ?? 0 };
      })
      .sort((a, b) => b.opens - a.opens || b.views - a.views);
    const tip = list.filter((x) => x.opens >= 3 && !x.pinned).slice(0, 3);
    html += `<h3>${t('Questions')}</h3>
      ${tip.length ? `<p class="muted small"><span class="inl">${H.tip}</span>${esc(t('Often opened but not pinned: pin them to the top of the FAQ, or put the answer in Quick info.'))} ${tip.map((x) => `“${esc(x.q)}”`).join(', ')}</p>` : ''}
      <table class="st-table"><thead><tr><th>${t('Question')}</th><th>${t('Seen')}</th><th>${t('Opened')}</th><th>${t('Show on the photo')}</th><th></th></tr></thead><tbody>
      ${list
        .map(
          (x) => `<tr><td>${x.pinned ? `<span class="inl star">${H.star}</span>` : ''}${esc(x.q)}<small>${esc([many ? x.stay : '', x.where].filter(Boolean).join(' · '))}</small></td><td>${x.views}</td><td>${x.opens}</td><td>${x.show}</td><td>${label(x.views, x.opens)}</td></tr>`,
        )
        .join('')}</tbody></table>`;
  }

  // 5. searched for, found nothing
  const miss = misses(d.stats);
  const nameOf = (id: string) => shown.find((r) => r.id === id)?.data.name ?? '';
  html += `<h3>${t('Searched for, found nothing')}</h3>
    ${
      miss.length
        ? `<p class="muted small">${esc(t('Guests looked for these words and found no answer. Add a question or a description that uses them.'))}</p>
      <table class="st-table"><thead><tr><th>${t('Words')}</th><th>${t('Times')}</th><th></th></tr></thead><tbody>
      ${miss
        .slice(0, 50)
        .map(
          (x) => `<tr><td>${esc(x.term)}${many ? `<small>${esc(nameOf(x.p))}</small>` : ''}</td><td>${x.n}</td>
            <td>${opts.onAddFaq ? `<button class="small" data-add-faq="${esc(x.term)}" data-p="${x.p}">${t('+ Question')}</button>` : ''}</td></tr>`,
        )
        .join('')}</tbody></table>`
        : `<p class="muted">${t('Nothing yet.')}</p>`
    }`;

  // 6. response: how fast requests were seen and done, and what guests said afterwards
  const timed = d.requests.filter((r) => r.created_at);
  if (timed.length) {
    const avgMin = (list: RequestStat[], key: 'seen_at' | 'done_at') => {
      const xs = list.filter((r) => r[key]).map((r) => (Date.parse(r[key]!) - Date.parse(r.created_at!)) / 60000);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    const fmt = (m: number | null) => (m == null ? '—' : m < 60 ? t('{n} min', { n: Math.round(m) }) : `${(m / 60).toFixed(1)} h`);
    const answered = timed.filter((r) => r.guest_ok != null);
    const ok = answered.filter((r) => r.guest_ok).length;
    const problems = timed.filter((r) => r.urgent);
    html += `<h3>${t('Response')}</h3>
      <div class="st-tiles">
        <div class="st-tile"><b>${fmt(avgMin(timed, 'seen_at'))}</b><span>${esc(t('Average time until you saw a request'))}</span></div>
        <div class="st-tile"><b>${fmt(avgMin(timed, 'done_at'))}</b><span>${esc(t('Average time until done'))}</span></div>
        ${problems.length ? `<div class="st-tile"><b>${fmt(avgMin(problems, 'seen_at'))} · ${fmt(avgMin(problems, 'done_at'))}</b><span>${esc(t('Problems'))}</span></div>` : ''}
        <div class="st-tile"><b>${answered.length ? pct(ok / answered.length) : '—'}</b><span>${esc(t('Guests who confirmed it was OK'))}</span></div>
        <div class="st-tile"><b>${answered.length - ok}</b><span>${esc(t('Reopened (“still not working”)'))}</span></div>
      </div>`;
  }

  // 7. requests
  const req = new Map<string, number>();
  for (const r of d.requests) req.set(r.title, (req.get(r.title) ?? 0) + 1);
  if (req.size)
    html += `<h3>${t('Requests')}</h3>
      <table class="st-table"><tbody>${[...req.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([title, n]) => `<tr><td>${esc(title)}</td><td>${n}</td></tr>`)
        .join('')}</tbody></table>`;

  html += `<p class="muted small">${esc(t('Labels: “Stands out” = at least {high} of the guests who saw it tapped it · “Ignored” = less than {low} · needs at least {n} guests who saw it.', { high: pct(HIGH), low: pct(LOW), n: MIN_VIEWS }))}</p>`;
  return html;
}

/** Opens per day as small bars. */
function chart(daily: StatsResult['daily']): string {
  const by = new Map(daily.map((x) => [x.d, x.n]));
  const days: { d: string; n: number }[] = [];
  for (let i = period - 1; i >= 0; i--) {
    const day = new Date();
    day.setDate(day.getDate() - i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    days.push({ d: key, n: by.get(key) ?? 0 });
  }
  const max = Math.max(1, ...days.map((x) => x.n));
  const locale = hostLang() === 'vi' ? 'vi-VN' : 'en-GB';
  const fmt = (s: string) => new Date(s + 'T00:00').toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return `<div class="st-chart" aria-label="${esc(t('Guide opened per day'))}">${days
    .map((x) => `<i style="height:${Math.max(2, (x.n / max) * 100)}%" title="${esc(fmt(x.d))}: ${x.n}"${x.n ? '' : ' class="z"'}></i>`)
    .join('')}</div>
    <div class="st-axis"><span>${esc(fmt(days[0].d))}</span><span>${esc(fmt(days[days.length - 1].d))}</span></div>`;
}

function exportCsv(shown: PropertyRow[], d: NonNullable<typeof data>) {
  const names = new Map<string, string>(); // "kind|id" → name
  const stayOf = new Map(shown.map((r) => [r.id, r.data.name || r.code]));
  for (const r of shown) {
    for (const n of r.data.nearby ?? []) names.set(`nearby|${n.id}`, n.name);
    walk(r.data.root, (e: Entity) => {
      names.set(`entity|${e.id}`, e.name);
      for (const f of e.faqs) names.set(`faq|${f.id}`, f.question);
    });
  }
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['stay', 'section', 'item', 'event', 'count'].join(',')];
  for (const x of d.stats.totals) {
    const item = x.k === 'open' || x.k === 'search' ? x.i : names.get(`${x.k}|${x.i}`) ?? x.i;
    lines.push([stayOf.get(x.p), x.k, item, x.e, x.n].map(cell).join(','));
  }
  const req = new Map<string, number>();
  for (const r of d.requests) req.set(`${r.property_id}|${r.title}`, (req.get(`${r.property_id}|${r.title}`) ?? 0) + 1);
  for (const [k, n] of req) {
    const [p, title] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
    lines.push([stayOf.get(p), 'request', title, 'sent', n].map(cell).join(','));
  }
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `take-care-stats-${sinceDay(period)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

