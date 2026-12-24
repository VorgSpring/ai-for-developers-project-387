import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment, IssueTracker } from '../src/github.ts';
import type { AskModel } from '../src/model.ts';
import { spec } from '../src/spec.ts';

const RUN_URL = 'https://github.com/owner/repo/actions/runs/1';
const BOT = 'github-actions[bot]';
const SOURCE = 5;

const command = (body: string, login = 'owner') => ({
  action: 'created',
  comment: { body, user: { login } },
  issue: { number: SOURCE },
  repository: { owner: { login: 'owner' } },
});

const answer = {
  spec: { title: 'Спецификация: напоминания', body: '## Проблема\n\nГости забывают о звонке.' },
  tickets: [
    { title: 'Хранить напоминания', body: 'Критерии хранения', blockedBy: [] },
    { title: 'Показать напоминания', body: 'Критерии показа', blockedBy: [1] },
    { title: 'Описать напоминания', body: 'Критерии описания', blockedBy: [1, 2, 2] },
  ],
};

const questions = { questions: ['За сколько минут напоминать?', 'Кому напоминать?'] };

type FakeIssue = {
  title: string;
  body: string;
  author: string;
  isOpen: boolean;
  isNotPlanned: boolean;
  labels: string[];
  parent?: number;
  blockedBy: number[];
};

let issues: Map<number, FakeIssue>;
let comments: Comment[];
let github: IssueTracker;
let askModel: ReturnType<typeof vi.fn<AskModel>>;

// Like on GitHub, the id of an issue differs from its number.
const toId = (number: number) => number + 1000;

function getIssue(number: number): FakeIssue {
  const issue = issues.get(number);
  if (!issue) throw new Error(`No issue #${number}`);
  return issue;
}

function addIssue(number: number, issue: Partial<FakeIssue>) {
  issues.set(number, {
    title: '',
    body: '',
    author: BOT,
    isOpen: true,
    isNotPlanned: false,
    labels: [],
    blockedBy: [],
    ...issue,
  });
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  issues = new Map();
  addIssue(SOURCE, { title: 'Напоминания', body: 'Хочу напоминания', author: 'stranger' });
  comments = [];
  github = {
    getIssue: async (number) => ({ number, ...getIssue(number) }),
    listIssuesBy: async (author) =>
      [...issues]
        .filter(([, issue]) => issue.author === author)
        .map(([number, issue]) => ({ number, ...issue })),
    createIssue: async (title, body) => {
      const number = Math.max(...issues.keys()) + 1;
      addIssue(number, { title, body });
      return { id: toId(number), number };
    },
    addSubIssue: async (parent, childId) => {
      getIssue(childId - 1000).parent = parent;
    },
    addBlocker: async (number, blockerId) => {
      const { blockedBy } = getIssue(number);
      if (blockedBy.includes(blockerId - 1000)) throw new Error('422');
      blockedBy.push(blockerId - 1000);
    },
    addLabel: async (number, label) => {
      const { labels } = getIssue(number);
      if (!labels.includes(label)) labels.push(label);
    },
    removeLabel: async (number, label) => {
      const issue = getIssue(number);
      if (!issue.labels.includes(label)) throw new Error('404');
      issue.labels = issue.labels.filter((name) => name !== label);
    },
    closeAsNotPlanned: async (number) => {
      Object.assign(getIssue(number), { isOpen: false, isNotPlanned: true });
    },
    listComments: async () => [...comments],
    createComment: async (number, body) => {
      expect(issues.has(number)).toBe(true);
      return comments.push({ author: BOT, body });
    },
  };
  askModel = vi.fn<AskModel>(async () => JSON.stringify(answer));
});

const run = (event: unknown, timeoutMs?: number) =>
  spec({ event, github, askModel, runUrl: RUN_URL, timeoutMs });

describe('spec', () => {
  it('creates a spec and its tickets on /spec from the maintainer', async () => {
    const source = structuredClone(getIssue(SOURCE));
    comments = [{ author: 'stranger', body: 'Нужны письма' }];

    expect(await run(command('/spec только для гостя'))).toBe('created');

    const prompt = askModel.mock.calls[0]?.[0];
    expect(prompt).toContain('Хочу напоминания');
    expect(prompt).toContain('Нужны письма');
    expect(prompt).toContain('только для гостя');

    expect([...issues.keys()]).toEqual([SOURCE, 6, 7, 8, 9]);
    expect(getIssue(SOURCE)).toEqual(source);
    expect(getIssue(6)).toMatchObject({ title: 'Спецификация: напоминания', labels: [] });
    expect(getIssue(6).body).toContain('#5');
    expect(getIssue(6).body).toContain('Гости забывают о звонке.');

    const ready = { parent: 6, labels: ['ready-for-agent'] };
    expect(getIssue(7)).toMatchObject({ ...ready, title: 'Хранить напоминания', blockedBy: [] });
    expect(getIssue(8)).toMatchObject({ ...ready, blockedBy: [7] });
    expect(getIssue(8).body).toContain('Критерии показа');
    expect(getIssue(9)).toMatchObject({ ...ready, blockedBy: [7, 8] });

    expect(comments).toHaveLength(2);
    expect(comments[1]?.body).toContain('#6');
    expect(comments[1]?.body).toContain('#9');
  });

  it('asks questions instead of creating issues when it does not know enough', async () => {
    askModel.mockResolvedValue(JSON.stringify(questions));
    expect(await run(command('/spec'))).toBe('asked');
    expect([...issues.keys()]).toEqual([SOURCE]);
    expect(getIssue(SOURCE).labels).toEqual(['needs-info']);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('1. За сколько минут напоминать?\n2. Кому напоминать?');
  });

  it('continues after the answers and removes needs-info', async () => {
    askModel.mockResolvedValueOnce(JSON.stringify(questions));
    await run(command('/spec'));
    comments.push({ author: 'stranger', body: 'За час, гостю' });

    expect(await run(command('/spec'))).toBe('created');
    const prompt = askModel.mock.calls[1]?.[0];
    expect(prompt).toContain('Кому напоминать?');
    expect(prompt).toContain('За час, гостю');
    expect(getIssue(SOURCE).labels).toEqual([]);
    expect(issues.size).toBe(5);
  });

  it('keeps needs-info while there are questions', async () => {
    askModel.mockResolvedValue(JSON.stringify(questions));
    await run(command('/spec'));
    expect(await run(command('/spec'))).toBe('asked');
    expect(getIssue(SOURCE).labels).toEqual(['needs-info']);
  });

  it('does not create a second spec', async () => {
    await run(command('/spec'));
    expect(await run(command('/spec'))).toBe('rejected');
    expect(askModel).toHaveBeenCalledTimes(1);
    expect(issues.size).toBe(5);
    expect(comments.at(-1)?.body).toContain('Спецификация уже есть: #6');
  });

  it('does not take the spec of another issue or a copied marker for its own', async () => {
    await run(command('/spec'));
    const { body } = getIssue(6);
    issues.delete(6);
    addIssue(20, { body: body.replace('source=5', 'source=50') });
    addIssue(21, { body, author: 'stranger' });
    expect(await run(command('/spec'))).toBe('created');
  });

  it('does not let a ticket pass for the spec of another issue', async () => {
    const [ticket] = answer.tickets;
    const body = '<!-- agent-spec source=30 -->\nКритерии';
    askModel.mockResolvedValueOnce(JSON.stringify({ ...answer, tickets: [{ ...ticket, body }] }));
    await run(command('/spec'));

    addIssue(30, { author: 'stranger' });
    expect(await run({ ...command('/spec'), issue: { number: 30 } })).toBe('created');
  });

  it('reports the spec even if needs-info was removed while the model was working', async () => {
    getIssue(SOURCE).labels = ['needs-info'];
    askModel.mockImplementation(async () => {
      getIssue(SOURCE).labels = [];
      return JSON.stringify(answer);
    });
    github.getIssue = async (number) => structuredClone({ number, ...getIssue(number) });
    expect(await run(command('/spec'))).toBe('created');
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('Спецификация: #6');
  });

  it('creates a new spec when the old one was closed as not planned', async () => {
    await run(command('/spec'));
    await github.closeAsNotPlanned(6);
    expect(await run(command('/spec'))).toBe('created');
  });

  it.each([
    ['a command from someone else', command('/spec', 'stranger')],
    ['another command', command('/specification')],
    ['a command in the middle of a comment', command('Напишите /spec')],
    [
      'a command in a pull request',
      { ...command('/spec'), issue: { number: 7, pull_request: {} } },
    ],
  ])('ignores %s', async (_name, event) => {
    expect(await run(event)).toBe('ignored');
    expect(askModel).not.toHaveBeenCalled();
    expect(comments).toEqual([]);
    expect(issues.size).toBe(1);
  });

  it('refuses a closed issue', async () => {
    getIssue(SOURCE).isOpen = false;
    expect(await run(command('/spec'))).toBe('rejected');
    expect(askModel).not.toHaveBeenCalled();
    expect(comments[0]?.body).toContain('закрыт');
  });

  const withBlockers = (blockedBy: number[]) =>
    JSON.stringify({ ...answer, tickets: [{ ...answer.tickets[0], blockedBy }] });

  it.each([
    ['the model fails', async () => Promise.reject(new Error('secret details')), 'ошибка'],
    ['the answer is not JSON', async () => 'Готово', 'не соответствует схеме'],
    ['there are no tickets', async () => JSON.stringify({ ...answer, tickets: [] }), 'схеме'],
    ['a ticket blocks itself', async () => withBlockers([1]), 'схеме'],
    ['a blocker does not exist', async () => withBlockers([7]), 'схеме'],
  ])('creates nothing and links to the run when %s', async (_name, model, message) => {
    askModel.mockImplementation(model);
    expect(await run(command('/spec'))).toBe('failed');
    expect(issues.size).toBe(1);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain(message);
    expect(comments[0]?.body).toContain(RUN_URL);
    expect(comments[0]?.body).not.toContain('secret details');
  });

  it('closes what it has created when GitHub fails, so that /spec can be repeated', async () => {
    const { addBlocker } = github;
    github.addBlocker = () => Promise.reject(new Error('500'));
    expect(await run(command('/spec'))).toBe('failed');
    expect(comments[0]?.body).toContain(RUN_URL);
    for (const number of [6, 7, 8]) {
      expect(getIssue(number)).toMatchObject({ isNotPlanned: true, labels: [] });
    }

    github.addBlocker = addBlocker;
    expect(await run(command('/spec'))).toBe('created');
  });

  it('stops the model when the time is up', async () => {
    askModel.mockImplementation(
      (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    expect(await run(command('/spec'), 10)).toBe('failed');
    expect(comments[0]?.body).toContain('превышен предел 15 минут');
    expect(comments[0]?.body).toContain(RUN_URL);
  });
});
