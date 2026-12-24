import { Anchor, Container, Stack, Title } from '@mantine/core';
import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <Container size="lg" py="xl">
      <Stack>
        <Title order={1}>Страница не найдена</Title>
        <Anchor component={Link} to="/">
          На главную
        </Anchor>
      </Stack>
    </Container>
  );
}
