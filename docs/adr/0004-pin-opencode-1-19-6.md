# OpenCode is pinned to 1.19.6 and installed from npm

Every agent workflow installs `opencode-ai@1.19.6` from npm. The implementing agent then runs `opencode github run`, which is all the OpenCode GitHub Action does after installing the CLI, and the other agents run `opencode run`. We do not use the action itself because it always installs the latest OpenCode release, even when the action is pinned to a tag. That is now OpenCode 2, which has no `github` command, so the action fails.

We checked this in GitHub Actions in [issue #2](https://github.com/VorgSpring/ai-for-developers-project-387/issues/2): with 1.19.6 both models answer, and a pull request opened with the app token starts CI.

## Considered Options

- **`anomalyco/opencode/github@v1.19.6`**: rejected, because the tag pins only the action's own files, not the CLI it installs.
- **OpenCode 2.6.7 for `opencode run`, 1.19.6 for the implementing agent**: both models answer on 2.6.7 too, but two versions mean two sets of flags and configuration behaviour to keep in mind.

## Consequences

- The workflow that runs `opencode github run` needs `id-token: write`, and passes the model and the prompt as the `MODEL` and `PROMPT` environment variables instead of action inputs.
- OpenCode 1 is the previous major version. Before upgrading, check that the new version has a replacement for `opencode github run`.
