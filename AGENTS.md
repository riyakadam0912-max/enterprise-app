# AGENTS.md — enterprise-app

Instructions for Codex working in this repository.

Monorepo:
- `api/`: NestJS 11, Prisma 5, PostgreSQL, Jest.
- `web/`: Next.js 16, React 19, TanStack Query, Tailwind 4.
- `app/`: Expo mobile.

The API runs on Vercel serverless (`api/vercel.json`); there are no background workers in production. The active branch for development is `main`.

## Current project: Client Dispatch

Send invoices and quotes to clients by email (Gmail, from the right `@ekdrishti.com` mailbox) and WhatsApp, scoped by business unit, with super admin approval for sends from `edadmin@ekdrishti.com`.

- **Design and decisions:** `docs/client-dispatch/PLAN.md`. §2 lists the agreed decisions; do not change them.
- **Build order, tests and rubrics:** `docs/client-dispatch/BUILD-PLAYBOOK.md` (Steps 01–10).
- **Independent review checklist:** `docs/client-dispatch/REVIEW-CHECKLIST.md`.
- **Progress:** `docs/client-dispatch/progress/step-NN.md`, one per step. Human checks go in `docs/client-dispatch/progress/human-checks.md`.

## Hard rules

- Never read, print or edit `.env`, `api/.env`, `web/.env` or `web/.env.local`. Only `.env.example` and `api/.env.test` may be read and edited. Never commit secrets.
- Git commits, pushes, merges and deployments are allowed when explicitly requested by the project owner. When the owner requests a push to `main`, `main` is the intended destination regardless of the currently active branch. Never push to another branch without explaining why it is technically required. Always verify repository identity, Git identity, branch, pending changes and remote synchronization; run relevant validation before integration; never force-push or rewrite published history; never expose credentials or commit environment files; preserve unrelated user changes; verify GitHub Actions and Vercel after pushing; and never report a successful deployment without verification. Work on branch `feature/client-dispatch` for development unless the requested integration requires another branch. Never run `prisma migrate reset` or touch the production database.
- Tests never call real Gmail, WhatsApp, Google or any external API. Mock them and assert on exactly what would have been sent.
- Client documents are emailed only through `GmailSender`. The sender address is always resolved on the server (PLAN §6.2) and must be in `GMAIL_ALLOWED_SENDERS`; never accept it from the request body.
- Unit admins (Lalit for NON, Shreya for SCRL) have the `MANAGER` role plus a `BusinessUnitAdmin` row. Never give them `ADMIN`: in this codebase `ADMIN`, `HR`, `COMPLIANCE_MANAGER` and `SUPER_ADMIN` see every unit.
- Follow existing patterns:
  - NestJS module, controller and service per feature;
  - DTOs with class-validator;
  - `@Roles` with the existing guards;
  - `BusinessUnitsService.resolveScope()` and `assertRecordAccessible()` for unit scoping;
  - `AuditLogsService` for actions;
  - Prisma migrations in `api/prisma/migrations`.
- Keep existing endpoints working: `POST /invoices/:id/send` and `POST /quotes/:id/send` delegate to the new dispatch service instead of being deleted. Don't change unrelated modules.

## Testing (every step, no exceptions)

- **API:** Jest specs next to the code (`npm --prefix api run test`), e2e in `api/test/` (`npm --prefix api run test:e2e`, which uses `api/.env.test`).
- **Web (from Step 09):** `npm --prefix web run typecheck`, `npm --prefix web run lint`, `npm --prefix web run build`, plus a Playwright test for the Send dialog.
- **Before a step counts as passed, run all of these:**
  - the step's new tests;
  - `npm --prefix api run test`;
  - `npm --prefix api run typecheck`;
  - `npm --prefix api run lint`;
  - from Step 09, the web checks.

  Paste the summary lines into the progress file as evidence.
- Skipped tests, assertions that can't fail, mocks that replace the logic being tested, or tests that need the internet do not count.

## How to build (the loop)

When asked to build Client Dispatch, run every step from 01 to 10 without stopping between steps. Human checks are collected for the end and never block.

**Resume rule (do this first, and again after any context loss):**
1. Read this file, `PLAN.md` and `docs/client-dispatch/progress/`.
2. The next step is the lowest-numbered step whose `step-NN.md` does not end with `AUTO-GATE PASSED`.
3. If all 10 have passed, go to Finish.

**For each step:**
1. **Load:**
   - Read the step in `BUILD-PLAYBOOK.md` and the PLAN sections it cites.
   - Read every file you will change and its existing specs.
2. **Plan:** write the plan at the top of `progress/step-NN.md`: files, tests, and how each rubric item is checked (test, command, or HUMAN CHECK). Don't wait for approval.
3. **Build:** only this step. Commit with a message starting `dispatch step NN:`.
4. **Test:**
   1. Write the tests, then make them pass.
   2. Run the full checks above.
   3. Record each rubric item as PASS (with command and output excerpt), FAIL, or HUMAN CHECK.
5. **Review:** switch roles. Review your own changes strictly against `REVIEW-CHECKLIST.md`, as if someone else wrote them:
   - Re-run the checks yourself; don't rely on what you recorded in step 4.
   - Write the findings table and a verdict into `progress/step-NN.md` under "Review round N".
6. **Fix loop:**
   1. Fix every FAIL and every critical or major finding.
   2. Re-run the checks and the review.
   3. Repeat steps 4 to 6, at most 4 rounds.
7. **Record:**
   1. Complete `step-NN.md` (files, rubric table with evidence, review rounds and how each finding was resolved).
   2. Append the step's HUMAN CHECK items to `progress/human-checks.md` under `Step NN`.
   3. End `step-NN.md` with `AUTO-GATE PASSED <date>`, commit, and go to the next step.

**Stop early only if:**
- after 4 rounds a FAIL or a critical or major finding remains; or
- a step needs something these rules forbid; or
- a PLAN §2 decision turns out to be impossible.

Explain why at the top of `step-NN.md` and in chat. Never stop for a HUMAN CHECK.

**Finish:**
1. Run every check once more and write `progress/final-run.md`.
2. Review each area against `REVIEW-CHECKLIST.md`: scoping, sender rules, approvals, WhatsApp and links, screens.
3. Write `progress/final-audit.md`, ending `READY TO DEPLOY` only if nothing critical or major remains.
4. Sort `human-checks.md` into the order in BUILD-PLAYBOOK Step 10.
5. Report the results and point to `human-checks.md`.

## Human checks

Anything that needs the Google Workspace admin console, Vercel settings, production data, real inboxes or real phones is a HUMAN CHECK. Write it with exact steps and what "pass" looks like, do the closest automated check, and continue. Never mark a HUMAN CHECK as passed.
