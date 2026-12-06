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

/** A number guests can call in an emergency. Built-in ones (police, fire, ambulance) keep an empty
 *  label and are shown in the guest's language; the host can rename, change or add any number. */
export interface EmergencyNumber {
  id: string;
  label: string;
  number: string;
}

/** "Quick info" at the top of the guest's Home: what guests need in the first minutes. Every field is optional. */
export interface QuickInfo {
  wifiName: string;
  wifiPassword: string;
  doorCode: string;
  checkIn: string; // "14:00"
  checkOut: string; // "11:00"
  zalo: string; // phone number used on Zalo
  sms: string; // phone number for text messages
  hospitalName: string;
  hospitalAddress: string;
  note: string;
  emergency: EmergencyNumber[];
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
  /** quick info for guests (Wi-Fi, door code, times, contact, emergency) */
  info: QuickInfo;
  requests: RequestSettings; // the guest "Requests" tab
  root: Entity; // the house itself
}
