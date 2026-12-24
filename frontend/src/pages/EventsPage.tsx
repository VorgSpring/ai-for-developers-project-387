import { Alert, Box, Button, Container, Group, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { fetchSession, sessionQueryKey, signOut } from '../api/session.ts';
import { LoadingError } from '../components/LoadingError.tsx';
import { LoadingStatus } from '../components/LoadingStatus.tsx';
import { OwnerTimeLabel } from '../components/OwnerTimeLabel.tsx';
import { SignInForm } from '../components/SignInForm.tsx';
import { UpcomingBookings } from '../components/UpcomingBookings.tsx';
import { useSessionMutation } from '../useSessionMutation.ts';

function OwnerContent() {
  const { mutate, isPending, isError } = useSessionMutation(signOut, { signedIn: false });

  return (
    <>
      {isError && (
        <Alert color="red" mb="lg" title="Не удалось выйти">
          Сервер не ответил или вернул ошибку. Попробуйте ещё раз.
        </Alert>
      )}
      <Group justify="space-between" mb="lg">
        <OwnerTimeLabel />
        <Button variant="default" loading={isPending} onClick={() => mutate()}>
          Выйти
        </Button>
      </Group>
      <UpcomingBookings />
    </>
  );
}

function EventsContent() {
  const { data, isPending, isFetching, refetch } = useQuery({
    queryKey: sessionQueryKey,
    queryFn: fetchSession,
    retry: false,
    networkMode: 'always',
  });

  if (isPending) return <LoadingStatus label="Проверяем вход…" />;

  if (!data) {
    return (
      <LoadingError
        title="Не удалось проверить вход"
        isRetrying={isFetching}
        onRetry={() => void refetch()}
      />
    );
  }

  return data.signedIn ? (
    <OwnerContent />
  ) : (
    <Box maw={420}>
      <SignInForm />
    </Box>
  );
}

export function EventsPage() {
  return (
    <Container size="lg" py="xl">
      <Title order={1} mb="xl">
        Предстоящие события
      </Title>
      <EventsContent />
    </Container>
  );
}
