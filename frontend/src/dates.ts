// Calendar days are "YYYY-MM-DD" strings, which `Date` parses as midnight in UTC.
function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('ru', { ...options, timeZone: 'UTC' }).format(new Date(day));
}

export function formatMonth(day: string): string {
  return formatDay(day, { month: 'long', year: 'numeric' });
}

export function formatDayAndMonth(day: string): string {
  return formatDay(day, { day: 'numeric', month: 'long' });
}

export function formatWeekdayAndDay(day: string): string {
  return formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** The calendar day of an instant in the given time zone, as "YYYY-MM-DD". */
export function getDay(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('sv', { dateStyle: 'short', timeZone }).format(new Date(instant));
}

export function formatDateTime(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('ru', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(instant));
}

export function formatTimeRange(
  startsAt: string,
  durationMinutes: number,
  timeZone: string,
): string {
  const format = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit', timeZone });
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return `${format.format(start)} - ${format.format(end)}`;
}
