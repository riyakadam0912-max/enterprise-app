# Client Dispatch runbook

This runbook applies to the Ekdrishti Client Dispatch feature on the Vercel serverless API. Every email send completes inside the request; there is no worker or queue to drain.

## Workspace delegation setup

1. Create or identify the Google service account used only for Gmail sending.
2. In Google Workspace Admin, open **Security → Access and data control → API controls → Manage domain wide delegation**.
3. Add the service account client ID with only `https://www.googleapis.com/auth/gmail.send`.
4. Keep the four approved senders in `GMAIL_ALLOWED_SENDERS`: the NON mailbox, SCRL mailbox, `edadmin@ekdrishti.com`, and `chinmay@ekdrishti.com`.
5. Verify delegation with a test inbox and confirm the message appears in the delegated mailbox's Sent folder. This is a human check; do not use real Gmail from automated tests.

## Key rotation

1. Create a new service-account key in the Google Cloud project.
2. Update the Vercel environment value for the private key, preserving escaped newlines as required by the deployment platform.
3. Run a smoke send to a test inbox from each configured sender.
4. Revoke the old key only after all smoke sends succeed.
5. Record the rotation date, key owner and revocation date in the organization's secret inventory. Never commit the key or paste it into logs.

## Revoking access

- For an immediate Gmail stop, remove the domain-wide delegation grant and disable the service account key.
- For one mailbox, remove that address from `GMAIL_ALLOWED_SENDERS` and the unit profile, then redeploy the API configuration.
- For a user, remove the `BusinessUnitAdmin` row or group-admin role. Existing pending approvals should be reviewed and rejected or cancelled.
- Review the Client Dispatch audit log after the change and preserve the request IDs for any failed sends.

## When a send fails

1. Open the document's dispatch history and record the dispatch ID, status, request ID and error message.
2. Confirm the document still belongs to the selected organization and business unit, and that the resolved sender is in `GMAIL_ALLOWED_SENDERS`.
3. Check the unit's mailbox configuration and the Gmail delegation grant; do not change the sender in the browser or request body.
4. If the row is `FAILED`, use **Retry** after correcting configuration. Retry is an in-request operation and creates a new attempt.
5. If an approval is pending, do not edit the document before approval. An edit cancels the request because its document hash no longer matches.
6. Escalate repeated Gmail failures with the dispatch ID and sanitized error, never the private key or full email body.

## Reading the dispatch log

Filter by organization, business unit, document type and document ID. Check:

- `fromEmail`, `toEmails`, channel and status;
- `requestedById`, `decidedById`, timestamps and attempts;
- the approval decision and rejection reason;
- provider message ID for a successful Gmail send;
- error message and request ID for a failed attempt.

The log is the source of truth for what was requested and what was sent. Approval sends the stored subject/body/PDF snapshot, not a newly edited browser draft.

## Adding a new unit and sender

1. Create the unit under Ekdrishti Studios and assign its administrators with `MANAGER` plus `BusinessUnitAdmin`; never grant `ADMIN` to a unit admin.
2. Fill the legal profile, branding, payment details and default messages.
3. Configure a unique sender mailbox and add it to `GMAIL_ALLOWED_SENDERS` only after Workspace delegation is verified.
4. Assign existing customers, quotes and invoices to the unit where required.
5. Run preview checks as the unit admin and as a group admin. Confirm the unit sender, shared-client approval rule and WhatsApp number.
6. Perform one controlled human send to a test inbox and record the result in the human-check log.

## Safety boundaries

Automated tests use mocked Gmail and WhatsApp/link helpers. Never use production data, real customer phones, real Gmail calls or a production database while validating this feature.
