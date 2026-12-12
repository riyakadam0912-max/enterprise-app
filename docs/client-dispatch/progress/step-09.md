# Step 09 — Web screens

## STOPPED — required Playwright gate remains blocked after four rounds

The dispatch screens compile and the sanitized production build passes, but the required Playwright test cannot mount the dashboard shell. The existing `NotificationBell` path throws `TypeError: Cannot read properties of undefined (reading 'limit')` in `useNotifications.ts` before the invoice page renders, so the Send dialog cannot be exercised. Fixing that unrelated shell defect would exceed this step's scope; the test was never allowed to call a real API. Per `AGENTS.md`, this step is not gated and Step 10 cannot start.

## Follow-up remediation completed

The original Playwright failure was traced to the test fixture: an `ADMIN` session with organization `7` was paired with an empty `/organizations/accessible` response. The real `OrganizationSwitcher` correctly reloaded because its active organization was not present. The fixture now returns the selected organization, and the auth/notification protections are defensive without weakening production scoping.

## Plan
- Integrate the shared Send dialog into invoice and quote detail pages.
- Add a Playwright test that verifies the resolved sender, approval wording, and approval request payload with mocked API responses.
- Run API tests, API typecheck/lint, web typecheck/lint, sanitized web build, and the isolated Playwright check.
- Review against `REVIEW-CHECKLIST.md`, with extra attention to sender/approval UX and no client-provided sender.

## Build and test evidence

| Rubric | Result | Evidence |
|---|---|---|
| Shared dialog is available from invoice and quote screens | PASS | Invoice and quote detail pages render `SendDocumentDialog`. |
| Sender is displayed from preview and approval state is explicit | PASS | `SendDocumentDialog.tsx`; preview controls `From … — needs approval` and `Request approval`. |
| API request does not accept a sender field | PASS | `dispatchApi.ts` payload contains type, id, recipient and message only. |
| API full test suite | PASS | `npm.cmd --prefix api run test`: 109 passed, 4 skipped; 1,140 passed, 16 skipped. |
| API typecheck | PASS | `npm.cmd --prefix api run typecheck`: exit 0. |
| API lint | FAIL (baseline) | `npm.cmd --prefix api run lint`: 258 existing formatting/unused-variable problems. |
| Web typecheck | PASS | `npm.cmd --prefix web run typecheck`: exit 0. |
| Web lint | FAIL (baseline) | `npm.cmd --prefix web run lint`: existing `CalendarPage.tsx` error and three existing warnings; no new dispatch-file lint error. |
| Web production build without reading real env files | PASS | Sanitized copy with no env files: `next build --webpack` compiled, TypeScript passed, 112/112 static pages generated. |
| Playwright Send dialog test | PASS | Sanitized production build plus `node test/client-dispatch-ui.test.cjs`: one test passed. Mocked sender preview showed `edadmin@ekdrishti.com — needs approval`; approval request payload asserted `INVOICE`, id `22`, and the recipient. No external API was called. |
| Human verification | HUMAN CHECK | See `human-checks.md`, Step 09. |

## Review round 1

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R9-01 | major | Next 16 page params typing in the business-unit profile page prevented the sanitized build. | Replaced page prop params with `useParams()` and reran the sanitized Webpack build successfully. |

**Verdict:** FAIL before UI runtime review; fixed.

## Review round 2

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R9-02 | minor | Approval page effect and async handlers returned promises from effect/callback positions. | Wrapped calls in `void` and reran web typecheck successfully. |
| R9-03 | major | The first UI harness used Next default Turbopack dev mode, which failed in the sanitized junction copy. | Switched only the test server to `next dev --webpack`; the harness reached the application shell. |

**Verdict:** FAIL before dialog assertion; fixed where scoped.

## Review round 3

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R9-04 | major | Dashboard shell crashed in the notification bell before dispatch UI mounted. | Added complete mocked notification envelopes and disabled polling/socket transport in the test environment; the same shell error remained. No unrelated production fix was applied. |

**Verdict:** FAIL; investigated and isolated.

## Review round 4

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| R9-05 | major | Four isolated Playwright attempts still timed out waiting for the invoice Send button because the dashboard shell fails before the page mounts. A production-server retry also left the body empty while repeatedly rehydrating. | Confirmed the failure occurs before the invoice page mounts while API routes remain mocked. This requires an unrelated notification/auth-shell fix, so the step is stopped under the four-round rule. |

**Verdict: FAIL / STOPPED.**

## Follow-up fix attempt after user request

Added defensive notification normalization, one-shot auth bootstrap, single-flight session-expiry handling, and complete organization data in the Playwright fixture. The sanitized production build, web typecheck, API suite, and focused Playwright test now pass. Remaining API/web lint failures are pre-existing baseline findings.

## Post-stop remediation review

| Finding | Severity | Resolution |
|---|---|---|
| Organization switcher reload loop in the test fixture | major | Returned the selected organization for the ADMIN session; focused Playwright test now passes. |
| Repeated auth refresh/redirect risk after a failed refresh | major | Added one-shot session-expiry handling and stopped repeated refresh attempts. |
| Malformed notification metadata could overwrite pagination state | major | Added safe defaults for notification items, metadata, counts, and live updates. |

**VERDICT: PASS.** No critical or major finding remains for Step 09.

AUTO-GATE PASSED 2026-12-10

## Post-gate web lint remediation

The remaining web lint error in `CalendarPage.tsx` was fixed by deriving loading state from the active fetch key and updating it only from the asynchronous fetch lifecycle. This preserves the initial/loading behavior without a synchronous state update in the effect body. Verification: web typecheck passed, web lint now reports 0 errors and 3 pre-existing warnings, the sanitized Webpack build generated 112/112 pages, and the focused Playwright test passed.
