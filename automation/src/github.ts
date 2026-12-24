import { z } from 'zod';

export type PullRequest = {
  title: string;
  body: string;
  author: string;
  isOpen: boolean;
  fromFork: boolean;
};
export type Issue = { number: number; title: string; body: string };
export type IssueStatus = {
  isOpen: boolean;
  /** The spec, if the issue is a sub-issue. */
  parent: Issue | null;
  openBlockers: { number: number; title: string }[];
  /** Numbers of the open pull requests that close the issue. */
  openPullRequests: number[];
};
export type Comment = { author: string; body: string };

export type GitHub = {
  getIssueStatus(number: number): Promise<IssueStatus>;
  getPullRequest(number: number): Promise<PullRequest>;
  getDiff(number: number): Promise<string>;
  /** Issues that the pull request closes. */
  listLinkedIssues(number: number): Promise<Issue[]>;
  listComments(number: number): Promise<Comment[]>;
  createComment(number: number, body: string): Promise<number>;
  updateComment(id: number, body: string): Promise<void>;
};

export type TrackedIssue = {
  number: number;
  body: string;
  isOpen: boolean;
  isNotPlanned: boolean;
  labels: string[];
};

/** What an agent needs to turn an issue into other issues. */
export type IssueTracker = Pick<GitHub, 'listComments' | 'createComment'> & {
  getIssue(number: number): Promise<Issue & { isOpen: boolean; labels: string[] }>;
  /** Open and closed issues created by the account. */
  listIssuesBy(author: string): Promise<TrackedIssue[]>;
  /** GitHub links issues by `id`, which is not the number. */
  createIssue(
    title: string,
    body: string,
    labels?: string[],
  ): Promise<{ id: number; number: number }>;
  addSubIssue(parent: number, childId: number): Promise<void>;
  addBlocker(number: number, blockerId: number): Promise<void>;
  addLabel(number: number, label: string): Promise<void>;
  removeLabel(number: number, label: string): Promise<void>;
  closeAsNotPlanned(number: number): Promise<void>;
};

const PAGE_SIZE = 100;
const REQUEST_TIMEOUT_MS = 30_000;

const pullRequestSchema = z.object({
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  // Null when the account has been deleted.
  user: z.object({ login: z.string() }).nullable(),
  // Null when the fork has been deleted.
  head: z.object({ repo: z.object({ full_name: z.string() }).nullable() }),
});

const commentsSchema = z.array(
  z.object({
    // Null when the account has been deleted.
    user: z.object({ login: z.string() }).nullable(),
    body: z.string().nullish(),
  }),
);

const createdCommentSchema = z.object({ id: z.number() });

const createdIssueSchema = z.object({ id: z.number(), number: z.number() });

const restIssueSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.enum(['open', 'closed']),
  state_reason: z.string().nullish(),
  labels: z.array(z.object({ name: z.string() })),
});

const issueSchema = z.object({ number: z.number(), title: z.string(), body: z.string() });

const issueStatusSchema = z.object({
  data: z.object({
    repository: z.object({
      issue: z.object({
        state: z.string(),
        parent: issueSchema.nullable(),
        blockedBy: z.object({
          nodes: z.array(z.object({ number: z.number(), title: z.string(), state: z.string() })),
        }),
        closedByPullRequestsReferences: z.object({
          nodes: z.array(z.object({ number: z.number(), state: z.string() })),
        }),
      }),
    }),
  }),
});

const ISSUE_STATUS_QUERY = `
  query ($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      issue(number: $number) {
        state
        parent { number title body }
        blockedBy(first: 100) {
          nodes { number title state }
        }
        closedByPullRequestsReferences(first: 100, includeClosedPrs: false) {
          nodes { number state }
        }
      }
    }
  }
`;

const linkedIssuesSchema = z.object({
  data: z.object({
    repository: z.object({
      pullRequest: z.object({
        closingIssuesReferences: z.object({
          nodes: z.array(issueSchema),
        }),
      }),
    }),
  }),
});

const LINKED_ISSUES_QUERY = `
  query ($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        closingIssuesReferences(first: 10) {
          nodes { number title body }
        }
      }
    }
  }
`;

type Options = { repository: string; token: string; apiUrl: string; graphqlUrl: string };

export function createGitHub({
  repository,
  token,
  apiUrl,
  graphqlUrl,
}: Options): GitHub & IssueTracker {
  const repositoryUrl = `${apiUrl}/repos/${repository}`;

  async function request(
    url: string,
    { method = 'GET', body, accept = 'application/vnd.github+json' }: RequestOptions = {},
  ): Promise<Response> {
    const response = await fetch(url, {
      method,
      headers: { accept, authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`${method} ${url}: ${response.status} ${await response.text()}`);
    }
    return response;
  }

  async function query(text: string, number: number): Promise<unknown> {
    const [owner, name] = repository.split('/');
    const response = await request(graphqlUrl, {
      method: 'POST',
      body: { query: text, variables: { owner, name, number } },
    });
    return response.json();
  }

  return {
    async getIssueStatus(number) {
      const { data } = issueStatusSchema.parse(await query(ISSUE_STATUS_QUERY, number));
      const { state, parent, blockedBy, closedByPullRequestsReferences } = data.repository.issue;
      return {
        isOpen: state === 'OPEN',
        parent,
        openBlockers: blockedBy.nodes.filter((issue) => issue.state === 'OPEN'),
        openPullRequests: closedByPullRequestsReferences.nodes
          .filter((pullRequest) => pullRequest.state === 'OPEN')
          .map((pullRequest) => pullRequest.number),
      };
    },

    async getPullRequest(number) {
      const response = await request(`${repositoryUrl}/pulls/${number}`);
      const { title, body, state, user, head } = pullRequestSchema.parse(await response.json());
      return {
        title,
        body: body ?? '',
        author: user?.login ?? '',
        isOpen: state === 'open',
        fromFork: head.repo?.full_name !== repository,
      };
    },

    async getDiff(number) {
      const response = await request(`${repositoryUrl}/pulls/${number}`, {
        accept: 'application/vnd.github.diff',
      });
      return response.text();
    },

    async listLinkedIssues(number) {
      const { data } = linkedIssuesSchema.parse(await query(LINKED_ISSUES_QUERY, number));
      return data.repository.pullRequest.closingIssuesReferences.nodes;
    },

    async listComments(number) {
      const comments: Comment[] = [];
      for (let page = 1; ; page += 1) {
        const response = await request(
          `${repositoryUrl}/issues/${number}/comments?per_page=${PAGE_SIZE}&page=${page}`,
        );
        const items = commentsSchema.parse(await response.json());
        comments.push(
          ...items.map(({ user, body }) => ({ author: user?.login ?? '', body: body ?? '' })),
        );
        if (items.length < PAGE_SIZE) return comments;
      }
    },

    async createComment(number, body) {
      const response = await request(`${repositoryUrl}/issues/${number}/comments`, {
        method: 'POST',
        body: { body },
      });
      return createdCommentSchema.parse(await response.json()).id;
    },

    async updateComment(id, body) {
      await request(`${repositoryUrl}/issues/comments/${id}`, { method: 'PATCH', body: { body } });
    },

    async getIssue(number) {
      const response = await request(`${repositoryUrl}/issues/${number}`);
      const { title, body, state, labels } = restIssueSchema.parse(await response.json());
      return {
        number,
        title,
        body: body ?? '',
        isOpen: state === 'open',
        labels: labels.map(({ name }) => name),
      };
    },

    async listIssuesBy(author) {
      const issues: TrackedIssue[] = [];
      for (let page = 1; ; page += 1) {
        const response = await request(
          `${repositoryUrl}/issues?creator=${encodeURIComponent(author)}&state=all&per_page=${PAGE_SIZE}&page=${page}`,
        );
        const items = z.array(restIssueSchema).parse(await response.json());
        issues.push(
          ...items.map(({ number, body, state, state_reason, labels }) => ({
            number,
            body: body ?? '',
            isOpen: state === 'open',
            isNotPlanned: state_reason === 'not_planned',
            labels: labels.map(({ name }) => name),
          })),
        );
        if (items.length < PAGE_SIZE) return issues;
      }
    },

    async createIssue(title, body, labels = []) {
      const response = await request(`${repositoryUrl}/issues`, {
        method: 'POST',
        body: { title, body, labels },
      });
      return createdIssueSchema.parse(await response.json());
    },

    async addSubIssue(parent, childId) {
      await request(`${repositoryUrl}/issues/${parent}/sub_issues`, {
        method: 'POST',
        body: { sub_issue_id: childId },
      });
    },

    async addBlocker(number, blockerId) {
      await request(`${repositoryUrl}/issues/${number}/dependencies/blocked_by`, {
        method: 'POST',
        body: { issue_id: blockerId },
      });
    },

    async addLabel(number, label) {
      await request(`${repositoryUrl}/issues/${number}/labels`, {
        method: 'POST',
        body: { labels: [label] },
      });
    },

    async removeLabel(number, label) {
      await request(`${repositoryUrl}/issues/${number}/labels/${encodeURIComponent(label)}`, {
        method: 'DELETE',
      });
    },

    async closeAsNotPlanned(number) {
      await request(`${repositoryUrl}/issues/${number}`, {
        method: 'PATCH',
        body: { state: 'closed', state_reason: 'not_planned' },
      });
    },
  };
}

type RequestOptions = { method?: string; body?: unknown; accept?: string };
