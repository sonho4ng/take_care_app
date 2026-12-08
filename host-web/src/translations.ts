// Editor: "🌐 Translations" panel. The stay is machine-translated into the guest languages
// only for texts that are new or changed, 30 s after the host stops editing (or on leaving / "Translate now").
// The host can replace any machine translation with their own.
import type { Property } from '../../shared/types';
import { LANGS } from '../../shared/i18n';
import { collectTexts } from '../../supabase/functions/_shared/stayText';
import { listTranslations, saveOverrides, translateStay, type TranslationRow } from './cloud';
import { esc } from './ui';
import { t } from './i18n';
import { openPreview } from './editor';
import { H, sectionHead } from './hicons';
import { alertBox } from './dialog';

const IDLE_MS = 30_000;

let propertyId: string | null = null;
let property: Property | null = null;
let rows: TranslationRow[] = [];
let loaded = false;
let busy = false;
let timer = 0;
let lastError = '';
let limited = false;
let placeholder = false;
let open = false;
let editLang = '';
let filter = '';

const targets = () => LANGS.filter((l) => l.code !== (property?.lang ?? 'en'));
const rowOf = (lang: string) => rows.find((r) => r.lang === lang);

/** Texts not translated yet into some language. */
function pendingCount(): number {
  if (!property) return 0;
  const texts = collectTexts(property);
  let n = 0;
  for (const l of targets()) {
    const r = rowOf(l.code);
    n = Math.max(n, texts.filter((x) => !(r && x in r.strings)).length);
  }
  return n;
}

export async function openTranslations(id: string, p: Property) {
  clearTimeout(timer);
  propertyId = id;
  property = p;
  rows = [];
  loaded = false;
  lastError = '';
  editLang = '';
  try {
    rows = await listTranslations(id);
  } catch {
    // database not updated yet: the panel says so when "Translate now" fails
  }
  loaded = true;
  if (propertyId !== id) return;
  refreshPanel();
  if (pendingCount()) schedule();
}

/** After each save: translate the changes once the host has stopped editing for a while. */
export function textsChanged(p: Property) {
  property = p;
  if (!loaded) return;
  if (pendingCount()) schedule();
  refreshPanel();
}

function schedule() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void translateNow(), IDLE_MS);
}

/** Leaving the editor: translate what changed now (in the background). */
export function closeTranslations() {
  clearTimeout(timer);
  if (propertyId && loaded && pendingCount()) void translateNow();
  propertyId = null;
}

async function translateNow(flush?: () => Promise<void>) {
  const id = propertyId;
  if (!id || busy) return;
  clearTimeout(timer);
  busy = true;
  lastError = '';
  refreshPanel();
  try {
    if (flush) await flush();
    const res = await translateStay(id);
    limited = !!res.limited;
    placeholder = !!res.placeholder;
    if (propertyId === id) rows = await listTranslations(id);
  } catch (e) {
    lastError = (e as Error).message;
  } finally {
    busy = false;
    refreshPanel();
  }
}

/** Translations shown in the guest preview for a language (machine + the host's own). */
export function previewTranslations(lang: string): Record<string, string> {
  const r = rowOf(lang);
  return r ? { ...r.strings, ...r.overrides } : {};
}

// ---------------- panel ----------------
export function translationsHtml(): string {
  if (!property) return '';
  const texts = collectTexts(property);
  const status = targets()
    .map((l) => {
      const r = rowOf(l.code);
      const missing = texts.filter((x) => !(r && x in r.strings)).length;
      const mark = busy ? H.waiting : missing ? (limited || placeholder ? H.alert : H.clock) : H.check;
      const note = missing ? (placeholder ? t('not connected yet') : limited ? t('monthly limit reached') : t('{n} new', { n: missing })) : t('up to date');
      return `<li><span class="tr-mark${missing ? '' : ' ok'}">${mark}</span> <b>${esc(l.name)}</b> <small class="muted">${esc(note)}</small>
        <button class="small" data-tr-preview="${l.code}" title="${esc(t('Preview in this language'))}">${H.eye}</button>
        <button class="small" data-tr-edit="${l.code}" title="${esc(t('Edit translations'))}">${H.edit}</button></li>`;
    })
    .join('');
  return `<details class="settings" id="tr-settings"${open ? ' open' : ''}>
    <summary>${sectionHead(H.translate, t('Translations'))}</summary>
    <p class="muted">${t('Guests choose their language. New or changed text is translated automatically about 30 seconds after you stop typing.')}</p>
    ${placeholder ? `<p class="msg warn">${t('Machine translation is not connected yet: guests see your text as you wrote it.')}</p>` : ''}
    ${limited ? `<p class="msg warn">${t('This month’s free translation limit is reached. New text is shown as you wrote it until next month.')}</p>` : ''}
    ${lastError ? `<p class="msg err">${esc(lastError)}</p>` : ''}
    <ul class="tr-list">${status}</ul>
    <button class="small" id="tr-now" ${busy ? 'disabled' : ''}>${busy ? t('Translating…') : t('Translate now')}</button>
    ${editLang ? overridesHtml(texts) : ''}
  </details>`;
}

function overridesHtml(texts: string[]): string {
  const r = rowOf(editLang);
  const name = LANGS.find((l) => l.code === editLang)?.name ?? editLang;
  const f = filter.trim().toLowerCase();
  const shown = texts.filter((x) => !f || x.toLowerCase().includes(f)).slice(0, 80);
  return `<div class="tr-edit">
    <div class="row"><b>${esc(name)}</b><button class="small icon-btn" data-tr-close>${H.close}</button></div>
    <p class="muted small">${t('Change a translation if it is not right. Yours is kept until you change the original text.')}</p>
    <input id="tr-filter" placeholder="${esc(t('Find…'))}" value="${esc(filter)}">
    ${shown
      .map((x, i) => {
        const own = r?.overrides[x];
        return `<div class="tr-item ${own !== undefined ? 'own' : ''}">
          <small>${esc(x)}</small>
          <textarea rows="1" data-tr-i="${i}" placeholder="${esc(r?.strings[x] ?? t('(not translated yet)'))}">${esc(own ?? '')}</textarea>
        </div>`;
      })
      .join('')}
  </div>`;
}

let flushFn: (() => Promise<void>) | undefined;

function refreshPanel() {
  const el = document.getElementById('tr-settings');
  if (!el) return;
  const focused = document.activeElement as HTMLElement | null;
  const keepFilter = focused?.id === 'tr-filter';
  const wrap = document.createElement('div');
  wrap.innerHTML = translationsHtml();
  const next = wrap.firstElementChild;
  if (!next) return;
  el.replaceWith(next);
  bindTranslations(next.parentElement!, flushFn);
  if (keepFilter) {
    const f = document.getElementById('tr-filter') as HTMLInputElement;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
  }
}

export function bindTranslations(root: HTMLElement, flush?: () => Promise<void>) {
  flushFn = flush;
  const box = root.querySelector<HTMLDetailsElement>('#tr-settings');
  if (!box) return;
  box.ontoggle = () => (open = box.open);
  box.querySelector<HTMLElement>('#tr-now')!.onclick = () => void translateNow(flush);
  box.querySelectorAll<HTMLElement>('[data-tr-preview]').forEach((b) => {
    b.onclick = async () => {
      await flush?.();
      openPreview(b.dataset.trPreview!);
    };
  });
  box.querySelectorAll<HTMLElement>('[data-tr-edit]').forEach((b) => {
    b.onclick = () => {
      editLang = editLang === b.dataset.trEdit ? '' : b.dataset.trEdit!;
      filter = '';
      refreshPanel();
    };
  });
  const close = box.querySelector<HTMLElement>('[data-tr-close]');
  if (close)
    close.onclick = () => {
      editLang = '';
      refreshPanel();
    };
  const f = box.querySelector<HTMLInputElement>('#tr-filter');
  if (f)
    f.oninput = () => {
      filter = f.value;
      refreshPanel();
    };
  if (!editLang || !property) return;
  const texts = collectTexts(property).filter((x) => !filter.trim() || x.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 80);
  box.querySelectorAll<HTMLTextAreaElement>('[data-tr-i]').forEach((ta) => {
    const src = texts[Number(ta.dataset.trI)];
    ta.onchange = async () => {
      if (!propertyId) return;
      const lang = editLang;
      const r = rowOf(lang);
      const overrides = { ...(r?.overrides ?? {}) };
      const v = ta.value.trim();
      if (v) overrides[src] = v;
      else delete overrides[src];
      try {
        await saveOverrides(propertyId, lang, overrides, !!r);
        if (r) r.overrides = overrides;
        else rows.push({ lang, strings: {}, overrides, missing: 0, updated_at: '' });
        ta.parentElement!.classList.toggle('own', !!v);
      } catch (e) {
        void alertBox((e as Error).message);
      }
    };
  });
}
