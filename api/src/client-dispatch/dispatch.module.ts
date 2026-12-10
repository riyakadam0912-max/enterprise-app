import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { DispatchController } from './dispatch.controller';
import { PublicInvoiceController } from './public-invoice.controller';
import { DispatchService } from './dispatch.service';
import { DispatchPolicy } from './policy/dispatch-policy.service';
import { SenderResolver } from './sender-resolver.service';
import { DocumentHasher } from './document-hasher.service';
import { GmailModule } from './gmail/gmail.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, AuditLogsModule, GmailModule, NotificationsModule],
  controllers: [DispatchController, PublicInvoiceController],
  providers: [DispatchService, DispatchPolicy, SenderResolver, DocumentHasher],
  exports: [DispatchService],
})
export class DispatchModule {}
