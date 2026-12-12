# Step 02 — Database changes

## Plan
- Add the nullable document unit fields, unit profile fields, customer-unit join, invoice public links, and dispatch log models.
- Add one forward-only migration without changing or deleting existing columns.
- Validate Prisma and run the schema-focused and full API checks; record the test database migration status separately.

## Rubric evidence
- `npx.cmd prisma format --schema prisma/schema.prisma` and `npm.cmd run prisma:validate` — **PASS**.
- `npm.cmd run prisma:migrate:test` against `enterprise_db_test` — **PASS**, migration `20261208183000_client_dispatch` applied.
- `npx.cmd dotenv-cli -e .env.test -- npx prisma migrate status --schema prisma/schema.prisma` — **PASS**, database schema is up to date.
- Schema-focused Jest spec — **PASS**, 1 test.
- Full API tests: `npm.cmd test` — **PASS**, 101 suites / 1116 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- `npm.cmd run typecheck` — **PASS**.
- `npm.cmd run lint -- --no-fix` — **FAIL (pre-existing baseline)**, 288 unrelated formatting errors; no Step 02 implementation error was reported in the schema validation or typecheck.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R2-01 | minor | `api/prisma/migrations/20261208183000_client_dispatch/migration.sql:1` | Repository lint baseline remains red outside this database step. | Run `npm.cmd run lint -- --no-fix`. | Track existing formatting debt separately; do not reformat unrelated modules in this step. |

The migration is additive, keeps quote/invoice unit IDs nullable, creates the requested join/link/dispatch tables and indexes, and applies cleanly to the test database. **VERDICT: PASS for Step 02 implementation; repository lint baseline remains a non-feature failure.**

## Human check status
Not automated; recorded in `human-checks.md`.

AUTO-GATE PASSED 2026-12-08
