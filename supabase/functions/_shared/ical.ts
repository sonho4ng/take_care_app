// Reading the calendar export (iCal) of Airbnb, Booking.com, VRBO and channel managers.
// Used by the `ical` function (Deno) and the tests (Node), so it has no imports.

export interface CalEvent {
  uid: string;
  start: string; // "2026-12-24" (check-in day)
  end: string; // "2026-12-26" (check-out day)
  summary: string;
  description: string;
}

/** Lines of an .ics file, with folded lines joined (RFC 5545: a line starting with a space continues the previous one). */
function lines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

const unescape = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** "20261224" or "20261224T140000Z" → "2026-12-24" */
function day(v: string): string {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

/** Every event of the calendar (cancelled ones left out). null: this is not a calendar. */
export function parseIcal(text: string): CalEvent[] | null {
  if (!/BEGIN:VCALENDAR/i.test(text)) return null;
  const out: CalEvent[] = [];
  let ev: Record<string, string> | null = null;
  for (const line of lines(text)) {
    if (/^BEGIN:VEVENT/i.test(line)) ev = {};
    else if (/^END:VEVENT/i.test(line)) {
      if (ev && ev.UID && ev.DTSTART && (ev.STATUS ?? '').toUpperCase() !== 'CANCELLED') {
        const start = day(ev.DTSTART);
        const end = day(ev.DTEND ?? '') || start;
        if (start && end) out.push({ uid: ev.UID, start, end, summary: unescape(ev.SUMMARY ?? '').trim(), description: unescape(ev.DESCRIPTION ?? '').trim() });
      }
      ev = null;
    } else if (ev) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const name = line.slice(0, i).split(';')[0].toUpperCase();
      if (!(name in ev)) ev[name] = line.slice(i + 1);
    }
  }
  return out;
}

/** Days the host blocked (not a guest): Airbnb "Airbnb (Not available)", VRBO "Blocked". */
export function isBlock(e: CalEvent): boolean {
  return /^airbnb\s*\(not available\)$/i.test(e.summary) || /^blocked$/i.test(e.summary);
}

/** The guest's name when the calendar gives one ("Reserved", "CLOSED - Not available"… are not names). */
export function guestName(e: CalEvent): string {
  const s = e.summary.replace(/\s+/g, ' ').trim();
  if (!s || /reserved|not available|unavailable|closed|blocked|booked|booking|reservation|airbnb|vrbo/i.test(s)) return '';
  return s.slice(0, 80);
}

/** A short private note for the host: where it came from, the reservation link, the last digits of the phone. */
export function hostNote(e: CalEvent, label: string): string {
  const url = e.description.match(/https?:\/\/\S+/)?.[0] ?? '';
  const last4 = e.description.match(/Last 4 Digits\)?:\s*(\d{4})/i)?.[1] ?? '';
  return [label, url, last4 ? `…${last4}` : ''].filter(Boolean).join(' · ').slice(0, 500);
}

/** "Airbnb" / "Booking.com" / "VRBO" from the feed address, else the host's label. */
export function feedLabel(url: string, label = ''): string {
  if (label.trim()) return label.trim();
  const h = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  if (/airbnb/i.test(h)) return 'Airbnb';
  if (/booking\.com/i.test(h)) return 'Booking.com';
  if (/vrbo|homeaway/i.test(h)) return 'VRBO';
  if (/agoda/i.test(h)) return 'Agoda';
  return h.replace(/^www\./, '') || 'Calendar';
}
