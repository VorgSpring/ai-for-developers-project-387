import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunAgent } from '../src/agent.ts';
import type { GitHub, IssueStatus, PullRequest } from '../src/github.ts';
import { implement } from '../src/implement.ts';

const RUN_URL = 'https://github.com/owner/repo/actions/runs/1';

const inIssue = (body: string, login = 'owner') => ({
  action: 'created',
  comment: { body, user: { login } },
  issue: { number: 5 },
  repository: { owner: { login: 'owner' } },
});

const inPullRequest = (body: string, login = 'owner') => ({
  ...inIssue(body, login),
  issue: { number: 7, pull_request: {} },
});

let comments: { number: number; body: string }[];
let issue: IssueStatus;
let pullRequest: PullRequest;
let github: GitHub;
let runAgent: ReturnType<typeof vi.fn<RunAgent>>;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  comments = [];
  issue = {
    isOpen: true,
    parent: { number: 1, title: 'Spec', body: 'Decisions of the spec' },
    openBlockers: [],
    openPullRequests: [],
  };
  pullRequest = {
    title: 'Add a check',
    body: 'Closes #5',
    author: 'opencode-agent[bot]',
    isOpen: true,
    fromFork: false,
  };
  github = {
    getIssueStatus: async () => issue,
    getPullRequest: async () => pullRequest,
    getDiff: async () => '',
    listLinkedIssues: async () => [{ number: 5, title: 'Check', body: 'Acceptance criteria' }],
    listComments: async () => [],
    createComment: async (number, body) => comments.push({ number, body }),
    updateComment: async () => {},
  };
  runAgent = vi.fn<RunAgent>(async () => {});
});

const run = (event: unknown, timeoutMs?: number) =>
  implement({ event, github, runAgent, runUrl: RUN_URL, timeoutMs });

describe('implement', () => {
  it('starts the agent on /implement in an issue', async () => {
    expect(await run(inIssue('/implement без новых зависимостей'))).toBe('finished');

    expect(runAgent).toHaveBeenCalledTimes(1);
    const prompt = runAgent.mock.calls[0]?.[0];
    expect(prompt).toContain('без новых зависимостей');
    expect(prompt).toContain('Decisions of the spec');
    expect(comments).toEqual([]);
  });

  it('starts the agent on a request for fixes in its pull request', async () => {
    expect(await run(inPullRequest('/implement\nИсправь первое замечание'))).toBe('finished');

    const prompt = runAgent.mock.calls[0]?.[0];
    expect(prompt).toContain('Исправь первое замечание');
    expect(prompt).toContain('Acceptance criteria');
    expect(comments).toEqual([]);
  });

  it.each([
    ['a command from someone else in an issue', inIssue('/implement', 'stranger')],
    ['a command from someone else in a pull request', inPullRequest('/implement', 'stranger')],
    ['another command', inIssue('/implementation')],
    ['a command in the middle of a comment', inPullRequest('Напишите /implement')],
    ['an ordinary comment', inPullRequest('Спасибо!')],
  ])('ignores %s', async (_name, event) => {
    expect(await run(event)).toBe('ignored');
    expect(runAgent).not.toHaveBeenCalled();
    expect(comments).toEqual([]);
  });

  it('refuses an issue with open blockers and lists them', async () => {
    issue.openBlockers = [
      { number: 3, title: 'Ревью' },
      { number: 4, title: 'Защитить main' },
    ];
    expect(await run(inIssue('/implement'))).toBe('rejected');
    expect(runAgent).not.toHaveBeenCalled();
    expect(comments).toHaveLength(1);
    expect(comments[0]?.number).toBe(5);
    expect(comments[0]?.body).toContain('- #3 Ревью\n- #4 Защитить main');
  });

  it('refuses an issue that already has an open pull request', async () => {
    issue.openPullRequests = [7];
    expect(await run(inIssue('/implement'))).toBe('rejected');
    expect(runAgent).not.toHaveBeenCalled();
    expect(comments[0]?.body).toContain('#7');
  });

  it('refuses a closed issue', async () => {
    issue.isOpen = false;
    expect(await run(inIssue('/implement'))).toBe('rejected');
    expect(runAgent).not.toHaveBeenCalled();
    expect(comments[0]?.body).toContain('закрыта');
  });

  it.each([
    ['someone else’s pull request', { author: 'owner' }, 'только в своих'],
    ['a closed pull request', { isOpen: false }, 'закрыт'],
  ])('refuses %s', async (_name, change, message) => {
    Object.assign(pullRequest, change);
    expect(await run(inPullRequest('/implement'))).toBe('rejected');
    expect(runAgent).not.toHaveBeenCalled();
    expect(comments).toHaveLength(1);
    expect(comments[0]?.number).toBe(7);
    expect(comments[0]?.body).toContain(message);
  });

  it('links to the run when the agent fails', async () => {
    runAgent.mockRejectedValue(new Error('secret details'));
    expect(await run(inIssue('/implement'))).toBe('failed');
    expect(comments).toHaveLength(1);
    expect(comments[0]?.number).toBe(5);
    expect(comments[0]?.body).toContain('ошибка');
    expect(comments[0]?.body).toContain(RUN_URL);
    expect(comments[0]?.body).not.toContain('secret details');
  });

  it('stops the agent when the time is up', async () => {
    runAgent.mockImplementation(
      (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    expect(await run(inPullRequest('/implement'), 10)).toBe('failed');
    expect(comments[0]?.number).toBe(7);
    expect(comments[0]?.body).toContain('превышен предел 45 минут');
    expect(comments[0]?.body).toContain(RUN_URL);
  });
});
