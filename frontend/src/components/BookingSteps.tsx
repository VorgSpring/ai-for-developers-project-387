import type { Slot, SlotList } from '@app/shared';
import { Alert, Grid } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { createBooking, SlotUnavailableError } from '../api/bookings.ts';
import { slotsQueryKey } from '../api/slots.ts';
import { getDay } from '../dates.ts';
import { useGuestForm } from '../guestForm.ts';
import { BookingConfirmed } from './BookingConfirmed.tsx';
import { BookingInformation } from './BookingInformation.tsx';
import { GuestDetailsForm } from './GuestDetailsForm.tsx';
import { SlotCalendar } from './SlotCalendar.tsx';
import { SlotStatusList } from './SlotStatusList.tsx';

const UNAVAILABLE_TITLES = {
  taken: 'Этот слот только что заняли',
  outsideWindow: 'Этот слот больше недоступен',
};

function groupByDay({ slots, ownerTimeZone }: SlotList): Map<string, Slot[]> {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const day = getDay(slot.startsAt, ownerTimeZone);
    const daySlots = days.get(day);
    if (daySlots) daySlots.push(slot);
    else days.set(day, [slot]);
  }
  return days;
}

export function BookingSteps({ slotList }: { slotList: SlotList }) {
  const [step, setStep] = useState<'slot' | 'details' | 'confirmed'>('slot');
  const [day, setDay] = useState<string | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const form = useGuestForm();
  const queryClient = useQueryClient();

  const refreshSlots = () => queryClient.invalidateQueries({ queryKey: slotsQueryKey });
  const booking = useMutation({
    mutationFn: createBooking,
    // Offline, fail at once instead of sending the booking after a reconnect.
    networkMode: 'always',
    onSuccess: () => {
      setStep('confirmed');
      void refreshSlots();
    },
    onError: (error) => {
      if (!(error instanceof SlotUnavailableError)) return;
      setStartsAt(null);
      setStep('slot');
      void refreshSlots();
    },
  });

  const days = useMemo(() => groupByDay(slotList), [slotList]);
  const slotFormat = {
    durationMinutes: slotList.slotDurationMinutes,
    timeZone: slotList.ownerTimeZone,
  };

  if (step !== 'slot' && startsAt !== null) {
    return (
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 5 }}>
          <BookingInformation
            day={day}
            slots={day === null ? undefined : days.get(day)}
            startsAt={startsAt}
            {...slotFormat}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 7 }}>
          {step === 'details' ? (
            <GuestDetailsForm
              form={form}
              isSubmitting={booking.isPending}
              hasFailed={booking.isError && !(booking.error instanceof SlotUnavailableError)}
              onBack={() => {
                booking.reset();
                setStep('slot');
              }}
              onSubmit={(details) => booking.mutate({ startsAt, ...details })}
            />
          ) : (
            <BookingConfirmed
              onBookAnother={() => {
                booking.reset();
                form.reset();
                setDay(null);
                setStartsAt(null);
                setStep('slot');
              }}
            />
          )}
        </Grid.Col>
      </Grid>
    );
  }

  // The list is refetched in the background, so the selection may no longer be available.
  const selectedDay = day !== null && days.has(day) ? day : null;
  const daySlots = selectedDay === null ? undefined : days.get(selectedDay);
  const selectedSlot = daySlots?.find(
    (slot) => slot.startsAt === startsAt && slot.status === 'free',
  );

  return (
    <>
      {booking.error instanceof SlotUnavailableError && (
        <Alert color="orange" mb="lg" title={UNAVAILABLE_TITLES[booking.error.reason]}>
          Выберите другой слот. Введённые данные сохранены.
        </Alert>
      )}
      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 3 }}>
          <BookingInformation
            day={selectedDay}
            slots={daySlots}
            startsAt={selectedSlot?.startsAt}
            {...slotFormat}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <SlotCalendar
            days={days}
            value={selectedDay}
            onChange={(newDay) => {
              setDay(newDay);
              setStartsAt(null);
            }}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <SlotStatusList
            slots={daySlots}
            selected={selectedSlot}
            onSelect={(slot) => {
              booking.reset();
              setStartsAt(slot.startsAt);
            }}
            onContinue={() => setStep('details')}
            {...slotFormat}
          />
        </Grid.Col>
      </Grid>
    </>
  );
}
