import {
  zCancelBookingPath,
  zCreateBookingRequest,
  type ApiError,
  type HealthResponse,
  type SlotList,
  type UpcomingBookingList,
} from '@app/shared';
import { sql } from 'drizzle-orm';
import express, { type Express } from 'express';
import {
  cancelBooking,
  createBooking,
  getTakenStartTimes,
  getUpcomingBookings,
} from './bookings.ts';
import type { Database } from './db/client.ts';
import { errorHandler } from './errors.ts';
import { createOwnerAuth } from './ownerAuth.ts';
import { getBookingWindowSlots, isBookingWindowSlot, SCHEDULE } from './slots.ts';

interface AppOptions {
  db: Database;
  now: () => Date;
  /** Without a password nobody can sign in as the owner. */
  ownerPassword?: string;
  staticDir?: string;
}

export function createApp({ db, now, ownerPassword, staticDir }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  const api = express.Router();
  api.use(express.json());

  api.get('/health', async (_req, res) => {
    let body: HealthResponse;
    try {
      await db.execute(sql`select 1`);
      body = { status: 'ok', database: 'up' };
    } catch {
      body = { status: 'error', database: 'down' };
    }
    res.status(body.status === 'ok' ? 200 : 503).json(body);
  });

  api.get('/slots', async (_req, res) => {
    const currentTime = now();
    const taken = await getTakenStartTimes(db, currentTime);
    const body: SlotList = {
      ownerTimeZone: SCHEDULE.ownerTimeZone,
      slotDurationMinutes: SCHEDULE.slotDurationMinutes,
      slots: getBookingWindowSlots(currentTime).map((startsAt) => ({
        startsAt: startsAt.toISOString(),
        status: taken.has(startsAt.getTime()) ? 'taken' : 'free',
      })),
    };
    res.json(body);
  });

  api.post('/bookings', async (req, res) => {
    const currentTime = now();
    const request = zCreateBookingRequest.safeParse(req.body);
    if (!request.success || !isBookingWindowSlot(new Date(request.data.startsAt), currentTime)) {
      const body: ApiError = { error: 'Bad request' };
      res.status(400).json(body);
      return;
    }

    const booking = await createBooking(db, request.data, currentTime);
    if (!booking) {
      const body: ApiError = { error: 'Slot is taken' };
      res.status(409).json(body);
      return;
    }
    res.status(201).json(booking);
  });

  const { sessionRoutes, requireOwner } = createOwnerAuth({ password: ownerPassword, now });
  api.use('/session', sessionRoutes);

  api.get('/bookings', requireOwner, async (_req, res) => {
    const body: UpcomingBookingList = {
      ownerTimeZone: SCHEDULE.ownerTimeZone,
      slotDurationMinutes: SCHEDULE.slotDurationMinutes,
      bookings: await getUpcomingBookings(db, now()),
    };
    res.json(body);
  });

  api.post('/bookings/:id/cancel', requireOwner, async (req, res) => {
    const path = zCancelBookingPath.safeParse(req.params);
    if (!path.success || !(await cancelBooking(db, path.data.id, now()))) {
      const body: ApiError = { error: 'Booking not found' };
      res.status(404).json(body);
      return;
    }
    res.status(204).end();
  });

  api.use((_req, res) => {
    const body: ApiError = { error: 'Not found' };
    res.status(404).json(body);
  });

  app.use('/api', api);

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile('index.html', { root: staticDir });
    });
  }

  app.use(errorHandler);

  return app;
}
