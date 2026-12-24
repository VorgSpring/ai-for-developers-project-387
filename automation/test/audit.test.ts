import { beforeEach, describe, expect, it, vi } from 'vitest';
import { audit } from '../src/audit.ts';
import type { IssueTracker } from '../src/github.ts';
import type { AskModel } from '../src/model.ts';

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

const noVulnerabilities = { auditReportVersion: 2, vulnerabilities: {} };

const APP = 'backend/src/app.ts';
const README = 'README.md';

const bug = {
  type: 'logic-error',
  file: APP,
  line: 12,
  title: 'Cancelled bookings stay visible',
  message: 'The filter is inverted.',
};
const outdatedDoc = {
  type: 'docs-wrong-command',
  file: README,
  line: null,
  title: 'The start command does not exist',
  message: 'There is no such script in package.json.',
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
let askModel: ReturnType<typeof vi.fn<AskModel>>;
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
  askModel = vi.fn<AskModel>();
  modelFinds();
});

function modelFinds(...findings: unknown[]) {
  askModel.mockResolvedValue(JSON.stringify({ findings }));
}

const run = (timeoutMs?: number) =>
  audit({
    github,
    getNpmReport,
    askModel,
    listFiles: async () => [APP, README, 'backend/src/slots.ts'],
    writeReport: async (text) => {
      report = text;
    },
    repositoryUrl: REPOSITORY_URL,
    runUrl: RUN_URL,
    timeoutMs,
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

    expect(report).toContain('Уязвимостей найдено: 4');
    expect(inReport(SPAWN)).toContain(`новый issue [#1](${REPOSITORY_URL}/issues/1)`);
    expect(inReport(ESBUILD)).toContain('средняя');
    expect(inReport(ESBUILD)).toContain('лимит');
  });

  it('reports that there are no vulnerabilities', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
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
    expect(report).toContain('Проверка не удалась');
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

  it('reports problems in the code and in the docs next to the vulnerabilities', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(outdatedDoc, bug);
    expect(await run()).toBe('finished');

    const [, vulnerabilities, code, docs] = report.split(/^### /m);
    expect(vulnerabilities).toContain('Уязвимостей не найдено');
    expect(code).toContain(bug.message);
    expect(code).toContain(`${APP}:12`);
    expect(code).toContain(`новый issue [#1](${REPOSITORY_URL}/issues/1)`);
    expect(docs).toContain(outdatedDoc.message);
    expect(docs).toContain('новый issue [#2]');

    expect(issues.size).toBe(2);
    const issue = getIssue(1);
    expect(issue.labels).toEqual(['needs-triage']);
    expect(issue.title).toContain(bug.title);
    expect(issue.body).toContain(bug.message);
    expect(issue.body).toContain(`${APP}:12`);
    expect(issue.body).toContain(RUN_URL);
  });

  it('tells the model which types of problems it can report', async () => {
    await run();
    const prompt = askModel.mock.calls[0]?.[0];
    expect(prompt).toContain(`\`${bug.type}\` (code)`);
    expect(prompt).toContain(`\`${outdatedDoc.type}\` (docs)`);
  });

  it('recognizes a problem by its type and file, however it is worded', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(bug);
    await run();
    const reworded = { ...bug, line: 90, title: 'Wrong filter', message: 'Inverted condition.' };
    modelFinds({ ...reworded, file: `./${APP}` });
    await run();
    expect(issues.size).toBe(1);
    expect(report).toContain('уже открыт issue [#1]');

    Object.assign(getIssue(1), { isOpen: false, labels: ['wontfix'] });
    await run();
    expect(issues.size).toBe(1);

    getIssue(1).labels = [];
    await run();
    expect(issues.size).toBe(2);
    expect(getIssue(2).body).toContain('#1');
  });

  it('treats another type or another file as another problem', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(bug, { ...bug, type: 'injection' }, { ...bug, file: 'backend/src/slots.ts' });
    await run();
    expect(issues.size).toBe(3);
  });

  it('joins problems of one type in one file into one finding', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(bug, { ...bug, line: 40, message: 'The limit is off by one.' });
    await run();
    expect(issues.size).toBe(1);
    expect(getIssue(1).body).toContain(bug.message);
    expect(getIssue(1).body).toContain('The limit is off by one.');
    expect(getIssue(1).body).toContain(`${APP}:40`);
  });

  it.each([
    ['an unknown type', { ...bug, type: 'bad-style' }],
    ['a file that does not exist', { ...bug, file: 'backend/src/missing.ts' }],
    ['a directory', { ...bug, file: 'backend/src' }],
    ['a file outside the repository', { ...bug, file: `../${APP}` }],
    ['no description', { type: bug.type, file: APP }],
  ])('discards a finding with %s and keeps the others', async (_name, invalid) => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(invalid, outdatedDoc);
    expect(await run()).toBe('finished');
    expect([...issues.values()].map(({ title }) => title)).toEqual([
      expect.stringContaining(outdatedDoc.title),
    ]);
    expect(report).toContain('Отброшено находок модели: 1');
  });

  it('keeps the first 20 findings when the model returns more', async () => {
    getNpmReport.mockResolvedValue(noVulnerabilities);
    modelFinds(...Array.from({ length: 20 }, () => bug), outdatedDoc);
    expect(await run()).toBe('finished');
    expect(issues.size).toBe(1);
    expect(getIssue(1).title).toContain(bug.title);
    expect(report).toContain('Отброшено находок модели: 1');
  });

  it('shares the limit of three issues between all kinds of findings', async () => {
    const [name, vulnerability] = Object.entries(npmReport.vulnerabilities)[3]!;
    getNpmReport.mockResolvedValue({ vulnerabilities: { [name]: vulnerability } });
    modelFinds(outdatedDoc, bug, { ...bug, type: 'injection' });
    await run();
    expect(issues.size).toBe(3);
    expect(getIssue(1).title).toContain(SPAWN);
    expect(report.split('### Документация')[1]).toContain('лимит 3');
  });

  it.each<[string, AskModel, string]>([
    ['the model fails', () => Promise.reject(new Error('secret details')), 'подробности в журнале'],
    ['the answer is not JSON', async () => 'Всё хорошо', 'не соответствует схеме'],
    ['the answer has no findings', async () => '{"summary":"ok"}', 'не соответствует схеме'],
  ])('still reports the vulnerabilities when %s', async (_name, model, reason) => {
    askModel.mockImplementation(model);
    expect(await run()).toBe('failed');
    expect(inReport(SPAWN)).toContain('новый issue [#1]');
    expect(report.split('### Код')[1]).toContain(reason);
    expect(report.split('### Документация')[1]).toContain(reason);
    expect(report).not.toContain('Проблем не найдено');
    expect(report).not.toContain('secret details');
  });

  it('stops the model at the time limit and still reports the vulnerabilities', async () => {
    askModel.mockImplementation(
      (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    expect(await run(10)).toBe('failed');
    expect(inReport(SPAWN)).toContain('новый issue [#1]');
    expect(report).toContain('превышен предел 15 минут');
  });

  it('still reports problems in the code when npm fails', async () => {
    getNpmReport.mockRejectedValue(new Error('npm'));
    modelFinds(bug);
    expect(await run()).toBe('failed');
    expect(report.split('### Код')[1]).toContain('новый issue [#1]');
  });
});
