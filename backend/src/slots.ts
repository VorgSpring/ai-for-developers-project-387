export const SCHEDULE = {
  ownerTimeZone: 'Europe/Moscow',
  workingHours: { start: '09:00', end: '18:00' },
  slotDurationMinutes: 30,
  bookingWindowDays: 14,
};

/** Start instants of every slot in the booking window, in chronological order. */
export function getBookingWindowSlots(now: Date): Date[] {
  const { ownerTimeZone, workingHours, slotDurationMinutes, bookingWindowDays } = SCHEDULE;
  const today = Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(ownerTimeZone)
    .toPlainDate();

  const slots: Date[] = [];
  for (let offset = 1; offset <= bookingWindowDays; offset += 1) {
    const day = today.add({ days: offset });
    const toEpoch = (plainTime: string) =>
      day.toZonedDateTime({ timeZone: ownerTimeZone, plainTime }).epochMilliseconds;

    const durationMs = slotDurationMinutes * 60_000;
    const end = toEpoch(workingHours.end);
    for (let start = toEpoch(workingHours.start); start + durationMs <= end; start += durationMs) {
      slots.push(new Date(start));
    }
  }
  return slots;
}

export function isBookingWindowSlot(startsAt: Date, now: Date): boolean {
  return getBookingWindowSlots(now).some((slot) => slot.getTime() === startsAt.getTime());
}
