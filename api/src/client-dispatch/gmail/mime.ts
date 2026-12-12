import MailComposer from 'nodemailer/lib/mail-composer';

export interface GmailMimeInput {
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  attachment?: { filename: string; content: Buffer; contentType: string };
}

export async function buildGmailRawMessage(
  input: GmailMimeInput,
): Promise<string> {
  const composer = new MailComposer({
    from: input.from,
    to: input.to,
    cc: input.cc,
    subject: input.subject,
    text: input.text,
    html: input.html,
    replyTo: input.replyTo ?? input.from,
    attachments: input.attachment
      ? [
          {
            filename: input.attachment.filename,
            content: input.attachment.content,
            contentType: input.attachment.contentType,
          },
        ]
      : [],
  });
  const message = await composer.compile().build();
  return message
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}
