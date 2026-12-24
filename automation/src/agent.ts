import { spawn } from 'node:child_process';

/** Changes the code and publishes the result on GitHub. */
export type RunAgent = (prompt: string, signal: AbortSignal) => Promise<void>;

// Nobody can answer a permission request here, so "ask" would hang until the timeout.
const CONFIG = {
  permission: {
    '*': 'allow',
    question: 'deny',
    external_directory: 'deny',
    webfetch: 'deny',
    websearch: 'deny',
  },
  share: 'disabled',
  autoupdate: false,
};

type Options = {
  model: string;
  /** The checkout in which the agent works. */
  directory: string;
  command?: [string, ...string[]];
};

/** Runs `opencode github run`, which reads the event itself and gets its own app token. */
export function createGitHubAgent({
  model,
  directory,
  command: [file, ...args] = ['opencode'],
}: Options): RunAgent {
  return (prompt, signal) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const isWindows = process.platform === 'win32';
      const child = spawn(file, [...args, 'github', 'run'], {
        cwd: directory,
        env: {
          ...process.env,
          GITHUB_TOKEN: undefined,
          MODEL: model,
          PROMPT: prompt,
          OPENCODE_CONFIG_CONTENT: JSON.stringify(CONFIG),
          OPENCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX: '100000',
          OPENCODE_DISABLE_PROJECT_CONFIG: '1',
        },
        stdio: ['ignore', 'inherit', 'inherit'],
        detached: !isWindows,
      });

      const stop = () => {
        // `opencode` is a wrapper: without it the real process could still push after the timeout.
        if (isWindows || child.pid === undefined) child.kill('SIGKILL');
        else process.kill(-child.pid, 'SIGKILL');
        reject(signal.reason);
      };
      signal.addEventListener('abort', stop, { once: true });

      child.on('error', reject);
      child.on('close', (code) => {
        signal.removeEventListener('abort', stop);
        if (code === 0) resolve();
        else reject(new Error(`OpenCode failed, exit code ${code}`));
      });
    });
}
