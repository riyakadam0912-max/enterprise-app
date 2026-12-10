import { Module } from '@nestjs/common';
import { InvoicesService } from './invoices.service';
import { InvoicesController } from './invoices.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { ConfigModule } from '@nestjs/config';
import { FileManagementModule } from '../file-management/file-management.module';
import { BusinessUnitsModule } from '../business-units/business-units.module';
import { DispatchModule } from '../client-dispatch/dispatch.module';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    AuditLogsModule,
    ConfigModule,
    FileManagementModule,
    BusinessUnitsModule,
    DispatchModule,
  ],
  controllers: [InvoicesController],
  providers: [InvoicesService],
})
export class InvoicesModule {}
