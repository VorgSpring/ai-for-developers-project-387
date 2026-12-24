import { describe, expect, it } from 'vitest';
import { parseConfig, parseMigrationConfig } from '../src/config.ts';

const DATABASE_URL = 'postgres://app:app@db:5432/app';

describe('parseConfig', () => {
  it('applies defaults', () => {
    expect(parseConfig({ DATABASE_URL, OWNER_PASSWORD: 'secret' })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
      OWNER_PASSWORD: 'secret',
    });
  });

  it('names the invalid variable', () => {
    expect(() => parseConfig({ DATABASE_URL: 'mysql://db/app' })).toThrow(/DATABASE_URL/);
  });

  it('does not require the database', () => {
    expect(parseConfig({}).DATABASE_URL).toBeUndefined();
  });

  // Docker Compose passes an empty string when the variable is not set on the host.
  it.each([undefined, ''])('treats the owner password %j as not set', (password) => {
    expect(parseConfig({ DATABASE_URL, OWNER_PASSWORD: password }).OWNER_PASSWORD).toBeUndefined();
  });
});

describe('parseMigrationConfig', () => {
  it('does not require the owner password', () => {
    expect(parseMigrationConfig({ DATABASE_URL })).toEqual({ DATABASE_URL });
  });

  it('requires the database', () => {
    expect(() => parseMigrationConfig({})).toThrow(/DATABASE_URL/);
  });
});
