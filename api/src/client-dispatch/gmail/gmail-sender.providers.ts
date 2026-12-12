import { Provider } from '@nestjs/common';
import { GmailSender } from './gmail-sender.service';

export const GMAIL_CLIENT_FACTORY = 'GMAIL_CLIENT_FACTORY';
export const GmailSenderProvider: Provider = {
  provide: GmailSender,
  useFactory: () => new GmailSender(),
};
