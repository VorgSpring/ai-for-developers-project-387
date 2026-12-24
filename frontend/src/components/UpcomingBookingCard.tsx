import type { UpcomingBooking } from '@app/shared';
import { Anchor, Paper, Stack, Text } from '@mantine/core';
import { formatDateTime, formatTimeRange, formatWeekdayAndDay, getDay } from '../dates.ts';
import { CancelBookingButton } from './CancelBookingButton.tsx';
import classes from './UpcomingBookingCard.module.css';

interface UpcomingBookingCardProps {
  booking: UpcomingBooking;
  durationMinutes: number;
  timeZone: string;
  onNotUpcoming: () => void;
}

export function UpcomingBookingCard({
  booking,
  durationMinutes,
  timeZone,
  onNotUpcoming,
}: UpcomingBookingCardProps) {
  const { id, startsAt, guestName, guestEmail, comment, createdAt } = booking;
  const day = formatWeekdayAndDay(getDay(startsAt, timeZone));
  const slotLabel = `${day}, ${formatTimeRange(startsAt, durationMinutes, timeZone)}`;

  return (
    <Paper component="li" withBorder shadow="xs" radius="lg" p="md" className={classes.card}>
      <Stack gap="xs" align="flex-start">
        <Text fw={700}>{slotLabel}</Text>
        <Text>{guestName}</Text>
        <Anchor href={`mailto:${guestEmail}`}>{guestEmail}</Anchor>
        {comment && (
          <Text size="sm" className={classes.comment}>
            Комментарий: {comment}
          </Text>
        )}
        <Text size="sm" c="dimmed">
          Создана: {formatDateTime(createdAt, timeZone)}
        </Text>
        <CancelBookingButton
          bookingId={id}
          guestName={guestName}
          slotLabel={slotLabel}
          onNotUpcoming={onNotUpcoming}
        />
      </Stack>
    </Paper>
  );
}
