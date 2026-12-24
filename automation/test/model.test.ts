import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenCode } from '../src/model.ts';

const askModel = createOpenCode({
  model: 'provider/model',
  variant: 'thinking',
  apiKey: 'key',
  directory: '.',
  command: [process.execPath, fileURLToPath(new URL('./fake-opencode.js', import.meta.url))],
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createOpenCode', () => {
  it('returns the last text and does not pass the GitHub token on', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'token');
    const { prompt, env } = JSON.parse(await askModel('Привет', AbortSignal.timeout(10_000)));
    expect(prompt).toBe('Привет');
    expect(env).toMatchObject({ OPENCODE_API_KEY: 'key', OPENCODE_DISABLE_PROJECT_CONFIG: '1' });
    expect(env).not.toHaveProperty('GITHUB_TOKEN');
  });

  it('fails when the model stops without an answer', async () => {
    await expect(askModel('silent', AbortSignal.timeout(10_000))).rejects.toThrow('No answer');
  });

  it('fails when OpenCode fails', async () => {
    await expect(askModel('fail', AbortSignal.timeout(10_000))).rejects.toThrow('code 1');
  });

  it('stops OpenCode when the signal is aborted', async () => {
    await expect(askModel('hang', AbortSignal.timeout(500))).rejects.toThrow('aborted');
  });
});
