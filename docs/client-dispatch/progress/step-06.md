# Step 06 — Sender resolution and direct email sending

## Plan
- Add canonical sender resolution and document hashing from the agreed unit/customer rules.
- Add the direct email dispatch service with policy checks, PDF attachment, Gmail-only delivery, persisted SENT/FAILED history, draft status transitions, audit logging, preview/history/retry routes, and a database-backed send rate limit.
- Delegate the existing invoice and quote send endpoints, add focused tests, run the full API gate, and review against the checklist.

## Rubric evidence
- Sender and hash specs: `npm.cmd --prefix api run test -- --runInBand client-dispatch/sender-resolver client-dispatch/document-hasher` — **PASS**, 2 suites / 6 tests.
- Dispatch service spec: `npm.cmd --prefix api run test -- --runInBand client-dispatch/dispatch.service` — **PASS**, 1 suite / 2 tests.
- Full API tests: `npm.cmd --prefix api run test -- --runInBand` — **PASS**, 107 suites / 1132 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- API typecheck: `npm.cmd --prefix api run typecheck` — **PASS**.
- API lint: `npm.cmd --prefix api run lint` — **FAIL (pre-existing baseline)**, 257 formatting errors across the repository; no Step 06-specific type/test failure.
- Direct sends resolve the mailbox server-side, reject approval-required shared-customer sends, attach a generated PDF, use `GmailSender`, record SENT/FAILED rows, update draft status, audit success, expose preview/history/retry, and enforce 30 sends per user per hour through database history.
- Legacy invoice and quote send endpoints delegate to the dispatch service and do not accept a request sender override.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R6-01 | major | dispatch service | The initial direct-send path lacked a persistent rate limit and had no service-level failure/persistence tests. | Review `sendEmail()` and run the focused dispatch spec. | Add a database-backed hourly count and tests for Gmail success and failure rows. |

Resolved by adding the `DocumentDispatch` hourly count check and focused tests that exercise real PDF generation, Gmail invocation, SENT/FAILED persistence, and draft status transition.

## Review round 2

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R6-02 | minor | repository-wide lint | Existing API formatting baseline remains red. | Run `npm.cmd --prefix api run lint`. | Track repository-wide formatting separately; changed files are formatted with the local Prettier binary. |

No critical or major findings remain. **VERDICT: PASS**.

AUTO-GATE PASSED 2026-12-10
