import type { UpcomingBookingList } from '@app/shared';
import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { cancelBooking, NotUpcomingError, upcomingBookingsQueryKey } from '../api/bookings.ts';
import { useOwnerRequest } from '../useOwnerRequest.ts';

interface CancelBookingButtonProps {
  bookingId: string;
  guestName: string;
  slotLabel: string;
  onNotUpcoming: () => void;
}

export function CancelBookingButton({
  bookingId,
  guestName,
  slotLabel,
  onNotUpcoming,
}: CancelBookingButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();
  const runOwnerRequest = useOwnerRequest();

  const removeFromList = async () => {
    // A refresh that started earlier would bring the booking back.
    await queryClient.cancelQueries({ queryKey: upcomingBookingsQueryKey });
    queryClient.setQueryData<UpcomingBookingList>(
      upcomingBookingsQueryKey,
      (list) => list && { ...list, bookings: list.bookings.filter(({ id }) => id !== bookingId) },
    );
    void queryClient.invalidateQueries({ queryKey: upcomingBookingsQueryKey });
  };

  const cancellation = useMutation({
    mutationFn: () => runOwnerRequest(() => cancelBooking(bookingId)),
    networkMode: 'always',
    onSuccess: removeFromList,
    onError: async (error) => {
      if (!(error instanceof NotUpcomingError)) return;
      onNotUpcoming();
      await removeFromList();
    },
  });

  const close = () => {
    if (cancellation.isPending) return;
    cancellation.reset();
    setIsOpen(false);
  };

  return (
    <>
      <Button variant="default" onClick={() => setIsOpen(true)}>
        Отменить
      </Button>
      <Modal
        opened={isOpen}
        onClose={close}
        title="Отменить бронь?"
        centered
        withCloseButton={false}
      >
        <Stack>
          <Text>
            {guestName}, {slotLabel}
          </Text>
          <Text size="sm" c="dimmed">
            Слот снова станет свободным. Гость не получит уведомления, напишите ему сами.
          </Text>
          {cancellation.isError && (
            <Alert color="red" title="Не удалось отменить бронь">
              Сервер не ответил или вернул ошибку. Попробуйте ещё раз.
            </Alert>
          )}
          <Group grow>
            <Button variant="default" disabled={cancellation.isPending} onClick={close}>
              Не отменять
            </Button>
            <Button
              color="red"
              loading={cancellation.isPending}
              onClick={() => cancellation.mutate()}
            >
              Да, отменить
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
