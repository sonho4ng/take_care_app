// Helpers for the entity tree + upgrading old (v1, 360°) data.
import { HOUSE_RULES_DEFAULT, OLD_LATE_CHECKOUT, URGENT_KINDS, defaultRequestSettings } from './requests';
import type { Entity, HostProfile, Img, NearbyPlace, Perk, Property, QuickInfo, ReviewLink, Tip } from './types';
import { NEARBY_KINDS } from './types';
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

/** Does this guest see the secrets now? 'early' before activeFrom, 'expired' after activeUntil (a booking: check-in − 24 h … check-out + 4 h). */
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
  c.secretsHidden = true;
  return c;
}

/** The house as the host saves it: without what the server adds for guests. */
export function forHouse(p: Property): Property {
  p.info.checkInDate = p.info.checkOutDate = p.info.activeFrom = p.info.activeUntil = '';
  delete p.codeKind;
  delete p.secretsHidden;
  return p;
}

/** Booking codes: 6 characters, no look-alikes (0/O, 1/I/L). */
export function newBookingCode(): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(6));
  return [...b].map((x) => A[x % A.length]).join('');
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
    nearby: [],
    checkoutItems: [],
    houseRules: [...HOUSE_RULES_DEFAULT[lang]],
    mapUrl: '',
    arrival: '',
    host: emptyHost(),
    tips: [],
    perks: [],
    reviewLinks: [],
    idDocs: { enabled: false, note: '' },
    root: newEntity({ name: 'Overview', type: 'house' }),
  };
}

export function emptyHost(): HostProfile {
  return { name: '', photo: null, brand: '', email: '', website: '', facebook: '', instagram: '', away: null };
}

const isImg = (x: any) => !!x && Array.isArray(x.src) && x.src.length > 0;
const str = (x: unknown) => (typeof x === 'string' ? x : '');

export function normalizeHost(raw: any): HostProfile {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    name: str(o.name),
    photo: isImg(o.photo) ? o.photo : null,
    brand: str(o.brand),
    email: str(o.email),
    website: str(o.website),
    facebook: str(o.facebook),
    instagram: str(o.instagram),
    away: o.away && /^\d{1,2}:\d{2}$/.test(o.away.from) && /^\d{1,2}:\d{2}$/.test(o.away.to) ? { from: o.away.from, to: o.away.to } : null,
  };
}

/** Minutes since midnight of "HH:MM" in a time zone, now. */
function minutesIn(tz: string, now: Date): number {
  const [h, m] = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz || 'Asia/Ho_Chi_Minh' }).split(':').map(Number);
  return (h % 24) * 60 + m;
}
const mins = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
};
/** The host's quiet hours right now (house time): the time they answer again ("07:00"), else null. */
export function hostAwayUntil(host: HostProfile | undefined, tz: string, now = new Date()): string | null {
  const a = host?.away;
  if (!a) return null;
  const n = minutesIn(tz, now);
  const f = mins(a.from);
  const t = mins(a.to);
  if (f === t) return null;
  const inside = f < t ? n >= f && n < t : n >= f || n < t; // over midnight: 22:00 → 07:00
  return inside ? a.to : null;
}

/** Number of nights between two "YYYY-MM-DD" dates (0 when unknown). */
export function nightsOf(from: string, to: string): number {
  const a = Date.parse(from + 'T00:00:00Z');
  const b = Date.parse(to + 'T00:00:00Z');
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? Math.round((b - a) / 86400000) : 0;
}

/** The gifts this guest gets (a booking: by its nights; the house code / preview: all of them). */
export function perksFor(p: Property): Perk[] {
  if (p.codeKind !== 'booking') return p.perks;
  const n = nightsOf(p.info.checkInDate, p.info.checkOutDate);
  return n ? p.perks.filter((x) => x.minNights <= n) : p.perks;
}

/** A host profile has something to show. */
export const hasHost = (h: HostProfile) => !!(h.name || h.brand || h.photo);

export function newNearby(partial: Partial<NearbyPlace> & Pick<NearbyPlace, 'kind'>): NearbyPlace {
  return { id: newId('n'), name: '', description: '', distance: '', address: '', mapUrl: '', phone: '', image: null, website: '', hours: '', tags: [], offer: '', bookable: false, ...partial };
}

/** The fields of a place that are the same in every stay that has it (all but the distance). */
export function sharedNearby(n: NearbyPlace): Omit<NearbyPlace, 'distance'> {
  const { distance: _d, ...rest } = n;
  return rest;
}

function normalizeNearby(raw: unknown): NearbyPlace[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x) => x && typeof x === 'object' && NEARBY_KINDS.includes(x.kind))
    .map((x: any) => ({
      id: str(x.id) || newId('n'),
      kind: x.kind,
      name: str(x.name),
      description: str(x.description),
      distance: str(x.distance),
      address: str(x.address),
      mapUrl: str(x.mapUrl),
      phone: str(x.phone),
      image: isImg(x.image) ? x.image : null,
      website: str(x.website),
      hours: str(x.hours),
      tags: Array.isArray(x.tags) ? x.tags.filter((t: unknown) => typeof t === 'string' && t.trim()) : [],
      offer: str(x.offer),
      bookable: x.bookable === true,
    }));
}

function normalizeList<T>(raw: unknown, fn: (x: any) => T | null): T[] {
  return Array.isArray(raw) ? raw.filter((x) => x && typeof x === 'object').map(fn).filter((x): x is T => !!x) : [];
}

export const normalizeTips = (raw: unknown): Tip[] =>
  normalizeList(raw, (x) => ({ id: str(x.id) || newId('t'), title: str(x.title), text: str(x.text) }));
const normalizePerks = (raw: unknown): Perk[] =>
  normalizeList(raw, (x) => ({ id: str(x.id) || newId('g'), text: str(x.text), minNights: Math.max(0, Math.min(365, Math.floor(Number(x.minNights) || 0))), url: str(x.url) }));
const normalizeReviewLinks = (raw: unknown): ReviewLink[] =>
  normalizeList(raw, (x) => ({ id: str(x.id) || newId('r'), name: str(x.name), url: str(x.url) }));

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
  // the old "Late check-out" button: now a stay change with a time (Home → Change my stay)
  raw.requests.presets = raw.requests.presets.filter((p: { id?: string }) => p.id !== OLD_LATE_CHECKOUT);
  for (const p of raw.requests.presets) if (typeof p.urgent !== 'boolean') p.urgent = URGENT_KINDS.includes(p.id);
  raw.requests.enabled = raw.requests.enabled !== false;
  raw.address ??= '';
  raw.welcome ??= '';
  raw.nearby = normalizeNearby(raw.nearby);
  raw.checkoutItems = Array.isArray(raw.checkoutItems) ? raw.checkoutItems.filter((x: unknown) => typeof x === 'string') : [];
  // stays saved before house rules existed start with the default rules (an emptied list stays empty)
  raw.houseRules = Array.isArray(raw.houseRules) ? raw.houseRules.filter((x: unknown) => typeof x === 'string') : [...HOUSE_RULES_DEFAULT[raw.lang as 'en' | 'vi']];
  {
    const d = defaultQuickInfo();
    const old = raw.info && typeof raw.info === 'object' ? raw.info : {};
    if (typeof old.phone !== 'string' && typeof old.sms === 'string') old.phone = old.sms; // earlier "SMS" field
    const i: any = {};
    for (const k of Object.keys(d) as (keyof QuickInfo)[]) i[k] = typeof old[k] === 'string' ? old[k] : '';
    raw.info = i;
  }
  raw.mapUrl = str(raw.mapUrl);
  raw.arrival = str(raw.arrival);
  raw.host = normalizeHost(raw.host);
  raw.tips = normalizeTips(raw.tips);
  raw.perks = normalizePerks(raw.perks);
  raw.reviewLinks = normalizeReviewLinks(raw.reviewLinks);
  raw.idDocs = { enabled: raw.idDocs?.enabled === true, note: str(raw.idDocs?.note) };
  if (typeof raw.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.accent)) delete raw.accent;
  if (raw.codeKind !== 'house' && raw.codeKind !== 'booking') delete raw.codeKind;
  if (raw.secretsHidden !== true) delete raw.secretsHidden;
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

/** Editor only: the old, longer label of the water button (it wrapped on phones) becomes the new short one,
 *  unless the host renamed it. Returns true when something changed (the stay is then saved and translated again). */
export function upgradeLabels(p: Property): boolean {
  const w = p.requests.presets.find((x) => x.id === 'water_problem');
  if (!w || (w.label !== 'No water / hot water' && w.label !== 'Mất nước / nước nóng')) return false;
  w.label = p.lang === 'vi' ? 'Sự cố nước' : 'Water problem';
  return true;
}
