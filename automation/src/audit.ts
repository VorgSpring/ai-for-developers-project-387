import type { IssueTracker, TrackedIssue } from './github.ts';
import { InvalidAnswerError, type AskModel } from './model.ts';
import { findProblems, type Area } from './problems.ts';
import { findVulnerabilities } from './vulnerabilities.ts';

const MAX_NEW_ISSUES = 3;
const TIMEOUT_MINUTES = 15;
const BOT = 'github-actions[bot]';
const WONTFIX = 'wontfix';
const NEEDS_TRIAGE = 'needs-triage';
const MAX_TITLE_LENGTH = 256;

/** Texts are in Markdown, except for the title of the issue. */
export type Finding = {
  /** Stays the same between runs, however the finding is worded. */
  id: string;
  issueTitle: string;
  /** What the issue says about the finding. */
  description: string;
  /** One line for the report. */
  summary: string;
  /** A list for the report. */
  details: string;
};

type Options = {
  github: Pick<IssueTracker, 'listIssuesBy' | 'createIssue'>;
  /** Returns the output of `npm audit --json`. */
  getNpmReport: () => Promise<unknown>;
  askModel: AskModel;
  /** Returns the files of the repository, relative to its root. */
  listFiles: () => Promise<string[]>;
  writeReport: (report: string) => Promise<void>;
  repositoryUrl: string;
  runUrl: string;
  timeoutMs?: number;
};

export type AuditResult = 'finished' | 'failed';

export async function audit({
  github,
  getNpmReport,
  askModel,
  listFiles,
  writeReport,
  repositoryUrl,
  runUrl,
  timeoutMs = TIMEOUT_MINUTES * 60_000,
}: Options): Promise<AuditResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  const [vulnerabilities, problems] = await Promise.allSettled([
    getNpmReport().then(findVulnerabilities),
    listFiles().then((files) => findProblems({ askModel, signal, files })),
  ]);

  let failed = false;
  function recordFailure(error: unknown) {
    console.error(error);
    failed = true;
  }
  if (vulnerabilities.status === 'rejected') recordFailure(vulnerabilities.reason);
  if (problems.status === 'rejected') recordFailure(problems.reason);

  let issues: TrackedIssue[] | undefined;
  try {
    issues = await github.listIssuesBy(BOT);
  } catch (error) {
    // Without the list any new issue could be a duplicate.
    recordFailure(error);
  }

  const link = (number: number) => `[#${number}](${repositoryUrl}/issues/${number})`;
  let attempts = 0;

  async function track(finding: Finding): Promise<string> {
    if (!issues) return 'не удалось проверить, есть ли issue';

    const { open, wontfix, latest } = findIssues(issues, finding.id);
    if (open) return `уже открыт issue ${link(open.number)}`;
    if (wontfix) return `закрыта как \`${WONTFIX}\`: ${link(wontfix.number)}`;
    if (attempts === MAX_NEW_ISSUES) {
      return `issue не создан: лимит ${MAX_NEW_ISSUES} за запуск`;
    }

    // Failed attempts count too: GitHub may have created the issue anyway.
    attempts += 1;
    try {
      const { number } = await github.createIssue(
        finding.issueTitle.slice(0, MAX_TITLE_LENGTH),
        formatIssue(finding, runUrl, latest?.number),
        [NEEDS_TRIAGE],
      );
      const previous = latest ? `, предыдущий ${link(latest.number)}` : '';
      return `новый issue ${link(number)}${previous}`;
    } catch (error) {
      recordFailure(error);
      return 'не удалось создать issue';
    }
  }

  async function formatSection(
    title: string,
    counted: string,
    result: PromiseSettledResult<Finding[]>,
    failure: string,
  ): Promise<string> {
    if (result.status === 'rejected') return `### ${title}\n\nПроверка не удалась: ${failure}.`;
    if (result.value.length === 0) return `### ${title}\n\n${counted} не найдено.`;
    const items: string[] = [];
    for (const finding of result.value) items.push(formatItem(finding, await track(finding)));
    return `### ${title}\n\n${counted} найдено: ${items.length}\n\n${items.join('\n')}`;
  }

  const inArea = (area: Area): PromiseSettledResult<Finding[]> =>
    problems.status === 'fulfilled' ? { ...problems, value: problems.value[area] } : problems;
  const modelFailure =
    problems.status === 'rejected' ? describeModelFailure(problems.reason, signal) : '';

  // One after another: the limit of new issues goes to the vulnerabilities first.
  const report = [
    '## Аудит',
    await formatSection(
      'Уязвимости в зависимостях',
      'Уязвимостей',
      vulnerabilities,
      'подробности в журнале запуска',
    ),
    await formatSection('Код', 'Проблем', inArea('code'), modelFailure),
    await formatSection('Документация', 'Проблем', inArea('docs'), modelFailure),
  ];
  if (problems.status === 'fulfilled' && problems.value.discarded > 0) {
    report.push(
      `Отброшено находок модели: ${problems.value.discarded}. Они сверх лимита, не соответствуют схеме или указывают на несуществующий файл, подробности в журнале запуска.`,
    );
  }
  await writeReport(report.join('\n\n'));
  return failed ? 'failed' : 'finished';
}

/** Identifies the finding of an issue. Trusted only in issues created by the bot. */
const findingMarker = (id: string) => `<!-- agent-audit finding=${id} -->`;

function describeModelFailure(error: unknown, signal: AbortSignal): string {
  if (error instanceof InvalidAnswerError) return 'ответ модели не соответствует схеме';
  if (signal.aborted) return `превышен предел ${TIMEOUT_MINUTES} минут`;
  return 'подробности в журнале запуска';
}

function findIssues(issues: TrackedIssue[], id: string) {
  const known = issues.filter(({ body }) => body.startsWith(findingMarker(id)));
  return {
    open: known.find(({ isOpen }) => isOpen),
    wontfix: known.find(({ labels }) => labels.includes(WONTFIX)),
    latest: known.sort((a, b) => b.number - a.number)[0],
  };
}

function formatIssue(finding: Finding, runUrl: string, previous: number | undefined): string {
  return [
    `${findingMarker(finding.id)}\n${finding.description}`,
    ...(previous ? [`Раньше эта находка была в #${previous}.`] : []),
    `Если исправлять не нужно, закройте issue с меткой \`${WONTFIX}\`, и аудит больше не заведёт его. [Запуск](${runUrl})`,
  ].join('\n\n');
}

function formatItem({ summary, details }: Finding, status: string): string {
  return [`- ${summary}`, `  - ${status}`, details.replace(/^(?=.)/gm, '  ')].join('\n');
}
