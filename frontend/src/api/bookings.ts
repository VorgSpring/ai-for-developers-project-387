import {
  zBookingConfirmation,
  zUpcomingBookingList,
  type BookingConfirmation,
  type CreateBookingRequest,
  type UpcomingBookingList,
} from '@app/shared';
import { assertOk, assertSignedIn } from './response.ts';
import { REQUEST_TIMEOUT_MS } from './timeout.ts';

export const upcomingBookingsQueryKey = ['upcomingBookings'];

/** The server answered that the slot cannot be booked. */
export class SlotUnavailableError extends Error {
  readonly reason: 'taken' | 'outsideWindow';

  constructor(reason: SlotUnavailableError['reason']) {
    super(`Slot is unavailable: ${reason}`);
    this.reason = reason;
  }
}

/** The booking has already been cancelled, or its slot has started. */
export class NotUpcomingError extends Error {}

export async function createBooking(request: CreateBookingRequest): Promise<BookingConfirmation> {
  const response = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 409) throw new SlotUnavailableError('taken');
  // The form checks the guest data against the same contract, so only the slot can be wrong.
  if (response.status === 400) throw new SlotUnavailableError('outsideWindow');
  assertOk(response);
  return zBookingConfirmation.parse(await response.json());
}

export async function fetchUpcomingBookings(): Promise<UpcomingBookingList> {
  const response = await fetch('/api/bookings', {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  assertSignedIn(response);
  assertOk(response);
  return zUpcomingBookingList.parse(await response.json());
}

export async function cancelBooking(id: string): Promise<void> {
  const response = await fetch(`/api/bookings/${id}/cancel`, {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  assertSignedIn(response);
  if (response.status === 404) throw new NotUpcomingError('The booking is not upcoming');
  assertOk(response);
}
