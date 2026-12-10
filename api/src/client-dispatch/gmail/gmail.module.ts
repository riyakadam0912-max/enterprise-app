import { Module } from '@nestjs/common';
import { GmailSenderProvider } from './gmail-sender.providers';

@Module({ providers: [GmailSenderProvider], exports: [GmailSenderProvider] })
export class GmailModule {}
