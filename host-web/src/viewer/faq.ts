// Guest "FAQ" tab: every question of the stay in one place, grouped by place,
// with the host's pinned questions first (Wi-Fi password, hot water…) and a search box.
import type { Entity, Property } from '../../../shared/types';
import { I, typeIcon } from './icons';
import { showCopied } from './quickInfo';
import { indexTree, pathTo, walk } from '../../../shared/tree';
import { KEEP_RE, searchNorm, unkeep, type T } from '../../../shared/i18n';

interface Options {
  t: T;
  /** the stay as the host wrote it (search finds both wordings) */
  original?: Property;
  /** "Show on the photo": open this place on the Home tab */
  onShow: (entityId: string, faqId: string) => void;
  /** "Ask the host" (null: requests are turned off) */
  onAsk: (() => void) | null;
  /** locale for times */
  locale?: string;
  /** statistics: what the guest searched for, and whether something was found */
  onSearch?: (text: string, found: boolean) => void;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const norm = searchNorm;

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

export function mountFaq(host: HTMLElement, initial: Property, opts: Options) {
  let p = initial;
  let orig = opts.original ?? initial;
  let query = '';
  const { t } = opts;

  host.innerHTML = `<div class="tcf">
      <header class="tcf-head">
        <h1>${esc(t('FAQ'))}</h1>
        <label class="tcv-field tcf-search">${I.search}<input type="search" placeholder="${esc(t('Search questions…'))}" autocomplete="off"></label>
      </header>
      <div class="tcf-body"></div>
    </div>`;
  const body = host.querySelector<HTMLElement>('.tcf-body')!;
  const input = host.querySelector<HTMLInputElement>('input')!;

  function render() {
    const index = indexTree(p.root);
    const origIndex = indexTree(orig.root);
    const where = (e: Entity) =>
      e.id === p.root.id
        ? t('General')
        : pathTo(p.root, e.id)
            .slice(1)
            .map((id) => unkeep(index.get(id)!.e.name))
            .join(' › ');
    const tokens = norm(query).split(/\s+/).filter(Boolean);
    const matches = (e: Entity, f: Entity['faqs'][number]) => {
      if (!tokens.length) return true;
      const o = origIndex.get(e.id)?.e.faqs.find((x) => x.id === f.id);
      const text = norm(`${f.question} ${f.answer} ${e.name} ${o ? `${o.question} ${o.answer}` : ''}`);
      return tokens.every((x) => text.includes(x));
    };
    /** Where a question sits under its area ("TV", "Fridge › Temperature dial"); empty for the area itself. */
    const sub = (e: Entity, areaId: string) => {
      const ids = pathTo(p.root, e.id);
      const from = ids.indexOf(areaId);
      return ids
        .slice(from + 1)
        .map((id) => unkeep(index.get(id)!.e.name))
        .join(' › ');
    };
    const item = (e: Entity, f: Entity['faqs'][number], caption: string) => `
      <details class="tcf-q" data-sv="faq|${f.id}|view" data-so="faq|${f.id}|open">
        <summary><span class="tx">${esc(unkeep(f.question))}${caption && tokens.length ? `<small>${esc(caption)}</small>` : ''}</span>${I.down}</summary>
        <div class="tcf-a">${rich(f.answer, t)}</div>
        ${e.id !== p.root.id ? `<button class="tcf-show" data-show="${e.id}" data-faq="${f.id}" data-sc="faq|${f.id}|show">${I.pin}${esc(t('Show on the photo'))}</button>` : ''}
      </details>`;

    // Wi-Fi, door code and dates are on Home (the FAQ tab starts with the questions)
    let html = '';
    // house rules (no pets, no parties…): right after the quick info; a search shows the matching ones
    const rules = (p.houseRules ?? [])
      .map((r, i) => ({ r, o: orig.houseRules?.[i] ?? '' }))
      .filter(({ r }) => r.trim())
      .filter(({ r, o }) => !tokens.length || tokens.every((x) => norm(`${r} ${o}`).includes(x)));
    let count = rules.length;
    /** One folded group: icon, name, count; open while searching (or when asked). */
    const group = (cls: string, icon: string, name: string, n: number, inner: string, open = false) =>
      `<details class="tcf-group ${cls}"${open || tokens.length ? ' open' : ''}><summary><span class="tcv-chip">${icon}</span><span class="nm">${esc(name)}</span><small>${n}</small>${I.down}</summary><div class="tcf-list">${inner}</div></details>`;
    if (rules.length)
      html += group('tcf-rules', I.rules, t('House rules'), rules.length, `<ul>${rules.map(({ r }) => `<li>${I.ban}<span>${rich(r, t)}</span></li>`).join('')}</ul>`);
    // good to know (power sockets, money, Grab…): after the house rules
    const tips = (p.tips ?? [])
      .map((x, i) => ({ x, o: orig.tips?.[i] }))
      .filter(({ x }) => x.title.trim() || x.text.trim())
      .filter(({ x, o }) => !tokens.length || tokens.every((k) => norm(`${x.title} ${x.text} ${o?.title ?? ''} ${o?.text ?? ''}`).includes(k)));
    count += tips.length;
    if (tips.length)
      html += group(
        'tcf-tips',
        I.tip,
        t('Good to know'),
        tips.length,
        tips
          .map(
            ({ x }) => `<details class="tcf-q"${tokens.length ? ' open' : ''}>
            <summary><span class="tx">${esc(unkeep(x.title || x.text.slice(0, 60)))}</span>${I.down}</summary>
            <div class="tcf-a">${rich(x.text, t)}</div>
          </details>`,
          )
          .join(''),
      );
    const pinned: string[] = [];
    // one group per area: the house itself ("General"), then each room / place right under the house
    const groups = new Map<string, { area: Entity; items: string[] }>();
    walk(p.root, (e) => {
      const list = e.faqs.filter((f) => f.question.trim() && matches(e, f));
      if (!list.length) return;
      count += list.length;
      const ids = pathTo(p.root, e.id);
      const area = index.get(ids[1] ?? ids[0])!.e;
      for (const f of list) if (f.pinned && !tokens.length) pinned.push(item(e, f, e.id === p.root.id ? '' : where(e)));
      const rest = tokens.length ? list : list.filter((f) => !f.pinned);
      if (!rest.length) return;
      const g = groups.get(area.id) ?? { area, items: [] };
      groups.set(area.id, g);
      for (const f of rest) g.items.push(item(e, f, sub(e, area.id)));
    });
    // the host's starred questions first and open; every area folded with its count
    if (pinned.length) html += group('tcf-pinned', I.star, t('Common questions'), pinned.length, pinned.join(''), true);
    for (const { area, items } of groups.values()) {
      const isHouse = area.id === p.root.id;
      html += group('', isHouse ? I.home : typeIcon(area.type), isHouse ? t('General') : unkeep(area.name), items.length, items.join(''));
    }
    if (tokens.length) opts.onSearch?.(query, count > 0);
    if (!count) html += `<p class="tcf-none">${esc(t(tokens.length ? 'Nothing found.' : 'No questions yet.'))}</p>`;
    if (opts.onAsk) html += `<div class="tcf-ask"><p>${esc(t('Can’t find the answer?'))}</p><button data-ask>${I.chat}${esc(t('Ask the host'))}</button></div>`;
    body.innerHTML = html;
  }

  input.addEventListener('input', () => {
    query = input.value;
    render();
  });
  host.addEventListener('click', (ev) => {
    const el = ev.target as HTMLElement;
    const copy = el.closest<HTMLElement>('[data-copy]');
    if (copy) {
      ev.preventDefault();
      void navigator.clipboard?.writeText(copy.dataset.copy!).catch(() => {});
      showCopied(copy, t);
      return;
    }
    const show = el.closest<HTMLElement>('[data-show]');
    if (show) return opts.onShow(show.dataset.show!, show.dataset.faq!);
    if (el.closest('[data-ask]')) opts.onAsk?.();
  });

  render();
  return {
    update(next: Property, original?: Property) {
      p = next;
      orig = original ?? next;
      render();
    },
    destroy() {
      host.innerHTML = '';
    },
  };
}
