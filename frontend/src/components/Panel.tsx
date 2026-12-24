import { Paper, Title } from '@mantine/core';
import type { ReactNode } from 'react';

interface PanelProps {
  title: string;
  children: ReactNode;
}

export function Panel({ title, children }: PanelProps) {
  return (
    <Paper
      component="section"
      aria-label={title}
      withBorder
      shadow="xs"
      radius="lg"
      p={{ base: 'md', lg: 'lg' }}
      h="100%"
    >
      <Title order={2} size="h4" mb="md">
        {title}
      </Title>
      {children}
    </Paper>
  );
}
