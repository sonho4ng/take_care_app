// Helpers for the entity tree + upgrading old (v1, 360°) data.
import { defaultRequestSettings } from './requests';
import type { Entity, Img, Property, QuickInfo } from './types';
import type { HostLang } from './i18n';

export function newId(prefix: string): string {
  return prefix + Math.random().toString(36).slice(2, 10);
}

export function newEntity(partial: Partial<Entity> & Pick<Entity, 'name' | 'type'>): Entity {
  return { id: newId('e'), description: '', faqs: [], views: [], children: [], ...partial };
}

/** Default emergency numbers (Vietnam). The host can change them for a stay anywhere. */
export const DEFAULT_EMERGENCY = [
  { id: 'police', label: '', number: '113' },
  { id: 'fire', label: '', number: '114' },
  { id: 'ambulance', label: '', number: '115' },
];

export function defaultQuickInfo(): QuickInfo {
  return {
    wifiName: '',
    wifiPassword: '',
    doorCode: '',
    checkIn: '',
    checkOut: '',
    zalo: '',
    sms: '',
    hospitalName: '',
    hospitalAddress: '',
    note: '',
    emergency: DEFAULT_EMERGENCY.map((x) => ({ ...x })),
  };
}

export function emptyProperty(name = '', code = '', lang: HostLang = 'en'): Property {
  return {
    version: 2,
    lang,
    code,
    name,
    address: '',
    welcome: '',
    wayInVideo: null,
    info: defaultQuickInfo(),
    requests: defaultRequestSettings(),
    root: newEntity({ name: 'Overview', type: 'house' }),
  };
}

/** Depth-first walk. */
export function walk(e: Entity, fn: (e: Entity, parent: Entity | null, depth: number) => void, parent: Entity | null = null, depth = 0) {
  fn(e, parent, depth);
  for (const c of e.children) walk(c, fn, e, depth + 1);
}

/** Maps every entity id to { entity, parent }. */
export function indexTree(root: Entity): Map<string, { e: Entity; parent: Entity | null }> {
  const map = new Map<string, { e: Entity; parent: Entity | null }>();
  walk(root, (e, parent) => map.set(e.id, { e, parent }));
  return map;
}

/** Ids from the root down to `id` (inclusive), or [] if not found. */
export function pathTo(root: Entity, id: string): string[] {
  if (root.id === id) return [root.id];
  for (const c of root.children) {
    const p = pathTo(c, id);
    if (p.length) return [root.id, ...p];
  }
  return [];
}

export function countDescendants(e: Entity): number {
  let n = 0;
  walk(e, () => n++);
  return n - 1;
}

/** Index of the parent's view where the child is pinned, or -1. */
export function pinnedViewIndex(parent: Entity, childId: string): number {
  return parent.views.findIndex((v) => v.image && v.pins.some((p) => p.childId === childId));
}

/** Smallest source at least `w` wide (or the largest one). */
export function pickSrc(img: Img, w: number): string {
  return (img.src.find((s) => s.w >= w) ?? img.src[img.src.length - 1]).url;
}
export const thumbUrl = (img: Img) => img.src[0].url;
export const fullUrl = (img: Img) => img.src[img.src.length - 1].url;
export const srcset = (img: Img) => img.src.map((s) => `${s.url} ${s.w}w`).join(', ');

/** Fill in missing fields and upgrade v1 (360° tour) data, keeping its objects and FAQs. */
export function normalizeProperty(raw: any): Property {
  if (!raw || typeof raw !== 'object') throw new Error('Not a Take Care stay.');
  if (raw.version === 1 && Array.isArray(raw.scenes)) return upgradeV1(raw);
  if (raw.version !== 2 || !raw.root) throw new Error('Not a Take Care stay.');
  raw.lang = raw.lang === 'vi' ? 'vi' : 'en';
  raw.wayInVideo ??= null;
  if (!raw.requests || !Array.isArray(raw.requests.presets)) raw.requests = defaultRequestSettings();
  raw.requests.enabled = raw.requests.enabled !== false;
  raw.address ??= '';
  raw.welcome ??= '';
  {
    const d = defaultQuickInfo();
    const i = raw.info && typeof raw.info === 'object' ? raw.info : {};
    for (const k of Object.keys(d) as (keyof QuickInfo)[]) if (k !== 'emergency' && typeof i[k] !== 'string') i[k] = '';
    if (!Array.isArray(i.emergency)) i.emergency = d.emergency;
    i.emergency = i.emergency.filter((x: any) => x && typeof x.number === 'string').map((x: any) => ({ id: String(x.id ?? ''), label: String(x.label ?? ''), number: x.number }));
    raw.info = i;
  }
  if (typeof raw.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.accent)) delete raw.accent;
  walk(raw.root, (e: any) => {
    e.description ??= '';
    e.faqs ??= [];
    e.views ??= [];
    e.children ??= [];
    for (const v of e.views) {
      v.pins ??= [];
      v.image ??= null;
      v.label ??= '';
    }
  });
  return raw as Property;
}

function upgradeV1(old: any): Property {
  const p = emptyProperty(old.name ?? '', old.code ?? '');
  p.address = old.address ?? '';
  p.welcome = old.welcome ?? '';
  for (const s of old.scenes) {
    const room = newEntity({ name: s.name ?? 'Room', type: 'room' });
    for (const h of s.hotspots ?? []) {
      room.children.push(
        newEntity({
          name: h.name ?? 'Item',
          type: h.type ?? 'other',
          faqs: (h.faqs ?? []).map((f: any) => ({ id: f.id ?? newId('f'), question: f.question ?? '', answer: f.answer ?? '' })),
        }),
      );
    }
    p.root.children.push(room);
  }
  return p;
}
