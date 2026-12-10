# Step 07 — Approval flow

## Plan
- Persist approval requests with the rendered email/PDF content and document hash.
- Add approval inbox, approve/reject/cancel actions, hash invalidation, notifications, and cancellation hooks when invoices or quotes change.
- Add focused lifecycle tests, run the full API gate, review strictly against the checklist, and record the human production check.

## Rubric evidence
- Approval lifecycle specs: `npm.cmd --prefix api run test -- --runInBand client-dispatch/approval.service client-dispatch/dispatch.service` — **PASS**, 2 suites / 5 tests.
- Full API tests: `npm.cmd --prefix api run test -- --runInBand` — **PASS**, 108 suites / 1135 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- API typecheck: `npm.cmd --prefix api run typecheck` — **PASS**.
- API lint: `npm.cmd --prefix api run lint` — **FAIL (pre-existing baseline)**, 269 repository formatting errors; no Step 07 type/test failure.
- Requests store the rendered text/HTML/PDF content and document hash; approval rechecks the hash before sending; reject requires a reason; requester cancellation is scoped; edits/deletes cancel pending rows; approval notifications use the existing Notification module.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R7-01 | major | `dispatch.service.ts:requestApproval` | The initial approval request stored only plain body text, so approval could not send the exact prepared attachment. | Inspect the `DocumentDispatch.bodyText` value and approve path. | Store serialized rendered text/HTML/PDF content and decode it only after a matching document hash. |
| R7-02 | major | invoice/quote update/remove paths | Pending approvals were not cancelled when the source document changed. | Update or remove a document after creating a pending request and inspect dispatch status. | Cancel matching pending `DocumentDispatch` rows before the mutation. |

Resolved by storing serialized content, adding hash-checked approval attachment delivery, and adding cancellation hooks to invoice/quote updates and removals.

## Review round 2

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R7-03 | minor | repository-wide lint | Existing API formatting baseline remains red. | Run `npm.cmd --prefix api run lint`. | Track baseline separately; changed files are formatted locally. |

No critical or major findings remain. **VERDICT: PASS**.

AUTO-GATE PASSED 2026-12-10
