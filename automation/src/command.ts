export type CommentEvent = {
  comment: { body: string; user: { login: string } };
  repository: { owner: { login: string } };
};

/** Only the repository owner can start agents. The command must be the first word of the comment. */
export function isMaintainerCommand(event: CommentEvent, command: string): boolean {
  return (
    event.comment.user.login === event.repository.owner.login &&
    event.comment.body.trim().split(/\s+/)[0] === command
  );
}
