import type { Slot } from '@app/shared';
import { Button, Group, Text, UnstyledButton } from '@mantine/core';
import { Link } from 'react-router';
import { formatTimeRange } from '../dates.ts';
import { Panel } from './Panel.tsx';
import classes from './SlotStatusList.module.css';

interface SlotStatusListProps {
  slots: Slot[] | undefined;
  durationMinutes: number;
  timeZone: string;
  selected: Slot | undefined;
  onSelect: (slot: Slot) => void;
  onContinue: () => void;
}

export function SlotStatusList({
  slots,
  durationMinutes,
  timeZone,
  selected,
  onSelect,
  onContinue,
}: SlotStatusListProps) {
  return (
    <Panel title="Статус слотов">
      {slots ? (
        <div className={classes.list}>
          {slots.map((slot) => (
            <UnstyledButton
              key={slot.startsAt}
              className={classes.slot}
              disabled={slot.status === 'taken'}
              aria-pressed={slot === selected}
              onClick={() => onSelect(slot)}
            >
              <span>{formatTimeRange(slot.startsAt, durationMinutes, timeZone)}</span>{' '}
              <span className={classes.status}>
                {slot.status === 'free' ? 'Свободно' : 'Занято'}
              </span>
            </UnstyledButton>
          ))}
        </div>
      ) : (
        <Text size="sm" className={classes.hint}>
          Выберите дату в календаре.
        </Text>
      )}
      <Group grow mt="md">
        <Button component={Link} to="/" variant="default">
          Назад
        </Button>
        <Button disabled={!selected} onClick={onContinue}>
          Продолжить
        </Button>
      </Group>
    </Panel>
  );
}
