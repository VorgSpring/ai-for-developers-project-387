import { exec } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { z } from 'zod';
import { audit } from './audit.ts';
import { createGitHub } from './github.ts';

const NPM_TIMEOUT_MS = 120_000;

const env = z
  .object({
    GITHUB_API_URL: z.string(),
    GITHUB_GRAPHQL_URL: z.string(),
    GITHUB_REPOSITORY: z.string(),
    GITHUB_RUN_ID: z.string(),
    GITHUB_SERVER_URL: z.string(),
    GITHUB_STEP_SUMMARY: z.string(),
    GITHUB_TOKEN: z.string().min(1),
    GITHUB_WORKSPACE: z.string(),
  })
  .parse(process.env);

const repositoryUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`;

const result = await audit({
  github: createGitHub({
    repository: env.GITHUB_REPOSITORY,
    token: env.GITHUB_TOKEN,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
  }),
  getNpmReport: () => runNpmAudit(env.GITHUB_WORKSPACE),
  writeReport: (report) => appendFile(env.GITHUB_STEP_SUMMARY, `${report}\n`),
  repositoryUrl,
  runUrl: `${repositoryUrl}/actions/runs/${env.GITHUB_RUN_ID}`,
});

console.log(`Audit: ${result}`);
process.exitCode = result === 'failed' ? 1 : 0;

function runNpmAudit(directory: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    exec(
      'npm audit --json --package-lock-only',
      { cwd: directory, timeout: NPM_TIMEOUT_MS, maxBuffer: 50 * 1024 * 1024 },
      (error, stdout) => {
        // The exit code is 1 both when there are vulnerabilities and when the audit fails.
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(error ?? new Error(`npm audit did not return JSON:\n${stdout.slice(0, 2000)}`));
        }
      },
    );
  });
}
