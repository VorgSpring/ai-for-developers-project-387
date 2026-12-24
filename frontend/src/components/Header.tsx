import { Button, Container, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link, useMatch } from 'react-router';
import classes from './Header.module.css';

function LogoIcon() {
  return (
    <svg
      aria-hidden="true"
      className={classes.logoIcon}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18M12 14v3l2 1" />
    </svg>
  );
}

function HeaderLink({ to, children }: { to: string; children: ReactNode }) {
  const isCurrent = useMatch(to) !== null;

  return (
    <Button
      component={Link}
      to={to}
      px={{ base: 'xs', sm: 'md' }}
      variant={isCurrent ? 'light' : 'subtle'}
      color="gray"
      aria-current={isCurrent ? 'page' : undefined}
    >
      {children}
    </Button>
  );
}

export function Header() {
  return (
    <header className={classes.header}>
      <Container size="lg" h="100%">
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Link to="/" className={classes.logo} aria-label="Календарь звонков">
            <LogoIcon />
            <Text component="span" fw={700} visibleFrom="xs">
              Календарь звонков
            </Text>
          </Link>
          <Group component="nav" gap={0} wrap="nowrap">
            <HeaderLink to="/book">Записаться</HeaderLink>
            <HeaderLink to="/events">Предстоящие события</HeaderLink>
          </Group>
        </Group>
      </Container>
    </header>
  );
}
