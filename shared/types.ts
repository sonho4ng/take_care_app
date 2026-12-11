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

/** "Nearby" tab: how to get around, where to eat, drink and have fun. */
export type NearbyKind = 'transport' | 'essentials' | 'eat' | 'drink' | 'play';
/** essentials: convenience store, ATM, money exchange, pharmacy, clinic… */
export const NEARBY_KINDS: NearbyKind[] = ['transport', 'essentials', 'eat', 'drink', 'play'];

/**
 * A place near the stay. The same place (same id) can be in several of the host's stays:
 * the host picks it again instead of typing it again, and a change is copied to those stays
 * (except `distance`, which belongs to each stay).
 */
export interface NearbyPlace {
  id: string;
  kind: NearbyKind;
  name: string; // shown as written (names of shops are not translated)
  description: string; // what to order, price, opening hours, how to book…
  distance: string; // from this stay, e.g. "5 min walk" (per stay)
  address: string;
  mapUrl: string; // Google Maps link (optional; else the name + address are searched)
  phone: string;
  image: Img | null;
  website: string; // website / Facebook page
  hours: string; // opening hours, e.g. "7:00–22:00"
  tags: string[]; // short labels: "Michelin", "Vegetarian"…
  offer: string; // a deal for this stay's guests, e.g. "10% off with this guide"
  /** guests can tap "Ask host to book" (creates a request) */
  bookable: boolean;
}

/** The host, shown in every stay (the same in all of the host's stays). Every field is optional. */
export interface HostProfile {
  name: string;
  photo: Img | null;
  brand: string; // e.g. "Localia Home"
  email: string;
  website: string;
  facebook: string;
  instagram: string;
  /** quiet hours ("22:00" → "07:00", the house's time): guests see that the host answers later. null: always answering. */
  away?: { from: string; to: string } | null;
}

/** "Good to know": a short info block (power sockets, money, Grab…). Same id in several stays = the same block. */
export interface Tip {
  id: string;
  title: string;
  text: string;
}

/** A gift for guests, e.g. "Free 4G SIM" for stays of 3 nights or more. */
export interface Perk {
  id: string;
  text: string;
  minNights: number; // 0 = every guest
  url: string; // optional link
}

/** "Leave a review" link (Airbnb, Google, Booking…), shown to guests who give 5 stars. */
export interface ReviewLink {
  id: string;
  name: string;
  url: string;
}

/** Passport / ID photos for the residence registration (only the host sees them; deleted after the stay). */
export interface IdDocsSettings {
  enabled: boolean;
  note: string; // e.g. "Needed for the residence registration with the local police."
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
  /** the guest "Nearby" tab (getting around, places to eat / drink, things to do) */
  nearby: NearbyPlace[];
  /** Check-out checklist the host writes (turn off the AC, rubbish out, keys on the table…). Guests tick it on check-out day. */
  checkoutItems: string[];
  /** House rules (no pets, no parties…), shown at the top of the guest FAQ tab. */
  houseRules: string[];
  /** Google Maps link of the house (else the address is searched) */
  mapUrl: string;
  /** the house's time zone (IANA); default Asia/Ho_Chi_Minh */
  timeZone?: string;
  /** How to get here (from the airport, by bus…) */
  arrival: string;
  /** the host (copied to all of the host's stays) */
  host: HostProfile;
  /** "Good to know" blocks, shown in the guest FAQ tab */
  tips: Tip[];
  /** gifts for guests (some only for longer stays) */
  perks: Perk[];
  /** where happy guests leave a review */
  reviewLinks: ReviewLink[];
  /** ask booking guests for passport / ID photos */
  idDocs: IdDocsSettings;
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
  /** the host marked the room ready for this guest (null: being cleaned / not yet) */
  room_ready_at?: string | null;
  /** the guest tapped "I have checked out" */
  checked_out_at?: string | null;
  /** the host checked the room (ok: all good; note: for the host only) */
  room_checked_at?: string | null;
  room_check_ok?: boolean | null;
  room_check_note?: string;
  /** the guest's stars after the stay, and the private note */
  review_rating?: number | null;
  review_note?: string;
  reviewed_at?: string | null;
  /** private note of the host (synced bookings: where it came from, the reservation link) */
  host_note?: string;
  /** the host sent the guest their link */
  link_sent_at?: string | null;
  /** 'manual' (typed by the host) or 'ical' (from a calendar: Airbnb, Booking.com…) */
  source?: string;
  /** last 9 digits of the guest's phone: the same guest across stays */
  phone_key?: string | null;
}
