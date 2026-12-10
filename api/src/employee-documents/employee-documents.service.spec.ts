import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Role } from '../common/enums/role.enum';
import type { AuthUser } from '../common/types/auth';
import { EmployeesService } from '../employees/employees.service';
import { FileManagementService } from '../file-management/file-management.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmployeeDocumentsService } from './employee-documents.service';

describe('EmployeeDocumentsService', () => {
  let service: EmployeeDocumentsService;
  let findDocuments: jest.MockedFunction<(...args: any[]) => Promise<never[]>>;
  let findEmployee: jest.MockedFunction<() => Promise<unknown>>;
  let employeesService: {
    findOne: jest.MockedFunction<
      (
        id: number,
        user: AuthUser,
      ) => Promise<{ id: number; organizationId: number }>
    >;
  };

  const parentHr: AuthUser = {
    id: 5,
    userId: 5,
    email: 'hr@example.com',
    name: 'HR User',
    role: Role.HR,
    roles: [Role.HR],
    permissions: [],
    employeeId: null,
    organizationId: 1,
    tokenType: 'Bearer',
    jti: null,
  };

  beforeEach(() => {
    findDocuments = jest.fn() as jest.MockedFunction<
      (...args: any[]) => Promise<never[]>
    >;
    findDocuments.mockResolvedValue([]);
    findEmployee = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    employeesService = {
      findOne: jest.fn() as jest.MockedFunction<
        (
          id: number,
          user: AuthUser,
        ) => Promise<{ id: number; organizationId: number }>
      >,
    };
    employeesService.findOne.mockResolvedValue({ id: 29, organizationId: 7 });
    service = new EmployeeDocumentsService(
      {
        employee: { findFirst: findEmployee },
        employeeDocument: { findMany: findDocuments },
      } as unknown as PrismaService,
      {} as FileManagementService,
      employeesService as unknown as EmployeesService,
    );
  });

  it('uses the visible employee organization when loading their documents', async () => {
    await expect(service.findAll(29, parentHr)).resolves.toEqual([]);

    expect(employeesService.findOne).toHaveBeenCalledWith(29, parentHr);
    expect(findDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 7,
          employeeId: 29,
          isCurrent: true,
        },
      }),
    );
  });

  it('does not query documents when the employee is outside the viewer scope', async () => {
    employeesService.findOne.mockRejectedValue(
      new NotFoundException('Employee not found'),
    );

    await expect(service.findAll(29, parentHr)).rejects.toThrow(
      NotFoundException,
    );
    expect(findDocuments).not.toHaveBeenCalled();
  });

  it('requires an employee ID for HR document lookups', async () => {
    await expect(service.findAll(undefined, parentHr)).rejects.toThrow(
      BadRequestException,
    );
    expect(employeesService.findOne).not.toHaveBeenCalled();
  });
});
