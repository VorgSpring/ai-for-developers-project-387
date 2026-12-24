import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { commentEventSchema, isMaintainerCommand } from './command.ts';
import type { Comment, Issue, IssueTracker } from './github.ts';
import { InvalidAnswerError, parseAnswer, type AskModel } from './model.ts';

const COMMAND = '/spec';
const TIMEOUT_MINUTES = 15;
const BOT = 'github-actions[bot]';
const NEEDS_INFO = 'needs-info';
const READY = 'ready-for-agent';

const titleSchema = z.string().min(1).max(200);
// GitHub accepts 65536 characters in the body of an issue.
const bodySchema = z.string().min(1).max(60_000);

const questionsSchema = z.object({
  questions: z.array(z.string().min(1).max(1000)).min(1).max(10),
});

const planSchema = z.object({
  spec: z.object({ title: titleSchema, body: bodySchema }),
  tickets: z
    .array(
      z.object({
        title: titleSchema,
        body: bodySchema,
        /** Positions in this list, starting from 1. */
        blockedBy: z.array(z.number().int().positive()),
      }),
    )
    .min(1)
    .max(10)
    // This also rules out cycles.
    .refine((tickets) => tickets.every((t, index) => t.blockedBy.every((n) => n <= index)), {
      error: 'A ticket can only be blocked by the tickets before it',
    }),
});

// Questions come first: a plan that still has open questions must not be published.
const answerSchema = z.union([questionsSchema, planSchema]);

type Plan = z.infer<typeof planSchema>;
type CreatedIssue = { id: number; number: number };

type Options = {
  event: unknown;
  github: IssueTracker;
  askModel: AskModel;
  runUrl: string;
  timeoutMs?: number;
};

export type SpecResult = 'ignored' | 'rejected' | 'asked' | 'created' | 'failed';

export async function spec({
  event: payload,
  github,
  askModel,
  runUrl,
  timeoutMs = TIMEOUT_MINUTES * 60_000,
}: Options): Promise<SpecResult> {
  const event = commentEventSchema.parse(payload);
  if (event.issue.pull_request || !isMaintainerCommand(event, COMMAND)) return 'ignored';

  const signal = AbortSignal.timeout(timeoutMs);
  const { number } = event.issue;
  const request = event.comment.body.trim().slice(COMMAND.length).trim();

  const issue = await github.getIssue(number);
  const refusal = issue.isOpen
    ? await refuseSecondSpec(github, number)
    : 'Issue закрыт. Чтобы получить спецификацию, откройте его снова.';
  if (refusal) {
    await github.createComment(number, refusal);
    return 'rejected';
  }

  try {
    const prompt = await buildPrompt(request, issue, await github.listComments(number));
    const answer = parseAnswer(answerSchema, await askModel(prompt, signal));

    if ('questions' in answer) {
      await github.addLabel(number, NEEDS_INFO);
      await github.createComment(number, formatQuestions(answer.questions));
      return 'asked';
    }

    const [specIssue, ...tickets] = await publish(github, number, answer);
    await github.createComment(number, formatResult(specIssue, tickets));
    if (issue.labels.includes(NEEDS_INFO)) {
      // The spec is already published, and the label may have been removed by hand meanwhile.
      await github.removeLabel(number, NEEDS_INFO).catch(console.error);
    }
    return 'created';
  } catch (error) {
    console.error(error);
    await github.createComment(
      number,
      `Спецификация не удалась: ${describeFailure(error, signal)}. [Запуск](${runUrl})`,
    );
    return 'failed';
  }
}

/** Identifies the spec of an issue. Trusted only in issues created by the bot. */
const specMarker = (source: number) => `<!-- agent-spec source=${source} -->`;

async function refuseSecondSpec(github: IssueTracker, source: number): Promise<string | undefined> {
  const existing = (await github.listIssuesBy(BOT)).find(
    ({ body, isNotPlanned }) => body.startsWith(specMarker(source)) && !isNotPlanned,
  );
  if (existing) {
    return `Спецификация уже есть: #${existing.number}. Чтобы создать её заново, закройте её и её задачи как «not planned».`;
  }
}

/** Creates the spec and its tickets, or closes what it has created if something fails. */
async function publish(
  github: IssueTracker,
  source: number,
  { spec, tickets }: Plan,
): Promise<[CreatedIssue, ...CreatedIssue[]]> {
  const specIssue = await github.createIssue(
    spec.title,
    `${specMarker(source)}\nИсходный issue: #${source}\n\n${spec.body}`,
  );
  const created: CreatedIssue[] = [];
  try {
    for (const { title, body, blockedBy } of tickets) {
      // The first line is ours, so that the model cannot start a ticket with the marker of a spec.
      const ticket = await github.createIssue(
        title,
        `Спецификация: #${specIssue.number}\n\n${body}`,
      );
      created.push(ticket);
      await github.addSubIssue(specIssue.number, ticket.id);
      for (const position of new Set(blockedBy)) {
        const blocker = created[position - 1];
        if (blocker) await github.addBlocker(ticket.number, blocker.id);
      }
    }
    // Last, so that a ticket is never ready before its blockers are set.
    for (const ticket of created) await github.addLabel(ticket.number, READY);
  } catch (error) {
    // The spec goes first: while it is open, `/spec` cannot be repeated.
    for (const { number } of [specIssue, ...created]) {
      await github.closeAsNotPlanned(number).catch(console.error);
    }
    throw error;
  }
  return [specIssue, ...created];
}

function describeFailure(error: unknown, signal: AbortSignal): string {
  if (error instanceof InvalidAnswerError) return 'ответ модели не соответствует схеме';
  if (signal.aborted) return `превышен предел ${TIMEOUT_MINUTES} минут`;
  return 'произошла ошибка, подробности в журнале запуска';
}

async function buildPrompt(request: string, issue: Issue, comments: Comment[]): Promise<string> {
  const instructions = await readFile(new URL('../prompts/spec.md', import.meta.url), 'utf8');
  return [
    instructions,
    `<request>\n${request}\n</request>`,
    `<issue number="${issue.number}">\n${issue.title}\n\n${issue.body}\n</issue>`,
    ...comments.map(({ author, body }) => `<comment author="${author}">\n${body}\n</comment>`),
  ].join('\n\n');
}

function formatQuestions(questions: string[]): string {
  const list = questions.map(
    (question, index) => `${index + 1}. ${question.replaceAll('\n', '\n   ')}`,
  );
  return [
    'Для спецификации не хватает данных:',
    list.join('\n'),
    `Ответьте в комментарии, затем мейнтейнер может повторить \`${COMMAND}\`.`,
  ].join('\n\n');
}

function formatResult(specIssue: CreatedIssue, tickets: CreatedIssue[]): string {
  return [
    `Спецификация: #${specIssue.number}`,
    `Задачи:\n\n${tickets.map(({ number }) => `- #${number}`).join('\n')}`,
    'Задачи не запускаются сами: мейнтейнер начинает каждую командой `/implement` в ней.',
  ].join('\n\n');
}
