import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGitHubAgent } from '../src/agent.ts';

const runAgent = createGitHubAgent({
  model: 'provider/model',
  directory: '.',
  command: [process.execPath, fileURLToPath(new URL('./fake-github-agent.js', import.meta.url))],
});

beforeEach(() => {
  vi.stubEnv('GITHUB_TOKEN', 'token');
  vi.stubEnv('GITHUB_RUN_ID', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createGitHubAgent', () => {
  it('passes the prompt and the run on, but not the workflow token', async () => {
    await expect(runAgent('Привет', AbortSignal.timeout(10_000))).resolves.toBeUndefined();
  });

  it('fails when OpenCode fails', async () => {
    await expect(runAgent('fail', AbortSignal.timeout(10_000))).rejects.toThrow('code 1');
  });

  it('stops OpenCode when the signal is aborted', async () => {
    await expect(runAgent('hang', AbortSignal.timeout(500))).rejects.toThrow('timeout');
  });

  it('does not start when the signal is already aborted', async () => {
    await expect(runAgent('Привет', AbortSignal.abort())).rejects.toThrow('aborted');
  });
});
