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
  variant: string;
  apiKey: string;
  /** The code the model can read. */
  directory: string;
  command?: [string, ...string[]];
};

export function createOpenCode({
  model,
  variant,
  apiKey,
  directory,
  command: [file, ...args] = ['opencode'],
}: Options): AskModel {
  return (prompt, signal) =>
    new Promise((resolve, reject) => {
      const child = spawn(
        file,
        [
          ...args,
          'run',
          '--dir',
          directory,
          '--model',
          model,
          '--variant',
          variant,
          '--title',
          'agent',
          '--format=json',
        ],
        {
          // Not the whole environment: it contains the GitHub token.
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            OPENCODE_API_KEY: apiKey,
            OPENCODE_CONFIG_CONTENT: JSON.stringify(CONFIG),
            // The default of 32000 can run out while the model is still reasoning.
            OPENCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX: '100000',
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
        const answer = lastText(output);
        if (code === 0 && answer) {
          resolve(answer);
        } else {
          reject(new Error(`No answer from OpenCode, exit code ${code}:\n${output.slice(-2000)}`));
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
  return texts.at(-1)?.trim() ?? '';
}

/** Accepts a JSON object on its own or in the last code block of a longer text. */
export function parseAnswer<T>(schema: z.ZodType<T>, answer: string): T {
  // A line break inside a JSON string is escaped, so this cannot match a value.
  const block = answer.slice(Math.max(answer.lastIndexOf('\n```json'), 0));
  let json: unknown;
  try {
    json = JSON.parse(block.slice(block.indexOf('{'), block.lastIndexOf('}') + 1));
  } catch {
    throw new InvalidAnswerError(`The answer is not JSON:\n${answer}`);
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new InvalidAnswerError(`${z.prettifyError(result.error)}\n${answer}`);
  }
  return result.data;
}
