import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/db/client.ts';
import { getTestDatabaseUrl } from './database-url.ts';

const PASSWORD = 'correct horse';
const START = Date.parse('2026-03-27T12:00:00Z');
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const { db, pool } = createDatabase(getTestDatabaseUrl());

let currentTime = START;
const now = () => new Date(currentTime);
const createTestApp = (ownerPassword = PASSWORD) => createApp({ db, now, ownerPassword });

let app = createTestApp();

beforeEach(() => {
  currentTime = START;
  app = createTestApp();
});

afterAll(async () => {
  await pool.end();
});

const signIn = (password: unknown = PASSWORD) =>
  request(app).post('/api/session').send({ password });

function getSetCookie(response: request.Response): string {
  const [setCookie] = response.get('Set-Cookie') ?? [];
  if (!setCookie) throw new Error('The response sets no cookie');
  return setCookie;
}

const getCookie = (response: request.Response) => getSetCookie(response).split(';')[0]!;

async function isSignedIn(cookie: string, target = app) {
  const response = await request(target).get('/api/session').set('Cookie', cookie);
  expect(response.status).toBe(200);
  return response.body.signedIn;
}

async function failToSignIn(times: number) {
  for (let attempt = 0; attempt < times; attempt += 1) {
    expect((await signIn('wrong')).status).toBe(401);
  }
}

describe('/api/session', () => {
  it('reports that nobody is signed in without a cookie', async () => {
    const response = await request(app).get('/api/session');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ signedIn: false });
  });

  it('signs the owner in with the right password', async () => {
    const response = await signIn();

    expect(response.status).toBe(204);
    expect(await isSignedIn(getCookie(response))).toBe(true);
  });

  it('keeps the session in a 7-day cookie hidden from JavaScript', async () => {
    const setCookie = getSetCookie(await signIn());

    expect(setCookie).toContain('Max-Age=604800;');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
  });

  it('rejects a wrong password', async () => {
    const response = await signIn('wrong');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Wrong password' });
    expect(response.get('Set-Cookie')).toBeUndefined();
  });

  it.each([
    ['no password', undefined],
    ['an empty password', ''],
    ['a password that is not a string', 1],
  ])('rejects %s', async (_case, password) => {
    const response = await request(app).post('/api/session').send({ password });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Bad request' });
  });

  it('signs the owner out', async () => {
    const agent = request.agent(app);
    await agent.post('/api/session').send({ password: PASSWORD });
    expect((await agent.get('/api/session')).body).toEqual({ signedIn: true });

    expect((await agent.delete('/api/session')).status).toBe(204);

    expect((await agent.get('/api/session')).body).toEqual({ signedIn: false });
  });

  it('ends the session after 7 days', async () => {
    const cookie = getCookie(await signIn());

    currentTime = START + 7 * DAY_MS - 1;
    expect(await isSignedIn(cookie)).toBe(true);
    currentTime = START + 7 * DAY_MS;
    expect(await isSignedIn(cookie)).toBe(false);
  });

  it('keeps the session after a restart and ends it when the password changes', async () => {
    const cookie = getCookie(await signIn());

    expect(await isSignedIn(cookie, createTestApp())).toBe(true);
    expect(await isSignedIn(cookie, createTestApp('new password'))).toBe(false);
  });

  it('does not accept a forged cookie', async () => {
    const [name, value] = getCookie(await signIn()).split('=') as [string, string];
    const signed = decodeURIComponent(value);
    const [content, signature] = signed.slice(2).split('.') as [string, string];
    const later = String(Number(content) + DAY_MS);

    for (const forged of [later, `s:${later}`, `s:${later}.${signature}`, `s:${content}.`, '']) {
      expect(await isSignedIn(`${name}=${encodeURIComponent(forged)}`)).toBe(false);
    }
  });
});

describe('without an owner password', () => {
  it('lets nobody sign in', async () => {
    app = createApp({ db, now });

    for (const password of ['undefined', 'owner', PASSWORD]) {
      expect((await signIn(password)).status).toBe(401);
    }
    expect((await request(app).get('/api/bookings')).status).toBe(401);
  });
});

describe('sign-in attempt limit', () => {
  it('rejects even the right password after 10 failed attempts', async () => {
    await failToSignIn(10);

    const response = await signIn();

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ error: 'Too many failed attempts' });
    expect(response.get('Set-Cookie')).toBeUndefined();
  });

  it('allows the right password after 9 failed attempts', async () => {
    await failToSignIn(9);

    expect((await signIn()).status).toBe(204);
  });

  it('forgets a failed attempt after 15 minutes', async () => {
    await failToSignIn(1);
    currentTime = START + 5 * MINUTE_MS;
    await failToSignIn(9);

    currentTime = START + 15 * MINUTE_MS - 1;
    expect((await signIn('wrong')).status).toBe(429);
    currentTime = START + 15 * MINUTE_MS;
    expect((await signIn('wrong')).status).toBe(401);
    expect((await signIn('wrong')).status).toBe(429);
  });

  it('counts the attempts of each address separately', async () => {
    app.set('trust proxy', true);
    const signInFrom = (address: string, password: string) =>
      signIn(password).set('X-Forwarded-For', address);

    for (let attempt = 0; attempt < 10; attempt += 1) await signInFrom('192.0.2.1', 'wrong');

    expect((await signInFrom('192.0.2.1', PASSWORD)).status).toBe(429);
    expect((await signInFrom('192.0.2.2', PASSWORD)).status).toBe(204);
  });
});

describe('owner routes', () => {
  const getBookings = () => request(app).get('/api/bookings');

  it('return 401 unless the owner is signed in', async () => {
    const response = await getBookings();

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Sign in required' });
  });

  it('return 401 for an expired or forged cookie', async () => {
    const cookie = getCookie(await signIn());

    const forged = await getBookings().set('Cookie', cookie.replace('s%3A', 's%3A9'));
    expect(forged.status).toBe(401);

    currentTime = START + 7 * DAY_MS;
    const expired = await getBookings().set('Cookie', cookie);
    expect(expired.status).toBe(401);
  });

  it('are available to the signed-in owner', async () => {
    const response = await getBookings().set('Cookie', getCookie(await signIn()));

    expect(response.status).toBe(200);
  });
});
