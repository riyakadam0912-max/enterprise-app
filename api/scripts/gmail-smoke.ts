import { GmailSender } from '../src/client-dispatch/gmail/gmail-sender.service';

const [from, to] = process.argv.slice(2);
if (!from || !to)
  throw new Error(
    'Usage: ts-node scripts/gmail-smoke.ts <allowed-sender> <recipient>',
  );
new GmailSender()
  .send({
    from,
    to: [to],
    subject: 'Client Dispatch Gmail smoke test',
    text: 'Smoke test',
    html: '<p>Smoke test</p>',
  })
  .then((r) => console.log(`Sent ${r.messageId ?? 'without id'}`));
