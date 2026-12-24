import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSlotList, day, region, renderApp, slot } from './helpers.tsx';

const SLOT = '2026-03-28T06:00:00.000Z';

type Respond = () => Response | Promise<Response>;

const created: Respond = () => Response.json({ id: '1', startsAt: SLOT }, { status: 201 });
const conflict: Respond = () => Response.json({ error: 'Slot is taken' }, { status: 409 });

/** Slots are reported as taken once a booking request has been answered with 201 or 409. */
function createServer(respond: Respond) {
  const requests: unknown[] = [];
  let taken: string[] = [];
  const fetchMock: typeof fetch = async (input, init) => {
    if (input === '/api/slots') return Response.json(createSlotList(taken));
    expect(input).toBe('/api/bookings');
    expect(init?.method).toBe('POST');
    requests.push(JSON.parse(String(init?.body)));
    const response = await respond();
    if (response.status === 201 || response.status === 409) taken = [SLOT];
    return response;
  };
  return { requests, fetchMock };
}

async function openForm(fetchMock: typeof fetch) {
  renderApp(fetchMock, '/book');
  await screen.findByRole('region', { name: 'Календарь' });
  await userEvent.click(day(/^28 марта/));
  await userEvent.click(slot(/^09:00 - 09:30/));
  await userEvent.click(slot(/Продолжить/));
}

const field = (name: RegExp) => screen.getByRole('textbox', { name });
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }));

async function fillForm() {
  await userEvent.type(field(/Имя/), ' Анна ');
  await userEvent.type(field(/Email/), 'anna@example.com');
  await userEvent.type(field(/Комментарий/), 'Обсудить проект');
}

function expectFilledForm() {
  expect(field(/Имя/)).toHaveValue(' Анна ');
  expect(field(/Email/)).toHaveValue('anna@example.com');
  expect(field(/Комментарий/)).toHaveValue('Обсудить проект');
}

afterEach(() => {
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

describe('booking form', () => {
  it('books the selected slot and shows the confirmation', async () => {
    const { fetchMock, requests } = createServer(created);
    await openForm(fetchMock);
    await fillForm();
    await submit();

    expect(await screen.findByText('Бронь подтверждена. До встречи!')).toBeVisible();
    expect(screen.getByText('Владелец свяжется с вами по email')).toBeVisible();
    expect(screen.getByText('Время московское')).toBeVisible();
    expect(region('Информация').getByText('суббота, 28 марта')).toBeVisible();
    expect(region('Информация').getByText('09:00 - 09:30')).toBeVisible();
    expect(await region('Информация').findByText('17')).toBeVisible();
    expect(requests).toEqual([
      {
        startsAt: SLOT,
        guestName: 'Анна',
        guestEmail: 'anna@example.com',
        comment: 'Обсудить проект',
      },
    ]);
  });

  it('books without a comment', async () => {
    const { fetchMock, requests } = createServer(created);
    await openForm(fetchMock);
    await userEvent.type(field(/Имя/), 'Анна');
    await userEvent.type(field(/Email/), 'anna@example.com');
    await submit();

    expect(await screen.findByText('Бронь подтверждена. До встречи!')).toBeVisible();
    expect(requests).toEqual([
      { startsAt: SLOT, guestName: 'Анна', guestEmail: 'anna@example.com' },
    ]);
  });

  it('starts a new booking from the confirmation', async () => {
    await openForm(createServer(created).fetchMock);
    await fillForm();
    await submit();
    await userEvent.click(await screen.findByRole('button', { name: 'Забронировать ещё' }));

    expect(region('Информация').getByText('Дата не выбрана')).toBeVisible();
    await userEvent.click(day(/^28 марта/));
    expect(slot(/^09:00 - 09:30/)).toBeDisabled();
    await userEvent.click(slot(/^09:30 - 10:00/));
    await userEvent.click(slot(/Продолжить/));
    expect(field(/Имя/)).toHaveValue('');
  });

  it('shows errors next to the invalid fields and sends nothing', async () => {
    const { fetchMock, requests } = createServer(created);
    await openForm(fetchMock);
    await userEvent.type(field(/Имя/), '   ');
    await userEvent.type(field(/Email/), 'anna');
    await userEvent.click(field(/Комментарий/));
    await userEvent.paste('я'.repeat(501));
    await submit();

    expect(field(/Имя/)).toHaveAccessibleDescription('Введите имя');
    expect(field(/Email/)).toHaveAccessibleDescription('Введите корректный email');
    expect(field(/Комментарий/)).toHaveAccessibleDescription('Не больше 500 символов');

    await userEvent.clear(field(/Имя/));
    await userEvent.paste('я'.repeat(101));
    await submit();

    expect(field(/Имя/)).toHaveAccessibleDescription('Не больше 100 символов');
    expect(requests).toEqual([]);
  });

  it('goes back to the slots and keeps the entered data', async () => {
    await openForm(createServer(created).fetchMock);
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Назад' }));

    expect(slot(/^09:00 - 09:30/)).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(slot(/Продолжить/));
    expectFilledForm();
  });

  it('returns to the refreshed slots when the slot has just been taken', async () => {
    await openForm(createServer(conflict).fetchMock);
    await fillForm();
    await submit();

    expect(await screen.findByText('Этот слот только что заняли')).toBeVisible();
    await vi.waitFor(() => expect(slot(/^09:00 - 09:30/)).toHaveTextContent('Занято'));
    expect(slot(/Продолжить/)).toBeDisabled();

    await userEvent.click(slot(/^09:30 - 10:00/));
    expect(screen.queryByText('Этот слот только что заняли')).not.toBeInTheDocument();
    await userEvent.click(slot(/Продолжить/));
    expectFilledForm();
  });

  it('returns to the slots when the slot has left the booking window', async () => {
    await openForm(
      createServer(() => Response.json({ error: 'Bad request' }, { status: 400 })).fetchMock,
    );
    await fillForm();
    await submit();

    expect(await screen.findByText('Этот слот больше недоступен')).toBeVisible();
    expect(slot(/Продолжить/)).toBeDisabled();
  });

  it.each<[string, Respond]>([
    ['does not respond', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['fails', () => Response.json({ error: 'Internal server error' }, { status: 500 })],
  ])('says that nothing is confirmed when the server %s', async (_case, respond) => {
    await openForm(createServer(respond).fetchMock);
    await fillForm();
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('Бронь не подтверждена');
    expect(screen.queryByText('Бронь подтверждена. До встречи!')).not.toBeInTheDocument();
    expectFilledForm();
  });
});

it('says that nothing is confirmed when the browser is offline', async () => {
  await openForm(createServer(() => Promise.reject(new TypeError('Failed to fetch'))).fetchMock);
  await fillForm();
  act(() => onlineManager.setOnline(false));
  await submit();

  expect(await screen.findByRole('alert')).toHaveTextContent('Бронь не подтверждена');
});

it('stops waiting for a server that never answers', async () => {
  const timeout = new AbortController();
  const { fetchMock } = createServer(created);
  await openForm((input, init) =>
    input === '/api/slots'
      ? fetchMock(input, init)
      : new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Timed out')));
        }),
  );
  await fillForm();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  await submit();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  act(() => timeout.abort());

  expect(await screen.findByRole('alert')).toHaveTextContent('Бронь не подтверждена');
});

it('reports a taken slot without waiting for the refreshed slots', async () => {
  const { fetchMock } = createServer(conflict);
  let slotRequests = 0;
  await openForm((input, init) => {
    if (input === '/api/slots') slotRequests += 1;
    return slotRequests > 1 ? new Promise(() => {}) : fetchMock(input, init);
  });
  await fillForm();
  await submit();

  expect(await screen.findByText('Этот слот только что заняли')).toBeVisible();
});

it('warns that the slots may be out of date when a refresh fails', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(createSlotList()))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(Response.json(createSlotList([SLOT])));
  renderApp(fetchMock, '/book');
  await screen.findByRole('region', { name: 'Календарь' });

  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось обновить слоты');
  await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

  await vi.waitFor(() => expect(day(/^28 марта/)).toHaveTextContent('17 св.'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
