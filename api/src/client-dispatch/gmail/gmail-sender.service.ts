import { Injectable } from '@nestjs/common';
import { createSign } from 'crypto';
import { buildGmailRawMessage, GmailMimeInput } from './mime';

export class GmailSendError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'GmailSendError';
  }
}

export interface GmailClient {
  users: {
    messages: {
      send(args: {
        userId: string;
        requestBody: { raw: string };
        upload?: boolean;
      }): Promise<{ data: { id?: string } }>;
    };
  };
}
export type GmailClientFactory = (sender: string) => Promise<GmailClient>;

async function productionClient(sender: string): Promise<GmailClient> {
  const email = process.env.GOOGLE_SA_CLIENT_EMAIL;
  const key = process.env.GOOGLE_SA_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!email || !key)
    throw new GmailSendError('Gmail sender is not configured');
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: email,
      scope: 'https://www.googleapis.com/auth/gmail.send',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
      sub: sender,
    }),
  ).toString('base64url');
  const unsigned = `${header}.${payload}`;
  const sign = createSign('RSA-SHA256');
  sign.update(unsigned);
  const assertion = `${unsigned}.${sign.sign(key, 'base64url')}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) throw new GmailSendError('Gmail authentication failed');
  const token = ((await response.json()) as { access_token?: string })
    .access_token;
  if (!token) throw new GmailSendError('Gmail authentication failed');
  return {
    users: {
      messages: {
        send: async (args) => {
          const endpoint = args.upload
            ? 'upload/gmail/v1/users'
            : 'gmail/v1/users';
          const result = await fetch(
            `https://gmail.googleapis.com/${endpoint}/${encodeURIComponent(args.userId)}/messages/send`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'content-type': 'application/json',
              },
              body: JSON.stringify(args.requestBody),
            },
          );
          if (!result.ok) throw new GmailSendError('Gmail API request failed');
          return { data: (await result.json()) as { id?: string } };
        },
      },
    },
  };
}

@Injectable()
export class GmailSender {
  constructor(
    private readonly clientFactory: GmailClientFactory = productionClient,
  ) {}

  async send(input: GmailMimeInput): Promise<{ messageId?: string }> {
    const allowed = (process.env.GMAIL_ALLOWED_SENDERS ?? '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (!allowed.includes(input.from.toLowerCase()))
      throw new GmailSendError('Sender is not allowed');
    try {
      const raw = await buildGmailRawMessage(input);
      const client = await this.clientFactory(input.from);
      const result = await client.users.messages.send({
        userId: 'me',
        requestBody: { raw },
        upload: Buffer.byteLength(raw, 'utf8') > 4 * 1024 * 1024,
      });
      return { messageId: result.data.id };
    } catch (error) {
      if (error instanceof GmailSendError) throw error;
      throw new GmailSendError('Gmail send failed', error);
    }
  }
}
