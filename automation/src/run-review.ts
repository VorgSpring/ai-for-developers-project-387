import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { createGitHub } from './github.ts';
import { createOpenCode } from './model.ts';
import { review } from './review.ts';

const env = z
  .object({
    GITHUB_API_URL: z.string(),
    GITHUB_EVENT_PATH: z.string(),
    GITHUB_GRAPHQL_URL: z.string(),
    GITHUB_OUTPUT: z.string(),
    GITHUB_REPOSITORY: z.string(),
    GITHUB_RUN_ID: z.string(),
    GITHUB_SERVER_URL: z.string(),
    GITHUB_TOKEN: z.string().min(1),
    OPENCODE_API_KEY: z.string().min(1),
    PULL_REQUEST_DIR: z.string().min(1),
  })
  .parse(process.env);

const result = await review({
  event: JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8')),
  github: createGitHub({
    repository: env.GITHUB_REPOSITORY,
    token: env.GITHUB_TOKEN,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
  }),
  askModel: createOpenCode({
    model: 'opencode/minimax-m3',
    variant: 'thinking',
    apiKey: env.OPENCODE_API_KEY,
    directory: path.resolve(env.PULL_REQUEST_DIR),
  }),
  runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
});

// Without this output the workflow reports the failure itself.
await appendFile(env.GITHUB_OUTPUT, `result=${result}\n`);
console.log(`Review: ${result}`);
// Exit explicitly: processes left by a killed OpenCode would keep this one running.
process.exit(result === 'failed' ? 1 : 0);
