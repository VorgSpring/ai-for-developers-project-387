import { Box, Container, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { fetchSlots, slotsQueryKey } from '../api/slots.ts';
import { BookingSteps } from '../components/BookingSteps.tsx';
import { LoadingError } from '../components/LoadingError.tsx';
import { LoadingStatus } from '../components/LoadingStatus.tsx';
import { OwnerTimeLabel } from '../components/OwnerTimeLabel.tsx';

function BookingContent() {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: slotsQueryKey,
    queryFn: fetchSlots,
    retry: false,
    networkMode: 'always',
  });

  if (isPending) return <LoadingStatus label="Загружаем слоты…" />;

  return (
    <>
      {isError && (
        <LoadingError
          title={data ? 'Не удалось обновить слоты' : 'Не удалось загрузить слоты'}
          description={data && 'Часть слотов могли уже занять.'}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      {data && <BookingSteps slotList={data} />}
    </>
  );
}

export function BookingPage() {
  return (
    <Container size="lg" py="xl">
      <Title order={1}>Запись на звонок</Title>
      <Box mb="xl">
        <OwnerTimeLabel />
      </Box>
      <BookingContent />
    </Container>
  );
}
