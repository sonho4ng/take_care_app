// Guest requests ("Requests" tab): ready-made requests a guest can send with one tap,
// plus free questions. Each request is a chat between the guest and the host.

export interface RequestPreset {
  id: string; // stable id, stored on each request as its kind
  icon: string;
  label: string;
  enabled: boolean;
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
}

export const QUESTION_KIND = 'question';

export const DEFAULT_PRESETS: RequestPreset[] = [
  { id: 'water', icon: '💧', label: 'Drinking water', enabled: true },
  { id: 'toilet_paper', icon: '🧻', label: 'Toilet paper', enabled: true },
  { id: 'towels', icon: '🛁', label: 'Fresh towels', enabled: true },
  { id: 'bedding', icon: '🛏️', label: 'Extra bedding', enabled: true },
  { id: 'cleaning', icon: '🧹', label: 'Cleaning', enabled: true },
  { id: 'power', icon: '⚡', label: 'Power problem', enabled: true },
  { id: 'water_problem', icon: '🚿', label: 'No water / hot water', enabled: true },
  { id: 'wifi', icon: '📶', label: 'Wi-Fi problem', enabled: true },
  { id: 'ac', icon: '❄️', label: 'AC problem', enabled: true },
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

export function isOpen(s: RequestStatus) {
  return s !== 'done' && s !== 'cancelled';
}

export const QUICK_REPLIES = ['On my way.', 'Within 30 minutes.', 'Done, please check.', 'Sorry, that is not available.'];
