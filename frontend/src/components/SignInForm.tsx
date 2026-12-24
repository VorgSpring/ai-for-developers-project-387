import { Alert, Button, Stack, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { signIn, SignInRefusedError } from '../api/session.ts';
import { useSessionMutation } from '../useSessionMutation.ts';
import { Panel } from './Panel.tsx';

const getRefusalReason = (error: Error | null) =>
  error instanceof SignInRefusedError ? error.reason : undefined;

export function SignInForm() {
  const form = useForm({
    mode: 'controlled',
    initialValues: { password: '' },
    validate: { password: (value) => (value === '' ? 'Введите пароль' : null) },
  });
  const { mutate, isPending, error } = useSessionMutation(signIn, { signedIn: true });

  const handleSubmit = form.onSubmit((values) =>
    mutate(values, {
      onError: (cause) => {
        if (getRefusalReason(cause) === 'wrongPassword') {
          form.setFieldError('password', 'Неверный пароль');
        }
      },
    }),
  );

  return (
    <Panel title="Вход для владельца">
      <form noValidate onSubmit={handleSubmit}>
        <Stack>
          <TextInput
            label="Пароль"
            type="password"
            required
            autoComplete="current-password"
            disabled={isPending}
            {...form.getInputProps('password')}
          />
          {getRefusalReason(error) === 'tooManyAttempts' && (
            <Alert color="red" title="Слишком много попыток">
              Подождите 15 минут и попробуйте снова.
            </Alert>
          )}
          {error && !getRefusalReason(error) && (
            <Alert color="red" title="Не удалось войти">
              Сервер не ответил или вернул ошибку. Попробуйте ещё раз.
            </Alert>
          )}
          <Button type="submit" loading={isPending}>
            Войти
          </Button>
        </Stack>
      </form>
    </Panel>
  );
}
