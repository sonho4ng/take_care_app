// Data format v2: a tree of entities (house → rooms → objects → points…), normal photos.
// Shared by the host editor and the guest viewer.
import type { RequestSettings } from './requests';
import type { HostLang } from './i18n';

export type EntityType =
  | 'house'
  | 'room'
  | 'living_room'
  | 'bedroom'
  | 'bathroom'
  | 'kitchen'
  | 'remote'
  | 'tv'
  | 'ac'
  | 'fridge'
  | 'washer'
  | 'water_heater'
  | 'wifi'
  | 'breaker'
  | 'lockbox'
  | 'trash'
  | 'parking'
  | 'point'
  | 'other';

/** One uploaded photo in several sizes (smallest first). */
export interface Img {
  w: number;
  h: number;
  src: { w: number; url: string }[];
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
  /** shown at the top of the guest FAQ tab */
  pinned?: boolean;
}

export interface Pin {
  childId: string;
  /** position on the photo, 0–1 from the left / top */
  x: number;
  y: number;
}

export interface View {
  id: string;
  label: string;
  image: Img | null;
  pins: Pin[];
}

export const MAX_VIEWS = 6;

export interface Entity {
  id: string;
  name: string;
  type: EntityType;
  description: string;
  faqs: Faq[];
  views: View[]; // 0–6
  children: Entity[];
}

export interface WayInVideo {
  kind: 'file' | 'youtube';
  url: string;
  poster?: string;
  caption: string;
}

/** "Quick info" at the top of the guest's Home: what guests need in the first minutes. Every field is optional. */
export interface QuickInfo {
  wifiName: string;
  wifiPassword: string;
  doorCode: string;
  checkIn: string; // "14:00" (the house's usual time; a booking can change it)
  checkOut: string; // "11:00"
  // Filled in by the server for a booking code (never saved by the editor):
  checkInDate: string; // "2026-12-24"
  checkOutDate: string; // "2026-12-26"
  /** When this guest sees the door code / Wi-Fi password (ISO, UTC): check-in − 24 h … check-out + 4 h. '' = no limit. */
  activeFrom: string;
  activeUntil: string;
  phone: string; // the host's phone number (guests call it from the floating button)
  zalo: string; // phone number used on Zalo
  note: string;
}

export interface Property {
  version: 2;
  /** language the host writes in (guests get machine translations of it) */
  lang: HostLang;
  code: string;
  name: string;
  address: string;
  welcome: string;
  /** guest page colour (#rrggbb); none = the app's blue */
  accent?: string;
  wayInVideo: WayInVideo | null;
  /** quick info for guests (Wi-Fi, door code, times, how to reach the host) */
  info: QuickInfo;
  requests: RequestSettings; // the guest "Requests" tab
  root: Entity; // the house itself
  /** Set by the server for guests: opened with the house code (guide only) or a booking code. */
  codeKind?: 'house' | 'booking';
  /** Set by the server for guests: the door code / Wi-Fi password were left out. */
  secretsHidden?: boolean;
}

/** A guest's stay: own code and dates (the property's local date and time). */
export interface Booking {
  id: string;
  property_id: string;
  code: string;
  guest_name: string;
  guest_phone: string;
  check_in_date: string; // "2026-12-24"
  check_in_time: string; // "14:00:00"
  check_out_date: string;
  check_out_time: string;
  check_in_at: string; // ISO
  check_out_at: string;
  active_from: string; // check-in − 24 h
  active_until: string; // check-out + 4 h
  created_at: string;
}
