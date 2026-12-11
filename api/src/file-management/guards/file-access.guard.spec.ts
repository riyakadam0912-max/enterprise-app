import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Role } from '../../common/enums/role.enum';
import type { AuthUser } from '../../common/types/auth';
import { EmployeesService } from '../../employees/employees.service';
import { FileManagementService } from '../file-management.service';
import type { FileUserContext } from '../file-management.types';
import { FileAccessGuard } from './file-access.guard';

describe('FileAccessGuard', () => {
  let guard: FileAccessGuard;
  let findRecordById: jest.MockedFunction<
    (
      id: number,
      user: Partial<FileUserContext>,
    ) => Promise<{
      id: number;
      module: string;
      entityType: string;
      entityId: number;
    } | null>
  >;
  let canUserAccessFile: jest.MockedFunction<() => boolean>;
  let findEmployee: jest.MockedFunction<
    (
      id: number,
      user: AuthUser,
    ) => Promise<{ id: number; organizationId: number }>
  >;

  const parentAdmin: AuthUser = {
    id: 5,
    userId: 5,
    email: 'admin@example.com',
    name: 'Admin User',
    role: Role.ADMIN,
    roles: [Role.ADMIN],
    permissions: [],
    employeeId: null,
    organizationId: 1,
    tokenType: 'Bearer',
    jti: null,
  };

  function makeContext(user: AuthUser): ExecutionContext {
    const request = { params: { id: '90' }, user };
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  beforeEach(() => {
    findRecordById = jest.fn() as jest.MockedFunction<
      (
        id: number,
        user: Partial<FileUserContext>,
      ) => Promise<{
        id: number;
        module: string;
        entityType: string;
        entityId: number;
      } | null>
    >;
    findRecordById.mockResolvedValue({
      id: 90,
      module: 'employee-documents',
      entityType: 'Employee',
      entityId: 29,
    });
    canUserAccessFile = jest.fn() as jest.MockedFunction<() => boolean>;
    findEmployee = jest.fn() as jest.MockedFunction<
      (
        id: number,
        user: AuthUser,
      ) => Promise<{ id: number; organizationId: number }>
    >;
    findEmployee.mockResolvedValue({ id: 29, organizationId: 7 });
    guard = new FileAccessGuard(
      {
        findRecordById,
        canUserAccessFile,
      } as unknown as FileManagementService,
      { findOne: findEmployee } as unknown as EmployeesService,
    );
  });

  it('authorizes document files through employee visibility scope', async () => {
    await expect(guard.canActivate(makeContext(parentAdmin))).resolves.toBe(
      true,
    );

    expect(findEmployee).toHaveBeenCalledWith(29, parentAdmin);
    expect(canUserAccessFile).not.toHaveBeenCalled();
  });

  it('denies document files when the employee is outside the viewer scope', async () => {
    findEmployee.mockRejectedValue(new NotFoundException('Employee not found'));

    await expect(guard.canActivate(makeContext(parentAdmin))).rejects.toThrow(
      NotFoundException,
    );
  });
});
