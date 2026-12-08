# Human checks (do these after the automated build)

## Step 01
1. In Google Workspace Admin, add only `https://www.googleapis.com/auth/gmail.send` for the service account's domain-wide delegation. Pass when the scope is visible and no broader Gmail scope is present.
2. Run `api/scripts/gmail-smoke.ts` once for each approved sender to a test inbox. Pass when each message arrives from the requested mailbox and appears in that mailbox's Sent folder.

## Step 02
1. Take a verified production database backup before deploying the migration. Pass when the backup can be restored or its provider reports a successful restore point.

Codex adds items here under a heading per step, each with exact steps and what "pass" looks like. Do them in the order given in the final summary.
