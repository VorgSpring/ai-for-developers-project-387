import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/db/client.ts';
import { errorHandler } from '../src/errors.ts';
import { getTestDatabaseUrl } from './database-url.ts';

const available = createDatabase(getTestDatabaseUrl());
const unavailable = createDatabase('postgres://app:app@127.0.0.1:1/app_test');

const options = { now: () => new Date(), ownerPassword: 'secret' };

afterAll(async () => {
  await Promise.all([available.pool.end(), unavailable.pool.end()]);
});

describe('GET /api/health', () => {
  it('returns 200 when the database is up', async () => {
    const response = await request(createApp({ db: available.db, ...options })).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', database: 'up' });
  });

  it('returns 503 when the database is down', async () => {
    const response = await request(createApp({ db: unavailable.db, ...options })).get(
      '/api/health',
    );

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'error', database: 'down' });
  });
});

describe('API errors', () => {
  it('returns a JSON 404 for an unknown route', async () => {
    const response = await request(createApp({ db: available.db, ...options })).get('/api/unknown');

    expect(response.status).toBe(404);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ error: 'Not found' });
  });

  it('returns a JSON 400 for a malformed body', async () => {
    const response = await request(createApp({ db: available.db, ...options }))
      .post('/api/unknown')
      .type('json')
      .send('{');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Bad request' });
  });

  it('does not expose internal error details', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = express();
    app.get('/', () => {
      throw new Error('secret');
    });
    app.use(errorHandler);

    const response = await request(app).get('/');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'Internal server error' });
    consoleError.mockRestore();
  });
});
