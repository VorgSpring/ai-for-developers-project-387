import { spawn } from 'node:child_process';
import { z } from 'zod';

export type AskModel = (prompt: string, signal: AbortSignal) => Promise<string>;

export class InvalidAnswerError extends Error {}

const CONFIG = {
  permission: {
    '*': 'deny',
    read: 'allow',
    grep: 'allow',
    glob: 'allow',
    external_directory: 'deny',
  },
  share: 'disabled',
  autoupdate: false,
};

const textEventSchema = z.object({
  type: z.literal('text'),
  part: z.object({ text: z.string() }),
});

type Options = {
  model: string;
  apiKey: string;
  /** The code the model can read. */
  directory: string;
  command?: [string, ...string[]];
};

export function createOpenCode({
  model,
  apiKey,
  directory,
  command: [file, ...args] = ['opencode'],
}: Options): AskModel {
  return (prompt, signal) =>
    new Promise((resolve, reject) => {
      const child = spawn(
        file,
        [...args, 'run', '--dir', directory, '--model', model, '--title', 'agent', '--format=json'],
        {
          // Not the whole environment: it contains the GitHub token.
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            OPENCODE_API_KEY: apiKey,
            OPENCODE_CONFIG_CONTENT: JSON.stringify(CONFIG),
            // Otherwise OpenCode runs plugins from the code under review.
            OPENCODE_DISABLE_PROJECT_CONFIG: '1',
          },
          stdio: ['pipe', 'pipe', 'inherit'],
          signal,
          killSignal: 'SIGKILL',
        },
      );

      let output = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        output += chunk;
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve(lastText(output));
        } else {
          reject(new Error(`OpenCode exited with code ${code}:\n${output.slice(-2000)}`));
        }
      });
      // The exit code already reports a process that stopped before reading the prompt.
      child.stdin.on('error', () => {});
      // Through stdin, because Linux limits an argument to 128 KB.
      child.stdin.end(prompt);
    });
}

/** Earlier texts are the model's remarks between tool calls. */
function lastText(output: string): string {
  const texts = output
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => textEventSchema.safeParse(JSON.parse(line)))
    .flatMap(({ data }) => (data ? [data.part.text] : []));
  return texts.at(-1) ?? '';
}

/** Accepts a JSON object with or without text or a code fence around it. */
export function parseAnswer<T>(schema: z.ZodType<T>, answer: string): T {
  let json: unknown;
  try {
    json = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
  } catch {
    throw new InvalidAnswerError(`The answer is not JSON:\n${answer}`);
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new InvalidAnswerError(`${z.prettifyError(result.error)}\n${answer}`);
  }
  return result.data;
}
