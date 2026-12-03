import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/types/auth';
import { EmployeesService } from '../../employees/employees.service';
import { FileManagementService } from '../file-management.service';
import type { FileUserContext } from '../file-management.types';

@Injectable()
export class FileAccessGuard implements CanActivate {
  constructor(
    private readonly fileManagementService: FileManagementService,
    private readonly employeesService: EmployeesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      params?: { id?: string };
      user?: AuthUser & Partial<FileUserContext>;
      managedFile?: unknown;
    }>();
    const fileId = Number(request.params?.id);

    if (!Number.isInteger(fileId) || fileId < 1) {
      return true;
    }

    const file = await this.fileManagementService.findRecordById(
      fileId,
      request.user || {},
    );
    if (!file) {
      throw new NotFoundException('File not found');
    }

    if (
      file.module?.toLowerCase() === 'employee-documents' &&
      file.entityType?.toLowerCase() === 'employee'
    ) {
      if (!request.user || !Number.isInteger(file.entityId)) {
        throw new NotFoundException('File not found');
      }
      const employee = await this.employeesService.findOne(
        file.entityId,
        request.user,
      );
      if (employee.id !== file.entityId) {
        throw new NotFoundException('File not found');
      }
      request.managedFile = file;
      return true;
    }

    const allowed = this.fileManagementService.canUserAccessFile(
      file,
      request.user,
    );
    if (!allowed) {
      throw new ForbiddenException('You do not have access to this file');
    }

    request.managedFile = file;
    return true;
  }
}
