import { appendFile, readFile } from 'node:fs/promises';
import { z } from 'zod';
import { createGitHub } from './github.ts';
import { createOpenCode } from './model.ts';
import { spec } from './spec.ts';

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
    GITHUB_WORKSPACE: z.string(),
    OPENCODE_API_KEY: z.string().min(1),
  })
  .parse(process.env);

const result = await spec({
  event: JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8')),
  github: createGitHub({
    repository: env.GITHUB_REPOSITORY,
    token: env.GITHUB_TOKEN,
    apiUrl: env.GITHUB_API_URL,
    graphqlUrl: env.GITHUB_GRAPHQL_URL,
  }),
  askModel: createOpenCode({
    model: 'opencode/kimi-k3.1-pro',
    variant: 'high',
    apiKey: env.OPENCODE_API_KEY,
    directory: env.GITHUB_WORKSPACE,
  }),
  runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
});

// Without this output the workflow reports the failure itself.
await appendFile(env.GITHUB_OUTPUT, `result=${result}\n`);
console.log(`Spec: ${result}`);
// Exit explicitly: processes left by a killed OpenCode would keep this one running.
process.exit(result === 'failed' ? 1 : 0);
