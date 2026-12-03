import { Module } from '@nestjs/common';
import { EmployeesModule } from '../employees/employees.module';
import { FileManagementModule } from '../file-management/file-management.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EmployeeDocumentsController } from './employee-documents.controller';
import { EmployeeDocumentsService } from './employee-documents.service';

@Module({
  imports: [PrismaModule, FileManagementModule, EmployeesModule],
  controllers: [EmployeeDocumentsController],
  providers: [EmployeeDocumentsService],
  exports: [EmployeeDocumentsService],
})
export class EmployeeDocumentsModule {}
