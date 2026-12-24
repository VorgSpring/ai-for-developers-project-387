import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  cancelBooking,
  createBooking,
  getTakenStartTimes,
  getUpcomingBookings,
} from '../src/bookings.ts';
import { createEmbeddedDatabase } from '../src/db/embedded.ts';

const NOW = new Date('2026-03-27T12:00:00Z');
const STARTS_AT = '2026-03-30T09:00:00.000Z';
const REQUEST = { startsAt: STARTS_AT, guestName: 'Анна', guestEmail: 'anna@example.com' };

let embedded: Awaited<ReturnType<typeof createEmbeddedDatabase>>;

beforeAll(async () => {
  embedded = await createEmbeddedDatabase();
});

afterAll(async () => {
  await embedded.close();
});

it('books, lists, cancels and frees a slot in the embedded database', async () => {
  const { db } = embedded;

  const booking = await createBooking(db, REQUEST, NOW);
  expect(booking?.startsAt).toBe(STARTS_AT);
  expect(await createBooking(db, REQUEST, NOW)).toBeUndefined();
  expect(await getTakenStartTimes(db, NOW)).toEqual(new Set([Date.parse(STARTS_AT)]));
  expect(await getUpcomingBookings(db, NOW)).toEqual([
    { ...REQUEST, id: booking!.id, comment: undefined, createdAt: NOW.toISOString() },
  ]);

  expect(await cancelBooking(db, booking!.id, NOW)).toBe(true);
  expect(await getUpcomingBookings(db, NOW)).toEqual([]);
  expect(await createBooking(db, REQUEST, NOW)).toBeDefined();
});
