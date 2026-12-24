import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Finding } from './audit.ts';
import { parseAnswer, type AskModel } from './model.ts';

/**
 * The type and the file identify a problem in issues, so renaming a type creates duplicates.
 * The types must not overlap: otherwise the model can call the same problem differently next time.
 */
const PROBLEM_TYPES = {
  'logic-error': {
    area: 'code',
    label: 'Ошибка в логике',
    description: 'the code gives a wrong result or fails on input that it must accept',
  },
  'unhandled-failure': {
    area: 'code',
    label: 'Необработанный сбой',
    description: 'a failure of the database, the network or a process is lost or handled wrongly',
  },
  'race-condition': {
    area: 'code',
    label: 'Состояние гонки',
    description: 'the result depends on the order of simultaneous operations',
  },
  'access-control': {
    area: 'code',
    label: 'Ошибка в проверке доступа',
    description: 'someone can do or see what they are not allowed to',
  },
  injection: {
    area: 'code',
    label: 'Инъекция',
    description: 'untrusted input gets into SQL, HTML, a shell command or a path',
  },
  'data-exposure': {
    area: 'code',
    label: 'Утечка данных',
    description: 'secrets or personal data get into a response, a log or the repository',
  },
  'docs-wrong-command': {
    area: 'docs',
    label: 'Неверная команда в документации',
    description: 'a documented command, option or environment variable does not exist or differs',
  },
  'docs-wrong-reference': {
    area: 'docs',
    label: 'Неверная ссылка в документации',
    description: 'a documented file, function or other name in the repository does not exist',
  },
  'docs-wrong-behavior': {
    area: 'docs',
    label: 'Неверное описание в документации',
    description: 'the code works differently from what the document says',
  },
} as const;

export type Area = 'code' | 'docs';
type ProblemType = keyof typeof PROBLEM_TYPES;

// This and the limits below keep a finding within the maximum length of a GitHub issue.
const MAX_FINDINGS = 20;

const answerSchema = z.object({ findings: z.array(z.unknown()) });

const problemSchema = z.object({
  type: z.enum(Object.keys(PROBLEM_TYPES) as ProblemType[]),
  file: z.string().transform((file) => path.posix.normalize(file)),
  line: z.number().int().positive().nullable().catch(null),
  title: z.string().min(1).max(300),
  message: z.string().min(1).max(2000),
});

type Problem = z.infer<typeof problemSchema>;

type Options = {
  askModel: AskModel;
  signal: AbortSignal;
  /** Files of the repository, relative to its root. */
  files: string[];
};

export type Problems = {
  code: Finding[];
  docs: Finding[];
  /** How many findings are over the limit, do not match the schema or name a missing file. */
  discarded: number;
};

export async function findProblems({ askModel, signal, files }: Options): Promise<Problems> {
  const { findings } = parseAnswer(answerSchema, await askModel(await buildPrompt(), signal));
  const known = new Set(files);
  const problems = new Map<string, Problem[]>();
  let discarded = 0;

  for (const [index, finding] of findings.entries()) {
    const { data } = problemSchema.safeParse(finding);
    if (index >= MAX_FINDINGS || !data || !known.has(data.file)) {
      console.error('Discarded finding:', JSON.stringify(finding));
      discarded += 1;
      continue;
    }
    const id = `${data.type}:${data.file}`;
    problems.set(id, [...(problems.get(id) ?? []), data]);
  }

  const inArea = (area: Area) =>
    [...problems]
      .filter(([, [problem]]) => PROBLEM_TYPES[problem!.type].area === area)
      .map(([id, group]) => toFinding(id, group));
  return { code: inArea('code'), docs: inArea('docs'), discarded };
}

async function buildPrompt(): Promise<string> {
  const instructions = await readFile(new URL('../prompts/audit.md', import.meta.url), 'utf8');
  const types = Object.entries(PROBLEM_TYPES).map(
    ([type, { area, description }]) => `- \`${type}\` (${area}): ${description}`,
  );
  return `${instructions}\n<types>\n${types.join('\n')}\n</types>`;
}

/** Problems of one type in one file are one finding. */
function toFinding(id: string, problems: Problem[]): Finding {
  const { type, file, title } = problems[0]!;
  const { label } = PROBLEM_TYPES[type];
  const details = problems.map(formatProblem).join('\n\n');
  return {
    id,
    issueTitle: `${label}: ${title}`,
    description: `Аудит нашёл проблему в \`${file}\`. Её описала модель, проверьте вывод перед исправлением.\n\n**Тип:** ${label.toLowerCase()} (\`${type}\`)\n\n${details}`,
    summary: `**${label}**, \`${file}\``,
    details,
  };
}

function formatProblem({ file, line, title, message }: Problem): string {
  const location = line === null ? file : `${file}:${line}`;
  return `- \`${location}\`: ${title}\n\n${message.replace(/^(?=.)/gm, '  ')}`;
}
