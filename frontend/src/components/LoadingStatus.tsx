import { Group, Loader, Text } from '@mantine/core';

export function LoadingStatus({ label }: { label: string }) {
  return (
    <Group role="status">
      <Loader size="sm" />
      <Text>{label}</Text>
    </Group>
  );
}
