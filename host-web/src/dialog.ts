// In-page dialogs instead of the browser's alert / confirm / prompt (those look different on every
// browser, block the page, and on phones show the site address as the title).
import { esc } from './ui';
import { t } from './i18n';
import { H } from './hicons';

interface Opts {
  /** Text of the OK button. */
  ok?: string;
  /** Red OK button (deleting, removing). */
  danger?: boolean;
  /** Prompt: starting value and placeholder. */
  value?: string;
  placeholder?: string;
  /** Prompt: a longer answer (textarea). */
  multiline?: boolean;
}

type Kind = 'alert' | 'confirm' | 'prompt';
let open: (() => void) | null = null;

function show(kind: Kind, message: string, o: Opts): Promise<string | boolean | null> {
  open?.(); // one dialog at a time: the older one counts as cancelled
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dlg';
    const field =
      kind === 'prompt'
        ? o.multiline
          ? `<textarea class="dlg-in" rows="3" placeholder="${esc(o.placeholder ?? '')}">${esc(o.value ?? '')}</textarea>`
          : `<input class="dlg-in" value="${esc(o.value ?? '')}" placeholder="${esc(o.placeholder ?? '')}">`
        : '';
    const icon = o.danger ? `<span class="dlg-ic danger">${H.alert}</span>` : kind === 'alert' ? `<span class="dlg-ic">${H.info}</span>` : '';
    wrap.innerHTML = `<form class="dlg-card" role="dialog" aria-modal="true">
        <div class="dlg-body">${icon}<p class="dlg-msg">${esc(message)}</p></div>
        ${field}
        <div class="dlg-btns">
          ${kind === 'alert' ? '' : `<button type="button" class="dlg-cancel">${esc(t('Cancel'))}</button>`}
          <button type="submit" class="${o.danger ? 'danger-fill' : 'primary'}">${esc(o.ok ?? (o.danger ? t('Delete') : t('OK')))}</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form')!;
    const input = wrap.querySelector<HTMLInputElement | HTMLTextAreaElement>('.dlg-in');
    const done = (v: string | boolean | null) => {
      open = null;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      resolve(v);
    };
    const cancel = () => done(kind === 'alert' ? true : kind === 'confirm' ? false : null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancel();
      }
    };
    open = cancel;
    document.addEventListener('keydown', onKey, true);
    form.onsubmit = (e) => {
      e.preventDefault();
      done(kind === 'prompt' ? (input?.value ?? '') : true);
    };
    wrap.querySelector<HTMLElement>('.dlg-cancel')?.addEventListener('click', cancel);
    wrap.addEventListener('mousedown', (e) => {
      if (e.target === wrap) cancel();
    });
    requestAnimationFrame(() => {
      if (input) {
        input.focus();
        input.select();
      } else form.querySelector<HTMLButtonElement>('button[type=submit]')!.focus();
    });
  });
}

/** A message with one OK button. */
export const alertBox = (message: string, o: Opts = {}) => show('alert', message, o).then(() => undefined);
/** OK / Cancel: true when OK. */
export const confirmBox = (message: string, o: Opts = {}) => show('confirm', message, o).then((v) => v === true);
/** Asks for a text: the text, or null when cancelled. */
export const promptBox = (message: string, o: Opts = {}) => show('prompt', message, o).then((v) => (typeof v === 'string' ? v : null));
