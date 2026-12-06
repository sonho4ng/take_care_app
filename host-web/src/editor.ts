// Stay editor v2: a tree of entities; each has up to 6 views (photos) with pins to its children,
// plus description and FAQ. Saved to Supabase automatically, so web and app stay in sync.
import QRCode from 'qrcode';

import type { Entity, EntityType, Property, View } from '../../shared/types';
import { MAX_VIEWS } from '../../shared/types';
import { DEFAULT_PRESETS } from '../../shared/requests';
import { ENTITY_TEMPLATES, ENTITY_TYPES, iconOf } from '../../shared/templates';
import { countDescendants, emptyProperty, indexTree, newEntity, newId, normalizeProperty, pickSrc, srcset, thumbUrl, walk } from '../../shared/tree';
import { ConflictError, MAX_VIDEO_MB, getProperty, saveProperty, uploadPhoto, uploadVideo, type PropertyRow } from './cloud';
import { guestPageUrl } from './shareLink';
import { $, busy, esc, setTab } from './ui';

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

function save() {
  dirty = true;
  status('Unsaved changes…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), 800);
  pushPreview();
}

export async function flush(): Promise<void> {
  clearTimeout(saveTimer);
  if (saving) await saving;
  if (!dirty || !row) return;
  if (!CODE_RE.test(property.code)) {
    status('Not saved: guest code must be 3–20 letters or digits', 'err');
    return;
  }
  dirty = false;
  status('Saving…');
  saving = (async () => {
    try {
      row = await saveProperty(row!, property);
      status('All changes saved ✓', 'ok');
    } catch (e) {
      if (e instanceof ConflictError) {
        alert('This stay was changed on another device. The latest version will be loaded.');
        await reload();
        return;
      }
      dirty = true;
      status('Not saved: ' + (e as Error).message, 'err');
    }
  })();
  await saving;
  saving = null;
}

export const hasUnsavedChanges = () => dirty;

async function reload() {
  if (!row) return;
  openEditor(await getProperty(row.id), selId);
}

// ---------------- open / close ----------------
export function openEditor(r: PropertyRow, keepSelId?: string) {
  row = r;
  property = normalizeProperty(structuredClone(r.data));
  property.code = r.code;
  reindex();
  selId = keepSelId && index.has(keepSelId) ? keepSelId : property.root.id;
  viewIdx = 0;
  dirty = false;
  status('All changes saved ✓', 'ok');
  setTab('view');
  renderAll();
}

export async function closeEditor() {
  await flush();
  closePopover();
  row = null;
}

export function resizeViewer() {
  /* photos are responsive; nothing to do */
}

function select(id: string, tab?: 'view' | 'right') {
  selId = id;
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
function addChild(parent: Entity, type: EntityType, name: string): Entity {
  const t = ENTITY_TEMPLATES[type];
  const child = newEntity({
    name: name.trim() || t.label,
    type,
    faqs: t.questions.map((q) => ({ id: newId('f'), ...q })),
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

function renderLeft() {
  const p = property;
  const v = p.wayInVideo;
  const el = $('left');
  el.innerHTML = `
    <details class="settings"${p.root.children.length ? '' : ' open'}>
      <summary>⚙️ Stay settings</summary>
      <label>Name</label><input data-f="name" value="${esc(p.name)}">
      <label>Guest code (what guests type or scan)</label><input data-f="code" value="${esc(p.code)}" style="text-transform:uppercase">
      <label>Address</label><input data-f="address" value="${esc(p.address)}">
      <label>Welcome message</label><textarea data-f="welcome">${esc(p.welcome)}</textarea>
      <label>Way-in video (optional)</label>
      ${
        v
          ? `<div class="box">${v.kind === 'youtube' ? '▶ YouTube' : '🎬 Uploaded video'}: <a href="${esc(v.url)}" target="_blank">open</a>
             <input id="video-caption" placeholder="Caption, e.g. From the main road to the gate" value="${esc(v.caption)}" style="margin-top:6px">
             <button id="video-remove" class="small danger" style="margin-top:6px">Remove video</button></div>`
          : `<div class="box">
             <label class="button">🎬 Upload video (max ${MAX_VIDEO_MB} MB)<input id="video-file" type="file" accept="video/mp4,video/quicktime,video/webm" hidden></label>
             <div class="row" style="margin-top:8px"><input id="video-yt" placeholder="or paste a YouTube link"><button id="video-yt-add" class="small">Add</button></div>
             </div>`
      }
    </details>
    ${requestSettingsHtml()}
    <h3>Everything in this stay</h3>
    <div class="tree">${treeRows(p.root, 0)}</div>
    <button id="tree-add" class="primary wide">+ Add inside "${esc(sel().id === p.root.id ? 'the house' : sel().name)}"</button>
  `;

  el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-f]').forEach((input) => {
    input.oninput = () => {
      const f = input.dataset.f as 'name' | 'code' | 'address' | 'welcome';
      property[f] = f === 'code' ? input.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : input.value;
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
  bindRequestSettings(el);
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
    $('video-remove').onclick = () => {
      if (!confirm('Remove the way-in video?')) return;
      property.wayInVideo = null;
      changed();
    };
  } else {
    $<HTMLInputElement>('video-file').onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file || !row) return;
      try {
        busy(`Uploading video (${(file.size / 1048576).toFixed(1)} MB)…`);
        const { url, poster } = await uploadVideo(file, row.id);
        property.wayInVideo = { kind: 'file', url, poster, caption: '' };
        changed();
      } catch (err) {
        alert('Upload failed: ' + (err as Error).message);
      } finally {
        busy(null);
      }
    };
    $('video-yt-add').onclick = () => {
      const url = $<HTMLInputElement>('video-yt').value.trim();
      if (!/(youtube\.com|youtu\.be)\//i.test(url)) return alert('Paste a YouTube link, e.g. https://youtu.be/…');
      property.wayInVideo = { kind: 'youtube', url, caption: '' };
      changed();
    };
  }
}

// ---------- guest requests settings ----------
let rqOpen = false;

function requestSettingsHtml(): string {
  const r = property.requests;
  return `<details class="settings" id="rq-settings"${rqOpen ? ' open' : ''}>
      <summary>🛎 Guest requests</summary>
      <label class="check"><input type="checkbox" id="rq-enabled" ${r.enabled ? 'checked' : ''}> Show the Requests tab to guests</label>
      <p class="muted">Buttons guests can tap. Untick to hide one; edit the icon or text as you like.</p>
      <div id="rq-list" ${r.enabled ? '' : 'style="opacity:.5"'}>
        ${r.presets
          .map(
            (p, i) => `<div class="rq-row ${p.enabled ? '' : 'off'}" data-i="${i}">
              <input type="checkbox" data-rq="enabled" ${p.enabled ? 'checked' : ''} title="Show this button">
              <input class="rq-icon" data-rq="icon" value="${esc(p.icon)}" maxlength="8">
              <input class="rq-label" data-rq="label" value="${esc(p.label)}" maxlength="60">
              ${DEFAULT_PRESETS.some((d) => d.id === p.id) ? '' : '<button class="small danger" data-rq-del title="Delete">✕</button>'}
            </div>`,
          )
          .join('')}
      </div>
      <div class="row" style="margin-top:6px">
        <button id="rq-add" class="small">+ Add a request</button>
        <button id="rq-reset" class="small">Reset to defaults</button>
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
      const f = input.dataset.rq as 'enabled' | 'icon' | 'label';
      if (f === 'enabled')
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
    const del = rowEl.querySelector<HTMLElement>('[data-rq-del]');
    if (del)
      del.onclick = () => {
        r.presets = r.presets.filter((x) => x !== p);
        changed();
      };
  });
  el.querySelector<HTMLElement>('#rq-add')!.onclick = () => {
    r.presets.push({ id: newId('rq'), icon: '🛎️', label: 'New request', enabled: true });
    rqOpen = true;
    changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('#rq-list .rq-label');
    inputs[inputs.length - 1]?.select();
  };
  el.querySelector<HTMLElement>('#rq-reset')!.onclick = () => {
    if (!confirm('Reset the request buttons to the defaults? Your own buttons will be removed.')) return;
    property.requests = { enabled: true, presets: DEFAULT_PRESETS.map((p) => ({ ...p })) };
    changed();
  };
}

function treeRows(e: Entity, depth: number): string {
  const isRoot = depth === 0;
  const open = !collapsed.has(e.id);
  const photos = e.views.filter((v) => v.image).length;
  const badges = [photos ? `📷${photos}` : '', e.faqs.length ? `❓${e.faqs.length}` : ''].filter(Boolean).join(' ');
  const row = `<div class="tree-row ${e.id === selId ? 'cur' : ''}" data-sel="${e.id}" style="padding-left:${6 + depth * 16}px">
      ${e.children.length ? `<button class="tw" data-toggle="${e.id}">${open ? '▾' : '▸'}</button>` : '<span class="tw"></span>'}
      <span class="ic">${iconOf(e.type)}</span>
      <span class="nm">${esc(isRoot ? 'House overview' : e.name)}</span>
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
  const title = isRoot ? 'House overview — photo of the whole house' : `${iconOf(e.type)} ${esc(e.name)}`;

  let html = `<div class="views-bar">
      <b class="vb-title">${title}</b>
      <div class="view-tabs">${e.views
        .map(
          (v, i) =>
            `<button class="vtab ${i === viewIdx ? 'on' : ''}" data-view="${i}">${v.image ? `<img src="${esc(thumbUrl(v.image))}" alt="">` : '<span class="noimg">📷</span>'}<span>${esc(v.label || `View ${i + 1}`)}</span></button>`,
        )
        .join('')}
        ${e.views.length < MAX_VIEWS ? `<button class="vtab add" id="view-add"><span class="noimg">＋</span><span>Add view</span></button>` : ''}
      </div>
    </div>`;

  if (!view) {
    html += `<div class="stage empty"><div>
      <p><b>No photo yet.</b></p>
      <p class="muted">${isRoot ? 'Add a photo of the whole house (front), then pin the rooms on it.' : 'Add a photo of this ' + (e.children.length ? 'place, then pin what is inside.' : 'item. You can pin details on it.')}</p>
      <p class="muted">Up to ${MAX_VIEWS} views, e.g. "Front", "Inside", "Control panel".</p>
      <button class="primary" id="view-add2">📷 Add a view</button></div></div>`;
  } else {
    html += `<div class="view-tools">
        <input id="view-label" value="${esc(view.label)}" placeholder="View name, e.g. Front">
        <label class="button small">${view.image ? 'Replace photo' : 'Choose photo'}<input id="view-file" type="file" accept="image/*" hidden></label>
        <button class="small" id="view-left" ${viewIdx === 0 ? 'disabled' : ''} title="Move left">←</button>
        <button class="small" id="view-right" ${viewIdx === e.views.length - 1 ? 'disabled' : ''} title="Move right">→</button>
        <button class="small danger" id="view-del">Delete view</button>
      </div>`;
    if (!view.image) {
      html += `<div class="stage empty"><label class="drop">📷 Take or choose a photo<input id="view-file2" type="file" accept="image/*" hidden></label></div>`;
    } else {
      const im = view.image;
      html += `<div class="stage"><div class="ed-photo" id="ed-photo" style="aspect-ratio:${im.w}/${im.h};--r:${(im.w / im.h).toFixed(4)}">
          <img src="${esc(pickSrc(im, 1280))}" srcset="${esc(srcset(im))}" sizes="900px" alt="" draggable="false">
          ${view.pins
            .map((pin) => {
              const c = index.get(pin.childId)?.e;
              return c
                ? `<button class="ed-pin" data-pin="${c.id}" style="left:${pin.x * 100}%;top:${pin.y * 100}%"><span class="ic">${iconOf(c.type)}</span><span class="lb">${esc(c.name)}</span></button>`
                : '';
            })
            .join('')}
        </div></div>
        <p class="muted stage-hint">Tap the photo to pin ${isRoot ? 'a room' : 'something inside'} · drag a pin to move it · tap a pin for options</p>`;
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
    e.views.push({ id: newId('v'), label: e.views.length ? '' : isRoot ? 'Front' : 'Overview', image: null, pins: [] });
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
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file || !row) return;
    try {
      busy('Uploading photo…');
      view.image = await uploadPhoto(file, row.id);
      changed();
    } catch (err) {
      alert('Upload failed: ' + (err as Error).message);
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
  $('view-del').onclick = () => {
    if (!confirm(`Delete the view "${view.label || 'View ' + (viewIdx + 1)}" and its pins?`)) return;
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
    `<div class="pop-title">Pin here</div>
     ${unpinned.length ? `<div class="pop-list">${unpinned.map((c) => `<button data-existing="${c.id}">${iconOf(c.type)} ${esc(c.name)}</button>`).join('')}</div><div class="pop-sep">or new</div>` : ''}
     <select id="pop-type">${ENTITY_TYPES.filter((t) => t !== 'house')
       .map((t) => `<option value="${t}" ${t === defType ? 'selected' : ''}>${ENTITY_TEMPLATES[t].icon} ${ENTITY_TEMPLATES[t].label}</option>`)
       .join('')}</select>
     <input id="pop-name" placeholder="Name (e.g. ${isRoot ? 'Kitchen' : 'Power button'})">
     <div class="row"><button class="primary" id="pop-add">Add</button><button id="pop-cancel">Cancel</button></div>`,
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
    `<div class="pop-title">${iconOf(c.type)} ${esc(c.name)}</div>
     <button class="primary wide" id="pop-open">Open (add its photos &amp; details)</button>
     <button class="wide" id="pop-unpin">Remove pin (keep the item)</button>
     <button class="wide" id="pop-cancel">Close</button>`,
  );
  pop.querySelector<HTMLElement>('#pop-open')!.onclick = () => select(c.id, 'view');
  pop.querySelector<HTMLElement>('#pop-unpin')!.onclick = () => {
    view.pins = view.pins.filter((p) => p !== pin);
    changed();
  };
  pop.querySelector<HTMLElement>('#pop-cancel')!.onclick = closePopover;
}

// ---------- right: details ----------
function renderRight() {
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
    ${parent ? `<button class="small" id="go-parent">← ${esc(parent.id === property.root.id ? 'House overview' : parent.name)}</button>` : ''}
    <h3 style="margin-top:12px">${isRoot ? 'House overview' : 'Details'}</h3>
    ${
      isRoot
        ? '<p class="muted">The first thing guests see: photos of the whole house with the rooms pinned on them.</p>'
        : `<label>Name</label><input id="e-name" value="${esc(e.name)}">
           <label>Type</label><select id="e-type">${ENTITY_TYPES.filter((t) => t !== 'house')
             .map((t) => `<option value="${t}" ${t === e.type ? 'selected' : ''}>${ENTITY_TEMPLATES[t].icon} ${ENTITY_TEMPLATES[t].label}</option>`)
             .join('')}</select>`
    }
    <label>Description</label><textarea id="e-desc" placeholder="What guests should know">${esc(e.description)}</textarea>

    <h3>Questions &amp; answers</h3>
    ${e.faqs
      .map(
        (f) => `<div class="faq" data-faq="${f.id}">
          <div class="row"><input data-q value="${esc(f.question)}" placeholder="Question"><button class="small danger" data-del title="Delete">✕</button></div>
          <textarea data-a placeholder="Answer">${esc(f.answer)}</textarea></div>`,
      )
      .join('')}
    <div class="row wrap">
      <button id="faq-add" class="small">+ Question</button>
      ${ENTITY_TEMPLATES[e.type].questions.length ? `<button id="faq-tpl" class="small">+ Common questions</button>` : ''}
    </div>

    <h3>Inside (${e.children.length})</h3>
    ${e.children
      .map((c) => {
        const pinned = e.views.some((v) => v.pins.some((p) => p.childId === c.id));
        return `<div class="list-item" data-open="${c.id}"><span class="name">${iconOf(c.type)} ${esc(c.name)}</span><span class="badge">${pinned ? '📍' : 'not pinned'}</span></div>`;
      })
      .join('')}
    <div class="box">
      <div class="row"><select id="add-type">${ENTITY_TYPES.filter((t) => t !== 'house')
        .map((t) => `<option value="${t}" ${t === (isRoot ? 'room' : 'other') ? 'selected' : ''}>${ENTITY_TEMPLATES[t].icon} ${ENTITY_TEMPLATES[t].label}</option>`)
        .join('')}</select></div>
      <div class="row" style="margin-top:6px"><input id="add-name" placeholder="Name"><button id="add-btn" class="primary small">+ Add</button></div>
      <p class="muted">Tip: tap the photo to add and pin in one step.</p>
    </div>

    ${
      isRoot
        ? ''
        : `<h3>Organize</h3>
      <div class="row wrap">
        <button class="small" id="e-up">↑ Up</button><button class="small" id="e-down">↓ Down</button>
      </div>
      <label>Move into</label>
      <select id="e-move"><option value="">— choose —</option>${parents
        .map(({ e: x, depth }) => `<option value="${x.id}" ${x.id === parent?.id ? 'disabled' : ''}>${'  '.repeat(depth)}${depth ? iconOf(x.type) + ' ' + esc(x.name) : '🏠 House overview'}</option>`)
        .join('')}</select>
      <button class="danger wide" id="e-del">Delete "${esc(e.name)}"${e.children.length ? ` and ${countDescendants(e)} inside` : ''}</button>`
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
    $('e-del').onclick = () => {
      const n = countDescendants(e);
      if (!confirm(`Delete "${e.name}"${n ? ` and the ${n} item(s) inside it` : ''}? This cannot be undone.`)) return;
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
  el.querySelectorAll<HTMLElement>('[data-faq]').forEach((box) => {
    const f = e.faqs.find((x) => x.id === box.dataset.faq)!;
    box.querySelector<HTMLInputElement>('[data-q]')!.oninput = (ev) => {
      f.question = (ev.target as HTMLInputElement).value;
      save();
    };
    box.querySelector<HTMLTextAreaElement>('[data-a]')!.oninput = (ev) => {
      f.answer = (ev.target as HTMLTextAreaElement).value;
      save();
    };
    box.querySelector<HTMLElement>('[data-del]')!.onclick = () => {
      e.faqs = e.faqs.filter((x) => x !== f);
      changed();
    };
  });
  $('faq-add').onclick = () => {
    e.faqs.push({ id: newId('f'), question: '', answer: '' });
    changed();
  };
  $('faq-tpl') &&
    ($('faq-tpl').onclick = () => {
      const have = new Set(e.faqs.map((f) => f.question.trim().toLowerCase()));
      const add = ENTITY_TEMPLATES[e.type].questions.filter((q) => !have.has(q.question.toLowerCase()));
      if (!add.length) return alert('All common questions are already added.');
      e.faqs.push(...add.map((q) => ({ id: newId('f'), ...q })));
      changed();
    });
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

// ---------------- preview (guest view in an iframe) ----------------
function pushPreview() {
  const frame = $<HTMLIFrameElement>('preview-frame');
  if (!$('preview').hidden) frame.contentWindow?.postMessage({ type: 'preview', property }, location.origin);
}

// ---------------- header actions ----------------
export function bindEditorActions() {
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
      const p = normalizeProperty(JSON.parse(await file.text()));
      if (!confirm('Replace everything in this stay with the imported file?')) return;
      p.code = property.code;
      property = p;
      reindex();
      selId = property.root.id;
      changed();
    } catch (err) {
      alert('Could not import: ' + (err as Error).message);
    }
  };
  window.addEventListener('message', (ev) => {
    if (ev.origin === location.origin && ev.data?.type === 'preview-ready') pushPreview();
  });
  $('btn-preview').onclick = () => {
    $('preview').hidden = false;
    $<HTMLIFrameElement>('preview-frame').src = 'guest.html?preview=1';
  };
  $('preview-close').onclick = () => {
    $('preview').hidden = true;
    $<HTMLIFrameElement>('preview-frame').src = 'about:blank';
  };
  $('btn-share').onclick = async () => {
    await flush();
    if (dirty) return alert('Save your changes first (check the guest code).');
    const url = `${guestPageUrl()}?code=${encodeURIComponent(property.code)}`;
    $('share-code').textContent = property.code;
    $<HTMLInputElement>('share-url').value = url;
    $<HTMLAnchorElement>('share-open').href = url;
    const img = document.createElement('img');
    img.alt = 'QR code';
    img.src = await QRCode.toDataURL(url, { margin: 1, width: 480 });
    $('share-qr').replaceChildren(img);
    $('share').hidden = false;
  };
  $('share-copy').onclick = async () => {
    const input = $<HTMLInputElement>('share-url');
    await navigator.clipboard.writeText(input.value).catch(() => input.select());
    $('share-copy').textContent = 'Copied ✓';
    setTimeout(() => ($('share-copy').textContent = 'Copy'), 1500);
  };
  document.addEventListener('click', (ev) => {
    if (!(ev.target as HTMLElement).closest('.popover, .ed-photo')) closePopover();
  });
}
