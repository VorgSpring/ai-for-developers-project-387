import { Button, Paper, Stack, Text, Title } from '@mantine/core';

export function BookingConfirmed({ onBookAnother }: { onBookAnother: () => void }) {
  return (
    <Paper withBorder radius="lg" p="lg" bg="gray.1" h="100%">
      <Stack>
        <Stack role="status" gap="xs" ta="center">
          <Title order={2} size="h3">
            Бронь подтверждена. До встречи!
          </Title>
          <Text>Владелец свяжется с вами по email</Text>
        </Stack>
        <Button onClick={onBookAnother}>Забронировать ещё</Button>
      </Stack>
    </Paper>
  );
}
