// Guest language picker: shown on the first visit, and from the 🌐 button.
import { LANGS, guessLang, makeT, type Lang } from '../../../shared/i18n';
import { GUEST_TEXT } from '../../../shared/guestText';
import { I } from './icons';

/** Resolves with the chosen language (or the current one when closed without choosing). */
export function pickLanguage(current: Lang | null, firstTime: boolean): Promise<Lang> {
  const hint = current ?? guessLang();
  const t = makeT(GUEST_TEXT[hint]);
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'tcl' + (firstTime ? ' full' : '');
    box.innerHTML = `
      <div class="tcl-card" role="dialog" aria-modal="true">
        <div class="globe">${I.globe}</div>
        <h2>${t('Choose your language')}</h2>
        <p>Language · Ngôn ngữ · 语言 · 언어 · 言語 · Langue</p>
        <div class="grid">${LANGS.map(
          (l) => `<button data-lang="${l.code}" lang="${l.code}" class="${l.code === hint ? 'on' : ''}">${l.name}</button>`,
        ).join('')}</div>
      </div>`;
    const done = (l: Lang) => {
      box.remove();
      resolve(l);
    };
    box.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => (b.onclick = () => done(b.dataset.lang as Lang)));
    if (!firstTime) box.onclick = (e) => e.target === box && done(current ?? hint);
    document.body.appendChild(box);
  });
}
