import { Module } from '@nestjs/common';
import { GmailSender } from './gmail-sender.service';

@Module({ providers: [GmailSender], exports: [GmailSender] })
export class GmailModule {}
