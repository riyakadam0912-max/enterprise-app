# Step 08 — Invoice public links and WhatsApp

## Plan
- Add hashed invoice public links with expiry, revoke-safe lookup, access timestamps, and public PDF delivery.
- Add strict E.164 phone normalization and encoded WhatsApp URLs, including dispatch history logging when opened.
- Add browser PDF sharing with Web Share API and download/open fallback, replace the quote share path, add invoice sharing, test the utilities, run the API/web gates, and review.

## Rubric evidence
- Phone/WhatsApp utility spec: `npm.cmd --prefix api run test -- --runInBand client-dispatch/phone.utils` — **PASS**, 5 tests.
- Dispatch/WhatsApp focused specs: `npm.cmd --prefix api run test -- --runInBand client-dispatch/phone.utils client-dispatch/dispatch.service` — **PASS**, 2 suites / 7 tests.
- Full API tests: `npm.cmd --prefix api run test -- --runInBand` — **PASS**, 109 suites / 1140 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- API typecheck: `npm.cmd --prefix api run typecheck` — **PASS**.
- Web typecheck: `npm.cmd --prefix web run typecheck` — **PASS**.
- API lint: **FAIL (repository baseline)**, existing formatting errors remain; no Step 08 type/test failure.
- Invoice links use SHA-256 token hashes, renew with a 30-day/ due-date cap, update `lastAccessedAt`, reject revoked/expired links, and expose a public PDF route. WhatsApp preview fills a normalized client number, holds back the action for approval, and logs `WHATSAPP_OPENED`.
- Quote and invoice detail pages use the PDF share helper with Web Share API and download/open fallback.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R8-01 | major | invoice public/WhatsApp paths | Initial Step 08 work lacked an invoice public PDF route and did not return a phone-filled WhatsApp URL from dispatch preview. | Inspect public invoice routes and preview response. | Add public PDF delivery, phone normalization, encoded `waUrl`, and approval holdback. |

Resolved by adding the public PDF route, `normalisePhone`, `whatsappUrl`, preview fields, and approval-aware WhatsApp behavior.

## Review round 2

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R8-02 | minor | repository-wide lint | Existing API formatting baseline remains red. | Run `npm.cmd --prefix api run lint`. | Track baseline separately; changed files are formatted locally. |

No critical or major findings remain. **VERDICT: PASS**.

AUTO-GATE PASSED 2026-12-10
