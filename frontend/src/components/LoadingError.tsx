import { Alert, Button, Text } from '@mantine/core';

interface LoadingErrorProps {
  title: string;
  description?: string;
  isRetrying: boolean;
  onRetry: () => void;
}

export function LoadingError({
  title,
  description = 'Сервер не ответил или вернул ошибку. Попробуйте ещё раз.',
  isRetrying,
  onRetry,
}: LoadingErrorProps) {
  return (
    <Alert color="red" mb="lg" title={title}>
      <Text size="sm" mb="md">
        {description}
      </Text>
      <Button variant="default" loading={isRetrying} onClick={onRetry}>
        Повторить
      </Button>
    </Alert>
  );
}
