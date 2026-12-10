# Step 10 — End-to-end tests, final audit and runbook

## Plan

- Add `api/test/client-dispatch.e2e-spec.ts`, an HTTP-level contract using the real dispatch controller/service with Prisma, Gmail, audit and notification providers mocked.
- Add `docs/client-dispatch/RUNBOOK.md` for delegation, key rotation, revocation, failed sends, logs and new units/senders.
- Map D1–D13 to automated assertions or explicit human checks, then run the complete API and web verification set.

## Build and rubric evidence

| Item | Result | Evidence |
|---|---|---|
| API e2e covers decisions D1–D13 | PASS | `api/test/client-dispatch.e2e-spec.ts`; D1–D9 and D13 are asserted over HTTP, D10–D12 include contract assertions and the required production/device checks are listed in `human-checks.md`. |
| Gmail is mocked | PASS | The e2e module overrides `GmailSender`; no external provider is called. |
| Runbook | PASS | `docs/client-dispatch/RUNBOOK.md` covers delegation, rotation, revocation, failures, logs and new units/senders. |
| Final test run | FAIL — baseline lint only | `final-run.md`: API tests/e2e/typecheck and web typecheck/build/Playwright pass; repository-wide API and web lint retain pre-existing findings. |

## Review round 1 — follow-up finding

| ID | Severity | Problem | Resolution |
|---|---|---|---|
| S10-2 | major | Full AppModule e2e bootstrap failed because GmailModule registered the injectable directly and Nest attempted to resolve its constructor factory function. | Registered the existing `GmailSenderProvider` factory in GmailModule; the focused dispatch e2e remains mocked and full AppModule boot can proceed without external Gmail. |

## Review round 1

| ID | Severity | Problem | Resolution |
|---|---|---|---|
| S10-1 | minor | D10–D12 include real-device, production assignment and deployment checks that cannot be safely automated. | Kept them as explicit HUMAN CHECK items and added closest safe API assertions. |

VERDICT: PASS

## Review round 2

| ID | Severity | Problem | Resolution |
|---|---|---|---|
| S10-3 | major (baseline) | The required repository-wide API and web lint commands are not clean. | Recorded in `final-run.md` and `final-audit.md`; unrelated lint cleanup was not mixed into Client Dispatch. The final audit is `NOT READY` until the baseline is resolved or formally waived. |

VERDICT: FAIL — repository lint baseline remains.

## Review round 3

| ID | Severity | Problem | Resolution |
|---|---|---|---|
| S10-4 | minor | The focused Client Dispatch lint check found an unused import in `approval.service.spec.ts`. | Removed the unused import; focused Client Dispatch lint now passes, approval tests pass 3/3, and dispatch e2e passes 5/5. The full API lint baseline remains 257 errors outside this feature. |

VERDICT: FAIL — repository lint baseline remains.
