import { z } from 'zod';
import type { Finding } from './audit.ts';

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
type Vulnerability = {
  /** The GHSA number. */
  id: string;
  title: string;
  url: string;
  severity: (typeof SEVERITIES)[number];
  packages: { name: string; range: string; paths: string[]; fix: Fix }[];
};

/** Reads the output of `npm audit --json`. */
export function findVulnerabilities(npmReport: unknown): Finding[] {
  return getVulnerabilities(parseNpmReport(npmReport)).map((vulnerability) => {
    const { id, title, url, severity } = vulnerability;
    const packages = formatPackages(vulnerability);
    return {
      id,
      issueTitle: `Уязвимость ${id}: ${title}`,
      description: [
        `Аудит нашёл уязвимость в зависимостях: [${id}](${url}).`,
        `**Серьёзность:** ${SEVERITY_LABELS[severity]}`,
        packages,
      ].join('\n\n'),
      summary: `**[${id}](${url})**, ${SEVERITY_LABELS[severity]}: ${title.replace(/[\\`*_<>[\]]/g, '\\$&')}`,
      details: packages,
    };
  });
}

function parseNpmReport(output: unknown): NpmReport {
  const result = npmReportSchema.safeParse(output);
  if (!result.success) {
    // When npm fails, it describes the reason in the same JSON.
    const text = JSON.stringify(output).slice(0, 2000);
    throw new Error(`Unexpected npm audit output: ${z.prettifyError(result.error)}\n${text}`);
  }
  return result.data;
}

function getVulnerabilities({ vulnerabilities }: NpmReport): Vulnerability[] {
  const found = new Map<string, Vulnerability>();
  for (const [name, { via, nodes, fixAvailable }] of Object.entries(vulnerabilities)) {
    for (const advisory of via) {
      if (typeof advisory === 'string') continue;
      const { title, url, severity, range } = advisory;
      const id = url.slice(url.lastIndexOf('/') + 1);
      const vulnerability = found.get(id) ?? { id, title, url, severity, packages: [] };
      vulnerability.packages.push({ name, range, paths: nodes, fix: fixAvailable });
      found.set(id, vulnerability);
    }
  }
  return [...found.values()].sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.id < b.id ? -1 : 1),
  );
}

function formatPackages({ packages }: Vulnerability): string {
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
