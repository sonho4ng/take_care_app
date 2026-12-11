// Stay editor v2: a tree of entities; each has up to 6 views (photos) with pins to its children,
// plus description and FAQ. Saved to Supabase automatically, so web and app stay in sync.
import QRCode from 'qrcode';

import type { Entity, EntityType, Faq, Property, View } from '../../shared/types';
import { MAX_VIEWS } from '../../shared/types';
import { CHECKOUT_SUGGESTIONS, DEFAULT_PRESETS, HOUSE_RULES_DEFAULT, isUrgentPreset } from '../../shared/requests';
import { ENTITY_TEMPLATES, ENTITY_TYPES } from '../../shared/templates';
import { countDescendants, emptyProperty, forHouse, upgradeLabels, indexTree, newEntity, newId, normalizeProperty, pickSrc, srcset, thumbUrl, walk } from '../../shared/tree';
import { ConflictError, MAX_VIDEO_MB, codeAvailable, getProperty, saveProperty, uploadPhoto, uploadVideo, type PropertyRow } from './cloud';
import { openBookings } from './bookings';
import { guestPageUrl } from './shareLink';
import { $, busy, esc, setTab } from './ui';
import { t, tIn } from './i18n';
import { editPhoto } from './photoEdit';
import { flushNearbySync, nearbyCount, nearbySaved, renderNearbyPanel, type NearbyCtx } from './nearbyEditor';
import { bindGuide, guideSections } from './guideEditor';
import { H, entityIcon, requestIcon, sectionHead, typeIcon } from './hicons';
import { bindTranslations, closeTranslations, openTranslations, previewTranslations, textsChanged, translationsHtml } from './translations';
import { alertBox, confirmBox, promptBox } from './dialog';

export { emptyProperty };

let row: PropertyRow | null = null;
let property: Property = emptyProperty();
let index = indexTree(property.root);
let selId = property.root.id;
let viewIdx = 0;
const collapsed = new Set<string>();

const CODE_RE = /^[A-Z0-9]{3,20}$/;
const sel = (): Entity => index.get(selId)?.e ?? property.root;
const parentOf = (id: string) => index.get(id)?.parent ?? null;
const reindex = () => (index = indexTree(property.root));

// ---------------- saving (auto, debounced) ----------------
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> | null = null;

function status(text: string, kind: '' | 'ok' | 'err' = '') {
  const el = $('save-status');
  el.textContent = text;
  el.className = 'save-status ' + kind;
}

/** Redraw everything in the new language. */
export function rerenderEditor() {
  if (!row) return;
  renderAll();
}

function save() {
  dirty = true;
  status(t('Unsaved changes…'));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), 800);
  pushPreview();
}

export async function flush(): Promise<void> {
  clearTimeout(saveTimer);
  if (saving) await saving;
  if (!dirty || !row) return;
  if (!CODE_RE.test(property.code)) {
    status(t('Not saved: guest code must be 3–20 letters or digits'), 'err');
    return;
  }
  dirty = false;
  status(t('Saving…'));
  saving = (async () => {
    try {
      row = await saveProperty(row!, property);
      status(t('All changes saved ✓'), 'ok');
      textsChanged(property);
      nearbySaved(row!.id, property); // copy changed places to the other stays that have them
    } catch (e) {
      if (e instanceof ConflictError) {
        void alertBox(t('This stay was changed on another device. The latest version will be loaded.'));
        await reload();
        return;
      }
      dirty = true;
      status(t('Not saved: {error}', { error: (e as Error).message }), 'err');
    }
  })();
  await saving;
  saving = null;
}

export const hasUnsavedChanges = () => dirty;
/** Id of the stay open in the editor, or null. */
export const editingStayId = () => row?.id ?? null;

/** Adds a general question (e.g. words guests searched for without finding them) and shows it in the FAQ panel. */
export function addQuestion(question: string) {
  if (!row) return;
  const f: Faq = { id: newId('f'), question, answer: '' };
  property.root.faqs.push(f);
  faqMode = true;
  nearbyMode = false;
  setTab('right');
  changed();
  $('right').querySelector<HTMLTextAreaElement>(`[data-faq="${f.id}"] [data-a]`)?.focus();
}

async function reload() {
  if (!row) return;
  openEditor(await getProperty(row.id), selId);
}

// ---------------- open / close ----------------
export function openEditor(r: PropertyRow, keepSelId?: string) {
  row = r;
  property = forHouse(normalizeProperty(structuredClone(r.data)));
  property.code = r.code;
  reindex();
  selId = keepSelId && index.has(keepSelId) ? keepSelId : property.root.id;
  viewIdx = 0;
  if (!keepSelId) {
    settingsOpen = null;
    qiOpen = null;
  }
  faqMode = false;
  nearbyMode = false;
  dirty = false;
  status(t('All changes saved ✓'), 'ok');
  setTab('view');
  openTranslations(r.id, property);
  renderAll();
  if (upgradeLabels(property)) save();
}

export async function closeEditor() {
  await flush();
  await flushNearbySync();
  closePopover();
  closeTranslations(); // translates what changed, if anything
  row = null;
}

export function resizeViewer() {
  /* photos are responsive; nothing to do */
}

function select(id: string, tab?: 'view' | 'right') {
  selId = id;
  faqMode = false;
  nearbyMode = false;
  viewIdx = 0;
  // make sure it is visible in the tree
  let p = parentOf(id);
  while (p) {
    collapsed.delete(p.id);
    p = parentOf(p.id);
  }
  if (tab) setTab(tab);
  renderAll();
}

// ---------------- tree operations ----------------
/** Built-in text (template names, common questions) in the stay's language. */
const tl = (s: string) => tIn(property.lang)(s);
const typeLabel = (type: EntityType) => t(ENTITY_TEMPLATES[type].label);
const typeOptions = (selected: string) =>
  ENTITY_TYPES.filter((x) => x !== 'house')
    .map((x) => `<option value="${x}" ${x === selected ? 'selected' : ''}>${ENTITY_TEMPLATES[x].icon} ${esc(typeLabel(x))}</option>`)
    .join('');

function addChild(parent: Entity, type: EntityType, name: string): Entity {
  const tpl = ENTITY_TEMPLATES[type];
  const child = newEntity({
    name: name.trim() || tl(tpl.label),
    type,
    faqs: tpl.questions.map((q) => ({ id: newId('f'), question: tl(q.question), answer: tl(q.answer) })),
  });
  parent.children.push(child);
  collapsed.delete(parent.id);
  reindex();
  return child;
}

function removeEntity(e: Entity) {
  const parent = parentOf(e.id);
  if (!parent) return;
  parent.children = parent.children.filter((c) => c !== e);
  for (const v of parent.views) v.pins = v.pins.filter((p) => p.childId !== e.id);
  reindex();
}

function moveEntity(e: Entity, newParent: Entity) {
  removeEntity(e);
  newParent.children.push(e);
  collapsed.delete(newParent.id);
  reindex();
}

function moveSibling(e: Entity, d: -1 | 1) {
  const parent = parentOf(e.id);
  if (!parent) return;
  const i = parent.children.indexOf(e);
  const j = i + d;
  if (j < 0 || j >= parent.children.length) return;
  [parent.children[i], parent.children[j]] = [parent.children[j], parent.children[i]];
}

// ---------------- rendering ----------------
function renderAll() {
  closePopover();
  renderLeft();
  renderCenter();
  renderRight();
}

function changed() {
  save();
  renderAll();
}

// Guest page colours ('' = the app's blue). Dark enough for white text on buttons.
const DEFAULT_ACCENT = '#2f5bff';
let settingsOpen: boolean | null = null; // Stay settings kept open / closed while the panel is redrawn
const ACCENTS = ['', '#0f766e', '#15803d', '#b45309', '#c2410c', '#be123c', '#7c3aed', '#1f2937'];

// The left column in four groups, in the order of a stay (the tree of the house first).
type Group = 'house' | 'arrive' | 'stay' | 'leave';
const GROUPS: { id: Group; label: string; icon: string }[] = [
  { id: 'house', label: 'House', icon: H.home },
  { id: 'arrive', label: 'Arrival', icon: H.key },
  { id: 'stay', label: 'During the stay', icon: H.requests },
  { id: 'leave', label: 'Leaving', icon: H.luggage },
];
let group: Group = 'house';
let wlOpen = false; // "Welcome & getting here" kept open while the panel is redrawn

function renderLeft() {
  const p = property;
  const v = p.wayInVideo;
  const el = $('left');
  const gx = guideSections(p);
  const body = (g: Group, html: string) => `<div class="grp-body" data-g="${g}"${g === group ? '' : ' hidden'}>${html}</div>`;
  el.innerHTML = `
    <nav class="groups" role="tablist">${GROUPS.map(
      (g) => `<button type="button" role="tab" class="grp${g.id === group ? ' on' : ''}" data-grp="${g.id}" aria-selected="${g.id === group}">${g.icon}<span>${t(g.label)}</span></button>`,
    ).join('')}</nav>
    ${body(
      'house',
      `<h3>${t('Everything in this stay')}</h3>
      <div class="tree">${treeRows(p.root, 0)}</div>
      <button id="tree-add" class="primary wide tree-add">${esc(t('+ Add inside "{name}"', { name: sel().id === p.root.id ? t('the house') : sel().name }))}</button>
      <details class="settings" id="stay-settings"${(settingsOpen ?? !p.root.children.length) ? ' open' : ''}>
      <summary>${sectionHead(H.settings, t('Stay settings'))}</summary>
      <p class="muted">${t('Guests read this stay in their own language. You write in: {lang}', { lang: p.lang === 'vi' ? 'Tiếng Việt' : 'English' })}</p>
      <label>${t('Name')}</label><input data-f="name" value="${esc(p.name)}">
      <label>${t('House code (opens the guide only)')}</label>
      <div class="row"><input value="${esc(p.code)}" readonly class="mono"><button type="button" id="code-change" class="small">${t('Change')}</button></div>
      <label>${t('Address')}</label><input data-f="address" value="${esc(p.address)}">
      <label>${t('Guest page colour')}</label>
      <div class="accents">${ACCENTS.map(
        (c) => `<button type="button" class="sw${(p.accent ?? '') === c ? ' on' : ''}" data-accent="${c}" style="background:${c || DEFAULT_ACCENT}" title="${c || t('Default')}"></button>`,
      ).join('')}<label class="sw custom${p.accent && !ACCENTS.includes(p.accent) ? ' on' : ''}" title="${t('Other colour')}" style="${p.accent && !ACCENTS.includes(p.accent) ? `background:${p.accent}` : ''}"><input type="color" id="accent-custom" value="${p.accent ?? DEFAULT_ACCENT}"></label></div>
      </details>
      ${translationsHtml()}`,
    )}
    ${body(
      'arrive',
      `${quickInfoHtml()}
      <details class="settings" id="wl-settings"${wlOpen ? ' open' : ''}>
      <summary>${sectionHead(H.route, t('Welcome & getting here'), v ? 1 : '')}</summary>
      <label>${t('Welcome message')}</label><textarea data-f="welcome">${esc(p.welcome)}</textarea>
      <label>${t('Google Maps link of the house (optional)')}</label><input data-f="mapUrl" value="${esc(p.mapUrl)}" placeholder="https://maps.app.goo.gl/…">
      <label>${t('How to get here (optional)')}</label><textarea data-f="arrival" placeholder="${esc(t('e.g. From the airport: 30 min by Grab, about 250,000 VND. By bus: number 86 to…'))}">${esc(p.arrival)}</textarea>
      <label>${t('Way-in video (optional)')}</label>
      ${
        v
          ? `<div class="box">${v.kind === 'youtube' ? H.play + ' YouTube' : H.video + ' ' + t('Uploaded video')}: <a href="${esc(v.url)}" target="_blank">${t('open')}</a>
             <input id="video-caption" placeholder="${esc(t('Caption, e.g. From the main road to the gate'))}" value="${esc(v.caption)}" style="margin-top:6px">
             <button id="video-remove" class="small danger" style="margin-top:6px">${t('Remove video')}</button></div>`
          : `<div class="box">
             <label class="button">${H.video} ${t('Upload video (max {n} MB)', { n: MAX_VIDEO_MB })}<input id="video-file" type="file" accept="video/mp4,video/quicktime,video/webm" hidden></label>
             <div class="row" style="margin-top:8px"><input id="video-yt" placeholder="${esc(t('or paste a YouTube link'))}"><button id="video-yt-add" class="small">${t('Add')}</button></div>
             </div>`
      }
      </details>
      ${gx.host}
      ${houseRulesHtml()}
      ${gx.ids}`,
    )}
    ${body(
      'stay',
      `<button type="button" class="settings faq-open${faqMode ? ' cur' : ''}" id="faq-open">${sectionHead(H.faq, t('FAQ'), faqCount())}</button>
      <button type="button" class="settings faq-open${nearbyMode ? ' cur' : ''}" id="nearby-open">${sectionHead(H.nearby, t('Nearby'), nearbyCount(p))}</button>
      ${requestSettingsHtml()}
      ${gx.perks}
      ${gx.tips}`,
    )}
    ${body('leave', `${checkoutSettingsHtml()}${gx.reviews}`)}
  `;
  el.querySelectorAll<HTMLButtonElement>('[data-grp]').forEach((b) => {
    b.onclick = () => {
      group = b.dataset.grp as Group;
      el.querySelectorAll<HTMLElement>('[data-grp]').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-selected', String(x === b));
      });
      el.querySelectorAll<HTMLElement>('.grp-body').forEach((x) => (x.hidden = x.dataset.g !== group));
      el.scrollTop = 0;
    };
  });
  const wl = el.querySelector<HTMLDetailsElement>('#wl-settings')!;
  wl.ontoggle = () => (wlOpen = wl.open);

  el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-f]').forEach((input) => {
    input.oninput = () => {
      const f = input.dataset.f as 'name' | 'address' | 'welcome' | 'mapUrl' | 'arrival';
      property[f] = input.value;
      save();
    };
  });
  el.querySelectorAll<HTMLElement>('[data-sel]').forEach((r) => {
    r.onclick = () => select(r.dataset.sel!, 'view');
  });
  el.querySelectorAll<HTMLElement>('[data-toggle]').forEach((b) => {
    b.onclick = (ev) => {
      ev.stopPropagation();
      const id = b.dataset.toggle!;
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      renderLeft();
    };
  });
  const setAccent = (c: string) => {
    if (c && c !== DEFAULT_ACCENT) property.accent = c;
    else delete property.accent;
    save();
    renderLeft();
  };
  el.querySelectorAll<HTMLElement>('[data-accent]').forEach((b) => (b.onclick = () => setAccent(b.dataset.accent!)));
  const custom = el.querySelector<HTMLInputElement>('#accent-custom');
  if (custom) custom.onchange = () => setAccent(custom.value.toLowerCase());
  el.querySelector<HTMLElement>('#nearby-open')!.onclick = () => {
    nearbyMode = true;
    faqMode = false;
    setTab('right');
    renderLeft();
    renderRight();
  };
  el.querySelector<HTMLElement>('#faq-open')!.onclick = () => {
    nearbyMode = false;
    faqMode = true;
    setTab('right');
    renderLeft();
    renderRight();
  };
  $('code-change').onclick = () => void changeCode();
  const st = el.querySelector<HTMLDetailsElement>('#stay-settings')!;
  st.ontoggle = () => (settingsOpen = st.open);
  bindQuickInfo(el);
  bindRequestSettings(el);
  bindHouseRules(el);
  bindCheckoutSettings(el);
  bindGuide(el, { property: () => property, rowId: () => row?.id ?? null, save, changed }, () => renderLeft());
  bindTranslations(el, () => flush());
  $('tree-add').onclick = () => {
    setTab('right');
    renderRight();
    $<HTMLInputElement>('add-name')?.focus();
  };
  if (v) {
    $<HTMLInputElement>('video-caption').oninput = (e) => {
      v.caption = (e.target as HTMLInputElement).value;
      save();
    };
    $('video-remove').onclick = async () => {
      if (!await confirmBox(t('Remove the way-in video?'), { danger: true, ok: t('Remove') })) return;
      property.wayInVideo = null;
      changed();
    };
  } else {
    $<HTMLInputElement>('video-file').onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file || !row) return;
      try {
        busy(t('Uploading video ({n} MB)…', { n: (file.size / 1048576).toFixed(1) }));
        const { url, poster } = await uploadVideo(file, row.id);
        property.wayInVideo = { kind: 'file', url, poster, caption: '' };
        changed();
      } catch (err) {
        void alertBox(t('Upload failed: {error}', { error: (err as Error).message }));
      } finally {
        busy(null);
      }
    };
    $('video-yt-add').onclick = () => {
      const url = $<HTMLInputElement>('video-yt').value.trim();
      if (!/(youtube\.com|youtu\.be)\//i.test(url)) return void alertBox(t('Paste a YouTube link, e.g. https://youtu.be/…'));
      property.wayInVideo = { kind: 'youtube', url, caption: '' };
      changed();
    };
  }
}

// ---------- quick info (top of the guest page) ----------
let qiOpen: boolean | null = null;
type QiText = keyof Property['info'];

function quickInfoHtml(): string {
  const i = property.info;
  const filled = (['wifiName', 'wifiPassword', 'doorCode', 'checkIn', 'checkOut', 'phone', 'zalo'] as QiText[]).some((k) => i[k]);
  const field = (k: QiText, label: string, attrs = '') => `<label>${label}</label><input data-qi="${k}" value="${esc(i[k])}" ${attrs}>`;
  return `<details class="settings" id="qi-settings"${(qiOpen ?? !filled) ? ' open' : ''}>
      <summary>${sectionHead(H.zap, t('Quick info'))}</summary>
      <p class="muted">${t('Shown at the top of the guest page. Empty boxes are hidden.')}</p>
      ${field('wifiName', t('Wi-Fi name'))}
      ${field('wifiPassword', t('Wi-Fi password'), 'autocomplete="off" spellcheck="false"')}
      ${field('doorCode', t('Door code / key box code'), 'autocomplete="off" spellcheck="false"')}
      <div class="qi-times">
        <div><label>${t('Usual check-in time')}</label><input type="time" data-qi="checkIn" value="${esc(i.checkIn)}"></div>
        <div><label>${t('Usual check-out time')}</label><input type="time" data-qi="checkOut" value="${esc(i.checkOut)}"></div>
      </div>
      <p class="muted small">${t('Dates are set per guest in Guests.')}</p>
      ${field('phone', t('Your phone number'), 'type="tel" placeholder="0901 234 567"')}
      ${field('zalo', t('Zalo (phone number)'), 'type="tel" placeholder="0901 234 567"')}
      <p class="muted small">${t('Guests call or Zalo you from the Contact tab, at the top.')}</p>
      <label>${t('Short note')}</label><textarea data-qi="note" placeholder="${esc(t('e.g. Wi-Fi is weak upstairs, use the _5G network'))}">${esc(i.note)}</textarea>
      <p class="muted small">${t('Guests see the door code and Wi-Fi password only with their personal link, from 24 h before check-in to 4 h after check-out. Never with the house code.')}</p>
    </details>`;
}

/** The house code is changed on purpose only: printed QR codes and sent links stop working. */
async function changeCode() {
  const raw = await promptBox(t('New house code (3–20 letters or digits). The old house code and its QR code will stop working; personal links of guests keep working.'), { value: property.code });
  if (raw === null) return;
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code === property.code) return;
  if (!CODE_RE.test(code)) return void alertBox(t('Guest code: 3–20 letters or digits.'));
  try {
    if (!(await codeAvailable(code, row?.id))) return void alertBox(t('Code {code} is already used. Choose another one.', { code }));
  } catch (e) {
    return void alertBox((e as Error).message);
  }
  if (!await confirmBox(t('Change the house code from {old} to {code}?', { old: property.code, code }))) return;
  property.code = code;
  save();
  renderLeft();
}

function bindQuickInfo(el: HTMLElement) {
  const i = property.info;
  const box = el.querySelector<HTMLDetailsElement>('#qi-settings')!;
  box.ontoggle = () => (qiOpen = box.open);
  el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-qi]').forEach((input) => {
    input.oninput = () => {
      i[input.dataset.qi as QiText] = input.value;
      save();
    };
  });
}

// ---------- house rules ----------
let hrOpen = false;

function houseRulesHtml(): string {
  const items = property.houseRules;
  return `<details class="settings" id="hr-settings"${hrOpen ? ' open' : ''}>
      <summary>${sectionHead(H.rules, t('House rules'), items.length)}</summary>
      <p class="muted">${t('Guests see these rules at the top of the FAQ tab, in their own language.')}</p>
      <div id="hr-list">
        ${items
          .map(
            (x, i) => `<div class="row co-row hr-row" data-i="${i}">
              <input data-hr value="${esc(x)}" maxlength="160">
              <button class="small danger icon-btn" data-hr-del title="${esc(t('Delete'))}">${H.close}</button>
            </div>`,
          )
          .join('')}
      </div>
      <div class="row" style="margin-top:6px">
        <button id="hr-add" class="small">${t('+ Add a rule')}</button>
        ${items.length ? '' : `<button id="hr-suggest" class="small">${t('Use suggestions')}</button>`}
      </div>
    </details>`;
}

function bindHouseRules(el: HTMLElement) {
  const box = el.querySelector<HTMLDetailsElement>('#hr-settings')!;
  box.ontoggle = () => (hrOpen = box.open);
  el.querySelectorAll<HTMLElement>('.hr-row').forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelector<HTMLInputElement>('[data-hr]')!.oninput = (e) => {
      property.houseRules[i] = (e.target as HTMLInputElement).value;
      save();
    };
    row.querySelector<HTMLElement>('[data-hr-del]')!.onclick = () => {
      property.houseRules.splice(i, 1);
      changed();
    };
  });
  el.querySelector<HTMLElement>('#hr-add')!.onclick = () => {
    property.houseRules.push('');
    hrOpen = true;
    changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('#hr-list [data-hr]');
    inputs[inputs.length - 1]?.focus();
  };
  const sug = el.querySelector<HTMLElement>('#hr-suggest');
  if (sug)
    sug.onclick = () => {
      property.houseRules = [...HOUSE_RULES_DEFAULT[property.lang]];
      hrOpen = true;
      changed();
    };
}

// ---------- check-out checklist ----------
let coOpen = false;

function checkoutSettingsHtml(): string {
  const items = property.checkoutItems;
  return `<details class="settings" id="co-settings"${coOpen ? ' open' : ''}>
      <summary>${sectionHead(H.luggage, t('Check-out'), items.length)}</summary>
      <p class="muted">${t('On check-out day guests see this list and tap “I have checked out”. You are told on Telegram and on the house card.')}</p>
      <div id="co-list">
        ${items
          .map(
            (x, i) => `<div class="row co-row" data-i="${i}">
              <input data-co value="${esc(x)}" maxlength="120">
              <button class="small danger icon-btn" data-co-del title="${esc(t('Delete'))}">${H.close}</button>
            </div>`,
          )
          .join('')}
      </div>
      <div class="row" style="margin-top:6px">
        <button id="co-add" class="small">${t('+ Add an item')}</button>
        ${items.length ? '' : `<button id="co-suggest" class="small">${t('Use suggestions')}</button>`}
      </div>
    </details>`;
}

function bindCheckoutSettings(el: HTMLElement) {
  const box = el.querySelector<HTMLDetailsElement>('#co-settings')!;
  box.ontoggle = () => (coOpen = box.open);
  // only this list's rows (house rules and review links use the same row style)
  el.querySelectorAll<HTMLElement>('#co-list .co-row').forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelector<HTMLInputElement>('[data-co]')!.oninput = (e) => {
      property.checkoutItems[i] = (e.target as HTMLInputElement).value;
      save();
    };
    row.querySelector<HTMLElement>('[data-co-del]')!.onclick = () => {
      property.checkoutItems.splice(i, 1);
      changed();
    };
  });
  el.querySelector<HTMLElement>('#co-add')!.onclick = () => {
    property.checkoutItems.push('');
    coOpen = true;
    changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('#co-list [data-co]');
    inputs[inputs.length - 1]?.focus();
  };
  const sug = el.querySelector<HTMLElement>('#co-suggest');
  if (sug)
    sug.onclick = () => {
      property.checkoutItems = CHECKOUT_SUGGESTIONS.map((x) => tl(x));
      coOpen = true;
      changed();
    };
}

// ---------- guest requests settings ----------
let rqOpen = false;

function requestSettingsHtml(): string {
  const r = property.requests;
  return `<details class="settings" id="rq-settings"${rqOpen ? ' open' : ''}>
      <summary>${sectionHead(H.requests, t('Guest requests'), r.enabled ? r.presets.filter((x) => x.enabled).length : '')}</summary>
      <label class="check"><input type="checkbox" id="rq-enabled" ${r.enabled ? 'checked' : ''}> ${t('Show request buttons and chat to guests (Contact tab)')}</label>
      <p class="muted">${t('Buttons guests can tap. Untick to hide one; edit the icon or text as you like.')}</p>
      <p class="muted small"><span class="inl urgent">${H.urgent}</span> ${t('= a problem (power, water…): shown in red at the top, and you are reminded sooner.')}</p>
      <div id="rq-list" ${r.enabled ? '' : 'style="opacity:.5"'}>
        ${r.presets
          .map(
            (p, i) => `<div class="rq-row ${p.enabled ? '' : 'off'}" data-i="${i}">
              <input type="checkbox" data-rq="enabled" ${p.enabled ? 'checked' : ''} title="${esc(t('Show this button'))}">
              <button type="button" class="rq-prev" data-rq-icon title="${esc(t('Change the icon'))}">${requestIcon(p.id, p.icon)}</button>
              <input class="rq-label" data-rq="label" value="${esc(p.label)}" maxlength="60">
              <label class="rq-urgent" title="${esc(t('Problem: shown in red at the top for guests; you are reminded after 10 minutes instead of 30'))}"><input type="checkbox" data-rq="urgent" ${isUrgentPreset(p) ? 'checked' : ''}>${H.urgent}</label>
              ${DEFAULT_PRESETS.some((d) => d.id === p.id) ? '' : `<button class="small danger icon-btn" data-rq-del title="${esc(t('Delete'))}">${H.close}</button>`}
            </div>`,
          )
          .join('')}
      </div>
      <div class="row" style="margin-top:6px">
        <button id="rq-add" class="small">${t('+ Add a request')}</button>
        <button id="rq-reset" class="small">${t('Reset to defaults')}</button>
      </div>
    </details>`;
}

function bindRequestSettings(el: HTMLElement) {
  const r = property.requests;
  const box = el.querySelector<HTMLDetailsElement>('#rq-settings')!;
  box.ontoggle = () => (rqOpen = box.open);
  el.querySelector<HTMLInputElement>('#rq-enabled')!.onchange = (e) => {
    r.enabled = (e.target as HTMLInputElement).checked;
    changed();
  };
  el.querySelectorAll<HTMLElement>('.rq-row').forEach((rowEl) => {
    const p = r.presets[Number(rowEl.dataset.i)];
    rowEl.querySelectorAll<HTMLInputElement>('[data-rq]').forEach((input) => {
      const f = input.dataset.rq as 'enabled' | 'icon' | 'label' | 'urgent';
      if (f === 'urgent')
        input.onchange = () => {
          p.urgent = input.checked;
          save();
        };
      else if (f === 'enabled')
        input.onchange = () => {
          p.enabled = input.checked;
          rowEl.classList.toggle('off', !p.enabled);
          save();
        };
      else
        input.oninput = () => {
          p[f] = input.value;
          save();
        };
    });
    rowEl.querySelector<HTMLElement>('[data-rq-icon]')!.onclick = async () => {
      const v = await promptBox(t('Emoji for this button (also shown in Telegram). Leave empty for the standard icon.'), { value: p.icon });
      if (v === null) return;
      p.icon = [...v.trim()].slice(0, 4).join('');
      rowEl.querySelector('.rq-prev')!.innerHTML = requestIcon(p.id, p.icon);
      save();
    };
    const del = rowEl.querySelector<HTMLElement>('[data-rq-del]');
    if (del)
      del.onclick = () => {
        r.presets = r.presets.filter((x) => x !== p);
        changed();
      };
  });
  el.querySelector<HTMLElement>('#rq-add')!.onclick = () => {
    r.presets.push({ id: newId('rq'), icon: '🛎️', label: tl('New request'), enabled: true });
    rqOpen = true;
    changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('#rq-list .rq-label');
    inputs[inputs.length - 1]?.select();
  };
  el.querySelector<HTMLElement>('#rq-reset')!.onclick = async () => {
    if (!await confirmBox(t('Reset the request buttons to the defaults? Your own buttons will be removed.'))) return;
    property.requests = { enabled: true, presets: DEFAULT_PRESETS.map((p) => ({ ...p, label: tl(p.label) })) };
    changed();
  };
}

function treeRows(e: Entity, depth: number): string {
  const isRoot = depth === 0;
  const open = !collapsed.has(e.id);
  const photos = e.views.filter((v) => v.image).length;
  const badges = [photos ? `<i>${H.camera}${photos}</i>` : '', e.faqs.length ? `<i>${H.faq}${e.faqs.length}</i>` : ''].join('');
  const row = `<div class="tree-row ${e.id === selId ? 'cur' : ''}" data-sel="${e.id}" style="padding-left:${6 + depth * 16}px">
      ${e.children.length ? `<button class="tw" data-toggle="${e.id}">${open ? '▾' : '▸'}</button>` : '<span class="tw"></span>'}
      <span class="ic">${entityIcon(e.type)}</span>
      <span class="nm">${esc(isRoot ? t('House overview') : e.name)}</span>
      <span class="badge">${badges}</span>
    </div>`;
  return row + (open ? e.children.map((c) => treeRows(c, depth + 1)).join('') : '');
}

// ---------- center: views + photo + pins ----------
function renderCenter() {
  const e = sel();
  const el = $('center');
  viewIdx = Math.min(viewIdx, Math.max(e.views.length - 1, 0));
  const view = e.views[viewIdx];
  const isRoot = e.id === property.root.id;
  const title = isRoot ? esc(t('House overview — photo of the whole house')) : `${entityIcon(e.type)} ${esc(e.name)}`;

  let html = `<div class="views-bar">
      <b class="vb-title">${title}</b>
      <div class="view-tabs">${e.views
        .map(
          (v, i) =>
            `<button class="vtab ${i === viewIdx ? 'on' : ''}" data-view="${i}">${v.image ? `<img src="${esc(thumbUrl(v.image))}" alt="">` : `<span class="noimg">${H.camera}</span>`}<span>${esc(v.label || t('View {n}', { n: i + 1 }))}</span></button>`,
        )
        .join('')}
        ${e.views.length < MAX_VIEWS ? `<button class="vtab add" id="view-add"><span class="noimg">＋</span><span>${t('Add view')}</span></button>` : ''}
      </div>
    </div>`;

  if (!view) {
    html += `<div class="stage empty"><div>
      <p><b>${t('No photo yet.')}</b></p>
      <p class="muted">${t(isRoot ? 'Add a photo of the whole house (front), then pin the rooms on it.' : e.children.length ? 'Add a photo of this place, then pin what is inside.' : 'Add a photo of this item. You can pin details on it.')}</p>
      <p class="muted">${esc(t('Up to {n} views, e.g. "Front", "Inside", "Control panel".', { n: MAX_VIEWS }))}</p>
      <button class="primary" id="view-add2">${H.addPhoto} ${t('Add a view')}</button></div></div>`;
  } else {
    html += `<div class="view-tools">
        <input id="view-label" value="${esc(view.label)}" placeholder="${esc(t('View name, e.g. Front'))}">
        <label class="button small">${t(view.image ? 'Replace photo' : 'Choose photo')}<input id="view-file" type="file" accept="image/*" hidden></label>
        <button class="small" id="view-left" ${viewIdx === 0 ? 'disabled' : ''} title="${esc(t('Move left'))}">←</button>
        <button class="small" id="view-right" ${viewIdx === e.views.length - 1 ? 'disabled' : ''} title="${esc(t('Move right'))}">→</button>
        <button class="small danger" id="view-del">${t('Delete view')}</button>
      </div>`;
    if (!view.image) {
      html += `<div class="stage empty"><label class="drop">${H.addPhoto} ${t('Take or choose a photo')}<input id="view-file2" type="file" accept="image/*" hidden></label></div>`;
    } else {
      const im = view.image;
      html += `<div class="stage"><div class="ed-photo" id="ed-photo" style="aspect-ratio:${im.w}/${im.h};--r:${(im.w / im.h).toFixed(4)}">
          <img src="${esc(pickSrc(im, 1280))}" srcset="${esc(srcset(im))}" sizes="900px" alt="" draggable="false">
          ${view.pins
            .map((pin) => {
              const c = index.get(pin.childId)?.e;
              return c
                ? `<button class="ed-pin" data-pin="${c.id}" style="left:${pin.x * 100}%;top:${pin.y * 100}%"><span class="ic">${typeIcon(c.type)}</span><span class="lb">${esc(c.name)}</span></button>`
                : '';
            })
            .join('')}
        </div></div>
        <p class="muted stage-hint">${t(isRoot ? 'Tap the photo to pin a room · drag a pin to move it · tap a pin for options' : 'Tap the photo to pin something inside · drag a pin to move it · tap a pin for options')}</p>`;
    }
  }
  el.innerHTML = html;

  el.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => {
    b.onclick = () => {
      viewIdx = Number(b.dataset.view);
      renderCenter();
    };
  });
  const addView = () => {
    if (e.views.length >= MAX_VIEWS) return;
    e.views.push({ id: newId('v'), label: e.views.length ? '' : tl(isRoot ? 'Front' : 'Overview'), image: null, pins: [] });
    viewIdx = e.views.length - 1;
    changed();
    setTimeout(() => $<HTMLInputElement>('view-file2')?.click(), 50);
  };
  $('view-add') && ($('view-add').onclick = addView);
  $('view-add2') && ($('view-add2').onclick = addView);
  if (!view) return;

  $<HTMLInputElement>('view-label').oninput = (ev) => {
    view.label = (ev.target as HTMLInputElement).value;
    save();
  };
  $<HTMLInputElement>('view-label').onchange = () => renderCenter();
  const onFile = async (ev: Event) => {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !row) return;
    // the host's filters first (or the original, or cancel)
    const photo = await editPhoto(file);
    if (!photo || !row) return;
    try {
      busy(t('Uploading photo…'));
      view.image = await uploadPhoto(photo, row.id);
      changed();
    } catch (err) {
      void alertBox(t('Upload failed: {error}', { error: (err as Error).message }));
    } finally {
      busy(null);
    }
  };
  $<HTMLInputElement>('view-file').onchange = onFile;
  $('view-file2') && ($<HTMLInputElement>('view-file2').onchange = onFile);
  const swap = (d: number) => {
    [e.views[viewIdx], e.views[viewIdx + d]] = [e.views[viewIdx + d], e.views[viewIdx]];
    viewIdx += d;
    changed();
  };
  $('view-left').onclick = () => swap(-1);
  $('view-right').onclick = () => swap(1);
  $('view-del').onclick = async () => {
    if (!await confirmBox(t('Delete the view "{name}" and its pins?', { name: view.label || t('View {n}', { n: viewIdx + 1 }) }), { danger: true })) return;
    e.views.splice(viewIdx, 1);
    viewIdx = Math.max(0, viewIdx - 1);
    changed();
  };

  const photo = document.getElementById('ed-photo');
  if (photo) bindPhoto(photo, e, view);
}

function bindPhoto(photo: HTMLElement, e: Entity, view: View) {
  const posOf = (ev: PointerEvent | MouseEvent) => {
    const r = photo.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
    };
  };

  // tap on empty photo → add a pin
  photo.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('.ed-pin, .popover')) return;
    const { x, y } = posOf(ev);
    openAddPinPopover(photo, e, view, x, y);
  });

  // pins: drag to move, tap for options
  photo.querySelectorAll<HTMLElement>('.ed-pin').forEach((btn) => {
    const pin = view.pins.find((p) => p.childId === btn.dataset.pin)!;
    let start: { x: number; y: number } | null = null;
    let moved = false;
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      btn.setPointerCapture(ev.pointerId);
      start = { x: ev.clientX, y: ev.clientY };
      moved = false;
    });
    btn.addEventListener('pointermove', (ev) => {
      if (!start) return;
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      moved = true;
      const { x, y } = posOf(ev);
      btn.style.left = `${x * 100}%`;
      btn.style.top = `${y * 100}%`;
      pin.x = x;
      pin.y = y;
    });
    btn.addEventListener('pointerup', (ev) => {
      if (!start) return;
      start = null;
      ev.stopPropagation();
      if (moved) save();
      else openPinPopover(photo, e, view, pin.childId);
    });
    btn.addEventListener('click', (ev) => ev.stopPropagation());
  });
}

// ---------- popovers on the photo ----------
function closePopover() {
  document.querySelectorAll('.popover').forEach((p) => p.remove());
}

function popover(photo: HTMLElement, x: number, y: number, html: string): HTMLElement {
  closePopover();
  const pop = document.createElement('div');
  pop.className = 'popover';
  pop.innerHTML = html;
  pop.style.left = `${Math.min(x * 100, 70)}%`;
  pop.style.top = `${Math.min(y * 100, 60)}%`;
  pop.addEventListener('click', (ev) => ev.stopPropagation());
  photo.appendChild(pop);
  return pop;
}

function openAddPinPopover(photo: HTMLElement, e: Entity, view: View, x: number, y: number) {
  const unpinned = e.children.filter((c) => !view.pins.some((p) => p.childId === c.id));
  const isRoot = e.id === property.root.id;
  const defType: EntityType = isRoot ? 'room' : e.type === 'room' || e.type.endsWith('room') || e.type === 'kitchen' ? 'other' : 'point';
  const pop = popover(
    photo,
    x,
    y,
    `<div class="pop-title">${t('Pin here')}</div>
     ${unpinned.length ? `<div class="pop-list">${unpinned.map((c) => `<button data-existing="${c.id}">${entityIcon(c.type)} ${esc(c.name)}</button>`).join('')}</div><div class="pop-sep">${t('or new')}</div>` : ''}
     <select id="pop-type">${typeOptions(defType)}</select>
     <input id="pop-name" placeholder="${esc(t(isRoot ? 'Name (e.g. Kitchen)' : 'Name (e.g. Power button)'))}">
     <div class="row"><button class="primary" id="pop-add">${t('Add')}</button><button id="pop-cancel">${t('Cancel')}</button></div>`,
  );
  pop.querySelectorAll<HTMLElement>('[data-existing]').forEach((b) => {
    b.onclick = () => {
      view.pins.push({ childId: b.dataset.existing!, x, y });
      changed();
    };
  });
  const nameInput = pop.querySelector<HTMLInputElement>('#pop-name')!;
  const add = () => {
    const type = pop.querySelector<HTMLSelectElement>('#pop-type')!.value as EntityType;
    const child = addChild(e, type, nameInput.value);
    view.pins.push({ childId: child.id, x, y });
    changed();
  };
  pop.querySelector<HTMLElement>('#pop-add')!.onclick = add;
  nameInput.onkeydown = (ev) => {
    if (ev.key === 'Enter') add();
  };
  pop.querySelector<HTMLElement>('#pop-cancel')!.onclick = closePopover;
  if (!unpinned.length) nameInput.focus();
}

function openPinPopover(photo: HTMLElement, e: Entity, view: View, childId: string) {
  const c = index.get(childId)?.e;
  const pin = view.pins.find((p) => p.childId === childId);
  if (!c || !pin) return;
  const pop = popover(
    photo,
    pin.x,
    pin.y,
    `<div class="pop-title">${entityIcon(c.type)} ${esc(c.name)}</div>
     <button class="primary wide" id="pop-open">${esc(t('Open (add its photos & details)'))}</button>
     <button class="wide" id="pop-unpin">${t('Remove pin (keep the item)')}</button>
     <button class="wide" id="pop-cancel">${t('Close')}</button>`,
  );
  pop.querySelector<HTMLElement>('#pop-open')!.onclick = () => select(c.id, 'view');
  pop.querySelector<HTMLElement>('#pop-unpin')!.onclick = () => {
    view.pins = view.pins.filter((p) => p !== pin);
    changed();
  };
  pop.querySelector<HTMLElement>('#pop-cancel')!.onclick = closePopover;
}

// ---------- right: details ----------
// ---------------- Nearby (getting around, eat, drink, things to do) ----------------
let nearbyMode = false; // right panel shows the nearby places
const nearbyCtx: NearbyCtx = {
  property: () => property,
  rowId: () => row?.id ?? null,
  save: () => save(),
  changed: () => changed(),
  back: () => {
    nearbyMode = false;
    renderLeft();
    renderRight();
  },
};

function renderRight() {
  if (nearbyMode) return renderNearbyPanel(nearbyCtx);
  if (faqMode) return renderFaqPanel();
  const e = sel();
  const isRoot = e.id === property.root.id;
  const parent = parentOf(e.id);
  const el = $('right');
  // valid new parents: not itself or its descendants
  const banned = new Set<string>();
  walk(e, (x) => banned.add(x.id));
  const parents: { e: Entity; depth: number }[] = [];
  walk(property.root, (x, _p, depth) => !banned.has(x.id) && parents.push({ e: x, depth }));

  el.innerHTML = `
    ${parent ? `<button class="small" id="go-parent">← ${esc(parent.id === property.root.id ? t('House overview') : parent.name)}</button>` : ''}
    <h3 style="margin-top:12px">${t(isRoot ? 'House overview' : 'Details')}</h3>
    ${
      isRoot
        ? `<p class="muted">${t('The first thing guests see: photos of the whole house with the rooms pinned on them.')}</p>`
        : `<label>${t('Name')}</label><input id="e-name" value="${esc(e.name)}">
           <label>${t('Type')}</label><select id="e-type">${typeOptions(e.type)}</select>`
    }
    <label>${t('Description')}</label><textarea id="e-desc" placeholder="${esc(t('What guests should know'))}">${esc(e.description)}</textarea>
    <p class="muted small keep-tip">${t('Put text that must not be translated in `backticks`, e.g. `sunshine2026`.')} <button type="button" class="small" data-keep>${t('Keep as is')}</button></p>

    <h3>${esc(t('Questions & answers'))}</h3>
    ${e.faqs.map((f) => faqBox(f, e)).join('')}
    <div class="row wrap">
      <button id="faq-add" class="small">${t('+ Question')}</button>
      ${ENTITY_TEMPLATES[e.type].questions.length ? `<button id="faq-tpl" class="small">${t('+ Common questions')}</button>` : ''}
    </div>

    <h3>${t('Inside ({n})', { n: e.children.length })}</h3>
    ${e.children
      .map((c) => {
        const pinned = e.views.some((v) => v.pins.some((p) => p.childId === c.id));
        return `<div class="list-item" data-open="${c.id}"><span class="name">${entityIcon(c.type)} ${esc(c.name)}</span><span class="badge${pinned ? ' pinned' : ''}">${pinned ? H.pin : t('not pinned')}</span></div>`;
      })
      .join('')}
    <div class="box">
      <div class="row"><select id="add-type">${typeOptions(isRoot ? 'room' : 'other')}</select></div>
      <div class="row" style="margin-top:6px"><input id="add-name" placeholder="${esc(t('Name'))}"><button id="add-btn" class="primary small">${t('+ Add')}</button></div>
      <p class="muted">${t('Tip: tap the photo to add and pin in one step.')}</p>
    </div>

    ${
      isRoot
        ? ''
        : `<h3>${t('Organize')}</h3>
      <div class="row wrap">
        <button class="small" id="e-up">↑ ${t('Up')}</button><button class="small" id="e-down">↓ ${t('Down')}</button>
      </div>
      <label>${t('Move into')}</label>
      <select id="e-move"><option value="">— ${t('choose')} —</option>${parents
        .map(({ e: x, depth }) => `<option value="${x.id}" ${x.id === parent?.id ? 'disabled' : ''}>${'  '.repeat(depth)}${depth ? esc(x.name) : t('House overview')}</option>`)
        .join('')}</select>
      <button class="danger wide" id="e-del">${esc(e.children.length ? t('Delete "{name}" and {n} inside', { name: e.name, n: countDescendants(e) }) : t('Delete "{name}"', { name: e.name }))}</button>`
    }
  `;

  $('go-parent') && ($('go-parent').onclick = () => select(parent!.id, 'view'));
  if (!isRoot) {
    $<HTMLInputElement>('e-name').oninput = (ev) => {
      e.name = (ev.target as HTMLInputElement).value;
      save();
    };
    $<HTMLInputElement>('e-name').onchange = () => {
      renderLeft();
      renderCenter();
    };
    $<HTMLSelectElement>('e-type').onchange = (ev) => {
      e.type = (ev.target as HTMLSelectElement).value as EntityType;
      changed();
    };
    $('e-up').onclick = () => {
      moveSibling(e, -1);
      changed();
    };
    $('e-down').onclick = () => {
      moveSibling(e, 1);
      changed();
    };
    $<HTMLSelectElement>('e-move').onchange = (ev) => {
      const target = index.get((ev.target as HTMLSelectElement).value)?.e;
      if (!target) return;
      moveEntity(e, target);
      changed();
    };
    $('e-del').onclick = async () => {
      const n = countDescendants(e);
      if (!await confirmBox(n ? t('Delete "{name}" and the {n} item(s) inside it? This cannot be undone.', { name: e.name, n }) : t('Delete "{name}"? This cannot be undone.', { name: e.name }), { danger: true })) return;
      const p = parentOf(e.id)!;
      removeEntity(e);
      select(p.id);
      save();
    };
  }
  $<HTMLTextAreaElement>('e-desc').oninput = (ev) => {
    e.description = (ev.target as HTMLTextAreaElement).value;
    save();
  };
  bindFaqBoxes(el);
  $('faq-add').onclick = () => {
    e.faqs.push({ id: newId('f'), question: '', answer: '' });
    changed();
  };
  $('faq-tpl') &&
    ($('faq-tpl').onclick = () => {
      const have = new Set(e.faqs.map((f) => f.question.trim().toLowerCase()));
      const add = ENTITY_TEMPLATES[e.type].questions
        .map((q) => ({ question: tl(q.question), answer: tl(q.answer) }))
        .filter((q) => !have.has(q.question.toLowerCase()));
      if (!add.length) return void alertBox(t('All common questions are already added.'));
      e.faqs.push(...add.map((q) => ({ id: newId('f'), ...q })));
      changed();
    });
  bindKeep(el, () => $<HTMLTextAreaElement>('e-desc'));
  el.querySelectorAll<HTMLElement>('[data-open]').forEach((r) => {
    r.onclick = () => select(r.dataset.open!, 'view');
  });
  const addBtn = () => {
    const type = $<HTMLSelectElement>('add-type').value as EntityType;
    const child = addChild(e, type, $<HTMLInputElement>('add-name').value);
    save();
    renderLeft();
    renderRight();
    $<HTMLInputElement>('add-name').focus();
    void child;
  };
  $('add-btn').onclick = addBtn;
  $<HTMLInputElement>('add-name').onkeydown = (ev) => {
    if (ev.key === 'Enter') addBtn();
  };
}

let lastTextBox: HTMLInputElement | HTMLTextAreaElement | null = null;

/** "Keep as is": wrap the selected text of the last text box in backticks. */
function bindKeep(el: HTMLElement, fallback: () => HTMLTextAreaElement | null) {
  const btn = el.querySelector<HTMLElement>('[data-keep]');
  if (btn) {
    btn.onmousedown = (ev) => ev.preventDefault();
    btn.onclick = () => {
      const box = lastTextBox && el.contains(lastTextBox) ? lastTextBox : fallback();
      if (!box) return;
      const a = box.selectionStart ?? box.value.length;
      const b = box.selectionEnd ?? a;
      const picked = box.value.slice(a, b).replace(/`/g, '');
      const inner = picked || '…';
      box.setRangeText('`' + inner + '`', a, b, 'end');
      box.focus();
      box.setSelectionRange(a + 1, a + 1 + inner.length); // typing replaces the text inside the backticks
      box.dispatchEvent(new Event('input'));
    };
  }
  el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type]), textarea').forEach((x) => {
    x.addEventListener('focus', () => (lastTextBox = x));
  });
}

// ---------------- FAQ: every question in one list ----------------
// A question is either general (kept on the house itself) or attached to a place / object;
// guests get "Show on the photo" only for attached ones.
let faqMode = false; // right panel shows all questions

const faqCount = () => {
  let n = 0;
  walk(property.root, (x) => (n += x.faqs.length));
  return n;
};

function attachOptions(ownerId: string): string {
  const root = property.root;
  const out = [`<option value="${root.id}"${ownerId === root.id ? ' selected' : ''}>— ${esc(t('Not attached (general question)'))} —</option>`];
  walk(root, (x, _p, depth) => {
    if (depth) out.push(`<option value="${x.id}"${x.id === ownerId ? ' selected' : ''}>${'\u00a0\u00a0'.repeat(depth - 1)}${esc(x.name)}</option>`);
  });
  return out.join('');
}

function faqBox(f: Faq, owner: Entity): string {
  return `<div class="faq" data-faq="${f.id}">
    <div class="row"><input data-q value="${esc(f.question)}" placeholder="${esc(t('Question'))}"><button class="small star ${f.pinned ? 'on' : ''}" data-star title="${esc(t('Show at the top of the guest FAQ'))}">${H.star}</button><button class="small danger icon-btn" data-del title="${esc(t('Delete'))}">${H.close}</button></div>
    <textarea data-a placeholder="${esc(t('Answer'))}">${esc(f.answer)}</textarea>
    <label class="attach"><span>${H.pin} ${esc(t('Attach to'))}</span><select data-attach>${attachOptions(owner.id)}</select></label>
  </div>`;
}

function bindFaqBoxes(el: HTMLElement) {
  const owners = new Map<string, Entity>();
  walk(property.root, (x) => x.faqs.forEach((f) => owners.set(f.id, x)));
  el.querySelectorAll<HTMLElement>('[data-faq]').forEach((box) => {
    const owner = owners.get(box.dataset.faq!);
    const f = owner?.faqs.find((x) => x.id === box.dataset.faq);
    if (!owner || !f) return;
    box.querySelector<HTMLInputElement>('[data-q]')!.oninput = (ev) => {
      f.question = (ev.target as HTMLInputElement).value;
      save();
    };
    box.querySelector<HTMLTextAreaElement>('[data-a]')!.oninput = (ev) => {
      f.answer = (ev.target as HTMLTextAreaElement).value;
      save();
    };
    box.querySelector<HTMLElement>('[data-star]')!.onclick = () => {
      f.pinned = !f.pinned;
      changed();
    };
    box.querySelector<HTMLElement>('[data-del]')!.onclick = () => {
      owner.faqs = owner.faqs.filter((x) => x !== f);
      changed();
    };
    box.querySelector<HTMLSelectElement>('[data-attach]')!.onchange = (ev) => {
      const target = index.get((ev.target as HTMLSelectElement).value)?.e;
      if (!target || target === owner) return;
      owner.faqs = owner.faqs.filter((x) => x !== f);
      target.faqs.push(f);
      changed();
    };
  });
}

function renderFaqPanel() {
  const el = $('right');
  const cur = sel();
  const root = property.root;
  const groups: string[] = [];
  walk(root, (x) => {
    if (!x.faqs.length) return;
    const title = x.id === root.id ? `${H.globe} ${t('General')}` : `${entityIcon(x.type)} ${esc(x.name)}`;
    groups.push(`<h4 class="faq-group">${title} <span class="muted">(${x.faqs.length})</span></h4>${x.faqs.map((f) => faqBox(f, x)).join('')}`);
  });
  el.innerHTML = `
    <button class="small" id="faq-back">← ${esc(cur.id === root.id ? t('House overview') : cur.name)}</button>
    <h3 style="margin-top:12px">${t('FAQ')}</h3>
    <p class="muted">${t('Questions guests often ask: Wi-Fi password, check-out time, hot water… Attach a question to a place or object so guests can tap "Show on the photo".')}</p>
    <p class="muted small keep-tip">${t('Put text that must not be translated in `backticks`, e.g. `sunshine2026`.')} <button type="button" class="small" data-keep>${t('Keep as is')}</button></p>
    <button id="faq-new" class="primary wide">${t('+ Question')}</button>
    ${groups.join('') || `<p class="muted">${t('No questions yet.')}</p>`}
  `;
  $('faq-back').onclick = () => {
    faqMode = false;
    renderLeft();
    renderRight();
  };
  $('faq-new').onclick = () => {
    const f: Faq = { id: newId('f'), question: '', answer: '' };
    root.faqs.push(f);
    changed();
    el.querySelector<HTMLInputElement>(`[data-faq="${f.id}"] [data-q]`)?.focus();
  };
  bindFaqBoxes(el);
  bindKeep(el, () => el.querySelector<HTMLTextAreaElement>('[data-a]'));
}

// ---------------- preview (guest view in an iframe) ----------------
let previewLang = '';
function pushPreview() {
  const frame = $<HTMLIFrameElement>('preview-frame');
  if ($('preview').hidden) return;
  frame.contentWindow?.postMessage({ type: 'preview', property, tr: previewTranslations(previewLang) }, location.origin);
}

/** Opens the guest preview, in the stay's language or in a guest language. */
export function openPreview(lang = '') {
  previewLang = lang;
  $('preview').hidden = false;
  $<HTMLIFrameElement>('preview-frame').src = 'guest.html?preview=1' + (lang ? `&lang=${lang}` : '');
}

// ---------------- header actions ----------------
export function bindEditorActions() {
  // "⋯": rarely used tools (a JSON copy of the stay)
  const menu = $('more-menu');
  $('btn-more').onclick = (ev) => {
    ev.stopPropagation();
    menu.hidden = !menu.hidden;
  };
  document.addEventListener('click', () => (menu.hidden = true));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') menu.hidden = true;
  });
  $('btn-export').onclick = () => {
    const blob = new Blob([JSON.stringify(property, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${property.code || 'stay'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('btn-import').onclick = () => $('file-import').click();
  $<HTMLInputElement>('file-import').onchange = async (ev) => {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !row) return;
    try {
      const p = forHouse(normalizeProperty(JSON.parse(await file.text())));
      if (!await confirmBox(t('Replace everything in this stay with the imported file?'))) return;
      p.code = property.code;
      p.lang = property.lang;
      property = p;
      reindex();
      selId = property.root.id;
      changed();
    } catch (err) {
      void alertBox(t('Could not import: {error}', { error: (err as Error).message }));
    }
  };
  window.addEventListener('message', (ev) => {
    if (ev.origin === location.origin && ev.data?.type === 'preview-ready') pushPreview();
  });
  $('btn-preview').onclick = () => openPreview();
  const guests = async () => {
    await flush();
    if (row) void openBookings({ ...row, data: property });
  };
  $('btn-guests').onclick = () => void guests();
  $('share-guests').onclick = () => {
    $('share').hidden = true;
    void guests();
  };
  $('preview-close').onclick = () => {
    $('preview').hidden = true;
    $<HTMLIFrameElement>('preview-frame').src = 'about:blank';
  };
  $('btn-share').onclick = async () => {
    await flush();
    if (dirty) return void alertBox(t('Save your changes first (check the guest code).'));
    const url = `${guestPageUrl()}?code=${encodeURIComponent(property.code)}`;
    $('share-code').textContent = property.code;
    $<HTMLInputElement>('share-url').value = url;
    $<HTMLAnchorElement>('share-open').href = url;
    const img = document.createElement('img');
    img.alt = t('QR code');
    img.src = await QRCode.toDataURL(url, { margin: 1, width: 480 });
    $('share-qr').replaceChildren(img);
    $('share').hidden = false;
  };
  $('share-copy').onclick = async () => {
    const input = $<HTMLInputElement>('share-url');
    await navigator.clipboard.writeText(input.value).catch(() => input.select());
    $('share-copy').textContent = t('Copied ✓');
    setTimeout(() => ($('share-copy').textContent = t('Copy')), 1500);
  };
  document.addEventListener('click', (ev) => {
    if (!(ev.target as HTMLElement).closest('.popover, .ed-photo')) closePopover();
  });
}
