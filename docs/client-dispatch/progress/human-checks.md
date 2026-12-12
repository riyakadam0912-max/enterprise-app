# Human checks (do these after the automated build)

## Step 01
1. In Google Workspace Admin, add only `https://www.googleapis.com/auth/gmail.send` for the service account's domain-wide delegation. Pass when the scope is visible and no broader Gmail scope is present.
2. Run `api/scripts/gmail-smoke.ts` once for each approved sender to a test inbox. Pass when each message arrives from the requested mailbox and appears in that mailbox's Sent folder.

## Step 02
1. Take a verified production database backup before deploying the migration. Pass when the backup can be restored or its provider reports a successful restore point.

## Step 03
1. In production, verify Lalit and Shreya have `MANAGER` plus only their respective `BusinessUnitAdmin` rows, and Chinmay/edadmin have `ADMIN` or `SUPER_ADMIN`. Pass when unit admins cannot list or open another unit's records and group admins can.

## Step 04
1. As a group admin in production, open the finance assignment screen and assign every existing customer, quote, and invoice. Pass when all three counts reach zero and the invoice/quote list banners disappear.

## Step 05
1. In production, fill each unit's legal name, logo, address, GSTIN, bank/UPI details, sender mailbox, and default messages. Pass when a generated invoice/quote shows the unit identity and payment details, and the sender mailbox is one of the approved Gmail senders.

## Step 06
1. Send one real invoice from each configured unit to a test client address. Pass when the From mailbox matches the unit resolution rule, the PDF attachment and public link are present, and the message appears in the correct Gmail Sent folder.

## Step 07
1. As a unit admin, request a shared-customer send; as a group admin, approve it after verifying the stored subject/body/PDF. Pass when the requester receives the exact stored content from `edadmin@ekdrishti.com`, and editing the document before approval cancels the request.

## Step 08
1. On an Android phone and an iPhone, share an invoice PDF to WhatsApp and confirm it arrives as a PDF; on desktop, confirm the download-and-drag flow. Pass when the client number is prefilled, the PDF is attached on supported phones, and desktop opens WhatsApp with the downloaded PDF available.

## Step 09
1. As a NON unit admin, open Send for a shared-client invoice and verify it says `From edadmin@ekdrishti.com — needs approval` with `Request approval`; as a group admin verify it shows `Send`. Pass when the browser displays the server preview and never chooses the sender itself.

Codex adds items here under a heading per step, each with exact steps and what "pass" looks like. Do them in the order given in the final summary.

## Step 10 — final checks (perform in this order)
1. Take a verified production database backup. Pass when the backup has a successful restore point or a verified restore rehearsal.
2. Configure and verify Google Workspace domain-wide delegation with only the Gmail send scope. Pass when each approved sender can be smoke-tested to a test inbox and the message appears in that mailbox's Sent folder.
3. Confirm all Vercel environment variables, including the approved sender list and Gmail service-account values, without exposing secrets. Pass when the deployment configuration review is complete.
4. Deploy only after the final audit is `READY TO DEPLOY`. Pass when the deployment completes and health checks are green; Codex must not perform this action.
5. On the one-time assignment screen, assign every existing customer, quote and invoice to a business unit. Pass when all assignment counts are zero.
6. Fill and review every unit profile. Pass when PDFs, email defaults and sender mailboxes match the configured unit.
7. Perform one real send per unit to a test client. Pass when the sender, PDF, link and Sent-folder entry are correct.
8. Perform one approval round-trip. Pass when the stored content is sent only after approval and document edits cancel the request.
9. Test WhatsApp sharing on two phones. Pass when the client number is prefilled and the invoice PDF arrives as a PDF; verify desktop download-and-drag separately.
