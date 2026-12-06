// Small DOM helpers shared by the host screens.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function uid(prefix: string): string {
  return prefix + Math.random().toString(36).slice(2, 9);
}

export type Tab = 'left' | 'view' | 'right';
const tabListeners: ((t: Tab) => void)[] = [];

/** Phones show one editor panel at a time (CSS uses body[data-tab]). */
export function setTab(tab: Tab) {
  document.body.dataset.tab = tab;
  document.querySelectorAll<HTMLButtonElement>('#tabbar [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  tabListeners.forEach((fn) => fn(tab));
}
export function onTab(fn: (t: Tab) => void) {
  tabListeners.push(fn);
}

export type ScreenId = 'screen-config' | 'screen-auth' | 'screen-lang' | 'screen-home' | 'screen-editor' | 'screen-requests';
export function showScreen(id: ScreenId) {
  document.querySelectorAll<HTMLElement>('.screen').forEach((s) => (s.hidden = s.id !== id));
}

export function busy(text: string | null) {
  $('busy').hidden = text === null;
  $('busy-text').textContent = text ?? '';
}

/** Running inside the Take Care mobile app (React Native WebView)? */
export const inApp = typeof (window as any).ReactNativeWebView !== 'undefined';
