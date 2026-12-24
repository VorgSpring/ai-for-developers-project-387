import { zSlotList } from '@app/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/db/client.ts';
import { bookings } from '../src/db/schema.ts';
import { getTestDatabaseUrl } from './database-url.ts';

const { db, pool } = createDatabase(getTestDatabaseUrl());

beforeAll(async () => {
  await db.delete(bookings);
});

afterAll(() => pool.end());

async function getSlotsAt(now: string) {
  const response = await request(
    createApp({ db, now: () => new Date(now), ownerPassword: 'secret' }),
  ).get('/api/slots');
  expect(response.status).toBe(200);
  return zSlotList.parse(response.body);
}

describe('GET /api/slots', () => {
  it('returns every slot of the booking window as free', async () => {
    const { slots, ownerTimeZone, slotDurationMinutes } = await getSlotsAt('2026-03-27T12:00:00Z');

    expect(ownerTimeZone).toBe('Europe/Moscow');
    expect(slotDurationMinutes).toBe(30);
    expect(slots).toHaveLength(252);
    expect(slots.every(({ status }) => status === 'free')).toBe(true);
  });

  it('splits the working hours of each day into 30-minute slots', async () => {
    const { slots } = await getSlotsAt('2026-03-27T12:00:00Z');
    const starts = slots.map(({ startsAt }) => startsAt);

    expect(starts.slice(0, 2)).toEqual(['2026-03-28T06:00:00.000Z', '2026-03-28T06:30:00.000Z']);
    expect(starts.slice(17, 19)).toEqual(['2026-03-28T14:30:00.000Z', '2026-03-29T06:00:00.000Z']);
  });

  it.each([
    {
      moment: 'one second before midnight in Moscow',
      now: '2026-03-27T20:59:59Z',
      first: '2026-03-28T06:00:00.000Z',
      last: '2026-04-10T14:30:00.000Z',
    },
    {
      moment: 'midnight in Moscow',
      now: '2026-03-27T21:00:00Z',
      first: '2026-03-29T06:00:00.000Z',
      last: '2026-04-11T14:30:00.000Z',
    },
    {
      moment: 'midnight in UTC',
      now: '2026-03-28T00:00:00Z',
      first: '2026-03-29T06:00:00.000Z',
      last: '2026-04-11T14:30:00.000Z',
    },
  ])('starts the window tomorrow in owner time at $moment', async ({ now, first, last }) => {
    const { slots } = await getSlotsAt(now);

    expect(slots).toHaveLength(252);
    expect(slots.at(0)?.startsAt).toBe(first);
    expect(slots.at(-1)?.startsAt).toBe(last);
  });
});
