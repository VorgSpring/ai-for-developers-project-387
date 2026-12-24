import { readFile } from 'node:fs/promises';
import type { RunAgent } from './agent.ts';
import { commentEventSchema, isMaintainerCommand } from './command.ts';
import type { GitHub, Issue, IssueStatus, PullRequest } from './github.ts';

const COMMAND = '/implement';
const TIMEOUT_MINUTES = 45;
const AGENT = 'opencode-agent[bot]';

type Options = {
  event: unknown;
  github: GitHub;
  runAgent: RunAgent;
  runUrl: string;
  timeoutMs?: number;
};

export type ImplementResult = 'ignored' | 'rejected' | 'finished' | 'failed';

export async function implement({
  event: payload,
  github,
  runAgent,
  runUrl,
  timeoutMs = TIMEOUT_MINUTES * 60_000,
}: Options): Promise<ImplementResult> {
  const event = commentEventSchema.parse(payload);
  if (!isMaintainerCommand(event, COMMAND)) return 'ignored';

  const signal = AbortSignal.timeout(timeoutMs);
  const { number } = event.issue;
  const request = event.comment.body.trim().slice(COMMAND.length).trim();

  let refusal: string | undefined;
  let context: Issue[];
  if (event.issue.pull_request) {
    refusal = refusePullRequest(await github.getPullRequest(number));
    context = await github.listLinkedIssues(number);
  } else {
    const issue = await github.getIssueStatus(number);
    refusal = refuseIssue(issue);
    context = issue.parent ? [issue.parent] : [];
  }
  if (refusal) {
    await github.createComment(number, refusal);
    return 'rejected';
  }

  try {
    await runAgent(await buildPrompt(request, context), signal);
    return 'finished';
  } catch (error) {
    console.error(error);
    const reason = signal.aborted
      ? `превышен предел ${TIMEOUT_MINUTES} минут`
      : 'произошла ошибка, подробности в журнале запуска';
    await github.createComment(number, `Реализация не удалась: ${reason}. [Запуск](${runUrl})`);
    return 'failed';
  }
}

function refuseIssue({ isOpen, openBlockers, openPullRequests }: IssueStatus): string | undefined {
  if (!isOpen) return 'Задача закрыта. Чтобы запустить агента, откройте её снова.';
  if (openBlockers.length > 0) {
    const list = openBlockers.map(({ number, title }) => `- #${number} ${title}`).join('\n');
    return `Задачу нельзя начать, пока открыты блокирующие:\n\n${list}`;
  }
  if (openPullRequests.length > 0) {
    const list = openPullRequests.map((number) => `#${number}`).join(', ');
    return `У задачи уже есть открытый pull request: ${list}. Продолжите в нём или закройте его, чтобы начать заново.`;
  }
}

function refusePullRequest({ author, isOpen }: PullRequest): string | undefined {
  if (author !== AGENT) return 'Агент вносит исправления только в своих pull request’ах.';
  if (!isOpen) return 'Pull request закрыт, исправления вносить некуда.';
}

/** OpenCode adds the issue or the pull request with its comments after this prompt. */
async function buildPrompt(request: string, context: Issue[]): Promise<string> {
  const instructions = await readFile(new URL('../prompts/implement.md', import.meta.url), 'utf8');
  return [
    instructions,
    `<request>\n${request}\n</request>`,
    ...context.map(
      ({ number, title, body }) =>
        `<related_issue number="${number}">\n${title}\n\n${body}\n</related_issue>`,
    ),
  ].join('\n\n');
}
