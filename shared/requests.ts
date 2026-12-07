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
}

export type EtaKind = 'within' | 'at';

/** Requests that are problems by default (the host can change it per button). */
export const URGENT_KINDS = ['power', 'water_problem', 'wifi', 'ac'];
/** After Done, the guest is asked "Is everything OK now?" for this long. */
export const CONFIRM_HOURS = 24;

export const QUESTION_KIND = 'question';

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
  { id: 'late_checkout', icon: '🕐', label: 'Late check-out', enabled: true },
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
export function awaitingConfirm(r: Pick<GuestRequest, 'status' | 'guest_ok' | 'done_at' | 'updated_at'>, now = Date.now()) {
  if (r.status !== 'done' || r.guest_ok != null) return false;
  const at = Date.parse(r.done_at || r.updated_at);
  return !Number.isNaN(at) && now - at < CONFIRM_HOURS * 3600_000;
}

export function isOpen(s: RequestStatus) {
  return s !== 'done' && s !== 'cancelled';
}

export const QUICK_REPLIES = ['On my way.', 'Within 30 minutes.', 'Done, please check.', 'Sorry, that is not available.'];
