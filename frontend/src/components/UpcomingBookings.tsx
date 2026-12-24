import { Alert, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchUpcomingBookings, upcomingBookingsQueryKey } from '../api/bookings.ts';
import { useOwnerRequest } from '../useOwnerRequest.ts';
import { LoadingError } from './LoadingError.tsx';
import { LoadingStatus } from './LoadingStatus.tsx';
import { UpcomingBookingCard } from './UpcomingBookingCard.tsx';
import classes from './UpcomingBookings.module.css';

export function UpcomingBookings() {
  const [isNotUpcomingNoticeShown, setIsNotUpcomingNoticeShown] = useState(false);
  const runOwnerRequest = useOwnerRequest();
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: upcomingBookingsQueryKey,
    queryFn: () => runOwnerRequest(fetchUpcomingBookings),
    retry: false,
    networkMode: 'always',
    // Drops the bookings whose slot starts while the page is open.
    refetchInterval: 60_000,
    // Guest data must not stay in memory after the owner signs out.
    gcTime: 0,
  });

  if (isPending) return <LoadingStatus label="Загружаем события…" />;

  return (
    <>
      {isError && (
        <LoadingError
          title={data ? 'Не удалось обновить события' : 'Не удалось загрузить события'}
          description={data && 'Список мог уже измениться.'}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      {isNotUpcomingNoticeShown && (
        <Alert
          color="orange"
          mb="lg"
          title="Этой брони уже нет в списке"
          withCloseButton
          closeButtonLabel="Закрыть"
          onClose={() => setIsNotUpcomingNoticeShown(false)}
        >
          Её отменили раньше, или звонок уже начался.
        </Alert>
      )}
      {data?.bookings.length === 0 && <Text>Предстоящих событий нет</Text>}
      {data && data.bookings.length > 0 && (
        <>
          <Text>Предстоящих событий: {data.bookings.length}</Text>
          <Stack component="ul" className={classes.list}>
            {data.bookings.map((booking) => (
              <UpcomingBookingCard
                key={booking.id}
                booking={booking}
                durationMinutes={data.slotDurationMinutes}
                timeZone={data.ownerTimeZone}
                onNotUpcoming={() => setIsNotUpcomingNoticeShown(true)}
              />
            ))}
          </Stack>
        </>
      )}
    </>
  );
}
