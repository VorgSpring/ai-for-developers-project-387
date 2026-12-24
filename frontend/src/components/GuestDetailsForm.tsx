import { Alert, Button, Group, Stack, Textarea, TextInput } from '@mantine/core';
import type { GuestDetails, GuestForm } from '../guestForm.ts';
import { Panel } from './Panel.tsx';

interface GuestDetailsFormProps {
  form: GuestForm;
  isSubmitting: boolean;
  hasFailed: boolean;
  onBack: () => void;
  onSubmit: (details: GuestDetails) => void;
}

export function GuestDetailsForm({
  form,
  isSubmitting,
  hasFailed,
  onBack,
  onSubmit,
}: GuestDetailsFormProps) {
  return (
    <Panel title="Подтверждение записи">
      <form noValidate onSubmit={form.onSubmit(onSubmit)}>
        <Stack>
          <TextInput
            label="Имя"
            required
            autoComplete="name"
            disabled={isSubmitting}
            {...form.getInputProps('guestName')}
          />
          <TextInput
            label="Email"
            type="email"
            required
            autoComplete="email"
            disabled={isSubmitting}
            {...form.getInputProps('guestEmail')}
          />
          <Textarea
            label="Комментарий"
            rows={4}
            disabled={isSubmitting}
            {...form.getInputProps('comment')}
          />
          {hasFailed && (
            <Alert color="red" title="Бронь не подтверждена">
              Сервер не ответил или вернул ошибку. Попробуйте ещё раз. Если слот окажется занят,
              возможно, ваша бронь всё же сохранилась.
            </Alert>
          )}
          <Group grow>
            <Button variant="default" disabled={isSubmitting} onClick={onBack}>
              Назад
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Подтвердить запись
            </Button>
          </Group>
        </Stack>
      </form>
    </Panel>
  );
}
