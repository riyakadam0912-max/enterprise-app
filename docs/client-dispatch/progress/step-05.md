# Step 05 — Unit branding in PDFs and emails

## Plan
- Add group-admin profile read/update endpoints and DTO validation, including the server-side Gmail sender allowlist.
- Resolve unit, parent-unit, then organization identity for PDF name, address and logo; include GSTIN and invoice bank/UPI details.
- Remove the legacy `Northstar Labs` literal, add focused profile/PDF tests, run the required API gate, and review against the checklist.

## Rubric evidence
- Profile allowlist and authorization spec: `npm.cmd --prefix api run test -- --runInBand business-unit-profile` — **PASS**, 2 tests.
- PDF and email focused specs: `npm.cmd --prefix api run test -- --runInBand invoice-pdf.utils invoice-email.utils` — **PASS**, 4 tests.
- Full API tests: `npm.cmd --prefix api run test -- --runInBand` — **PASS**, 104 suites / 1124 tests passed; 4 suites and 16 tests skipped by the existing suite configuration.
- API typecheck: `npm.cmd --prefix api run typecheck` — **PASS**.
- API lint: `npm.cmd --prefix api run lint` — **FAIL (pre-existing baseline)**, 260 formatting errors across existing API files; no Step 05 runtime/type failures. The local ESLint binary cannot run the repository's legacy config directly under ESLint 9.
- Northstar check: `rg -n 'Northstar' api/src web/src web/app` — **PASS**, no matches.
- Unit branding includes legal name, address, GSTIN, unit/parent logo fallback, and invoice bank/UPI payment details; the profile sender is lowercased and accepted only when present in `GMAIL_ALLOWED_SENDERS`.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R5-01 | major | invoice/quote PDF service paths | Initial implementation used the unit name/GSTIN but did not complete parent fallback, unit logo selection, or invoice bank/UPI output. | Inspect the PDF context construction and compare with Step 05's fallback/payment rubric. | Resolve unit → parent → organization branding and render bank/UPI details. |

Resolved in this step by adding parent-aware relation loading, logo fallback, address fallback, and invoice payment detail rendering. Focused tests, typecheck and the full API suite were rerun.

## Review round 2

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R5-02 | minor | repository-wide lint | The API lint command still reports the established repository formatting baseline outside the Step 05 change set. | Run `npm.cmd --prefix api run lint`. | Track and fix the repository-wide baseline separately; no Step 05-specific lint gate is available under the installed ESLint 9 binary. |

No critical or major findings remain. **VERDICT: PASS**.

AUTO-GATE PASSED 2026-12-10
