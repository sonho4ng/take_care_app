// Line icons for the guest pages (Lucide, ISC licence: https://lucide.dev).
// One consistent set instead of emoji, which look different on every phone.
// Emoji the host picked themselves (custom request buttons) are still shown as they are.
import {
  AirVent,
  CalendarDays,
  LogIn,
  Luggage,
  Moon,
  Sparkles,
  Bath,
  BedDouble,
  BroomSparkles,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDot,
  Clock,
  CloudOff,
  Phone,
  CookingPot,
  Copy,
  DoorOpen,
  Droplet,
  Globe,
  House,
  Info,
  LogOut,
  KeyRound,
  MapPin,
  Maximize2,
  Menu,
  MessageCircle,
  MessageCircleQuestionMark,
  Play,
  Refrigerator,
  Search,
  Send,
  ShowerHead,
  Smartphone,
  Snowflake,
  Sofa,
  Star,
  ThermometerSun,
  Toilet,
  Trash,
  Tv,
  WashingMachine,
  Wifi,
  WifiOff,
  X,
  Zap,
  ConciergeBell,
  Utensils,
  Coffee,
  FerrisWheel,
  Navigation,
  Compass,
  Bell,
  TriangleExclamationPoint,
  ScrollText,
  Ban,
  Store,
  Gift,
  Tag,
  IdCard,
  Camera,
  Lightbulb,
  Route,
  Mail,
  Link,
  AtSign,
  ExternalLink,
  CalendarPlus,
  BadgePercent,
  Clock3,
  Map as MapIcon,
  CarFront,
} from 'lucide-static';
import type { EntityType } from '../../../shared/types';
import { DEFAULT_PRESETS, QUESTION_KIND } from '../../../shared/requests';

/** A Lucide SVG string, cleaned up for inline use (inherits colour and size from CSS). */
export function svg(src: string): string {
  return src
    .replace(/\s+/g, ' ')
    .replace(/<svg[^>]*?>/, '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">')
    .replace(/> </g, '><')
    .trim();
}

const Parking = svg(
  '<svg><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 17V7h4a3 3 0 0 1 0 6H9" /></svg>',
);

export const I = {
  back: svg(ChevronLeft),
  next: svg(ChevronRight),
  down: svg(ChevronDown),
  globe: svg(Globe),
  search: svg(Search),
  menu: svg(Menu),
  close: svg(X),
  zoom: svg(Maximize2),
  pin: svg(MapPin),
  home: svg(House),
  faq: svg(MessageCircleQuestionMark),
  requests: svg(ConciergeBell),
  chat: svg(MessageCircle),
  send: svg(Send),
  copy: svg(Copy),
  check: svg(Check),
  done: svg(CircleCheck),
  star: svg(Star),
  play: svg(Play),
  info: svg(Info),
  leave: svg(LogOut),
  phone: svg(Smartphone),
  wifi: svg(Wifi),
  key: svg(KeyRound),
  clock: svg(Clock),
  call: svg(Phone),
  offline: svg(CloudOff),
  nearby: svg(Compass),
  bell: svg(Bell),
  alert: svg(TriangleExclamationPoint),
  directions: svg(Navigation),
  transport: svg(CarFront),
  eat: svg(Utensils),
  drink: svg(Coffee),
  fun: svg(FerrisWheel),
  calendar: svg(CalendarDays),
  sparkles: svg(Sparkles),
  broom: svg(BroomSparkles),
  checkIn: svg(LogIn),
  checkOut: svg(LogOut),
  moon: svg(Moon),
  luggage: svg(Luggage),
  rules: svg(ScrollText),
  ban: svg(Ban),
  essentials: svg(Store),
  gift: svg(Gift),
  tag: svg(Tag),
  idCard: svg(IdCard),
  camera: svg(Camera),
  tip: svg(Lightbulb),
  route: svg(Route),
  mail: svg(Mail),
  link: svg(Link),
  social: svg(AtSign),
  external: svg(ExternalLink),
  book: svg(CalendarPlus),
  offer: svg(BadgePercent),
  hours: svg(Clock3),
  map: svg(MapIcon),
};

/** Icon of a stay change (early check-in, late check-out, extra night, luggage). */
export const CHANGE_ICONS: Record<string, string> = {
  early_checkin: I.checkIn,
  late_checkout: I.checkOut,
  extra_night: I.moon,
  luggage: I.luggage,
};

const TYPE: Record<EntityType, string> = {
  house: I.home,
  room: svg(DoorOpen),
  living_room: svg(Sofa),
  bedroom: svg(BedDouble),
  bathroom: svg(Bath),
  kitchen: svg(CookingPot),
  remote: svg(Smartphone),
  tv: svg(Tv),
  ac: svg(AirVent),
  fridge: svg(Refrigerator),
  washer: svg(WashingMachine),
  water_heater: svg(ThermometerSun),
  wifi: svg(Wifi),
  breaker: svg(Zap),
  lockbox: svg(KeyRound),
  trash: svg(Trash),
  parking: Parking,
  point: svg(CircleDot),
  other: I.pin,
};

/** Icon of a place / object. */
export const typeIcon = (type: string) => TYPE[type as EntityType] ?? I.pin;

const PRESET: Record<string, string> = {
  feedback: svg(Star),
  book: svg(CalendarPlus),
  lost_item: svg(Search),
  water: svg(Droplet),
  toilet_paper: svg(Toilet),
  towels: svg(Bath),
  bedding: svg(BedDouble),
  cleaning: svg(BroomSparkles),
  power: svg(Zap),
  water_problem: svg(ShowerHead),
  wifi: svg(WifiOff),
  ac: svg(Snowflake),
  late_checkout: svg(Clock),
  [QUESTION_KIND]: I.chat,
};

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Icon of a request button / request: the line icon for the built-in ones,
 * the host's own emoji when they changed it or added their own button.
 */
export function requestIcon(id: string, icon: string | null | undefined): string {
  const d = DEFAULT_PRESETS.find((x) => x.id === id);
  if (PRESET[id] && (id === QUESTION_KIND || !icon || icon === d?.icon || icon === '💬')) return PRESET[id];
  if (!icon) return I.chat;
  return `<span class="emo">${icon.replace(/[&<>"']/g, (c) => ESC[c])}</span>`;
}
