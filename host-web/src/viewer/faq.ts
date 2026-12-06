// Guest "FAQ" tab: every question of the stay in one place, grouped by place,
// with the host's pinned questions first (Wi-Fi password, hot water…) and a search box.
import type { Entity, Property } from '../../../shared/types';
import { iconOf } from '../../../shared/templates';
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
      <div class="tcf-search"><input type="search" placeholder="${esc(t('Search questions…'))}" autocomplete="off"></div>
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
    const item = (e: Entity, f: Entity['faqs'][number], showWhere: boolean) => `
      <details class="tcf-q">
        <summary>${esc(unkeep(f.question))}${showWhere ? `<small>${iconOf(e.type)} ${esc(where(e))}</small>` : ''}</summary>
        <div class="tcf-a">${rich(f.answer, t)}</div>
        ${e.id !== p.root.id ? `<button class="tcf-show" data-show="${e.id}" data-faq="${f.id}">📍 ${esc(t('Show on the photo'))}</button>` : ''}
      </details>`;

    let html = '';
    const pinned: string[] = [];
    const groups: string[] = [];
    let count = 0;
    walk(p.root, (e) => {
      const list = e.faqs.filter((f) => f.question.trim() && matches(e, f));
      if (!list.length) return;
      count += list.length;
      for (const f of list) if (f.pinned && !tokens.length) pinned.push(item(e, f, true));
      const rest = tokens.length ? list : list.filter((f) => !f.pinned);
      if (rest.length)
        groups.push(`<section class="tcf-group"><h2>${e.id === p.root.id ? '🏠' : iconOf(e.type)} ${esc(where(e))}</h2>${rest.map((f) => item(e, f, false)).join('')}</section>`);
    });
    if (pinned.length) html += `<section class="tcf-group tcf-pinned"><h2>⭐ ${esc(t('Common questions'))}</h2>${pinned.join('')}</section>`;
    html += groups.join('');
    if (!count) html += `<p class="tcf-none">${esc(t(tokens.length ? 'Nothing found.' : 'No questions yet.'))}</p>`;
    if (opts.onAsk) html += `<div class="tcf-ask"><p>${esc(t('Can’t find the answer?'))}</p><button data-ask>💬 ${esc(t('Ask the host'))}</button></div>`;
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
      copy.textContent = t('Copied');
      setTimeout(() => (copy.textContent = t('Copy')), 1500);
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
