# Step 04 — One-time assignment screen

## Plan
- Add group-admin-only unassigned finance endpoints with validated bulk customer/document assignment and audit logging.
- Add focused offline tests for role rejection, unassigned counts, and cross-organization unit rejection.
- Add the web assignment page and list banners, then run the full API/web checks and review.

## Rubric evidence
- Focused assignment spec: `npm.cmd test -- --runInBand src/finance-assignment/finance-assignment.service.spec.ts` — **PASS**, 3 tests.
- Full API tests: `npm.cmd test` — **PASS**, 103 suites / 1122 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- API typecheck: `npm.cmd run typecheck` — **PASS**.
- Web typecheck: `npm.cmd run typecheck` — **PASS**.
- Web lint: `npm.cmd run lint` — **FAIL (pre-existing baseline)**, one existing `CalendarPage.tsx` error and three existing warnings; no new assignment-page error.
- Assignment API validates group-admin access, organization-owned active units, customer-unit membership for documents, and writes an audit event.
- Assignment page provides Customers, Quotes, and Invoices tabs with unit selectors and count badges; successful assignment reloads counts.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R4-01 | minor | `web/src/components/CalendarPage.tsx:131` | Web lint baseline fails outside the Step 04 files. | Run `npm.cmd run lint` from `web`. | Track the existing Calendar lint error separately. |

The API does not trust unit IDs, rejects non-group admins, rejects cross-organization units, and records bulk assignment audit events. The web page is type-safe and uses the server counts. **VERDICT: PASS for Step 04 implementation; unrelated web lint baseline remains.**

AUTO-GATE PASSED 2026-12-10
