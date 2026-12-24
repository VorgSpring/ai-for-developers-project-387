import 'dayjs/locale/ru';
import type { Slot } from '@app/shared';
import { DatePicker } from '@mantine/dates';
import { formatDayAndMonth, formatMonth } from '../dates.ts';
import { countFree } from '../slots.ts';
import { Panel } from './Panel.tsx';
import classes from './SlotCalendar.module.css';

interface SlotCalendarProps {
  days: Map<string, Slot[]>;
  value: string | null;
  onChange: (day: string | null) => void;
}

export function SlotCalendar({ days, value, onChange }: SlotCalendarProps) {
  const windowDays = [...days.keys()];

  return (
    <Panel title="Календарь">
      <DatePicker
        value={value}
        onChange={onChange}
        defaultDate={windowDays.at(0)}
        minDate={windowDays.at(0)}
        maxDate={windowDays.at(-1)}
        excludeDate={(day) => !days.has(day)}
        maxLevel="month"
        locale="ru"
        weekendDays={[]}
        fullWidth
        headerControlsOrder={['level', 'previous', 'next']}
        monthLabelFormat={formatMonth}
        ariaLabels={{ previousMonth: 'Предыдущий месяц', nextMonth: 'Следующий месяц' }}
        getDayAriaLabel={(day) => {
          const slots = days.get(day);
          const label = formatDayAndMonth(day);
          return slots ? `${label}, свободно слотов: ${countFree(slots)}` : label;
        }}
        renderDay={(day) => {
          const slots = days.get(day);
          return (
            <span className={classes.dayContent}>
              <span>{Number(day.slice(-2))}</span>
              {slots && <span className={classes.freeCount}>{countFree(slots)} св.</span>}
            </span>
          );
        }}
        classNames={{
          calendarHeaderLevel: classes.monthLabel,
          calendarHeaderControl: classes.monthControl,
          weekday: classes.weekday,
          day: classes.day,
        }}
      />
    </Panel>
  );
}
