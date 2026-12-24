import type { UpcomingBooking } from '@app/shared';
import { focusManager } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { never, renderApp } from './helpers.tsx';

const PASSWORD = 'correct horse';

type Respond = () => Response | Promise<Response>;

const noResponse: Respond = () => Promise.reject(new TypeError('Failed to fetch'));
const serverError: Respond = () =>
  Response.json({ error: 'Internal server error' }, { status: 500 });

const anna: UpcomingBooking = {
  id: 'anna',
  startsAt: '2026-03-28T06:00:00.000Z',
  guestName: 'Анна Петрова',
  guestEmail: 'anna@example.com',
  comment: 'Обсудить проект',
  createdAt: '2026-03-27T21:15:00.000Z',
};
const boris: UpcomingBooking = {
  id: 'boris',
  startsAt: '2026-03-29T14:30:00.000Z',
  guestName: 'Борис',
  guestEmail: 'boris@example.com',
  createdAt: '2026-03-27T12:00:00.000Z',
};

interface ServerOptions {
  signedIn?: boolean;
  bookings?: UpcomingBooking[];
  failures?: Record<string, Respond>;
}

/** `failures` replace the normal answers, such as to "GET /api/session", until they are deleted. */
function createServer({ signedIn = false, bookings = [], failures = {} }: ServerOptions = {}) {
  const passwords: unknown[] = [];
  const cancelled: string[] = [];
  const session = { signedIn };
  const fetchMock: typeof fetch = async (input, init) => {
    const route = `${init?.method ?? 'GET'} ${String(input)}`;
    if (route === 'POST /api/session') passwords.push(JSON.parse(String(init?.body)).password);
    const failure = failures[route];
    if (failure) return failure();

    switch (route) {
      case 'GET /api/session':
        return Response.json(session);
      case 'POST /api/session':
        if (passwords.at(-1) !== PASSWORD) {
          return Response.json({ error: 'Wrong password' }, { status: 401 });
        }
        session.signedIn = true;
        return new Response(null, { status: 204 });
      case 'DELETE /api/session':
        session.signedIn = false;
        return new Response(null, { status: 204 });
    }

    if (!session.signedIn) return Response.json({ error: 'Sign in required' }, { status: 401 });
    if (route === 'GET /api/bookings') {
      return Response.json({
        ownerTimeZone: 'Europe/Moscow',
        slotDurationMinutes: 30,
        bookings: bookings.filter(({ id }) => !cancelled.includes(id)),
      });
    }
    const id = /^POST \/api\/bookings\/(\w+)\/cancel$/.exec(route)?.[1];
    if (id === undefined) throw new Error(`Unexpected request: ${route}`);
    cancelled.push(id);
    return new Response(null, { status: 204 });
  };
  return { fetchMock, passwords, cancelled, failures, session };
}

const findPassword = () => screen.findByLabelText(/Пароль/);
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Войти' }));
const findSignOut = () => screen.findByRole('button', { name: 'Выйти' });

async function signIn(password: string) {
  await userEvent.type(await findPassword(), password);
  await submit();
}

const findBookings = () => screen.findAllByRole('listitem');

function refocusWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('upcoming bookings', () => {
  it('shows the guest, the slot and the creation time in owner time', async () => {
    renderApp(createServer({ signedIn: true, bookings: [anna, boris] }).fetchMock, '/events');

    const [first, second, ...rest] = await findBookings();
    expect(rest).toEqual([]);
    expect(screen.getByText('Предстоящих событий: 2')).toBeVisible();
    expect(first).toHaveTextContent('Анна Петрова');
    expect(first).toHaveTextContent('anna@example.com');
    expect(first).toHaveTextContent('Обсудить проект');
    expect(first).toHaveTextContent('суббота, 28 марта, 09:00 - 09:30');
    expect(first).toHaveTextContent(/Создана: 28 марта 2026 г\..*00:15/);
    expect(second).toHaveTextContent('Борис');
    expect(second).toHaveTextContent('воскресенье, 29 марта, 17:30 - 18:00');
    expect(second).not.toHaveTextContent('Комментарий');
    expect(screen.getByText('Время московское')).toBeVisible();
  });

  it('shows the loading state', async () => {
    renderApp(
      createServer({
        signedIn: true,
        failures: { 'GET /api/bookings': () => new Promise(() => {}) },
      }).fetchMock,
      '/events',
    );

    expect(await screen.findByText('Загружаем события…')).toBeVisible();
  });

  it('says that there are no upcoming bookings', async () => {
    renderApp(createServer({ signedIn: true }).fetchMock, '/events');

    expect(await screen.findByText('Предстоящих событий нет')).toBeVisible();
    expect(screen.queryByText(/^Предстоящих событий:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each<[string, Respond]>([
    ['does not respond', noResponse],
    ['fails', serverError],
    ['breaks the contract', () => Response.json({})],
  ])('shows an error when the server %s and loads the list on retry', async (_case, fail) => {
    const { fetchMock, failures } = createServer({
      signedIn: true,
      bookings: [anna],
      failures: { 'GET /api/bookings': fail },
    });
    renderApp(fetchMock, '/events');

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить события');
    expect(screen.queryByText('Предстоящих событий нет')).not.toBeInTheDocument();
    delete failures['GET /api/bookings'];
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await findBookings()).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops a booking whose slot has started while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const bookings = [anna, boris];
    renderApp(createServer({ signedIn: true, bookings }).fetchMock, '/events');
    expect(await findBookings()).toHaveLength(2);
    bookings.shift();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    await vi.waitFor(() => expect(screen.queryByText('Анна Петрова')).not.toBeInTheDocument());
    expect(await findBookings()).toHaveLength(1);
  });

  it('warns that the list may be out of date when a refresh fails', async () => {
    const { fetchMock, failures } = createServer({ signedIn: true, bookings: [anna] });
    renderApp(fetchMock, '/events');
    await findBookings();
    failures['GET /api/bookings'] = serverError;
    refocusWindow();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось обновить события');
    expect(await findBookings()).toHaveLength(1);
  });

  it('asks for the password again when the session has expired', async () => {
    const { fetchMock, session } = createServer({
      signedIn: true,
      bookings: [anna],
      // The session ends right after it has been checked.
      failures: { 'GET /api/session': () => Response.json({ signedIn: true }) },
    });
    session.signedIn = false;
    renderApp(fetchMock, '/events');

    await signIn(PASSWORD);

    expect(await findBookings()).toHaveLength(1);
  });
});

describe('cancellation', () => {
  const CANCEL_ANNA = 'POST /api/bookings/anna/cancel';
  const findDialog = () => screen.findByRole('dialog', { name: 'Отменить бронь?' });
  const confirm = async () =>
    userEvent.click(within(await findDialog()).getByRole('button', { name: 'Да, отменить' }));

  async function openDialog(options: ServerOptions = {}) {
    const server = createServer({ signedIn: true, bookings: [anna, boris], ...options });
    renderApp(server.fetchMock, '/events');
    const [first] = await findBookings();
    await userEvent.click(within(first!).getByRole('button', { name: 'Отменить' }));
    return server;
  }

  it('asks for confirmation and removes the cancelled booking', async () => {
    const { cancelled } = await openDialog();

    expect(screen.getByText('Предстоящих событий: 2')).toBeVisible();
    expect(await findDialog()).toHaveTextContent('Анна Петрова');
    expect(await findDialog()).toHaveTextContent('суббота, 28 марта, 09:00 - 09:30');
    expect(cancelled).toEqual([]);
    await confirm();

    await expect.poll(() => screen.queryByText('Анна Петрова')).not.toBeInTheDocument();
    expect(cancelled).toEqual(['anna']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await findBookings()).toHaveLength(1);
    expect(screen.getByText('Предстоящих событий: 1')).toBeVisible();
  });

  it('keeps the booking when the owner changes their mind', async () => {
    const { cancelled } = await openDialog();

    await userEvent.click(within(await findDialog()).getByRole('button', { name: 'Не отменять' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await findBookings()).toHaveLength(2);
    expect(cancelled).toEqual([]);
  });

  it('shows the empty state after the last booking is cancelled', async () => {
    await openDialog({ bookings: [anna] });
    expect(screen.getByText('Предстоящих событий: 1')).toBeVisible();
    await confirm();

    expect(await screen.findByText('Предстоящих событий нет')).toBeVisible();
    expect(screen.queryByText(/^Предстоящих событий:/)).not.toBeInTheDocument();
  });

  it.each<[string, Respond]>([
    ['does not respond', noResponse],
    ['fails', serverError],
  ])('keeps the booking when the server %s and lets the owner retry', async (_case, fail) => {
    const { failures } = await openDialog({ failures: { [CANCEL_ANNA]: fail } });
    await confirm();

    expect(await within(await findDialog()).findByRole('alert')).toHaveTextContent(
      'Не удалось отменить бронь',
    );
    expect(await findBookings()).toHaveLength(2);
    delete failures[CANCEL_ANNA];
    await confirm();

    await expect.poll(() => screen.queryByText('Анна Петрова')).not.toBeInTheDocument();
  });

  it('refreshes the list after a cancellation', async () => {
    const bookings = [anna];
    await openDialog({ bookings });
    bookings.push(boris);
    await confirm();

    expect(await screen.findByText('Борис')).toBeVisible();
    expect(screen.queryByText('Анна Петрова')).not.toBeInTheDocument();
  });

  it('removes a booking that is no longer upcoming and explains why', async () => {
    const bookings = [anna, boris];
    await openDialog({
      bookings,
      failures: {
        [CANCEL_ANNA]: () => {
          bookings.shift();
          return Response.json({ error: 'Booking not found' }, { status: 404 });
        },
      },
    });
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('Этой брони уже нет в списке');
    expect(screen.queryByText('Анна Петрова')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for the password again when the session has expired', async () => {
    const { session } = await openDialog();
    session.signedIn = false;
    await confirm();

    expect(await findPassword()).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Анна Петрова')).not.toBeInTheDocument();
  });
});

describe('upcoming bookings page', () => {
  it('shows the loading state', () => {
    renderApp(never, '/events');

    expect(screen.getByRole('heading', { level: 1, name: 'Предстоящие события' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Проверяем вход');
  });

  it('asks for the password and lets the owner in', async () => {
    renderApp(createServer().fetchMock, '/events');

    expect(await findPassword()).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('button', { name: 'Выйти' })).not.toBeInTheDocument();
    await signIn(PASSWORD);

    expect(await findSignOut()).toBeVisible();
    expect(screen.queryByLabelText(/Пароль/)).not.toBeInTheDocument();
  });

  it('does not ask the signed-in owner for the password', async () => {
    renderApp(createServer({ signedIn: true }).fetchMock, '/events');

    expect(await findSignOut()).toBeVisible();
    expect(screen.queryByLabelText(/Пароль/)).not.toBeInTheDocument();
  });

  it('signs the owner out', async () => {
    renderApp(createServer({ signedIn: true }).fetchMock, '/events');

    await userEvent.click(await findSignOut());

    expect(await findPassword()).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Выйти' })).not.toBeInTheDocument();
  });

  it('says that the password is wrong and lets the owner try again', async () => {
    renderApp(createServer().fetchMock, '/events');
    await signIn('wrong');

    await expect
      .poll(() => screen.getByLabelText(/Пароль/))
      .toHaveAccessibleDescription('Неверный пароль');
    await userEvent.clear(await findPassword());
    await signIn(PASSWORD);

    expect(await findSignOut()).toBeVisible();
  });

  it('asks to enter the password and sends nothing when it is empty', async () => {
    const { fetchMock, passwords } = createServer();
    renderApp(fetchMock, '/events');
    await findPassword();
    await submit();

    expect(await findPassword()).toHaveAccessibleDescription('Введите пароль');
    expect(passwords).toEqual([]);
  });

  it.each<[string, Respond, string]>([
    [
      'there were too many attempts',
      () => Response.json({ error: 'Too many failed attempts' }, { status: 429 }),
      'Слишком много попыток',
    ],
    ['the server does not respond', noResponse, 'Не удалось войти'],
    ['the server fails', serverError, 'Не удалось войти'],
  ])('explains why sign-in failed when %s', async (_case, respond, message) => {
    renderApp(createServer({ failures: { 'POST /api/session': respond } }).fetchMock, '/events');
    await signIn(PASSWORD);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(await findPassword()).toHaveValue(PASSWORD);
  });

  it.each<[string, Respond]>([
    ['does not respond', noResponse],
    ['fails', serverError],
    ['breaks the contract', () => Response.json({})],
  ])('shows an error when the server %s and checks the session on retry', async (_case, fail) => {
    const { fetchMock, failures } = createServer({ failures: { 'GET /api/session': fail } });
    renderApp(fetchMock, '/events');

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось проверить вход');
    delete failures['GET /api/session'];
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await findPassword()).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that the owner is still signed in when sign-out fails', async () => {
    renderApp(
      createServer({ signedIn: true, failures: { 'DELETE /api/session': noResponse } }).fetchMock,
      '/events',
    );
    await userEvent.click(await findSignOut());

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось выйти');
    expect(await findSignOut()).toBeEnabled();
  });
});
