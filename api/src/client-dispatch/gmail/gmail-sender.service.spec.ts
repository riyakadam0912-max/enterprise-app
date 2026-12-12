import { GmailSender, GmailClient } from './gmail-sender.service';
import { buildGmailRawMessage } from './mime';

const client = (send: jest.Mock): GmailClient => ({
  users: { messages: { send } },
});

describe('GmailSender', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = {
      ...original,
      GMAIL_ALLOWED_SENDERS: 'edadmin@ekdrishti.com,lalit@ekdrishti.com',
    };
  });
  afterAll(() => {
    process.env = original;
  });

  it('rejects a sender before creating a client', async () => {
    const factory = jest.fn();
    await expect(
      new GmailSender(factory).send({
        from: 'evil@example.com',
        to: ['x@example.com'],
        subject: 'x',
        text: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toThrow('not allowed');
    expect(factory).not.toHaveBeenCalled();
  });

  it('impersonates the resolved sender and sends a complete MIME message', async () => {
    const send = jest.fn().mockResolvedValue({ data: { id: 'm1' } });
    const factory = jest.fn().mockImplementation(async (sender: string) => {
      expect(sender).toBe('lalit@ekdrishti.com');
      return client(send);
    });
    const result = await new GmailSender(factory).send({
      from: 'lalit@ekdrishti.com',
      to: ['to@example.com'],
      cc: ['cc@example.com'],
      subject: 'Subject',
      text: 'Plain',
      html: '<b>HTML</b>',
      replyTo: 'reply@example.com',
      attachment: {
        filename: 'invoice.pdf',
        content: Buffer.from('pdf'),
        contentType: 'application/pdf',
      },
    });
    expect(result.messageId).toBe('m1');
    const raw = Buffer.from(
      send.mock.calls[0][0].requestBody.raw
        .replace(/-/g, '+')
        .replace(/_/g, '/'),
      'base64',
    ).toString();
    expect(raw).toContain('From: lalit@ekdrishti.com');
    expect(raw).toContain('To: to@example.com');
    expect(raw).toContain('Cc: cc@example.com');
    expect(raw).toContain('Subject: Subject');
    expect(raw).toContain('Reply-To: reply@example.com');
    expect(raw).toContain('filename=invoice.pdf');
    expect(raw).toContain('application/pdf');
  });

  it('uses the upload path for messages over 4 MB', async () => {
    const send = jest.fn().mockResolvedValue({ data: { id: 'large' } });
    await new GmailSender(async () => client(send)).send({
      from: 'edadmin@ekdrishti.com',
      to: ['to@example.com'],
      subject: 'Large',
      text: 'x',
      html: '<p>x</p>',
      attachment: {
        filename: 'large.pdf',
        content: Buffer.alloc(5 * 1024 * 1024),
        contentType: 'application/pdf',
      },
    });
    expect(send.mock.calls[0][0].upload).toBe(true);
  });

  it('wraps provider errors without exposing key material', async () => {
    const error = new Error('private-key-secret');
    await expect(
      new GmailSender(async () => {
        throw error;
      }).send({
        from: 'edadmin@ekdrishti.com',
        to: ['to@example.com'],
        subject: 'x',
        text: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toMatchObject({
      name: 'GmailSendError',
      message: 'Gmail send failed',
    });
  });
});

describe('buildGmailRawMessage', () => {
  it('returns base64url MIME', async () => {
    const raw = await buildGmailRawMessage({
      from: 'a@b.com',
      to: ['c@d.com'],
      subject: 'x',
      text: 'x',
      html: '<p>x</p>',
    });
    expect(raw).not.toMatch(/[+/=]/);
  });
});
