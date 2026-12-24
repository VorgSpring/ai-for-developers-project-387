import { zBookingConfirmation, zSlotList, zUpcomingBookingList } from '@app/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/db/client.ts';
import { bookings } from '../src/db/schema.ts';
import { getTestDatabaseUrl } from './database-url.ts';

const { db, pool } = createDatabase(getTestDatabaseUrl());
const START = '2026-03-27T12:00:00.000Z';
let currentTime = START;
const app = createApp({ db, now: () => new Date(currentTime), ownerPassword: 'secret' });
const owner = request.agent(app);

const validBooking = {
  startsAt: '2026-03-28T06:00:00.000Z',
  guestName: 'Анна Петрова',
  guestEmail: 'anna@example.com',
  comment: 'Обсудить проект',
};

const book = (changes: object = {}) =>
  request(app)
    .post('/api/bookings')
    .send({ ...validBooking, ...changes });

async function getTakenSlots() {
  const response = await request(app).get('/api/slots');
  return zSlotList
    .parse(response.body)
    .slots.filter(({ status }) => status === 'taken')
    .map(({ startsAt }) => startsAt);
}

async function getUpcomingBookings() {
  const response = await owner.get('/api/bookings');
  expect(response.status).toBe(200);
  return zUpcomingBookingList.parse(response.body).bookings;
}

const getUpcomingStarts = async () => (await getUpcomingBookings()).map(({ startsAt }) => startsAt);

beforeEach(async () => {
  currentTime = START;
  await db.delete(bookings);
  await owner.post('/api/session').send({ password: 'secret' });
});

afterAll(async () => {
  await db.delete(bookings);
  await pool.end();
});

describe('POST /api/bookings', () => {
  it('books a slot, which becomes taken', async () => {
    const response = await book();

    expect(response.status).toBe(201);
    expect(zBookingConfirmation.parse(response.body).startsAt).toBe(validBooking.startsAt);
    expect(await getTakenSlots()).toEqual([validBooking.startsAt]);
  });

  it('accepts a booking without a comment', async () => {
    expect((await book({ comment: undefined })).status).toBe(201);
  });

  it('accepts a name of 100 characters and a comment of 500 characters', async () => {
    const response = await book({ guestName: 'я'.repeat(100), comment: 'я'.repeat(500) });

    expect(response.status).toBe(201);
  });

  it('accepts the last slot of the booking window', async () => {
    expect((await book({ startsAt: '2026-04-10T14:30:00Z' })).status).toBe(201);
  });

  it.each([
    ['no name', { guestName: undefined }],
    ['an empty name', { guestName: '' }],
    ['a blank name', { guestName: '   ' }],
    ['a name of 101 characters', { guestName: 'я'.repeat(101) }],
    ['no email', { guestEmail: undefined }],
    ['an invalid email', { guestEmail: 'anna' }],
    ['a comment of 501 characters', { comment: 'я'.repeat(501) }],
    ['a name with a NUL character', { guestName: 'Анна\u0000' }],
    ['a comment with a NUL character', { comment: 'a\u0000b' }],
    ['no start', { startsAt: undefined }],
    ['an invalid start', { startsAt: 'tomorrow' }],
    ['a slot of today', { startsAt: '2026-03-27T13:00:00Z' }],
    ['a slot of the fifteenth day', { startsAt: '2026-04-11T06:00:00Z' }],
    ['a start between slots', { startsAt: '2026-03-28T06:15:00Z' }],
    ['a start before the working hours', { startsAt: '2026-03-28T05:30:00Z' }],
    ['a start at the end of the working hours', { startsAt: '2026-03-28T15:00:00Z' }],
  ])('rejects %s', async (_case, changes) => {
    const response = await book(changes);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Bad request' });
    expect(await getTakenSlots()).toEqual([]);
  });

  it('rejects a request without a body', async () => {
    expect((await request(app).post('/api/bookings')).status).toBe(400);
  });

  it('accepts exactly one of two simultaneous bookings of the same slot', async () => {
    const responses = await Promise.all([book(), book({ guestName: 'Борис' })]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(responses.find(({ status }) => status === 409)?.body).toEqual({
      error: 'Slot is taken',
    });
    expect(await getTakenSlots()).toEqual([validBooking.startsAt]);
  });

  it('keeps guest data out of the slot list', async () => {
    await book();

    const { text } = await request(app).get('/api/slots');

    expect(text).toContain('"taken"');
    for (const value of ['Анна', 'anna@example.com', 'Обсудить']) {
      expect(text).not.toContain(value);
    }
  });
});

describe('GET /api/bookings', () => {
  it('answers 401 unless the owner is signed in', async () => {
    await book();

    const response = await request(app).get('/api/bookings');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Sign in required' });
  });

  it('shows the guest details, the slot and the creation time to the owner', async () => {
    const { body } = await book();

    const response = await owner.get('/api/bookings');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ownerTimeZone: 'Europe/Moscow',
      slotDurationMinutes: 30,
      bookings: [{ ...validBooking, id: body.id, createdAt: START }],
    });
  });

  it('leaves out the comment when there is none', async () => {
    await book({ comment: undefined });

    expect((await getUpcomingBookings())[0]).not.toHaveProperty('comment');
  });

  it('lists the nearest booking first', async () => {
    const starts = [
      '2026-03-28T06:30:00.000Z',
      '2026-03-28T06:00:00.000Z',
      '2026-03-29T06:00:00.000Z',
    ];
    for (const startsAt of starts) await book({ startsAt });

    expect(await getUpcomingStarts()).toEqual([
      '2026-03-28T06:00:00.000Z',
      '2026-03-28T06:30:00.000Z',
      '2026-03-29T06:00:00.000Z',
    ]);
  });

  it('leaves out a booking as soon as its slot starts', async () => {
    await book();

    currentTime = '2026-03-28T05:59:59.999Z';
    expect(await getUpcomingStarts()).toEqual([validBooking.startsAt]);
    currentTime = validBooking.startsAt;
    expect(await getUpcomingStarts()).toEqual([]);
  });
});

describe('POST /api/bookings/{id}/cancel', () => {
  const cancel = (id: string, agent: Pick<typeof owner, 'post'> = owner) =>
    agent.post(`/api/bookings/${id}/cancel`);

  it('answers 401 and keeps the booking unless the owner is signed in', async () => {
    const { body } = await book();

    const response = await cancel(body.id, request(app));

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Sign in required' });
    expect(await getUpcomingStarts()).toEqual([validBooking.startsAt]);
  });

  it('removes only the cancelled booking from the list and frees its slot', async () => {
    const other = '2026-03-28T06:30:00.000Z';
    const { body } = await book();
    await book({ startsAt: other });

    expect((await cancel(body.id)).status).toBe(204);

    expect(await getUpcomingStarts()).toEqual([other]);
    expect(await getTakenSlots()).toEqual([other]);
  });

  it('lets another guest book the slot of a cancelled booking', async () => {
    const { body } = await book();
    await cancel(body.id);

    expect((await book({ guestName: 'Борис' })).status).toBe(201);

    expect((await getUpcomingBookings()).map(({ guestName }) => guestName)).toEqual(['Борис']);
  });

  // No route shows cancelled bookings, so this is the only test that reads the table.
  it('keeps the cancelled booking in the database', async () => {
    const { body } = await book();
    currentTime = '2026-03-27T13:00:00.000Z';
    await cancel(body.id);

    expect(await db.select().from(bookings)).toMatchObject([
      { id: body.id, guestName: validBooking.guestName, cancelledAt: new Date(currentTime) },
    ]);
  });

  it.each([
    ['an unknown id', '3f0c7a52-8f3e-4c5e-9d43-0a4f0f6f1b11'],
    ['an id that is not a UUID', 'unknown'],
  ])('answers 404 for %s', async (_case, id) => {
    const response = await cancel(id);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Booking not found' });
  });

  it('answers 404 for a booking that is no longer upcoming', async () => {
    const cancelled = await book();
    await cancel(cancelled.body.id);
    expect((await cancel(cancelled.body.id)).status).toBe(404);

    const started = await book();
    currentTime = validBooking.startsAt;
    expect((await cancel(started.body.id)).status).toBe(404);
  });
});
