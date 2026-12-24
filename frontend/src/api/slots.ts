import { zSlotList, type SlotList } from '@app/shared';
import { assertOk } from './response.ts';
import { REQUEST_TIMEOUT_MS } from './timeout.ts';

export const slotsQueryKey = ['slots'];

export async function fetchSlots(): Promise<SlotList> {
  const response = await fetch('/api/slots', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  assertOk(response);
  return zSlotList.parse(await response.json());
}
