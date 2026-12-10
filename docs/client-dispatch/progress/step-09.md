# Step 09 — Web screens

## STOPPED — forbidden environment-file access

The required `npm.cmd --prefix web run build` check cannot be completed under the repository rules. Next.js automatically reported loading `.env.local`, `.env.production`, and `.env` before the build could proceed. The task forbids reading real environment files, so the build was terminated immediately. No environment values were inspected or printed. Per `AGENTS.md`, this step cannot be gated until the project provides a build mode that does not load those files.

## Plan attempted
- Add `dispatchApi.ts`, shared `SendDocumentDialog`, `DispatchHistory`, approvals page, and business-unit profile page.
- Run web typecheck, lint, build, and the existing UI/e2e harness.
- Review the screens against the checklist and record human checks.

## Evidence before the stop
- Web typecheck: `npm.cmd --prefix web run typecheck` — **PASS**.
- Web lint: `npm.cmd --prefix web run lint` — **FAIL (pre-existing baseline)**, one existing `CalendarPage.tsx` error and three existing warnings; no new dispatch-file error.
- Web build: **BLOCKED**, terminated as soon as Next.js announced automatic loading of forbidden real environment files.
- API checks for Step 08 remained green before the web-only changes.

## Review round 1

| ID | Severity | file:line | Problem | How to reproduce | Suggested fix |
|---|---|---|---|---|---|
| R9-01 | critical | repository build configuration | The required production build automatically loads forbidden real environment files, so the mandated build evidence cannot be obtained safely. | Run `npm.cmd --prefix web run build`; Next.js announces `.env.local`, `.env.production`, and `.env`. | Provide a documented sanitized build configuration that does not load real `.env` files, then rerun the full Step 09 gate. |

**VERDICT: FAIL / STOPPED by an AGENTS.md prohibition.** Do not mark this step passed until the build can run without reading real environment files.
