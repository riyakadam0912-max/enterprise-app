# Client Dispatch final audit

Reviewed against [REVIEW-CHECKLIST.md](../REVIEW-CHECKLIST.md), PLAN §2 and PLAN §6, including the Step 10 e2e contract and the final run.

| Decision | Evidence | Result |
|---|---|---|
| D1 units and hierarchy | Prisma schema/migrations, unit scoping tests, assignment human check | PASS / HUMAN CHECK |
| D2 people and mailboxes | Sender resolver tests and unit-admin role checks; production role review | PASS / HUMAN CHECK |
| D3 only admins send | Dispatch policy tests and HTTP unauthorized-unit test | PASS |
| D4 customer/document unit relationships | Schema, resolver tests and assignment screen | PASS / HUMAN CHECK |
| D5 sender for single/shared customers | Sender resolver and preview e2e assertions | PASS |
| D6 approval boundary | Preview/request/approval tests and Step 10 contract | PASS |
| D7 immutable approval content and rejection reason | Approval lifecycle tests, stored-content e2e assertions, human round-trip | PASS / HUMAN CHECK |
| D8 document hash cancellation | Approval lifecycle test and human edit-before-approval check | PASS / HUMAN CHECK |
| D9 Gmail delegation and Sent folder | Gmail MIME/sender tests; Workspace delegation and real inbox human checks | PASS / HUMAN CHECK |
| D10 WhatsApp link/share behavior | Phone normalization/URL tests, preview e2e assertion and device checks | PASS / HUMAN CHECK |
| D11 approved WhatsApp action | Approval service tests and device approval check | PASS / HUMAN CHECK |
| D12 one-time assignment | Assignment API/UI tests and production assignment check | PASS / HUMAN CHECK |
| D13 serverless in-request send and retry | Direct-send e2e assertion, failure/retry tests and runbook | PASS |

## Independent findings

| Severity | Finding | Disposition |
|---|---|---|
| major (test baseline) | The full API e2e run timed out in one existing organization-users test; its isolated rerun passed. Web lint is error-free but retains three pre-existing hook warnings. | API lint is now clean after the separate formatting commit. The full-suite timeout remains a release-quality blocker until the suite is stable. |
| human check | Workspace delegation, Vercel configuration, production backup/deploy, real inboxes and phones cannot be verified safely here. | Listed with exact pass criteria in `human-checks.md`; none is marked passed. |

## Verdict

The Client Dispatch feature checks and sanitized build are complete, and API lint is clean. Do not deploy until the full API e2e suite completes without the organization-users timeout and the listed human checks are performed.

NOT READY
