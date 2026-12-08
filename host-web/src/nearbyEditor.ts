// Editor: "🗺 Nearby" panel — getting around, places to eat, places to drink, things to do.
// Places are kept per stay, but the host can pick places from their other stays instead of typing them again.
// A picked place keeps its id, so later changes are copied to every stay that has it (except the distance,
// which is different for each stay).
import type { HostProfile, NearbyKind, NearbyPlace, Property, Tip } from '../../shared/types';
import { NEARBY_KINDS } from '../../shared/types';
import { newNearby, sharedNearby, thumbUrl } from '../../shared/tree';
import { ConflictError, getProperty, listProperties, saveProperty, translateStay, uploadPhoto, type PropertyRow } from './cloud';
import { $, busy, esc } from './ui';
import { t } from './i18n';
import { H, NEARBY_ICON } from './hicons';
import { alertBox, confirmBox } from './dialog';

export interface NearbyCtx {
  property: () => Property;
  rowId: () => string | null;
  save: () => void;
  changed: () => void;
  back: () => void;
}

const KIND_ICON = NEARBY_ICON;
const KIND_TITLE: Record<NearbyKind, string> = {
  transport: 'Getting around',
  essentials: 'Essentials',
  eat: 'Places to eat',
  drink: 'Places to drink',
  play: 'Things to do',
};
const KIND_HINT: Record<NearbyKind, string> = {
  transport: 'e.g. Grab / Be, motorbike rental, airport taxi, bus stop',
  essentials: 'e.g. convenience store, ATM, money exchange, pharmacy, clinic',
  eat: 'e.g. phở for breakfast, seafood, a vegetarian place',
  drink: 'e.g. coffee shop, juice bar, rooftop bar',
  play: 'e.g. beach, market, museum, massage',
};

// ---------------- the host's other stays (the "library") ----------------
type Other = { id: string; name: string; places: NearbyPlace[] };
let others: Other[] | null = null;
let othersFor = '';
let loadingOthers: Promise<void> | null = null;

function loadOthers(ctx: NearbyCtx, rerender: () => void) {
  const id = ctx.rowId();
  if (!id || (others && othersFor === id) || loadingOthers) return;
  loadingOthers = listProperties()
    .then((rows) => {
      others = rows.filter((r) => r.id !== id).map((r) => ({ id: r.id, name: r.data.name || r.code, places: r.data.nearby ?? [] }));
      othersFor = id;
    })
    .catch(() => {
      others = [];
      othersFor = id;
    })
    .finally(() => {
      loadingOthers = null;
      rerender();
    });
}

/** Names of the other stays that have this place. */
const alsoIn = (placeId: string) => (others ?? []).filter((o) => o.places.some((n) => n.id === placeId)).map((o) => o.name);

/** Places of the other stays of this kind that this stay does not have yet (one per id). */
function pickable(p: Property, kind: NearbyKind): { place: NearbyPlace; stays: string[] }[] {
  const have = new Set(p.nearby.map((n) => n.id));
  const out = new Map<string, { place: NearbyPlace; stays: string[] }>();
  for (const o of others ?? [])
    for (const n of o.places) {
      if (n.kind !== kind || have.has(n.id) || !(n.name.trim() || n.description.trim())) continue;
      const x = out.get(n.id) ?? { place: n, stays: [] };
      x.stays.push(o.name);
      out.set(n.id, x);
    }
  return [...out.values()];
}

// ---------------- copying changes to the other stays ----------------
const edited = new Set<string>(); // places changed since the last copy
let syncTimer = 0;
let syncing: Promise<void> | null = null;

const editedTips = new Set<string>(); // "Good to know" blocks changed since the last copy
let hostEdited = false; // the host profile changed

/** "Good to know" block changed: copied to the other stays that have it. */
export const tipEdited = (id: string) => editedTips.add(id);
/** Host profile changed: copied to all of the host's stays. */
export const hostProfileEdited = () => (hostEdited = true);

interface Job {
  places: NearbyPlace[];
  tips: Tip[];
  host: HostProfile | null;
}

/** After the stay was saved: copy the changed places / "Good to know" blocks / host profile to the host's other stays. */
export function nearbySaved(rowId: string, p: Property) {
  if (!edited.size && !editedTips.size && !hostEdited) return;
  const places = p.nearby.filter((n) => edited.has(n.id)).map((n) => structuredClone(n));
  const tips = p.tips.filter((x) => editedTips.has(x.id)).map((x) => structuredClone(x));
  const host = hostEdited ? structuredClone(p.host) : null;
  edited.clear();
  editedTips.clear();
  hostEdited = false;
  if (!places.length && !tips.length && !host) return;
  const old = pending.get(rowId) ?? { places: [], tips: [], host: null };
  pending.set(rowId, {
    places: [...old.places.filter((x) => !places.some((n) => n.id === x.id)), ...places],
    tips: [...old.tips.filter((x) => !tips.some((n) => n.id === x.id)), ...tips],
    host: host ?? old.host,
  });
  clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => void flushNearbySync(), 2500);
}
const pending = new Map<string, Job>();

/** Copies what is waiting now (also called when leaving the editor). */
export async function flushNearbySync(): Promise<void> {
  clearTimeout(syncTimer);
  if (syncing) await syncing;
  if (!pending.size) return;
  const jobs = [...pending.entries()];
  pending.clear();
  syncing = (async () => {
    try {
      const rows = await listProperties();
      for (const [fromId, job] of jobs) for (const r of rows) if (r.id !== fromId) await copyInto(r, job);
    } catch (e) {
      console.warn('Nearby: could not copy changes to the other stays', e);
    }
  })();
  await syncing;
  syncing = null;
}

/** Puts the new version of the places (keeping that stay's distance), "Good to know" blocks and host profile into one stay.
 *  Retries if it was just saved elsewhere. */
async function copyInto(r: PropertyRow, job: Job) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const list = r.data.nearby ?? [];
    let changed = false;
    const next = list.map((x) => {
      const src = job.places.find((n) => n.id === x.id);
      if (!src) return x;
      const merged = { ...sharedNearby(src), distance: x.distance };
      if (JSON.stringify(merged) !== JSON.stringify(x)) changed = true;
      return merged;
    });
    const tips = (r.data.tips ?? []).map((x) => {
      const src = job.tips.find((n) => n.id === x.id);
      if (!src || JSON.stringify(src) === JSON.stringify(x)) return x;
      changed = true;
      return structuredClone(src);
    });
    const host = job.host && JSON.stringify(job.host) !== JSON.stringify(r.data.host) ? structuredClone(job.host) : r.data.host;
    if (host !== r.data.host) changed = true;
    if (!changed) return;
    try {
      await saveProperty(r, { ...r.data, nearby: next, tips, host });
      const o = others?.find((x) => x.id === r.id);
      if (o) o.places = next;
      void translateStay(r.id).catch(() => {}); // the texts of that stay changed too
      return;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      r = await getProperty(r.id);
    }
  }
}

// ---------------- the panel ----------------
const openIds = new Set<string>();
let picking: NearbyKind | null = null;

export const nearbyCount = (p: Property) => p.nearby.length;

export function renderNearbyPanel(ctx: NearbyCtx) {
  const el = $('right');
  const p = ctx.property();
  const rerender = () => renderNearbyPanel(ctx);
  loadOthers(ctx, rerender);

  const placeBox = (n: NearbyPlace, i: number, list: NearbyPlace[]) => {
    const linked = alsoIn(n.id);
    return `<details class="faq nb" data-nb="${n.id}"${openIds.has(n.id) ? ' open' : ''}>
      <summary><span class="nb-title">${esc(n.name || t('New place'))}</span>${n.distance ? `<small class="muted"> · ${esc(n.distance)}</small>` : ''}${linked.length ? ` <span class="badge" title="${esc(t('Also in: {stays}', { stays: linked.join(', ') }))}">${H.linked}${linked.length}</span>` : ''}</summary>
      <label>${t('Name')}</label><input data-nf="name" value="${esc(n.name)}" placeholder="${esc(t(KIND_HINT[n.kind]))}">
      <label>${t('Distance from this stay')}</label><input data-nf="distance" value="${esc(n.distance)}" placeholder="${esc(t('e.g. 5 min walk'))}">
      <label>${t('Description')}</label><textarea data-nf="description" placeholder="${esc(t('What to order, price, opening hours, how to book…'))}">${esc(n.description)}</textarea>
      <label>${t('Address')}</label><input data-nf="address" value="${esc(n.address)}">
      <label>${t('Google Maps link (optional)')}</label><input data-nf="mapUrl" value="${esc(n.mapUrl)}" placeholder="https://maps.app.goo.gl/…">
      <label>${t('Phone (optional)')}</label><input data-nf="phone" type="tel" value="${esc(n.phone)}">
      <label>${t('Opening hours (optional)')}</label><input data-nf="hours" value="${esc(n.hours)}" placeholder="${esc(t('e.g. 7:00–22:00'))}">
      <label>${t('Website or Facebook page (optional)')}</label><input data-nf="website" value="${esc(n.website)}" placeholder="https://…">
      <label>${t('Labels (optional, separated by commas)')}</label><input data-ntags value="${esc(n.tags.join(', '))}" placeholder="${esc(t('e.g. Michelin, Vegetarian, Local favourite'))}">
      <label>${t('Offer for your guests (optional)')}</label><input data-nf="offer" value="${esc(n.offer)}" placeholder="${esc(t('e.g. 10% off with this guide'))}">
      <label class="check"><input type="checkbox" data-nbook ${n.bookable ? 'checked' : ''}> ${t('Guests can ask you to book (a request is sent to you)')}</label>
      <label>${t('Photo (optional)')}</label>
      <div class="row nb-photo">
        ${n.image ? `<img src="${esc(thumbUrl(n.image))}" alt="">` : ''}
        <label class="button small">${t(n.image ? 'Replace photo' : 'Choose photo')}<input data-nphoto type="file" accept="image/*" hidden></label>
        ${n.image ? `<button class="small danger" data-nphoto-del>${t('Remove')}</button>` : ''}
      </div>
      ${linked.length ? `<p class="muted small"><span class="inl">${H.linked}</span>${esc(t('Also in: {stays}. Changes are copied there too (except the distance).', { stays: linked.join(', ') }))}</p>` : ''}
      <div class="row wrap" style="margin-top:8px">
        <button class="small" data-nmove="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="small" data-nmove="1" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="small danger" data-ndel>${t('Remove from this stay')}</button>
      </div>
    </details>`;
  };

  const section = (k: NearbyKind) => {
    const list = p.nearby.filter((n) => n.kind === k);
    const avail = others ? pickable(p, k) : [];
    const picker =
      picking === k
        ? `<div class="box nb-pick">
            ${
              avail.length
                ? `<label class="check"><input type="checkbox" data-pick-all> <b>${t('Select all')}</b></label>
                   ${avail
                     .map(
                       ({ place, stays }) =>
                         `<label class="check"><input type="checkbox" data-pick="${place.id}"> ${esc(place.name || t('New place'))} <small class="muted">· ${esc(stays.join(', '))}</small></label>`,
                     )
                     .join('')}
                   <div class="row" style="margin-top:6px"><button class="primary small" data-pick-add>${t('Add selected')}</button><button class="small" data-pick-cancel>${t('Cancel')}</button></div>`
                : `<p class="muted">${t(others ? 'Your other stays have no other places of this kind.' : 'Loading…')}</p><button class="small" data-pick-cancel>${t('Close')}</button>`
            }
          </div>`
        : '';
    return `<h4 class="faq-group"><span class="inl">${KIND_ICON[k]}</span>${esc(t(KIND_TITLE[k]))} <span class="muted">(${list.length})</span></h4>
      ${list.map((n, i) => placeBox(n, i, list)).join('')}
      <div class="row wrap">
        <button class="small" data-nadd="${k}">${t('+ New')}</button>
        <button class="small" data-npick="${k}" ${others && !avail.length ? 'disabled' : ''}>${t('+ From my other stays')}${others && avail.length ? ` (${avail.length})` : ''}</button>
      </div>
      ${picker}`;
  };

  el.innerHTML = `
    <button class="small" id="nb-back">${H.back} ${t('Back')}</button>
    <h3 style="margin-top:12px">${t('Nearby')}</h3>
    <p class="muted">${t('Guests see these in the "Nearby" tab. Places you add here can be picked again for your other stays, so you type them only once.')}</p>
    ${NEARBY_KINDS.map(section).join('')}
  `;

  const placeOf = (box: HTMLElement) => p.nearby.find((n) => n.id === box.dataset.nb);
  $('nb-back').onclick = ctx.back;
  el.querySelectorAll<HTMLDetailsElement>('[data-nb]').forEach((box) => {
    const n = placeOf(box);
    if (!n) return;
    box.ontoggle = () => (box.open ? openIds.add(n.id) : openIds.delete(n.id));
    box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-nf]').forEach((input) => {
      const f = input.dataset.nf as 'name' | 'distance' | 'description' | 'address' | 'mapUrl' | 'phone' | 'hours' | 'website' | 'offer';
      input.oninput = () => {
        n[f] = input.value;
        if (f !== 'distance') edited.add(n.id);
        if (f === 'name') box.querySelector('.nb-title')!.textContent = n.name || t('New place');
        ctx.save();
      };
    });
    box.querySelector<HTMLInputElement>('[data-ntags]')!.oninput = (ev) => {
      n.tags = (ev.target as HTMLInputElement).value.split(/[,，]/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
      edited.add(n.id);
      ctx.save();
    };
    box.querySelector<HTMLInputElement>('[data-nbook]')!.onchange = (ev) => {
      n.bookable = (ev.target as HTMLInputElement).checked;
      edited.add(n.id);
      ctx.save();
    };
    box.querySelector<HTMLInputElement>('[data-nphoto]')!.onchange = async (ev) => {
      const input = ev.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        busy(t('Uploading photo…'));
        n.image = await uploadPhoto(file, 'nearby');
        edited.add(n.id);
        ctx.changed();
      } catch (err) {
        void alertBox(t('Upload failed: {error}', { error: (err as Error).message }));
      } finally {
        busy(null);
      }
    };
    const del = box.querySelector<HTMLElement>('[data-nphoto-del]');
    if (del)
      del.onclick = () => {
        n.image = null;
        edited.add(n.id);
        ctx.changed();
      };
    box.querySelectorAll<HTMLElement>('[data-nmove]').forEach((b) => {
      b.onclick = () => {
        const same = p.nearby.filter((x) => x.kind === n.kind);
        const other = same[same.indexOf(n) + Number(b.dataset.nmove)];
        if (!other) return;
        const i = p.nearby.indexOf(n);
        const j = p.nearby.indexOf(other);
        [p.nearby[i], p.nearby[j]] = [p.nearby[j], p.nearby[i]];
        ctx.changed();
      };
    });
    box.querySelector<HTMLElement>('[data-ndel]')!.onclick = async () => {
      const linked = alsoIn(n.id);
      const msg = linked.length
        ? t('Remove "{name}" from this stay? It stays in: {stays}.', { name: n.name || t('New place'), stays: linked.join(', ') })
        : t('Remove "{name}"?', { name: n.name || t('New place') });
      if (!await confirmBox(msg, { danger: true, ok: t('Remove') })) return;
      p.nearby = p.nearby.filter((x) => x !== n);
      edited.delete(n.id);
      ctx.changed();
    };
  });
  el.querySelectorAll<HTMLElement>('[data-nadd]').forEach((b) => {
    b.onclick = () => {
      const n = newNearby({ kind: b.dataset.nadd as NearbyKind });
      p.nearby.push(n);
      openIds.add(n.id);
      ctx.changed();
      el.querySelector<HTMLInputElement>(`[data-nb="${n.id}"] [data-nf="name"]`)?.focus();
    };
  });
  el.querySelectorAll<HTMLElement>('[data-npick]').forEach((b) => {
    b.onclick = () => {
      picking = picking === b.dataset.npick ? null : (b.dataset.npick as NearbyKind);
      rerender();
    };
  });
  const pickBox = el.querySelector<HTMLElement>('.nb-pick');
  if (pickBox) {
    const boxes = () => [...pickBox.querySelectorAll<HTMLInputElement>('[data-pick]')];
    const all = pickBox.querySelector<HTMLInputElement>('[data-pick-all]');
    if (all) all.onchange = () => boxes().forEach((x) => (x.checked = all.checked));
    pickBox.querySelector<HTMLElement>('[data-pick-cancel]')!.onclick = () => {
      picking = null;
      rerender();
    };
    const add = pickBox.querySelector<HTMLElement>('[data-pick-add]');
    if (add)
      add.onclick = () => {
        const ids = boxes().filter((x) => x.checked).map((x) => x.dataset.pick!);
        if (!ids.length) return void alertBox(t('Tick the places to add.'));
        for (const id of ids) {
          const src = pickable(p, picking!).find((x) => x.place.id === id)?.place;
          if (src) p.nearby.push(structuredClone(src)); // same id: later changes are shared
        }
        picking = null;
        ctx.changed();
      };
  }
}
