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

export function defaultQuickInfo(): QuickInfo {
  return {
    wifiName: '',
    wifiPassword: '',
    doorCode: '',
    checkInDate: '',
    checkIn: '',
    checkOutDate: '',
    checkOut: '',
    activeFrom: '',
    activeUntil: '',
    phone: '',
    zalo: '',
    note: '',
  };
}

/** The stay code opens 24 h before check-in and closes 4 h after check-out. */
export const OPEN_BEFORE_CHECK_IN_H = 24;
export const OPEN_AFTER_CHECK_OUT_H = 4;

/** Local date + time ("2026-12-24", "14:00") in this device's time zone; no time = start (or end) of that day. */
function localMoment(date: string, time: string, endOfDay: boolean): Date | null {
  const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!d) return null;
  const t = time.match(/^(\d{1,2}):(\d{2})$/);
  const [h, m] = t ? [Number(t[1]), Number(t[2])] : endOfDay ? [24, 0] : [0, 0];
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, m);
}

/** Works out info.activeFrom / activeUntil from the check-in and check-out dates (host editor, host's time zone). */
export function updateActiveWindow(i: QuickInfo) {
  const from = localMoment(i.checkInDate, i.checkIn, false);
  const until = localMoment(i.checkOutDate, i.checkOut, true);
  i.activeFrom = from ? new Date(from.getTime() - OPEN_BEFORE_CHECK_IN_H * 3600e3).toISOString() : '';
  i.activeUntil = until ? new Date(until.getTime() + OPEN_AFTER_CHECK_OUT_H * 3600e3).toISOString() : '';
}

/** Can guests open the stay now? 'early' before activeFrom, 'expired' after activeUntil. */
export function stayAccess(i: Partial<QuickInfo> | undefined, now = Date.now()): 'open' | 'early' | 'expired' {
  const from = i?.activeFrom ? Date.parse(i.activeFrom) : NaN;
  const until = i?.activeUntil ? Date.parse(i.activeUntil) : NaN;
  if (!Number.isNaN(from) && now < from) return 'early';
  if (!Number.isNaN(until) && now > until) return 'expired';
  return 'open';
}

/** The secrets guests see only inside the stay's dates. */
export const SECRET_INFO = ['doorCode', 'wifiPassword'] as const;

/** Copy of the stay without its secrets when it is outside its dates (as the server sends it then). */
export function lockedStay(p: Property, now = Date.now()): Property {
  if (stayAccess(p.info, now) === 'open' || !SECRET_INFO.some((k) => p.info[k])) return p;
  const c = structuredClone(p);
  for (const k of SECRET_INFO) c.info[k] = '';
  return c;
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
    const old = raw.info && typeof raw.info === 'object' ? raw.info : {};
    if (typeof old.phone !== 'string' && typeof old.sms === 'string') old.phone = old.sms; // earlier "SMS" field
    const i: any = {};
    for (const k of Object.keys(d) as (keyof QuickInfo)[]) i[k] = typeof old[k] === 'string' ? old[k] : '';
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
