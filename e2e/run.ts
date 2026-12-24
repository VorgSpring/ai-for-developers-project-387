import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const envFile = fileURLToPath(new URL('./compose.env', import.meta.url));
const playwrightCli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));

process.loadEnvFile(envFile);

const compose = ['compose', '-p', 'call-calendar-387-e2e', '--env-file', envFile];
const env = { ...process.env, E2E_BASE_URL: `http://localhost:${process.env.APP_PORT}` };

let interrupted = false;
// Child processes get Ctrl+C as well; stay alive to remove the containers.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    interrupted = true;
  });
}

function run(command: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: rootDir, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

let exitCode = 1;
try {
  exitCode = await run('docker', [...compose, 'up', '--build', '--detach', '--wait']);
  if (exitCode !== 0) {
    await run('docker', [...compose, 'logs']);
  } else if (!interrupted) {
    exitCode = await run(process.execPath, [
      playwrightCli,
      'test',
      '--config',
      'e2e/playwright.config.ts',
      ...process.argv.slice(2),
    ]);
  }
} finally {
  const cleanupCode = await run('docker', [...compose, 'down', '--volumes', '--rmi', 'local']);
  process.exitCode = interrupted ? 130 : exitCode || cleanupCode;
}
