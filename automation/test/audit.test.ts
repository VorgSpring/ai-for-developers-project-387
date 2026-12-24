import { beforeEach, describe, expect, it, vi } from 'vitest';
import { audit } from '../src/audit.ts';
import type { IssueTracker } from '../src/github.ts';

const REPOSITORY_URL = 'https://github.com/owner/repo';
const RUN_URL = `${REPOSITORY_URL}/actions/runs/1`;
const BOT = 'github-actions[bot]';

const SPAWN = 'GHSA-ghv9-86vm-4v8m';
const YAML = 'GHSA-52cp-r559-cp3m';
const YAML_OMAP = 'GHSA-5p4m-2wfm-xmqj';
const ESBUILD = 'GHSA-67mh-4wv8-2f99';

const advisory = (id: string, name: string, severity: string, title: string) => ({
  source: 1,
  name,
  dependency: name,
  title,
  url: `https://github.com/advisories/${id}`,
  severity,
  range: '<9.0.0',
});

/** Shortened output of `npm audit --json` for this repository. */
const npmReport = {
  auditReportVersion: 2,
  vulnerabilities: {
    '@esbuild-kit/core-utils': {
      name: '@esbuild-kit/core-utils',
      severity: 'moderate',
      via: ['esbuild'],
      nodes: ['node_modules/@esbuild-kit/core-utils'],
      fixAvailable: false,
    },
    esbuild: {
      name: 'esbuild',
      severity: 'moderate',
      via: [advisory(ESBUILD, 'esbuild', 'moderate', 'esbuild answers any website')],
      nodes: ['node_modules/@esbuild-kit/core-utils/node_modules/esbuild'],
      fixAvailable: false,
    },
    'js-yaml': {
      name: 'js-yaml',
      severity: 'high',
      via: [
        advisory(YAML, 'js-yaml', 'high', 'js-yaml: merge-key chains'),
        advisory(YAML_OMAP, 'js-yaml', 'high', 'js-yaml: slow !!omap'),
      ],
      nodes: ['node_modules/js-yaml'],
      fixAvailable: true,
    },
    'cross-spawn': {
      name: 'cross-spawn',
      severity: 'critical',
      via: [advisory(SPAWN, 'cross-spawn', 'critical', 'cross-spawn: Command injection')],
      nodes: ['node_modules/cross-spawn'],
      fixAvailable: { name: '@hey-api/openapi-ts', version: '0.90.10', isSemVerMajor: true },
    },
  },
};

type FakeIssue = {
  title: string;
  body: string;
  author: string;
  isOpen: boolean;
  isNotPlanned: boolean;
  labels: string[];
};

let issues: Map<number, FakeIssue>;
let github: Pick<IssueTracker, 'listIssuesBy' | 'createIssue'>;
let getNpmReport: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
let report: string;

function getIssue(number: number): FakeIssue {
  const issue = issues.get(number);
  if (!issue) throw new Error(`No issue #${number}`);
  return issue;
}

function numberOf(id: string): number {
  const found = [...issues].filter(([, { title }]) => title.includes(id));
  expect(found).toHaveLength(1);
  return found[0]![0];
}

const latestAbout = (id: string) =>
  Math.max(...[...issues].filter(([, { title }]) => title.includes(id)).map(([n]) => n));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  issues = new Map();
  report = '';
  github = {
    listIssuesBy: async (author) =>
      [...issues]
        .filter(([, issue]) => issue.author === author)
        .map(([number, issue]) => ({ number, ...issue })),
    createIssue: async (title, body, labels = []) => {
      const number = issues.size + 1;
      issues.set(number, { title, body, labels, author: BOT, isOpen: true, isNotPlanned: false });
      return { id: number + 1000, number };
    },
  };
  getNpmReport = vi.fn(async () => npmReport);
});

const run = () =>
  audit({
    github,
    getNpmReport,
    writeReport: async (text) => {
      report = text;
    },
    repositoryUrl: REPOSITORY_URL,
    runUrl: RUN_URL,
  });

/** The part of the report about one finding. */
const inReport = (id: string) => report.split(/^(?=- )/m).find((item) => item.includes(id));

describe('audit', () => {
  it('reports every vulnerability and creates issues for the three most severe', async () => {
    expect(await run()).toBe('finished');

    expect([...issues.values()].map(({ title }) => title)).toEqual([
      expect.stringContaining(SPAWN),
      expect.stringContaining(YAML),
      expect.stringContaining(YAML_OMAP),
    ]);
    const issue = getIssue(1);
    expect(issue.labels).toEqual(['needs-triage']);
    expect(issue.title).toContain('cross-spawn: Command injection');
    expect(issue.body).toContain(`https://github.com/advisories/${SPAWN}`);
    expect(issue.body).toContain('критическая');
    expect(issue.body).toContain('@hey-api/openapi-ts@0.90.10');
    expect(issue.body).toContain(RUN_URL);

    expect(report).toContain('Найдено уязвимостей: 4');
    expect(inReport(SPAWN)).toContain(`новый issue [#1](${REPOSITORY_URL}/issues/1)`);
    expect(inReport(ESBUILD)).toContain('средняя');
    expect(inReport(ESBUILD)).toContain('лимит');
  });

  it('reports that there are no vulnerabilities', async () => {
    getNpmReport.mockResolvedValue({ auditReportVersion: 2, vulnerabilities: {} });
    expect(await run()).toBe('finished');
    expect(issues.size).toBe(0);
    expect(report).toContain('Уязвимостей не найдено');
  });

  it('treats an advisory about several packages as one finding', async () => {
    const shared = (name: string) => ({
      via: [advisory(SPAWN, name, 'high', 'Shared advisory')],
      nodes: [`node_modules/${name}`],
      fixAvailable: true,
    });
    getNpmReport.mockResolvedValue({ vulnerabilities: { one: shared('one'), two: shared('two') } });
    await run();
    expect(issues.size).toBe(1);
    expect(getIssue(1).body).toContain('node_modules/one');
    expect(getIssue(1).body).toContain('node_modules/two');
  });

  it('does not duplicate open issues and moves on to the findings over the limit', async () => {
    await run();
    await run();
    expect(issues.size).toBe(4);
    expect(numberOf(ESBUILD)).toBe(4);
    expect(inReport(SPAWN)).toContain('уже открыт issue [#1]');

    expect(await run()).toBe('finished');
    expect(issues.size).toBe(4);
  });

  it('does not bring back a finding closed as wontfix', async () => {
    await run();
    Object.assign(getIssue(1), { isOpen: false, labels: ['wontfix'] });
    await run();
    expect(numberOf(SPAWN)).toBe(1);
    expect(inReport(SPAWN)).toContain('`wontfix`: [#1]');
  });

  it('links a finding that came back to its latest closed issue', async () => {
    await run();
    getIssue(1).isOpen = false;
    await run();
    const second = latestAbout(SPAWN);
    getIssue(second).isOpen = false;
    await run();

    const third = latestAbout(SPAWN);
    expect(third).toBeGreaterThan(second);
    expect(getIssue(third).body).toContain(`#${second}`);
    expect(getIssue(third).labels).toEqual(['needs-triage']);
    expect(inReport(SPAWN)).toContain(`[#${third}]`);
    expect(inReport(SPAWN)).toContain(`[#${second}]`);
  });

  it('does not trust a marker copied by someone else or placed inside the text', async () => {
    await run();
    const { body } = getIssue(1);
    issues.clear();
    const copy = { title: '', isOpen: true, isNotPlanned: false, labels: [] };
    issues.set(1, { ...copy, body, author: 'stranger' });
    issues.set(2, { ...copy, body: `Цитата: ${body}`, author: BOT });
    await run();
    expect(numberOf(SPAWN)).toBe(3);
  });

  it.each([
    ['npm fails', async () => Promise.reject(new Error('secret details'))],
    ['npm answers with an error', async () => ({ message: 'secret details', error: {} })],
  ])('creates nothing and reports the failure when %s', async (_name, npm) => {
    getNpmReport.mockImplementation(npm);
    expect(await run()).toBe('failed');
    expect(issues.size).toBe(0);
    expect(report).toContain('Аудит не удался');
    expect(report).not.toContain('Уязвимостей не найдено');
    expect(report).not.toContain('secret details');
    expect(String(vi.mocked(console.error).mock.calls[0]?.[0])).toContain('secret details');
  });

  it('creates nothing but reports the findings when it cannot check for duplicates', async () => {
    github.listIssuesBy = () => Promise.reject(new Error('500'));
    expect(await run()).toBe('failed');
    expect(issues.size).toBe(0);
    expect(inReport(SPAWN)).toContain('не удалось проверить');
    expect(inReport(ESBUILD)).toContain('не удалось проверить');
  });

  it('reports the rest when an issue cannot be created', async () => {
    const { createIssue } = github;
    github.createIssue = async (title, ...rest) => {
      if (title.includes(SPAWN)) throw new Error('500');
      return createIssue(title, ...rest);
    };
    expect(await run()).toBe('failed');
    expect(inReport(SPAWN)).toContain('не удалось создать');
    expect(issues.size).toBe(2);
    expect(inReport(ESBUILD)).toContain('лимит');
  });
});
