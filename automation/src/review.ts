import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { isMaintainerCommand } from './command.ts';
import type { Comment, GitHub, Issue, PullRequest } from './github.ts';
import { InvalidAnswerError, parseAnswer, type AskModel } from './model.ts';

const MAX_RUNS = 3;
const TIMEOUT_MINUTES = 15;
const BOT = 'github-actions[bot]';
// Also used in .github/workflows/review.yml for failures that this script does not report.
const RUN_MARKER = '<!-- agent-review-run -->';

const eventSchema = z.union([
  z.object({
    comment: z.object({ body: z.string(), user: z.object({ login: z.string() }) }),
    issue: z.object({ number: z.number(), pull_request: z.object({}).optional() }),
    repository: z.object({ owner: z.object({ login: z.string() }) }),
  }),
  z.object({
    action: z.literal('opened'),
    pull_request: z.object({ number: z.number() }),
  }),
]);

// The limits keep the review within the maximum length of a GitHub comment.
const answerSchema = z.object({
  summary: z.string().min(1).max(1500),
  findings: z
    .array(
      z.object({
        // Only labels: a typo in them must not discard the whole review.
        severity: z.enum(['high', 'medium', 'low']).nullable().catch(null),
        axis: z.enum(['spec', 'standards']).nullable().catch(null),
        file: z.string().min(1).max(300),
        line: z.number().int().positive().nullable(),
        message: z.string().min(1).max(1500),
      }),
    )
    .max(20),
});

type Answer = z.infer<typeof answerSchema>;

const SEVERITY_LABELS = { high: 'Важно', medium: 'Средне', low: 'Мелочь' };
const AXIS_LABELS = { spec: 'задача', standards: 'правила проекта' };

type Options = {
  event: unknown;
  github: GitHub;
  askModel: AskModel;
  runUrl: string;
  timeoutMs?: number;
};

export type ReviewResult = 'ignored' | 'rejected' | 'reviewed' | 'failed';

export async function review({
  event,
  github,
  askModel,
  runUrl,
  timeoutMs = TIMEOUT_MINUTES * 60_000,
}: Options): Promise<ReviewResult> {
  const number = getPullRequestNumber(event);
  if (number === undefined) return 'ignored';

  const signal = AbortSignal.timeout(timeoutMs);
  const pullRequest = await github.getPullRequest(number);
  if (pullRequest.fromFork) {
    await github.createComment(number, 'Ревью pull request’ов из форков не поддерживается.');
    return 'rejected';
  }

  const previousRuns = (await github.listComments(number)).filter(isRun).length;
  if (previousRuns >= MAX_RUNS) {
    await github.createComment(
      number,
      `Лимит ревью исчерпан: на один pull request даётся ${MAX_RUNS} запуска, включая упавшие.`,
    );
    return 'rejected';
  }

  // Posted before the model starts, so that a run counts even if it is killed.
  const run = `${previousRuns + 1} из ${MAX_RUNS}`;
  const runLink = `[Запуск](${runUrl})`;
  const commentId = await github.createComment(
    number,
    `${RUN_MARKER}\nИдёт ревью ${run}. ${runLink}`,
  );

  try {
    const [diff, issues] = await Promise.all([
      github.getDiff(number),
      github.listLinkedIssues(number),
    ]);
    const prompt = await buildPrompt(pullRequest, issues, diff);
    const answer = parseAnswer(answerSchema, await askModel(prompt, signal));
    await github.updateComment(commentId, formatReview(answer, run, runLink));
    return 'reviewed';
  } catch (error) {
    console.error(error);
    await github.updateComment(
      commentId,
      `${RUN_MARKER}\nРевью ${run} не удалось: ${describeFailure(error, signal)}. ${runLink}`,
    );
    return 'failed';
  }
}

function getPullRequestNumber(payload: unknown): number | undefined {
  const event = eventSchema.parse(payload);
  if ('pull_request' in event) return event.pull_request.number;
  return event.issue.pull_request && isMaintainerCommand(event, '/review')
    ? event.issue.number
    : undefined;
}

const isRun = ({ author, body }: Comment) => author === BOT && body.startsWith(RUN_MARKER);

function describeFailure(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return `превышен предел ${TIMEOUT_MINUTES} минут`;
  if (error instanceof InvalidAnswerError) return 'ответ модели не соответствует схеме';
  return 'произошла ошибка, подробности в журнале запуска';
}

async function buildPrompt(
  pullRequest: PullRequest,
  issues: Issue[],
  diff: string,
): Promise<string> {
  const instructions = await readFile(new URL('../prompts/review.md', import.meta.url), 'utf8');
  return [
    instructions,
    `<pull_request>\n${pullRequest.title}\n\n${pullRequest.body}\n</pull_request>`,
    ...issues.map(
      ({ number, title, body }) => `<issue number="${number}">\n${title}\n\n${body}\n</issue>`,
    ),
    `<diff>\n${withoutLockfile(diff)}\n</diff>`,
  ].join('\n\n');
}

/** The lockfile can take up most of the model's context. */
function withoutLockfile(diff: string): string {
  return diff
    .split(/^(?=diff --git )/m)
    .filter((file) => !file.startsWith('diff --git a/package-lock.json '))
    .join('');
}

function formatReview({ summary, findings }: Answer, run: string, runLink: string): string {
  const items = findings.map(({ severity, axis, file, line, message }, index) => {
    const location = line === null ? file : `${file}:${line}`;
    const labels = [severity && SEVERITY_LABELS[severity], axis && AXIS_LABELS[axis]];
    const title = [...labels.filter(Boolean), `\`${location}\``].join(' · ');
    const text = message.replaceAll('\n', '\n   ');
    return `${index + 1}. ${title}\n\n   ${text}`;
  });
  return [
    `${RUN_MARKER}\n## Ревью ${run}`,
    summary,
    ...(items.length > 0 ? ['### Замечания', ...items] : ['Замечаний нет.']),
    `Ревью не блокирует мерж. Мейнтейнер может повторить его командой \`/review\`. ${runLink}`,
  ].join('\n\n');
}
