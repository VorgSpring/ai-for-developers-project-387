import { z } from 'zod';
import type { IssueTracker, TrackedIssue } from './github.ts';

const MAX_NEW_ISSUES = 3;
const BOT = 'github-actions[bot]';
const WONTFIX = 'wontfix';
const NEEDS_TRIAGE = 'needs-triage';
const MAX_TITLE_LENGTH = 256;

// The most severe first: the report and the limit follow this order.
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'] as const;
const SEVERITY_LABELS = {
  critical: 'критическая',
  high: 'высокая',
  moderate: 'средняя',
  low: 'низкая',
  info: 'для сведения',
};

const advisorySchema = z.object({
  title: z.string(),
  url: z.string().regex(/\/GHSA(-[a-z0-9]{4}){3}$/),
  severity: z.enum(SEVERITIES),
  range: z.string(),
});

const npmReportSchema = z.object({
  vulnerabilities: z.record(
    z.string(),
    z.object({
      // A string is the name of a vulnerable dependency, which has its own entry.
      via: z.array(z.union([z.string(), advisorySchema])),
      nodes: z.array(z.string()),
      fixAvailable: z.union([
        z.boolean(),
        z.object({ name: z.string(), version: z.string(), isSemVerMajor: z.boolean() }),
      ]),
    }),
  ),
});

type NpmReport = z.infer<typeof npmReportSchema>;
type Fix = NpmReport['vulnerabilities'][string]['fixAvailable'];
type Finding = {
  /** The GHSA number. */
  id: string;
  title: string;
  url: string;
  severity: (typeof SEVERITIES)[number];
  packages: { name: string; range: string; paths: string[]; fix: Fix }[];
};

type Options = {
  github: Pick<IssueTracker, 'listIssuesBy' | 'createIssue'>;
  /** Returns the output of `npm audit --json`. */
  getNpmReport: () => Promise<unknown>;
  writeReport: (report: string) => Promise<void>;
  repositoryUrl: string;
  runUrl: string;
};

export type AuditResult = 'finished' | 'failed';

export async function audit({
  github,
  getNpmReport,
  writeReport,
  repositoryUrl,
  runUrl,
}: Options): Promise<AuditResult> {
  let findings: Finding[];
  try {
    findings = getFindings(parseNpmReport(await getNpmReport()));
  } catch (error) {
    console.error(error);
    await writeReport('## Аудит\n\nАудит не удался: подробности в журнале запуска.');
    return 'failed';
  }

  let issues: TrackedIssue[] | undefined;
  try {
    issues = await github.listIssuesBy(BOT);
  } catch (error) {
    // Without the list any new issue could be a duplicate.
    console.error(error);
  }

  const link = (number: number) => `[#${number}](${repositoryUrl}/issues/${number})`;
  const items: string[] = [];
  let failed = issues === undefined;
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
        `Уязвимость ${finding.id}: ${finding.title}`.slice(0, MAX_TITLE_LENGTH),
        formatIssue(finding, runUrl, latest?.number),
        [NEEDS_TRIAGE],
      );
      const previous = latest ? `, предыдущий ${link(latest.number)}` : '';
      return `новый issue ${link(number)}${previous}`;
    } catch (error) {
      console.error(error);
      failed = true;
      return 'не удалось создать issue';
    }
  }

  for (const finding of findings) items.push(formatItem(finding, await track(finding)));
  await writeReport(formatReport(items));
  return failed ? 'failed' : 'finished';
}

/** Identifies the finding of an issue. Trusted only in issues created by the bot. */
const findingMarker = (id: string) => `<!-- agent-audit finding=${id} -->`;

function parseNpmReport(output: unknown): NpmReport {
  const result = npmReportSchema.safeParse(output);
  if (!result.success) {
    // When npm fails, it describes the reason in the same JSON.
    const text = JSON.stringify(output).slice(0, 2000);
    throw new Error(`Unexpected npm audit output: ${z.prettifyError(result.error)}\n${text}`);
  }
  return result.data;
}

function findIssues(issues: TrackedIssue[], id: string) {
  const known = issues.filter(({ body }) => body.startsWith(findingMarker(id)));
  return {
    open: known.find(({ isOpen }) => isOpen),
    wontfix: known.find(({ labels }) => labels.includes(WONTFIX)),
    latest: known.sort((a, b) => b.number - a.number)[0],
  };
}

function getFindings({ vulnerabilities }: NpmReport): Finding[] {
  const findings = new Map<string, Finding>();
  for (const [name, { via, nodes, fixAvailable }] of Object.entries(vulnerabilities)) {
    for (const advisory of via) {
      if (typeof advisory === 'string') continue;
      const { title, url, severity, range } = advisory;
      const id = url.slice(url.lastIndexOf('/') + 1);
      const finding = findings.get(id) ?? { id, title, url, severity, packages: [] };
      finding.packages.push({ name, range, paths: nodes, fix: fixAvailable });
      findings.set(id, finding);
    }
  }
  return [...findings.values()].sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.id < b.id ? -1 : 1),
  );
}

function formatIssue(finding: Finding, runUrl: string, previous: number | undefined): string {
  return [
    findingMarker(finding.id),
    `Аудит нашёл уязвимость в зависимостях: [${finding.id}](${finding.url}).`,
    ...(previous ? [`Раньше эта находка была в #${previous}.`] : []),
    `**Серьёзность:** ${SEVERITY_LABELS[finding.severity]}`,
    formatPackages(finding),
    `Если исправлять не нужно, закройте issue с меткой \`${WONTFIX}\`, и аудит больше не заведёт его. [Запуск](${runUrl})`,
  ].join('\n\n');
}

function formatPackages({ packages }: Finding): string {
  return packages
    .map(({ name, range, paths, fix }) =>
      [
        `- \`${name}\`, уязвимые версии: \`${range}\``,
        `  - Установлен в: ${paths.map((path) => `\`${path}\``).join(', ')}`,
        `  - Исправление: ${formatFix(fix)}`,
      ].join('\n'),
    )
    .join('\n');
}

function formatFix(fix: Fix): string {
  if (fix === true) return '`npm audit fix`';
  if (fix === false) return 'пока нет';
  const warning = fix.isSemVerMajor ? ', версия несовместима с текущей' : '';
  return `npm предлагает установить \`${fix.name}@${fix.version}\`${warning}`;
}

function formatItem(finding: Finding, status: string): string {
  const title = finding.title.replace(/[\\`*_<>[\]]/g, '\\$&');
  return [
    `- **[${finding.id}](${finding.url})**, ${SEVERITY_LABELS[finding.severity]}: ${title}`,
    `  - ${status}`,
    formatPackages(finding).replace(/^/gm, '  '),
  ].join('\n');
}

function formatReport(items: string[]): string {
  return [
    '## Аудит',
    '### Уязвимости в зависимостях',
    items.length > 0 ? `Найдено уязвимостей: ${items.length}` : 'Уязвимостей не найдено.',
    ...(items.length > 0 ? [items.join('\n')] : []),
  ].join('\n\n');
}
