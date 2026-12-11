// Calendar sync: reading Airbnb / Booking.com exports. Run: cd host-web && npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedLabel, guestName, hostNote, isBlock, parseIcal } from '../supabase/functions/_shared/ical.ts';

const AIRBNB = [
  'BEGIN:VCALENDAR',
  'PRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 1.0//EN',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'DTEND;VALUE=DATE:20261226',
  'DTSTART;VALUE=DATE:20261224',
  'UID:1418fb94e984-f1b5ec52c7a37c4f3f4a1d1c6b6a2d3e@airbnb.com',
  'DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/det',
  ' ails/HMABC12345\\nPhone Number (Last 4 Digits): 4821', // an escaped new line, as in .ics files
  'SUMMARY:Reserved',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTEND;VALUE=DATE:20270105',
  'DTSTART;VALUE=DATE:20270101',
  'UID:7f3a9c-blocked@airbnb.com',
  'SUMMARY:Airbnb (Not available)',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('reads Airbnb reservations, with folded lines', () => {
  const ev = parseIcal(AIRBNB)!;
  assert.equal(ev.length, 2);
  assert.equal(ev[0].start, '2026-12-24');
  assert.equal(ev[0].end, '2026-12-26');
  assert.match(ev[0].description, /reservations\/details\/HMABC12345/);
  assert.equal(guestName(ev[0]), '');
  assert.equal(hostNote(ev[0], 'Airbnb'), 'Airbnb · https://www.airbnb.com/hosting/reservations/details/HMABC12345 · …4821');
});

test('days the host blocked are not guests', () => {
  const ev = parseIcal(AIRBNB)!;
  assert.equal(isBlock(ev[0]), false);
  assert.equal(isBlock(ev[1]), true);
});

test('Booking.com: every reservation is "CLOSED - Not available", no name', () => {
  const ev = parseIcal('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:abc@booking.com\nDTSTART;VALUE=DATE:20261230\nDTEND;VALUE=DATE:20270102\nSUMMARY:CLOSED - Not available\nEND:VEVENT\nEND:VCALENDAR')!;
  assert.equal(ev.length, 1);
  assert.equal(isBlock(ev[0]), false);
  assert.equal(guestName(ev[0]), '');
});

test('a channel manager that gives the guest name; cancelled events are left out', () => {
  const ev = parseIcal(
    'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nDTSTART:20261224T070000Z\nDTEND:20261226T040000Z\nSUMMARY:Nguyễn Văn An\nEND:VEVENT\nBEGIN:VEVENT\nUID:2\nSTATUS:CANCELLED\nDTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261225\nSUMMARY:Bob\nEND:VEVENT\nEND:VCALENDAR',
  )!;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].start, '2026-12-24');
  assert.equal(guestName(ev[0]), 'Nguyễn Văn An');
});

test('not a calendar', () => {
  assert.equal(parseIcal('<html>Login</html>'), null);
});

test('feed names from the link', () => {
  assert.equal(feedLabel('https://www.airbnb.com/calendar/ical/1.ics?s=x'), 'Airbnb');
  assert.equal(feedLabel('https://admin.booking.com/hotel/hoteladmin/ical.html?t=x'), 'Booking.com');
  assert.equal(feedLabel('https://example.org/cal.ics', 'Agoda VN'), 'Agoda VN');
});
