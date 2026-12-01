# ADR-0019: Linux-only CI, with a cross-platform guard instead of a Windows job

- **Status:** Accepted
- **Date:** 2026-12-01
- **Features:** [008](../../specs/008-cloudflare-bootstrap-and-github-cicd/spec.md)

## Context
FR-801 requires setup, deploy, doctor and dev to work on Windows, macOS and Linux. CI enforced
the Windows part with a `scripts-windows` job on `windows-latest`. The repository is private, so
Actions minutes are billed, and Windows minutes cost twice as much as Linux ones: the job was
about half of every run's billed minutes, and it ran the whole unit suite, which is pure logic.
macOS was never tested in CI.

The scripts were already written to be portable: Wrangler and Vite are started as
`node <entry>.js` through `process.execPath` with no shell (so Windows `.cmd` shims are never
involved), paths are built with `path.join`, and tests normalise CRLF. In the git history the
Windows job only ever led to timeout increases, never to a Windows-specific code fix.

## Decision
- CI runs on `ubuntu-latest` only. The `scripts-windows` job is removed; `npm run dev --
  --setup-only` (render config, start Wrangler, apply migrations) moves into the Linux
  `scripts-tests` job. `scripts/test/ci-checks.test.ts` fails if a non-Linux runner is added.
- A cross-platform guard, `scripts/test/cross-platform.test.ts`, runs everywhere and fails on the
  patterns that break on Windows: launching npm/npx/wrangler/vite/tsx by name, `shell: true`,
  `exec`/`execSync` shell strings, paths built by hand from `process.cwd()`/`__dirname`,
  POSIX-only paths (`/tmp`, `/dev/null`), unreviewed `process.platform` checks, and sh-only
  syntax in npm scripts. Reviewed exceptions are listed in the test with a reason, and the test
  fails when an exception is no longer needed.
- Windows and macOS are checked by running `npm run ci:local` on them before a release. The
  maintainer develops on Windows, so the scripts are exercised there day to day.

## Alternatives
- **Keep a Windows job, run only when Windows-relevant files change** (the setup from
  1fae3a4). Cheaper than before, but still paid minutes for a check that has not found a bug.
- **Add a macOS job too.** Most expensive runner (10x Linux); rejected for the same reason.

## Consequences
- Billed minutes drop to about 10 per run (Linux only).
- A Windows-only bug outside the guard's patterns would be found locally rather than in CI.
- Spec 009's simulation reproducibility test runs on Linux in CI and on Windows/macOS through
  `ci:local`; it is pure JavaScript, so results do not depend on the OS.
