import type { Slot } from '@app/shared';

export function countFree(slots: Slot[]): number {
  return slots.filter(({ status }) => status === 'free').length;
}
