import { z } from 'zod';

export const commentEventSchema = z.object({
  comment: z.object({ body: z.string(), user: z.object({ login: z.string() }) }),
  issue: z.object({ number: z.number(), pull_request: z.object({}).optional() }),
  repository: z.object({ owner: z.object({ login: z.string() }) }),
});

export type CommentEvent = z.infer<typeof commentEventSchema>;

/** Only the repository owner can start agents. The command must be the first word of the comment. */
export function isMaintainerCommand(event: CommentEvent, command: string): boolean {
  return (
    event.comment.user.login === event.repository.owner.login &&
    event.comment.body.trim().split(/\s+/)[0] === command
  );
}
