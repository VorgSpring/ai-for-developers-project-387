# AGENTS.md

Hexlet study project "Календарь звонков" (call booking). Guests book free slots on `/book`; the owner signs in on `/events` to see and cancel upcoming bookings. UI text, README, issues and pull requests are in Russian; code, comments, commits and ADRs are in English. The code was copied from `VorgSpring/ai-for-developers-project-386`; the original spec is issue #1 there.

## Hard constraints

- Never edit, rename or delete `.github/workflows/hexlet-check.yml`. Our own CI is `.github/workflows/ci.yml`.
- Never push to `main`: work in a branch and open a pull request. The `main` ruleset on GitHub enforces this for everyone, the maintainer included, and blocks merging until the `check` and `e2e` jobs of `ci.yml` pass. When renaming either job, update the ruleset too, or no pull request can be merged. No approvals are required.
- Keep the README title, the `hexlet-check` badge and the Hexlet sections.
- npm scripts must work on Windows and Linux: no `VAR=value cmd`, `rm -rf`, etc.
- Keep TypeScript on 6.0.x until `typescript-eslint` supports 7. Don't use `--force` or `--legacy-peer-deps`.

## Commands

Run everything from the root (npm workspaces, single lockfile).

- First run: copy `.env.example` to `.env`, then `npm run db:up`, `npm run db:migrate`, `npm run dev`. With `DATABASE_URL` set, dev does not apply migrations; the production server applies them on startup.
- Full check (needs `npm run db:up`): `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`. `npm run format` fixes formatting.
- One test file or test: `npm test -w backend -- test/app.test.ts -t "returns 503"` (same for `-w frontend` and `-w automation`, which need no database).
- One E2E test: `npm run test:e2e -- --grep "404"`. Needs `npx playwright install chromium` once.

## Architecture

- `shared/` holds the API contract only, used by both apps. The source is `shared/typespec/main.tsp`; `shared/openapi/` and `shared/src/generated/` (types and `z*` Zod schemas) are generated from it. To change the contract, edit the TypeSpec, run `npm run contract:generate` and commit the generated files too: CI fails if they are out of date. Never edit generated files or write contract schemas by hand.
- `shared` is consumed from `shared/dist`, so after editing it run `npm run build:shared` before workspace-level tests or typechecks. Root `dev`, `test`, `typecheck` and `build` already do this.
- `backend/src/server.ts` is the entrypoint; `backend/src/app.ts` (`createApp`) takes the database, the clock and the owner's password as arguments so tests need no open port and do not depend on the current date.
- Owner routes must go through `requireOwner`, returned by the `createOwnerAuth` call in `backend/src/app.ts`, which answers `401` without a valid session.
- Slots are computed in `backend/src/slots.ts`, which also holds the schedule. The frontend gets the owner time zone and slot duration from `GET /api/slots` and `GET /api/bookings`: don't hard-code them there. The one exception is the label in `OwnerTimeLabel.tsx`, whose text the spec fixes: update it if the time zone changes.
- In production one container serves both the API and `frontend/dist`. In dev, Vite proxies `/api` to the backend, so there is no CORS setup.
- Node runs backend and automation sources and `e2e/run.ts` directly through type stripping: relative imports there need the `.ts` extension (`shared/src` uses `.js`), and enums, namespaces and parameter properties are not allowed.
- `automation/` holds the logic of the GitHub agents (ADR 0003): it is not part of the app or the production image. Workflows only start the scripts and set permissions. Each agent has an entry function that takes GitHub and the model, if it uses one, as arguments (`review` in `automation/src/review.ts`), and tests replace them. Agent instructions are in `automation/prompts/`.
- `/spec` from the repository owner in an issue (`.github/workflows/spec.yml`) creates a spec and its tickets as new issues, or asks questions and sets `needs-info`. The spec is found again by a hidden marker with the number of the original issue. If publishing fails halfway, the script closes what it has created as not planned, and such specs do not count.
- `/implement` from the repository owner (`.github/workflows/implement.yml`) opens a pull request for an issue, or pushes fixes to a pull request that the agent opened itself. `opencode github run` does the pushing and commenting with its own app token, so our script (`automation/src/implement.ts`) only decides whether to start it and reports failures. `automation/hooks/pre-push` runs the checks before every push of the agent: when a check is added to `ci.yml`, consider adding it there too.
- The implementing agent cannot change `.github/workflows/`. All agent workflows that work on an issue or a pull request share the `agent-<number>` concurrency group, so only one agent works on an issue or a pull request at a time.
- In the spec, the review and the audit the model gets no GitHub token and can only read files. Its answer is checked against a Zod schema, and the script writes to GitHub. Keep `OPENCODE_DISABLE_PROJECT_CONFIG` in `automation/src/model.ts`: without it OpenCode runs plugins from the pull request under review.
- The review (`.github/workflows/review.yml`) runs when a pull request is opened and on `/review` from the repository owner, at most three times per pull request. It is advisory: don't add it to the required checks. Runs are counted by a hidden marker in the comments, which is repeated in the workflow.
- The audit (`.github/workflows/audit.yml`) runs on Mondays and by hand. `automation/src/audit.ts` turns `npm audit` and the findings of the model (bugs, security, docs that contradict the code) into a report in the run summary and at most three new issues in total. If one of the two checks fails, the other is still reported. A finding is recognized by a hidden marker in the issues of the bot, with its GHSA number or with the type of the problem and the file. The types are in `automation/src/problems.ts`: renaming one creates duplicates of its issues. For both kinds an open issue or the `wontfix` label suppresses it, any other closed issue is linked from the new one.
- When adding a workspace, also add its `package.json` to the `manifests` stage in `Dockerfile`, and its output to the `runtime` stage if needed there.

## Database

- Without `DATABASE_URL` the server uses an in-memory PGlite database (`backend/src/db/embedded.ts`), and without `OWNER_PASSWORD` nobody can sign in. Keep both optional: the Hexlet check runs the production image with only `PORT` set. Migrations must work in both PostgreSQL and PGlite.
- Define tables in `backend/src/db/schema.ts`, then run `npm run db:generate -- --name=<name>` and commit everything in `backend/drizzle/`, including `meta/`.
- Postgres is on host port 5433 by default, not 5432. The port is repeated in `DB_PORT`, `DATABASE_URL` and `TEST_DATABASE_URL`: change all three in `.env` together, and check `.env` for the actual port.
- Backend tests run one file at a time because they share the real `app_test` database, and fail without `npm run db:up`. The database name must end in `_test`.
- `app_test` is created only when the Docker volume is first initialized.

## E2E

- `npm run test:e2e` builds the production image and runs it in a separate Compose project (ports 3100 and 5434, settings in `e2e/compose.env`), then removes it. Don't run `playwright test` directly: the base URL comes from `e2e/run.ts`.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`VorgSpring/ai-for-developers-project-387`), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: use the terms from `GLOSSARY.md` (e.g. Booking, not event or appointment) and check `docs/adr/` before changing the API contract or how slots are stored. See `docs/agents/domain.md`.
