import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSettlements,
  createId,
  decodeItineraryShare,
  encodeItineraryShare,
  escapeIcsText,
  formatDoorsCountdown,
  formatIcsDate,
  getMinTicketPrice,
  parseTimeToMinutes,
  sanitizeHttpUrl,
} from './eventUtils.ts';
import type { EventItinerary } from '../types.ts';

test('createId includes prefix and generates unique values', () => {
  const a = createId('plan');
  const b = createId('plan');
  assert.ok(a.startsWith('plan-'));
  assert.notEqual(a, b);
});

test('getMinTicketPrice returns lowest tier price or null when empty', () => {
  assert.equal(getMinTicketPrice({ ticketPlatforms: [] }), null);
  assert.equal(
    getMinTicketPrice({
      ticketPlatforms: [
        {
          platformName: 'Ticketmaster',
          logoColor: '#026cdf',
          reliabilityScore: 99,
          directUrl: 'https://ticketmaster.com',
          tiers: [
            { tierName: 'VIP Pit / Lounge', basePrice: 120, fee: 20, totalPrice: 140, availableCount: 4, dealScore: 'VIP Pick', inStock: true },
            { tierName: 'General Admission', basePrice: 50, fee: 10, totalPrice: 60, availableCount: 10, dealScore: 'Standard', inStock: true },
          ],
        },
      ],
    }),
    60,
  );
});

test('sanitizeHttpUrl allows only http and https URLs', () => {
  const fallback = 'https://example.com/fallback.jpg';
  assert.equal(sanitizeHttpUrl('https://images.unsplash.com/photo-1', fallback), 'https://images.unsplash.com/photo-1');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)', fallback), fallback);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>', fallback), fallback);
  assert.equal(sanitizeHttpUrl('not a url', fallback), fallback);
});

test('parseTimeToMinutes orders 12h, 24h, and after-midnight times chronologically', () => {
  assert.ok(parseTimeToMinutes('6:00 PM') < parseTimeToMinutes('10:00 PM'));
  assert.ok(parseTimeToMinutes('11:00 PM', false) < parseTimeToMinutes('1:30 AM', true));
  assert.equal(parseTimeToMinutes('19:30'), 19 * 60 + 30);
  assert.equal(parseTimeToMinutes('12:00 AM'), 0);
  assert.equal(parseTimeToMinutes('12:00 PM'), 12 * 60);
});

test('formatIcsDate parses both ISO and display dates', () => {
  assert.equal(formatIcsDate('2026-06-20'), '20260620');
  assert.equal(formatIcsDate('Saturday, June 20, 2026'), '20260620');
  assert.equal(formatIcsDate('2026-02-30'), null);
  assert.equal(formatIcsDate('not a date'), null);
});

test('escapeIcsText escapes reserved iCalendar characters', () => {
  assert.equal(escapeIcsText('Doors; Stage, A\\B\nLine 2'), 'Doors\\; Stage\\, A\\\\B\\nLine 2');
});

test('calculateSettlements handles partial splits and removed crew members accurately', () => {
  const crew = [
    { id: 'c1', name: 'Alex', avatar: '#f43f5e', status: 'host' as const },
    { id: 'c2', name: 'Jordan', avatar: '#3b82f6', status: 'confirmed' as const },
    { id: 'c3', name: 'Elena', avatar: '#10b981', status: 'confirmed' as const },
  ];
  const expenses = [
    { id: 'e1', title: 'Rideshare', payerId: 'c1', amount: 60, category: 'Rideshare' as const, splitAmongIds: ['c1', 'c2'] },
    { id: 'e2', title: 'Former friend tab', payerId: 'removed-id', amount: 30, category: 'Other' as const, splitAmongIds: ['c3'] },
  ];
  const settlements = calculateSettlements(crew, expenses);
  assert.deepEqual(settlements, [
    { from: 'Jordan', to: 'Alex', amount: 30 },
    { from: 'Elena', to: 'Former Crew', amount: 30 },
  ]);
});

test('encodeItineraryShare and decodeItineraryShare round-trip safely and reject junk', () => {
  const sample: EventItinerary = {
    id: 'plan-1',
    eventId: 'ev-1',
    eventTitle: 'Neon Night 🎶',
    eventDate: 'Saturday, June 20, 2026',
    eventDateISO: '2026-06-20',
    eventVenue: 'Mirage',
    eventCity: 'New York, NY',
    bannerUrl: 'javascript:alert(1)',
    notes: 'Meet early',
    schedule: [],
    crew: [],
    expenses: [],
    checklist: [],
  };

  const token = encodeItineraryShare(sample);
  const decoded = decodeItineraryShare(token);
  assert.ok(decoded);
  assert.equal(decoded.eventTitle, 'Neon Night 🎶');
  assert.ok(decoded.bannerUrl.startsWith('https://'));
  assert.equal(decodeItineraryShare('not-valid-base64!!!'), null);
});

test('formatDoorsCountdown computes remaining time and past state', () => {
  const now = new Date(2026, 5, 20, 14, 0, 0).getTime(); // June 20, 2026 2:00 PM
  assert.equal(formatDoorsCountdown('2026-06-20', '4:00 PM - 11:00 PM', now), '2h 0m');
  assert.equal(formatDoorsCountdown('2026-06-19', '4:00 PM', now), 'Event passed');
  assert.equal(formatDoorsCountdown(undefined, '4:00 PM', now), null);
});
