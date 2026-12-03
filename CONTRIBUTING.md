# Contributing

Replore is a Next.js application with a TypeScript core. Node 22 and pnpm 12
are required.

## Run locally

```bash
pnpm install
cp .env.example .env.local
# Fill the values described in .env.example, then:
pnpm db:migrate
pnpm dev
```

The app runs at http://localhost:3000. Public repositories only.

## Test and lint

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

`pnpm test:e2e` runs a production build through Playwright. Run it after
`pnpm build`.

## Open a pull request

1. Keep the change focused. Separate unrelated refactors.
2. Add or update tests for behaviour that changes.
3. Run typecheck, lint and the unit tests before opening the pull request.
4. Describe what changed, why it changed, and what you verified.
5. Link the issue when one exists.

The pull request template repeats the verification checklist.

## Friction log

If something in the repository slowed you down, add a short note to
[`FRICTION_LOG.md`](FRICTION_LOG.md). It is a record of real obstacles, not a
wish list.
