// Guest requests ("Requests" tab): ready-made requests a guest can send with one tap,
// plus free questions. Each request is a chat between the guest and the host.

export interface RequestPreset {
  id: string; // stable id, stored on each request as its kind
  icon: string;
  label: string;
  enabled: boolean;
  /** a problem (power, water, Wi-Fi…): shown in red at the top, the host is reminded sooner */
  urgent?: boolean;
}

export interface RequestSettings {
  enabled: boolean;
  presets: RequestPreset[];
}

export type RequestStatus = 'new' | 'seen' | 'in_progress' | 'done' | 'cancelled';

export interface RequestMessage {
  id: number;
  sender: 'guest' | 'host';
  body: string;
  created_at: string;
  /** language it was written in */
  lang?: string | null;
  /** machine translation for the reader, and its language */
  translated?: string | null;
  tr_lang?: string | null;
}

export interface GuestRequest {
  id: string;
  kind: string; // preset id, or 'question'
  title: string;
  icon: string;
  status: RequestStatus;
  guest_unread: number;
  created_at: string;
  updated_at: string;
  messages: RequestMessage[];
  /** a problem (power, water…) */
  urgent?: boolean;
  /** when the host expects to be done ('within') or will come ('at') */
  eta_at?: string | null;
  eta_kind?: EtaKind | null;
  /** after Done: true = the guest said all good, false = still not working (the request was reopened) */
  guest_ok?: boolean | null;
  done_at?: string | null;
  /** a stay change (kind 'stay_change'): what the guest asked, and the host's answer */
  change?: StayChange | null;
  decision?: ChangeDecision | null;
}

export type EtaKind = 'within' | 'at';

// ---------- stay changes (early check-in, late check-out, extra night, luggage) ----------
export const CHANGE_KIND = 'stay_change';
/** A lost item, reported within 7 days after check-out. */
export const LOST_KIND = 'lost_item';
export type LostResult = 'found' | 'sent' | 'not_found';
/** Suggested check-out checklist (the host edits it). */
export const CHECKOUT_SUGGESTIONS = [
  'Turn off the air conditioning and the lights',
  'Close the windows',
  'Put the rubbish in the bin outside',
  'Leave the keys on the table',
];
/** House rules every new stay starts with (the host can edit or delete them). Shown in the guest FAQ tab. */
export const HOUSE_RULES_DEFAULT: Record<'en' | 'vi', string[]> = {
  en: ['No pets', 'No parties or events', 'Please do not damage furniture or equipment'],
  vi: ['Không mang theo thú cưng', 'Không tổ chức tiệc tùng', 'Không đập phá, làm hỏng đồ đạc'],
};
export type ChangeType = 'early_checkin' | 'late_checkout' | 'extra_night' | 'luggage';
export const CHANGE_TYPES: ChangeType[] = ['early_checkin', 'late_checkout', 'extra_night', 'luggage'];

export interface StayChange {
  type: ChangeType;
  /** wanted time 'HH:MM' (all but extra_night) */
  time?: string;
  /** extra nights */
  nights?: number;
  /** luggage: drop it before check-in, or leave it after check-out */
  when?: 'before' | 'after';
  /** the booking's times when the guest asked */
  was?: { checkIn: string; checkOut: string; checkOutDate: string };
}

/** The host's answer: yes (the time / nights agreed, a fee if any) or no (the reason is a message). */
export interface ChangeDecision {
  ok?: boolean;
  /** a lost item: what happened */
  result?: LostResult;
  time?: string;
  nights?: number;
  fee?: string;
}

export const CHANGE_ICON: Record<ChangeType, string> = { early_checkin: '🕘', late_checkout: '🕐', extra_night: '🌙', luggage: '🧳' };

/** Times every 30 minutes from `from` to `to` ('HH:MM', both included). */
export function halfHours(from: string, to: string): string[] {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const out: string[] = [];
  for (let x = Math.ceil(m(from) / 30) * 30; x <= m(to); x += 30) out.push(`${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`);
  return out;
}

/** Requests that are problems by default (the host can change it per button). */
export const URGENT_KINDS = ['power', 'water_problem', 'wifi', 'ac'];
/** After Done, the guest is asked "Is everything OK now?" for this long. */
export const CONFIRM_HOURS = 24;

export const QUESTION_KIND = 'question';
/** The old "Late check-out" button: replaced by stay changes (guests ask for a time; a yes moves the booking). */
export const OLD_LATE_CHECKOUT = 'late_checkout';

export const DEFAULT_PRESETS: RequestPreset[] = [
  { id: 'water', icon: '💧', label: 'Drinking water', enabled: true },
  { id: 'toilet_paper', icon: '🧻', label: 'Toilet paper', enabled: true },
  { id: 'towels', icon: '🛁', label: 'Fresh towels', enabled: true },
  { id: 'bedding', icon: '🛏️', label: 'Extra bedding', enabled: true },
  { id: 'cleaning', icon: '🧹', label: 'Cleaning', enabled: true },
  { id: 'power', icon: '⚡', label: 'Power problem', enabled: true, urgent: true },
  { id: 'water_problem', icon: '🚿', label: 'No water / hot water', enabled: true, urgent: true },
  { id: 'wifi', icon: '📶', label: 'Wi-Fi problem', enabled: true, urgent: true },
  { id: 'ac', icon: '❄️', label: 'AC problem', enabled: true, urgent: true },
];

export function defaultRequestSettings(): RequestSettings {
  return { enabled: true, presets: DEFAULT_PRESETS.map((p) => ({ ...p })) };
}

export const STATUS_STEPS: { status: RequestStatus; label: string }[] = [
  { status: 'new', label: 'Sent' },
  { status: 'seen', label: 'Seen' },
  { status: 'in_progress', label: 'In progress' },
  { status: 'done', label: 'Done' },
];

export const STATUS_TEXT: Record<RequestStatus, string> = {
  new: 'Sent. The host is being notified.',
  seen: 'The host has seen your request.',
  in_progress: 'Your request is being processed.',
  done: 'Done.',
  cancelled: 'Cancelled.',
};

export const HOST_STATUS_LABEL: Record<RequestStatus, string> = {
  new: 'New',
  seen: 'Seen',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled by guest',
};

/** Is this button a problem? (older stays saved before the setting existed: by its id) */
export const isUrgentPreset = (p: Pick<RequestPreset, 'id' | 'urgent'>) => p.urgent ?? URGENT_KINDS.includes(p.id);

/** Still waiting for the guest's "Is everything OK now?" */
export function awaitingConfirm(r: Pick<GuestRequest, 'status' | 'guest_ok' | 'done_at' | 'updated_at' | 'kind'>, now = Date.now()) {
  if (r.status !== 'done' || r.guest_ok != null || r.kind === CHANGE_KIND) return false;
  const at = Date.parse(r.done_at || r.updated_at);
  return !Number.isNaN(at) && now - at < CONFIRM_HOURS * 3600_000;
}

export function isOpen(s: RequestStatus) {
  return s !== 'done' && s !== 'cancelled';
}

export const QUICK_REPLIES = ['On my way.', 'Within 30 minutes.', 'Done, please check.', 'Sorry, that is not available.'];
