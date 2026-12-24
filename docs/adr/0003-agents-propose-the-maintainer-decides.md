# Agents propose, the maintainer decides

Agents in GitHub Actions write specs, implement tickets, review pull requests and audit the repository, but only the maintainer starts work on an issue and only the maintainer merges. We enforce this with permissions and branch protection rather than prompts, because the repository is public and a model can be talked out of an instruction by the text it reads.

Only the implementing agent can push code. It runs `opencode github run` (ADR 0004), whose app token lets its pull requests trigger CI and the review. The spec, the review and the audit run `opencode run` in our own workflows with a `GITHUB_TOKEN` that cannot write repository contents.

## Considered Options

- **`opencode github run` for every agent**: less code of our own, but its app token would let the reviewer change the code it reviews. The command also checks the write access of whoever triggered the event, which for an agent's pull request is a bot, so the automatic review might not start.
- **`GITHUB_TOKEN` for every agent**: no app to install, but pull requests created with it do not trigger CI or the review.

## Consequences

- The review is advisory: it never blocks a merge, and fixes start only from a maintainer's comment, so two agents cannot loop.
- `main` accepts changes only through pull requests with green CI, for the maintainer too.
- The OpenCode app cannot edit workflow files, so changes to them stay with the maintainer.
