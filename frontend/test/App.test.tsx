import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSlotList, day, never, region, renderApp, renderBooking, slot } from './helpers.tsx';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('home page', () => {
  it('describes the service and leads to booking', async () => {
    renderApp(never);

    const main = within(screen.getByRole('main'));
    expect(main.getByRole('heading', { level: 1, name: 'Календарь звонков' })).toBeVisible();
    await userEvent.click(main.getByRole('link', { name: 'Записаться' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Запись на звонок' })).toBeVisible();
  });

  it('does not request anything from the API', () => {
    const fetchMock = vi.fn(never);
    renderApp(fetchMock);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('header', () => {
  it('leads to the home page, to booking and to upcoming bookings', async () => {
    renderApp(never, '/unknown');
    const header = within(screen.getByRole('banner'));

    await userEvent.click(header.getByRole('link', { name: 'Предстоящие события' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Предстоящие события' })).toBeVisible();

    await userEvent.click(header.getByRole('link', { name: 'Записаться' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Запись на звонок' })).toBeVisible();

    await userEvent.click(header.getByRole('link', { name: 'Календарь звонков' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Календарь звонков' })).toBeVisible();
  });
});

describe('booking page', () => {
  it('shows the number of free slots on each day of the booking window', async () => {
    await renderBooking(createSlotList(['2026-03-28T06:00:00.000Z']));

    expect(region('Календарь').getByText('март 2026 г.')).toBeVisible();
    expect(day(/^28 марта/)).toHaveTextContent('17 св.');
    expect(day(/^29 марта/)).toHaveTextContent('18 св.');
  });

  it('switches months and disables the days outside the booking window', async () => {
    await renderBooking();

    expect(day(/^27 марта/)).toBeDisabled();
    expect(day(/^28 марта/)).toBeEnabled();

    await userEvent.click(day(/^Следующий месяц/));

    expect(region('Календарь').getByText('апрель 2026 г.')).toBeVisible();
    expect(day(/^10 апреля/)).toBeEnabled();
    expect(day(/^11 апреля/)).toBeDisabled();

    await userEvent.click(day(/^Предыдущий месяц/));

    expect(region('Календарь').getByText('март 2026 г.')).toBeVisible();
  });

  it('asks to select a day first', async () => {
    await renderBooking();

    expect(region('Статус слотов').getByText('Выберите дату в календаре.')).toBeVisible();
    expect(region('Информация').getByText('Дата не выбрана')).toBeVisible();
    expect(region('Информация').getByText('Время не выбрано')).toBeVisible();
    expect(slot(/Продолжить/)).toBeDisabled();
  });

  it('shows the slots of the selected day and does not let the guest select a taken one', async () => {
    await renderBooking(createSlotList(['2026-03-28T06:30:00.000Z']));

    await userEvent.click(day(/^28 марта/));

    expect(
      region('Статус слотов').getAllByRole('button', { name: /Свободно|Занято/ }),
    ).toHaveLength(18);
    expect(slot(/^09:00 - 09:30/)).toHaveTextContent('Свободно');
    expect(slot(/^09:30 - 10:00/)).toHaveTextContent('Занято');
    expect(slot(/^09:30 - 10:00/)).toBeDisabled();
    expect(slot(/^17:30 - 18:00/)).toHaveTextContent('Свободно');
    expect(slot(/Продолжить/)).toBeDisabled();
  });

  it('shows the selected day and slot and lets the guest continue', async () => {
    await renderBooking(createSlotList(['2026-03-28T06:30:00.000Z']));

    await userEvent.click(day(/^28 марта/));
    await userEvent.click(slot(/^09:00 - 09:30/));

    const information = region('Информация');
    expect(information.getByText('суббота, 28 марта')).toBeVisible();
    expect(information.getByText('09:00 - 09:30')).toBeVisible();
    expect(information.getByText('17')).toBeVisible();
    expect(information.getByText('30 мин')).toBeVisible();
    expect(slot(/^09:00 - 09:30/)).toHaveAttribute('aria-pressed', 'true');
    expect(slot(/Продолжить/)).toBeEnabled();
  });

  it('forgets the selected slot when another day is selected', async () => {
    await renderBooking();

    await userEvent.click(day(/^28 марта/));
    await userEvent.click(slot(/^09:00 - 09:30/));
    await userEvent.click(day(/^29 марта/));

    expect(region('Информация').getByText('воскресенье, 29 марта')).toBeVisible();
    expect(region('Информация').getByText('Время не выбрано')).toBeVisible();
    expect(slot(/Продолжить/)).toBeDisabled();
  });

  it.each(['Pacific/Honolulu', 'Pacific/Kiritimati'])(
    'shows owner time in a browser from %s',
    async (timeZone) => {
      vi.stubEnv('TZ', timeZone);
      expect(new Date('2026-03-28T06:00:00Z').getHours()).toBe(20);
      await renderBooking();

      expect(day(/^27 марта/)).toBeDisabled();
      await userEvent.click(day(/^28 марта/));

      expect(screen.getByText('Время московское')).toBeVisible();
      expect(region('Информация').getByText('суббота, 28 марта')).toBeVisible();
      expect(slot(/^09:00 - 09:30/)).toBeVisible();
      expect(slot(/^17:30 - 18:00/)).toBeVisible();
    },
  );

  it('returns to the home page', async () => {
    await renderBooking();

    await userEvent.click(region('Статус слотов').getByRole('link', { name: 'Назад' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Календарь звонков' })).toBeVisible();
  });

  it('shows the loading state', () => {
    renderApp(never, '/book');

    expect(screen.getByRole('status')).toHaveTextContent('Загружаем слоты');
  });

  it.each<[string, typeof fetch]>([
    [
      'does not respond',
      async () => {
        throw new TypeError('Failed to fetch');
      },
    ],
    ['fails', async () => Response.json({ error: 'Internal server error' }, { status: 500 })],
    ['breaks the contract', async () => Response.json({ slots: 'unknown' })],
  ])('shows an error when the server %s and loads the slots on retry', async (_case, failure) => {
    const fetchMock = vi
      .fn<typeof fetch>(async () => Response.json(createSlotList()))
      .mockImplementationOnce(failure);
    renderApp(fetchMock, '/book');

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить слоты');
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByRole('region', { name: 'Календарь' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('shows the 404 page for an unknown route', () => {
  renderApp(never, '/unknown');

  expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
});
