// The stay editor: places (360 photos), arrows, objects + FAQs, way-in routes.
// Edits are saved to Supabase automatically (debounced), so web and app stay in sync.
import { Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import type { MarkerConfig } from '@photo-sphere-viewer/markers-plugin';
import QRCode from 'qrcode';

import type { Hotspot, ObjectType, Property, Scene, SceneLink } from '../../shared/types';
import { OBJECT_TEMPLATES, OBJECT_TYPES } from '../../shared/templates';
import { buildViewerHtml } from '../../shared/viewerHtml';
import { ConflictError, getProperty, saveProperty, uploadPanorama, type PropertyRow } from './cloud';
import { guestPageUrl } from './shareLink';
import { $, busy, esc, setTab, uid } from './ui';

type Selection = { kind: 'scene' } | { kind: 'link'; id: string } | { kind: 'hotspot'; id: string };
type Tool = 'select' | 'link' | 'hotspot' | 'move';

let row: PropertyRow | null = null;
let property: Property = emptyProperty();
let sceneId: string | null = null;
let selection: Selection = { kind: 'scene' };
let tool: Tool = 'select';
let newLinkTarget = '';
let newHotspotType: ObjectType = 'remote';

export function emptyProperty(name = '', code = ''): Property {
  return { version: 1, code, name, address: '', welcome: '', scenes: [], routes: [] };
}

export function normalize(p: any): Property {
  if (!p || p.version !== 1 || !Array.isArray(p.scenes)) throw new Error('Not a Take Care stay file.');
  p.routes ??= [];
  for (const s of p.scenes) {
    s.links ??= [];
    s.hotspots ??= [];
    s.startYaw ??= 0;
    s.startPitch ??= 0;
    for (const h of s.hotspots) h.faqs ??= [];
  }
  return p as Property;
}

const CODE_RE = /^[A-Z0-9]{3,20}$/;
const scene = (): Scene | undefined => property.scenes.find((s) => s.id === sceneId);
const sceneName = (id: string) => property.scenes.find((s) => s.id === id)?.name ?? '(deleted)';
const selectedLink = (): SceneLink | undefined => {
  const sel = selection;
  return sel.kind === 'link' ? scene()?.links.find((l) => l.id === sel.id) : undefined;
};
const selectedHotspot = (): Hotspot | undefined => {
  const sel = selection;
  return sel.kind === 'hotspot' ? scene()?.hotspots.find((h) => h.id === sel.id) : undefined;
};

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
}

/** Saves now if there are pending changes. */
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

export function hasUnsavedChanges() {
  return dirty;
}

async function reload() {
  if (!row) return;
  const fresh = await getProperty(row.id);
  openEditor(fresh, sceneId);
}

// ---------------- open / close ----------------
export function openEditor(r: PropertyRow, keepSceneId?: string | null) {
  row = r;
  property = normalize(structuredClone(r.data));
  property.code = r.code;
  dirty = false;
  sceneId = property.scenes.find((s) => s.id === keepSceneId)?.id ?? property.scenes[0]?.id ?? null;
  selection = { kind: 'scene' };
  tool = 'select';
  destroyViewer();
  status('All changes saved ✓', 'ok');
  setTab('view');
  renderAll();
}

export async function closeEditor() {
  await flush();
  destroyViewer();
  row = null;
}

// ---------------- viewer ----------------
let viewer: Viewer | null = null;
let markers: MarkersPlugin | null = null;
let loadedImage = '';

function destroyViewer() {
  viewer?.destroy();
  viewer = null;
  markers = null;
  loadedImage = '';
}

export function resizeViewer() {
  viewer?.autoSize();
}

function ensureViewer(): void {
  const s = scene();
  $('viewer-empty').hidden = !!s;
  if (!s) {
    destroyViewer();
    return;
  }
  if (viewer) return;
  loadedImage = s.image;
  viewer = new Viewer({
    container: $('viewer'),
    panorama: s.image,
    defaultYaw: s.startYaw,
    defaultPitch: s.startPitch,
    navbar: ['zoom', 'move', 'fullscreen'],
    loadingTxt: 'Loading…',
    plugins: [[MarkersPlugin, {}]],
  });
  markers = viewer.getPlugin(MarkersPlugin) as MarkersPlugin;
  viewer.addEventListener('ready', () => refreshMarkers(), { once: true });
  viewer.addEventListener('click', ({ data }) => {
    if (data.rightclick) return;
    onPanoramaClick(data.yaw, data.pitch);
  });
  markers.addEventListener('select-marker', ({ marker }) => {
    const d = marker.data as { kind: 'link' | 'hotspot'; id: string };
    if (tool !== 'select') return;
    selection = { kind: d.kind, id: d.id };
    renderAll();
  });
}

async function showScene(id: string, force = false) {
  sceneId = id;
  selection = { kind: 'scene' };
  tool = 'select';
  renderAll();
  const s = scene();
  if (!s || !viewer) return;
  if (loadedImage === s.image && !force) return;
  loadedImage = s.image;
  markers?.clearMarkers();
  try {
    await viewer.setPanorama(s.image, { position: { yaw: s.startYaw, pitch: s.startPitch }, transition: false });
  } catch (e) {
    console.error(e);
  }
  if (sceneId === s.id) refreshMarkers();
}

function refreshMarkers() {
  const s = scene();
  if (!markers || !s) return;
  const list: MarkerConfig[] = [];
  for (const l of s.links) {
    list.push({
      id: 'link:' + l.id,
      position: { yaw: l.yaw, pitch: l.pitch },
      html: `<div class="tc-link"><div class="tc-arrow">➜</div><div class="tc-link-label">${esc(sceneName(l.to))}</div></div>`,
      anchor: 'center center',
      className: selection.kind === 'link' && selection.id === l.id ? 'tc-selected' : '',
      data: { kind: 'link', id: l.id },
    });
  }
  for (const h of s.hotspots) {
    list.push({
      id: 'hs:' + h.id,
      position: { yaw: h.yaw, pitch: h.pitch },
      html: `<div class="tc-pin">${OBJECT_TEMPLATES[h.type]?.icon ?? '📍'}</div>`,
      anchor: 'center center',
      tooltip: { content: esc(h.name), position: 'top center' },
      className: selection.kind === 'hotspot' && selection.id === h.id ? 'tc-selected' : '',
      data: { kind: 'hotspot', id: h.id },
    });
  }
  markers.setMarkers(list);
}

function onPanoramaClick(yaw: number, pitch: number) {
  const s = scene();
  if (!s) return;
  if (tool === 'link') {
    if (!newLinkTarget) return alert('Choose which place the arrow leads to first.');
    const link: SceneLink = { id: uid('l'), to: newLinkTarget, yaw, pitch };
    s.links.push(link);
    selection = { kind: 'link', id: link.id };
  } else if (tool === 'hotspot') {
    const t = OBJECT_TEMPLATES[newHotspotType];
    const h: Hotspot = {
      id: uid('h'),
      name: t.label,
      type: newHotspotType,
      yaw,
      pitch,
      faqs: t.questions.map((q) => ({ id: uid('f'), ...q })),
    };
    s.hotspots.push(h);
    selection = { kind: 'hotspot', id: h.id };
    setTab('right'); // phones: jump to the questions
  } else if (tool === 'move') {
    const item = selectedLink() ?? selectedHotspot();
    if (item) {
      item.yaw = yaw;
      item.pitch = pitch;
    }
  } else {
    return;
  }
  tool = 'select';
  changed();
}

// ---------------- photo upload ----------------
async function uploadPhoto(file: File): Promise<string | null> {
  if (!row) return null;
  try {
    busy(`Uploading ${file.name}…`);
    const { url, warning } = await uploadPanorama(file, row.id);
    if (warning) alert(warning);
    return url;
  } catch (e) {
    alert('Upload failed: ' + (e as Error).message);
    return null;
  } finally {
    busy(null);
  }
}

// ---------------- rendering ----------------
function changed() {
  save();
  renderAll();
}

function renderAll() {
  ensureViewer();
  renderLeft();
  renderToolbar();
  renderRight();
  refreshMarkers();
  $('viewer-wrap').classList.toggle('placing', tool !== 'select');
}

function renderLeft() {
  const p = property;
  const el = $('left');
  el.innerHTML = `
    <h3>Stay</h3>
    <label>Name</label><input data-f="name" value="${esc(p.name)}">
    <label>Guest code (what guests type or scan)</label><input data-f="code" value="${esc(p.code)}" style="text-transform:uppercase">
    <label>Address</label><input data-f="address" value="${esc(p.address)}">
    <label>Welcome message</label><textarea data-f="welcome">${esc(p.welcome)}</textarea>

    <h3>Places (360° photos)</h3>
    <p class="muted">The first place is where guests start.</p>
    ${p.scenes
      .map(
        (s, i) => `<div class="list-item ${s.id === sceneId ? 'cur' : ''}" data-scene="${s.id}">
          <span class="name">${i + 1}. ${esc(s.name)}</span>
          <span class="badge">➜${s.links.length} 📍${s.hotspots.length}</span>
        </div>`,
      )
      .join('')}
    <div class="box">
      <label>New place name</label><input id="new-scene-name" placeholder="e.g. Living room">
      <label>360° photo (equirectangular JPG from your 360 camera)</label>
      <input id="new-scene-file" type="file" accept="image/jpeg,image/png,image/webp">
      <details class="muted" style="margin-top:6px"><summary>or use an image URL</summary>
        <input id="new-scene-url" placeholder="https://…/living-room.jpg" style="margin-top:6px">
      </details>
      <div style="margin-top:8px"><button id="add-scene" class="primary">+ Add place</button></div>
    </div>

    <h3>Way-in routes <button id="add-route" class="small">+ Route</button></h3>
    <p class="muted">Ordered places from the street to the door. Guests tap "Way in" and walk step by step.</p>
    ${p.routes
      .map(
        (r) => `<div class="box" data-route="${r.id}">
          <div class="row"><input data-route-name value="${esc(r.name)}"><button class="small danger" data-route-del>Delete</button></div>
          <div class="chips">${
            r.sceneIds
              .map((sid, i) => `<span class="chip">${i + 1}. ${esc(sceneName(sid))}<button data-step-del="${i}" title="Remove">✕</button></span>`)
              .join('') || '<span class="muted">No steps yet</span>'
          }</div>
          <select data-step-add><option value="">+ Add step…</option>${p.scenes
            .map((s) => `<option value="${s.id}">${esc(s.name)}</option>`)
            .join('')}</select>
        </div>`,
      )
      .join('')}
  `;

  el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-f]').forEach((input) => {
    input.oninput = () => {
      const f = input.dataset.f as 'name' | 'code' | 'address' | 'welcome';
      property[f] = f === 'code' ? input.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : input.value;
      save();
    };
  });
  el.querySelectorAll<HTMLElement>('[data-scene]').forEach((item) => {
    item.onclick = () => {
      setTab('view');
      void showScene(item.dataset.scene!);
    };
  });
  $('add-scene').onclick = async () => {
    const name = $<HTMLInputElement>('new-scene-name').value.trim();
    const file = $<HTMLInputElement>('new-scene-file').files?.[0];
    const url = $<HTMLInputElement>('new-scene-url').value.trim();
    if (!name) return alert('Enter a name for the place.');
    if (!file && !url) return alert('Choose a 360° photo (or paste an image URL).');
    const image = file ? await uploadPhoto(file) : url;
    if (!image) return;
    const s: Scene = { id: uid('s'), name, image, startYaw: 0, startPitch: 0, links: [], hotspots: [] };
    property.scenes.push(s);
    save();
    setTab('view');
    void showScene(s.id);
  };
  $('add-route').onclick = () => {
    property.routes.push({ id: uid('r'), name: 'Way in from the street', sceneIds: [] });
    changed();
  };
  el.querySelectorAll<HTMLElement>('[data-route]').forEach((box) => {
    const r = property.routes.find((x) => x.id === box.dataset.route)!;
    box.querySelector<HTMLInputElement>('[data-route-name]')!.oninput = (e) => {
      r.name = (e.target as HTMLInputElement).value;
      save();
    };
    box.querySelector<HTMLButtonElement>('[data-route-del]')!.onclick = () => {
      if (!confirm(`Delete route "${r.name}"?`)) return;
      property.routes = property.routes.filter((x) => x !== r);
      changed();
    };
    box.querySelectorAll<HTMLButtonElement>('[data-step-del]').forEach((b) => {
      b.onclick = () => {
        r.sceneIds.splice(Number(b.dataset.stepDel), 1);
        changed();
      };
    });
    box.querySelector<HTMLSelectElement>('[data-step-add]')!.onchange = (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (v) r.sceneIds.push(v);
      changed();
    };
  });
}

function renderToolbar() {
  const el = $('toolbar');
  const s = scene();
  if (!s) {
    el.innerHTML = '<span class="muted">No place yet.</span>';
    return;
  }
  const others = property.scenes.filter((x) => x.id !== s.id);
  if (!others.some((o) => o.id === newLinkTarget)) newLinkTarget = others[0]?.id ?? '';
  const hint =
    tool === 'link'
      ? 'Tap on the photo where the arrow should be (e.g. on the floor toward the door).'
      : tool === 'hotspot'
        ? 'Tap on the object in the photo.'
        : tool === 'move'
          ? 'Tap the new position.'
          : '';
  el.innerHTML = `
    <b class="tb-title">${esc(s.name)}</b>
    <span class="tb-spacer"></span>
    <button data-tool="select" class="${tool === 'select' ? 'active' : ''}">🖐 Select</button>
    <span class="tb-group">
      <button data-tool="link" class="${tool === 'link' ? 'active' : ''}" ${others.length ? '' : 'disabled title="Add another place first"'}>➜ Arrow to</button>
      <select id="link-target">${others.map((o) => `<option value="${o.id}" ${o.id === newLinkTarget ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
    </span>
    <span class="tb-group">
      <button data-tool="hotspot" class="${tool === 'hotspot' ? 'active' : ''}">📍 Object</button>
      <select id="hotspot-type">${OBJECT_TYPES.map((t) => `<option value="${t}" ${t === newHotspotType ? 'selected' : ''}>${OBJECT_TEMPLATES[t].icon} ${OBJECT_TEMPLATES[t].label}</option>`).join('')}</select>
    </span>
    ${hint ? `<div class="hint">${hint} <button class="small" data-tool="select">Cancel</button></div>` : ''}
  `;
  el.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
    b.onclick = () => {
      tool = b.dataset.tool as Tool;
      renderAll();
    };
  });
  $<HTMLSelectElement>('link-target').onchange = (e) => (newLinkTarget = (e.target as HTMLSelectElement).value);
  $<HTMLSelectElement>('hotspot-type').onchange = (e) => (newHotspotType = (e.target as HTMLSelectElement).value as ObjectType);
}

function renderRight() {
  const el = $('right');
  const s = scene();
  if (!s) {
    el.innerHTML = '<p class="muted">Add a place first (Stay &amp; places).</p>';
    return;
  }
  const link = selectedLink();
  const hs = selectedHotspot();
  if (link) return renderLinkInspector(el, s, link);
  if (hs) return renderHotspotInspector(el, s, hs);
  selection = { kind: 'scene' };
  renderSceneInspector(el, s);
}

function renderSceneInspector(el: HTMLElement, s: Scene) {
  const idx = property.scenes.indexOf(s);
  el.innerHTML = `
    <h3>Place</h3>
    <label>Name</label><input id="s-name" value="${esc(s.name)}">
    <label>360° photo</label>
    <div class="row"><input id="s-image" value="${esc(s.image)}"><label class="button small">Replace…<input id="s-file" type="file" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <label>Start view</label>
    <button id="s-start">🎯 Use current view as start view</button>
    <div class="row wrap" style="margin-top:12px">
      <button id="s-up" ${idx === 0 ? 'disabled' : ''}>↑ Move up</button>
      <button id="s-down" ${idx === property.scenes.length - 1 ? 'disabled' : ''}>↓ Move down</button>
      <button id="s-del" class="danger">Delete place</button>
    </div>

    <h3>In this place</h3>
    ${s.links.map((l) => `<div class="list-item" data-sel-link="${l.id}"><span class="name">➜ to ${esc(sceneName(l.to))}</span></div>`).join('')}
    ${s.hotspots
      .map(
        (h) =>
          `<div class="list-item" data-sel-hs="${h.id}"><span class="name">${OBJECT_TEMPLATES[h.type]?.icon ?? '📍'} ${esc(h.name)}</span><span class="badge">${h.faqs.length} Q</span></div>`,
      )
      .join('')}
    ${s.links.length + s.hotspots.length ? '' : '<p class="muted">Nothing yet. Use the toolbar above the photo to add arrows and objects.</p>'}
  `;
  $<HTMLInputElement>('s-name').oninput = (e) => {
    s.name = (e.target as HTMLInputElement).value;
    save();
  };
  $<HTMLInputElement>('s-name').onchange = () => changed();
  $<HTMLInputElement>('s-image').onchange = (e) => {
    s.image = (e.target as HTMLInputElement).value.trim();
    save();
    void showScene(s.id, true);
  };
  $<HTMLInputElement>('s-file').onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const url = await uploadPhoto(file);
    if (!url) return;
    s.image = url;
    save();
    void showScene(s.id, true);
  };
  $('s-start').onclick = () => {
    if (!viewer) return;
    const pos = viewer.getPosition();
    s.startYaw = pos.yaw;
    s.startPitch = pos.pitch;
    save();
    alert('Start view saved.');
  };
  const move = (d: number) => {
    property.scenes.splice(idx, 1);
    property.scenes.splice(idx + d, 0, s);
    changed();
  };
  $('s-up').onclick = () => move(-1);
  $('s-down').onclick = () => move(1);
  $('s-del').onclick = () => {
    if (!confirm(`Delete "${s.name}" with all its arrows and objects?`)) return;
    property.scenes = property.scenes.filter((x) => x !== s);
    for (const o of property.scenes) o.links = o.links.filter((l) => l.to !== s.id);
    for (const r of property.routes) r.sceneIds = r.sceneIds.filter((id) => id !== s.id);
    save();
    sceneId = property.scenes[0]?.id ?? null;
    if (sceneId) void showScene(sceneId, true);
    else renderAll();
  };
  el.querySelectorAll<HTMLElement>('[data-sel-link]').forEach((i) => {
    i.onclick = () => {
      selection = { kind: 'link', id: i.dataset.selLink! };
      renderAll();
      focusOn(selectedLink());
    };
  });
  el.querySelectorAll<HTMLElement>('[data-sel-hs]').forEach((i) => {
    i.onclick = () => {
      selection = { kind: 'hotspot', id: i.dataset.selHs! };
      renderAll();
      focusOn(selectedHotspot());
    };
  });
}

function focusOn(item?: { yaw: number; pitch: number }) {
  if (item && viewer) viewer.animate({ yaw: item.yaw, pitch: item.pitch, speed: '6rpm' });
}

function bindBack() {
  $('back').onclick = () => {
    selection = { kind: 'scene' };
    tool = 'select';
    renderAll();
  };
}
const backButton = () => `<button id="back" class="small">← Back to place</button>`;
const repositionHelp = '<p class="muted">Reposition: tap the button, then tap the new spot on the photo (360° tab on phones).</p>';

function startMove() {
  tool = 'move';
  setTab('view');
  renderAll();
}

function renderLinkInspector(el: HTMLElement, s: Scene, l: SceneLink) {
  el.innerHTML = `
    ${backButton()}
    <h3 style="margin-top:14px">Arrow</h3>
    <label>Leads to</label>
    <select id="l-to">${property.scenes
      .filter((x) => x.id !== s.id)
      .map((o) => `<option value="${o.id}" ${o.id === l.to ? 'selected' : ''}>${esc(o.name)}</option>`)
      .join('')}</select>
    <div class="row wrap" style="margin-top:12px">
      <button id="l-move">✥ Reposition</button>
      <button id="l-go">Go to ${esc(sceneName(l.to))}</button>
    </div>
    ${repositionHelp}
    <div style="margin-top:12px"><button id="l-del" class="danger">Delete arrow</button></div>
  `;
  bindBack();
  $<HTMLSelectElement>('l-to').onchange = (e) => {
    l.to = (e.target as HTMLSelectElement).value;
    changed();
  };
  $('l-move').onclick = startMove;
  $('l-go').onclick = () => {
    setTab('view');
    void showScene(l.to);
  };
  $('l-del').onclick = () => {
    s.links = s.links.filter((x) => x !== l);
    selection = { kind: 'scene' };
    changed();
  };
}

function renderHotspotInspector(el: HTMLElement, s: Scene, h: Hotspot) {
  el.innerHTML = `
    ${backButton()}
    <h3 style="margin-top:14px">Object</h3>
    <label>Name guests see</label><input id="h-name" value="${esc(h.name)}">
    <label>Type</label>
    <select id="h-type">${OBJECT_TYPES.map((t) => `<option value="${t}" ${t === h.type ? 'selected' : ''}>${OBJECT_TEMPLATES[t].icon} ${OBJECT_TEMPLATES[t].label}</option>`).join('')}</select>
    <div class="row wrap" style="margin-top:10px">
      <button id="h-move">✥ Reposition</button>
      <button id="h-del" class="danger">Delete object</button>
    </div>

    <h3>Questions &amp; answers</h3>
    ${h.faqs
      .map(
        (f) => `<div class="faq" data-faq="${f.id}">
          <div class="row"><input data-q value="${esc(f.question)}" placeholder="Question"><button class="small danger" data-del title="Delete question">✕</button></div>
          <textarea data-a placeholder="Answer">${esc(f.answer)}</textarea>
        </div>`,
      )
      .join('')}
    <div class="row wrap">
      <button id="h-add-q">+ Question</button>
      <button id="h-add-tpl">+ Common questions for ${esc(OBJECT_TEMPLATES[h.type].label)}</button>
    </div>
  `;
  bindBack();
  $<HTMLInputElement>('h-name').oninput = (e) => {
    h.name = (e.target as HTMLInputElement).value;
    save();
  };
  $<HTMLInputElement>('h-name').onchange = () => refreshMarkers();
  $<HTMLSelectElement>('h-type').onchange = (e) => {
    h.type = (e.target as HTMLSelectElement).value as ObjectType;
    changed();
  };
  $('h-move').onclick = startMove;
  $('h-del').onclick = () => {
    if (!confirm(`Delete "${h.name}" and its questions?`)) return;
    s.hotspots = s.hotspots.filter((x) => x !== h);
    selection = { kind: 'scene' };
    changed();
  };
  el.querySelectorAll<HTMLElement>('[data-faq]').forEach((box) => {
    const f = h.faqs.find((x) => x.id === box.dataset.faq)!;
    box.querySelector<HTMLInputElement>('[data-q]')!.oninput = (e) => {
      f.question = (e.target as HTMLInputElement).value;
      save();
    };
    box.querySelector<HTMLTextAreaElement>('[data-a]')!.oninput = (e) => {
      f.answer = (e.target as HTMLTextAreaElement).value;
      save();
    };
    box.querySelector<HTMLButtonElement>('[data-del]')!.onclick = () => {
      h.faqs = h.faqs.filter((x) => x !== f);
      changed();
    };
  });
  $('h-add-q').onclick = () => {
    h.faqs.push({ id: uid('f'), question: '', answer: '' });
    changed();
  };
  $('h-add-tpl').onclick = () => {
    const have = new Set(h.faqs.map((f) => f.question.trim().toLowerCase()));
    const add = OBJECT_TEMPLATES[h.type].questions.filter((q) => !have.has(q.question.toLowerCase()));
    if (!add.length) return alert('All common questions are already added.');
    h.faqs.push(...add.map((q) => ({ id: uid('f'), ...q })));
    changed();
  };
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
  $<HTMLInputElement>('file-import').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !row) return;
    try {
      const p = normalize(JSON.parse(await file.text()));
      if (!confirm('Replace everything in this stay with the imported file?')) return;
      p.code = property.code; // keep this stay's code
      property = p;
      sceneId = property.scenes[0]?.id ?? null;
      destroyViewer();
      changed();
    } catch (err) {
      alert('Could not import: ' + (err as Error).message);
    }
  };
  $('btn-preview').onclick = () => {
    if (!property.scenes.length) return alert('Add at least one place first.');
    $<HTMLIFrameElement>('preview-frame').srcdoc = buildViewerHtml(property);
    $('preview').hidden = false;
  };
  $('preview-close').onclick = () => {
    $('preview').hidden = true;
    $<HTMLIFrameElement>('preview-frame').srcdoc = '';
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
}
