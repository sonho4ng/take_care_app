// Host site language: English or Vietnamese (chosen once, kept in the account and on this device).
// t('English text') → Vietnamese when the host chose Vietnamese.
import { makeT, type HostLang, type T } from '../../shared/i18n';
import { GUEST_TEXT } from '../../shared/guestText';
import { HOST_VI } from './hostText';

const KEY = 'take-care-host-lang';
const VI = { ...GUEST_TEXT.vi, ...HOST_VI };

let lang: HostLang = localStorage.getItem(KEY) === 'vi' ? 'vi' : localStorage.getItem(KEY) === 'en' ? 'en' : navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';
let tr: T = makeT(lang === 'vi' ? VI : undefined);

export const t: T = (s, v) => tr(s, v);
export const hostLang = () => lang;
/** Was a language chosen on this device (or in the account)? */
export const hostLangChosen = () => localStorage.getItem(KEY) !== null;

/** Text in a given language (e.g. a stay's language, which may differ from the screens). */
export function tIn(l: HostLang): T {
  return makeT(l === 'vi' ? VI : undefined);
}

// Static text of index.html: remembered in English the first time, then shown in the chosen language.
const original = new Map<Node, string>();
const originalAttr = new Map<Element, Record<string, string>>();
const ATTRS = ['placeholder', 'title', 'aria-label'];

function collect() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const s = n.nodeValue?.trim();
    if (s && s in VI) original.set(n, n.nodeValue!);
  }
  document.body.querySelectorAll('*').forEach((el) => {
    const rec: Record<string, string> = {};
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && v in VI) rec[a] = v;
    }
    if (Object.keys(rec).length) originalAttr.set(el, rec);
  });
}

function applyStatic() {
  if (!original.size && !originalAttr.size) collect();
  original.forEach((en, node) => {
    const s = en.trim();
    node.nodeValue = en.replace(s, t(s));
  });
  originalAttr.forEach((rec, el) => {
    for (const a in rec) el.setAttribute(a, t(rec[a]));
  });
  document.documentElement.lang = lang;
}

const listeners: (() => void)[] = [];
export function onHostLang(fn: () => void) {
  listeners.push(fn);
}

export function setHostLang(l: HostLang) {
  localStorage.setItem(KEY, l);
  if (l === lang) return;
  lang = l;
  tr = makeT(l === 'vi' ? VI : undefined);
  applyStatic();
  listeners.forEach((fn) => fn());
}

/** Call once at start (before anything is drawn by code). */
export function initHostLang() {
  collect();
  applyStatic();
}

/** Dates and times on the host screens: 24-hour clock and day before month (also in English). */
export const hostLocale = () => (lang === 'vi' ? 'vi-VN' : 'en-GB');

/** "today 10:50", "yesterday 18:05", "8 Dec, 10:50" (no seconds, no US month/day order). */
export function fmtWhen(d: Date | string | number): string {
  const x = new Date(d);
  const now = new Date();
  const loc = hostLocale();
  const hm = x.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (x.toDateString() === now.toDateString()) return t('today {time}', { time: hm });
  if (x.toDateString() === yesterday.toDateString()) return t('yesterday {time}', { time: hm });
  const day = x.toLocaleDateString(loc, { day: 'numeric', month: 'short', ...(x.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return `${day}, ${hm}`;
}
