import {
  Badge,
  Button,
  Container,
  List,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { Link } from 'react-router';
import classes from './HomePage.module.css';

export function HomePage() {
  return (
    <div className={classes.background}>
      <Container size="lg" py={{ base: 'xl', md: 56 }}>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl">
          <Stack align="flex-start" gap="lg">
            <Badge variant="default" size="lg">
              Быстрая запись на звонок
            </Badge>
            <Title order={1} fz={{ base: 36, md: 48 }}>
              Календарь звонков
            </Title>
            <Text size="lg" c="dimmed">
              Один экран, понятные слоты, быстрая бронь. Выберите время и запишитесь на звонок без
              лишних шагов.
            </Text>
            <Button
              component={Link}
              to="/book"
              size="lg"
              rightSection={<span aria-hidden="true">→</span>}
            >
              Записаться
            </Button>
          </Stack>
          <Paper withBorder shadow="xs" radius="lg" p="lg">
            <Title order={2} size="h4" mb="md">
              Что доступно прямо сейчас
            </Title>
            <List size="sm" c="dimmed" spacing="sm">
              <List.Item>Календарь с числом свободных слотов на каждый день.</List.Item>
              <List.Item>Слоты фиксированной длительности в рабочие часы владельца.</List.Item>
              <List.Item>Запись без регистрации.</List.Item>
            </List>
          </Paper>
        </SimpleGrid>
      </Container>
    </div>
  );
}
