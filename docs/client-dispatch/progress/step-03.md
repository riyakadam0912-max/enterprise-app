# Step 03 — Unit scoping and send permissions

## Plan
- Add the server-side `DispatchPolicy` enforcing organization membership, group-admin roles, and `BusinessUnitAdmin` assignment.
- Add a role matrix unit spec, then integrate the policy into document controllers/services and existing `resolveScope` queries.
- Run focused tests plus required API checks and review sender/scoping/approval boundaries.

## Rubric evidence
- Focused and existing customer/quote/invoice/policy specs — **PASS**, 39 tests.
- Full API tests: `npm.cmd test` — **PASS**, 102 suites / 1119 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- `npm.cmd run typecheck` — **PASS**.
- Focused lint for all changed Step 03 files — **PASS**.
- Repository-wide `npm.cmd run lint -- --no-fix` — **FAIL (pre-existing baseline)**, 288 unrelated formatting errors.
- Customers are filtered through unit assignments; quote/invoice lists filter by `businessUnitId`; single-record, update, delete, public-link, and legacy-send paths use the scoped reads.
- Create paths validate accessible active units and same-organization ownership. Legacy invoice sender overrides are rejected and configured senders must be allowlisted.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R3-01 | minor | repository baseline | Repository-wide lint remains red outside this feature. | Run `npm.cmd run lint -- --no-fix`. | Track existing formatting debt separately; changed files are focused-lint clean. |

**VERDICT: PASS.** The scoped paths and role policy are covered; sender resolution and approval lifecycle remain the explicitly sequenced Step 06/07 work.

AUTO-GATE PASSED 2026-12-10
