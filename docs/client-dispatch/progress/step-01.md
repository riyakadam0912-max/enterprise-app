# Step 01 — Gmail sender

## Plan
- Add the Gmail MIME builder, allowlisted domain-delegated sender, injectable client factory, module, smoke script, and safe example configuration.
- Add offline tests for allowlist rejection, sender impersonation, MIME headers/attachment, upload threshold, and safe provider errors.
- Verify with the focused Jest spec, full API test suite, typecheck, lint, and review against the checklist.

## Implementation
Files: `api/src/client-dispatch/gmail/*`, `api/scripts/gmail-smoke.ts`, `api/.env.example`.

## Rubric evidence
- Focused spec: `npm.cmd test -- --runInBand src/client-dispatch/gmail/gmail-sender.service.spec.ts` — **PASS**, 1 suite / 5 tests.
- Full API tests: `npm.cmd test` — **PASS**, 100 suites / 1115 tests passed; 4 suites and 16 tests skipped by the existing repository suite configuration.
- Typecheck: `npm.cmd run typecheck` — **PASS**.
- New-file lint: `npx.cmd eslint src/client-dispatch/gmail/*.ts scripts/gmail-smoke.ts` — **PASS**.
- Required repository lint: **FAIL (pre-existing baseline)**, 319 errors across unrelated files; the new files were lint-clean after formatting.
- No secret values were added; only placeholders were added to `api/.env.example`.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R1-01 | minor | `api/src/client-dispatch/gmail/gmail-sender.service.ts:55` | Repository-wide lint cannot be cleanly verified because the baseline contains 319 unrelated errors. | Run `npm.cmd run lint`. | Track baseline formatting separately; focused lint for this step passes. |

The sender allowlist is checked before client creation, the sender is passed into the factory for impersonation, MIME is built server-side, and provider errors are reduced to safe messages. Tests use injected clients and make no network calls. **VERDICT: PASS for Step 01 implementation; repository lint baseline remains a non-feature failure.**

## Human check status
Not automated; recorded in `human-checks.md`.

AUTO-GATE PASSED 2026-12-08
