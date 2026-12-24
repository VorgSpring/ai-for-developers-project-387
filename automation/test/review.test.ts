import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment, GitHub } from '../src/github.ts';
import type { AskModel } from '../src/model.ts';
import { review } from '../src/review.ts';

const RUN_URL = 'https://github.com/owner/repo/actions/runs/1';
const BOT = 'github-actions[bot]';

const opened = { action: 'opened', pull_request: { number: 7 } };

const command = (body: string, login = 'owner') => ({
  action: 'created',
  comment: { body, user: { login } },
  issue: { number: 7, pull_request: {} },
  repository: { owner: { login: 'owner' } },
});

const answer = {
  summary: 'Добавлена проверка.',
  findings: [
    {
      severity: 'high',
      axis: 'spec',
      file: 'backend/src/app.ts',
      line: 12,
      message: 'Критерий не выполнен.',
    },
  ],
};

const pullRequest = {
  title: 'Add a check',
  body: 'Closes #3',
  author: 'owner',
  isOpen: true,
  fromFork: false,
};

let comments: Comment[];
let github: GitHub;
let askModel: ReturnType<typeof vi.fn<AskModel>>;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  comments = [];
  github = {
    getIssueStatus: () => Promise.reject(new Error('Not used by the review')),
    getPullRequest: async () => pullRequest,
    getDiff: async () =>
      'diff --git a/package-lock.json b/package-lock.json\n+locked\ndiff --git a/a.ts b/a.ts\n+added\n',
    listLinkedIssues: async () => [{ number: 3, title: 'Check', body: 'Acceptance criteria' }],
    listComments: async () => [...comments],
    createComment: async (_number, body) => comments.push({ author: BOT, body }) - 1,
    updateComment: async (id, body) => {
      comments[id] = { author: BOT, body };
    },
  };
  askModel = vi.fn<AskModel>(async () => JSON.stringify(answer));
});

const run = (event: unknown, timeoutMs?: number) =>
  review({ event, github, askModel, runUrl: RUN_URL, timeoutMs });

describe('review', () => {
  it('reviews an opened pull request against its issue', async () => {
    expect(await run(opened)).toBe('reviewed');

    const prompt = askModel.mock.calls[0]?.[0];
    expect(prompt).toContain('Acceptance criteria');
    expect(prompt).toContain('+added');
    expect(prompt).not.toContain('+locked');
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('Ревью 1 из 3');
    expect(comments[0]?.body).toContain('`backend/src/app.ts:12`');
    expect(comments[0]?.body).toContain('Критерий не выполнен.');
  });

  it('says so when there are no findings', async () => {
    askModel.mockResolvedValue(
      `Готово:\n\`\`\`json\n${JSON.stringify({ ...answer, findings: [] })}\n\`\`\``,
    );
    expect(await run(opened)).toBe('reviewed');
    expect(comments[0]?.body).toContain('Замечаний нет.');
  });

  it('takes the last JSON block and tolerates a typo in a label', async () => {
    const finding = { ...answer.findings[0], axis: 'standspans', message: 'Блок ```json лишний.' };
    const final = JSON.stringify({ ...answer, findings: [finding] });
    askModel.mockResolvedValue(
      `Draft {1}:\n\`\`\`json\n{}\n\`\`\`\nFinal:\n\`\`\`json\n${final}\n\`\`\``,
    );
    expect(await run(opened)).toBe('reviewed');
    expect(comments[0]?.body).toContain('1. Важно · `backend/src/app.ts:12`');
  });

  it('repeats the review on /review from the maintainer', async () => {
    await run(opened);
    expect(await run(command('/review\nпосле исправлений'))).toBe('reviewed');
    expect(comments).toHaveLength(2);
    expect(comments[1]?.body).toContain('Ревью 2 из 3');
  });

  it.each([
    ['a command from someone else', command('/review', 'stranger')],
    ['another command', command('/reviewer')],
    ['a command in the middle of a comment', command('Напишите /review')],
    ['a command in an issue', { ...command('/review'), issue: { number: 7 } }],
  ])('ignores %s', async (_name, event) => {
    expect(await run(event)).toBe('ignored');
    expect(askModel).not.toHaveBeenCalled();
    expect(comments).toEqual([]);
  });

  it('reports the limit after three runs, including failed ones', async () => {
    askModel.mockRejectedValueOnce(new Error('boom'));
    await run(opened);
    await run(command('/review'));
    await run(command('/review'));

    expect(await run(command('/review'))).toBe('rejected');
    expect(askModel).toHaveBeenCalledTimes(3);
    expect(comments).toHaveLength(4);
    expect(comments[3]?.body).toContain('Лимит ревью исчерпан');
  });

  it('counts a run that was killed, but not a quoted marker', async () => {
    const marker = '<!-- agent-review-run -->';
    comments = [
      { author: BOT, body: `${marker}\nИдёт ревью 1 из 3.` },
      { author: 'stranger', body: marker },
    ];
    await run(command('/review'));
    expect(comments[2]?.body).toContain('Ревью 2 из 3');
  });

  it('does not review forks', async () => {
    github.getPullRequest = async () => ({ ...pullRequest, fromFork: true });
    expect(await run(command('/review'))).toBe('rejected');
    expect(askModel).not.toHaveBeenCalled();
    expect(comments[0]?.body).toContain('из форков');
  });

  it.each([
    ['the model fails', async () => Promise.reject(new Error('secret details')), 'ошибка'],
    ['the answer is not JSON', async () => 'Всё хорошо', 'не соответствует схеме'],
    ['the answer does not match the schema', async () => '{"findings":[]}', 'не соответствует'],
  ])('links to the run when %s', async (_name, model, message) => {
    askModel.mockImplementation(model);
    expect(await run(opened)).toBe('failed');
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain(message);
    expect(comments[0]?.body).toContain(RUN_URL);
    expect(comments[0]?.body).not.toContain('secret details');
  });

  it('links to the run when GitHub does not return the diff', async () => {
    github.getDiff = () => Promise.reject(new Error('406'));
    expect(await run(opened)).toBe('failed');
    expect(comments[0]?.body).toContain(RUN_URL);
  });

  it('stops the model when the time is up', async () => {
    askModel.mockImplementation(
      (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    expect(await run(opened, 10)).toBe('failed');
    expect(comments[0]?.body).toContain('превышен предел 15 минут');
    expect(comments[0]?.body).toContain(RUN_URL);
  });
});
