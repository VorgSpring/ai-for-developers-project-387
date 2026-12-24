import type { BookingConfirmation, CreateBookingRequest, UpcomingBooking } from '@app/shared';
import { and, asc, eq, gt, gte, isNull } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { bookings } from './db/schema.ts';

/** Start times, in epoch milliseconds, of the slots taken since the given moment. */
export async function getTakenStartTimes(db: Database, since: Date): Promise<Set<number>> {
  const rows = await db
    .select({ startsAt: bookings.startsAt })
    .from(bookings)
    .where(and(isNull(bookings.cancelledAt), gte(bookings.startsAt, since)));
  return new Set(rows.map(({ startsAt }) => startsAt.getTime()));
}

/** Returns `undefined` when the slot is already taken. */
export async function createBooking(
  db: Database,
  { startsAt, guestName, guestEmail, comment }: CreateBookingRequest,
  createdAt: Date,
): Promise<BookingConfirmation | undefined> {
  // The unique index decides which of the simultaneous bookings wins.
  const [booking] = await db
    .insert(bookings)
    .values({ startsAt: new Date(startsAt), guestName, guestEmail, comment, createdAt })
    .onConflictDoNothing()
    .returning({ id: bookings.id, startsAt: bookings.startsAt });
  return booking && { id: booking.id, startsAt: booking.startsAt.toISOString() };
}

const isUpcoming = (now: Date) => and(isNull(bookings.cancelledAt), gt(bookings.startsAt, now));

/** Upcoming bookings, the nearest first. */
export async function getUpcomingBookings(db: Database, now: Date): Promise<UpcomingBooking[]> {
  const rows = await db
    .select()
    .from(bookings)
    .where(isUpcoming(now))
    .orderBy(asc(bookings.startsAt));
  return rows.map(({ id, startsAt, guestName, guestEmail, comment, createdAt }) => ({
    id,
    startsAt: startsAt.toISOString(),
    guestName,
    guestEmail,
    comment: comment ?? undefined,
    createdAt: createdAt.toISOString(),
  }));
}

/** Returns `false` when there is no upcoming booking with this id. */
export async function cancelBooking(db: Database, id: string, now: Date): Promise<boolean> {
  const cancelled = await db
    .update(bookings)
    .set({ cancelledAt: now })
    .where(and(eq(bookings.id, id), isUpcoming(now)))
    .returning({ id: bookings.id });
  return cancelled.length > 0;
}
