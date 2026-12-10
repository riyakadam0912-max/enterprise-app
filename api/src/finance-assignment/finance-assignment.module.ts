import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { FinanceAssignmentController } from './finance-assignment.controller';
import { FinanceAssignmentService } from './finance-assignment.service';
@Module({
  imports: [PrismaModule, AuditLogsModule],
  controllers: [FinanceAssignmentController],
  providers: [FinanceAssignmentService],
})
export class FinanceAssignmentModule {}
