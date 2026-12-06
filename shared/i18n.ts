// Languages. Guests read in 6 languages; hosts write (and use the host site) in English or Vietnamese.
// Fixed app text is translated here by hand (no machine translation, no cost).
// Dictionaries are keyed by the English text: t('Search') → '검색'. Missing → English.

export type Lang = 'vi' | 'en' | 'zh' | 'ko' | 'ja' | 'fr';
export type HostLang = 'en' | 'vi';

export const LANGS: { code: Lang; name: string }[] = [
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'en', name: 'English' },
  { code: 'zh', name: '中文' },
  { code: 'ko', name: '한국어' },
  { code: 'ja', name: '日本語' },
  { code: 'fr', name: 'Français' },
];
export const LANG_CODES = LANGS.map((l) => l.code);
export const isLang = (x: unknown): x is Lang => LANG_CODES.includes(x as Lang);

/** HTML lang attribute. */
export const HTML_LANG: Record<Lang, string> = { vi: 'vi', en: 'en', zh: 'zh-Hans', ko: 'ko', ja: 'ja', fr: 'fr' };

/** Best guess from the browser / phone settings. */
export function guessLang(locales: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages ?? [] : []): Lang {
  for (const l of locales) {
    const c = l.toLowerCase().split('-')[0];
    if (isLang(c)) return c;
  }
  return 'en';
}

export type Dict = Record<string, string>;
export type T = (s: string, vars?: Record<string, string | number>) => string;

export function makeT(dict: Dict | undefined): T {
  return (s, vars) => {
    let out = dict?.[s] ?? s;
    if (vars) for (const k in vars) out = out.split(`{${k}}`).join(String(vars[k]));
    return out;
  };
}

// ---------- "keep as is": text in `backticks` is never translated (Wi-Fi passwords, door codes) ----------
export const KEEP_RE = /`([^`\n]+)`/g;
/** Plain text without the backticks (names, titles). */
export const unkeep = (s: string) => s.replace(KEEP_RE, '$1');

/** Text for search: lower case, no accents or punctuation ("Wi-Fi" = "wifi", "Phòng" = "phong"). Keeps every script (한국어, 中文…). */
export function searchNorm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\u0111/g, 'd')
    .replace(/[^\p{L}\p{N}\s]/gu, '');
}
