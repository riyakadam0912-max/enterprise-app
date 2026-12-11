import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EmployeeDocumentStatus,
  EmployeeDocumentType,
  Role,
} from '@prisma/client';
import type { AuthUser } from '../common/types/auth';
import { EmployeesService } from '../employees/employees.service';
import { FileManagementService } from '../file-management/file-management.service';
import type { FileUserContext } from '../file-management/file-management.types';
import { PrismaService } from '../prisma/prisma.service';

const DOCUMENT_TYPES = new Set(Object.values(EmployeeDocumentType));
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

@Injectable()
export class EmployeeDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FileManagementService,
    private readonly employeesService: EmployeesService,
  ) {}

  async upload(
    file: Express.Multer.File,
    rawType: string,
    requestedEmployeeId: number | undefined,
    user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('Select an image to upload');
    if (!IMAGE_TYPES.has(file.mimetype))
      throw new BadRequestException(
        'Only JPEG, PNG, and WebP images are allowed',
      );
    if (file.size > 5 * 1024 * 1024)
      throw new BadRequestException('Document image must be 5 MB or smaller');
    const documentType = rawType as EmployeeDocumentType;
    if (!DOCUMENT_TYPES.has(documentType))
      throw new BadRequestException('Invalid document type');
    const employeeId = await this.resolveWritableEmployee(
      requestedEmployeeId,
      user,
    );
    const organizationId = this.organizationId(user);

    const previous = await this.prisma.employeeDocument.findFirst({
      where: { organizationId, employeeId, documentType, isCurrent: true },
      orderBy: { version: 'desc' },
    });
    const uploaded = (await this.files.uploadFile(
      file,
      {
        module: 'employee-documents',
        entityType: 'Employee',
        entityId: employeeId,
        category: documentType,
        tags: 'employee-document,private',
        isPublic: 'false',
        replaceFileId: previous?.fileId,
      },
      this.fileContext(user),
    )) as unknown as { id: number };

    return this.prisma.$transaction(async (tx) => {
      await tx.employeeDocument.updateMany({
        where: { organizationId, employeeId, documentType, isCurrent: true },
        data: { isCurrent: false },
      });
      const document = await tx.employeeDocument.create({
        data: {
          organizationId,
          employeeId,
          fileId: uploaded.id,
          documentType,
          version: (previous?.version ?? 0) + 1,
          submittedById: user.id,
          status: EmployeeDocumentStatus.UNDER_REVIEW,
        },
        include: this.include(),
      });
      return this.toResponse(document);
    });
  }

  async findAll(requestedEmployeeId: number | undefined, user: AuthUser) {
    const employee = await this.resolveReadableEmployee(
      requestedEmployeeId,
      user,
    );
    const rows = await this.prisma.employeeDocument.findMany({
      where: {
        organizationId: employee.organizationId,
        employeeId: employee.id,
        isCurrent: true,
      },
      include: this.include(),
      orderBy: [{ documentType: 'asc' }, { submittedAt: 'desc' }],
    });
    return rows.map((row) => this.toResponse(row));
  }

  async reviewQueue(user: AuthUser) {
    const rows = await this.prisma.employeeDocument.findMany({
      where: { organizationId: this.organizationId(user), isCurrent: true },
      include: this.include(),
      orderBy: [{ status: 'asc' }, { submittedAt: 'desc' }],
    });
    return rows.map((row) => this.toResponse(row));
  }

  async approve(id: number, user: AuthUser) {
    return this.review(id, EmployeeDocumentStatus.APPROVED, null, user);
  }

  async reject(id: number, reason: string, user: AuthUser) {
    if (!reason.trim())
      throw new BadRequestException('A rejection reason is required');
    return this.review(
      id,
      EmployeeDocumentStatus.REUPLOAD_REQUIRED,
      reason.trim(),
      user,
    );
  }

  private async review(
    id: number,
    status: EmployeeDocumentStatus,
    rejectionReason: string | null,
    user: AuthUser,
  ) {
    const existing = await this.prisma.employeeDocument.findFirst({
      where: { id, organizationId: this.organizationId(user), isCurrent: true },
    });
    if (!existing) throw new NotFoundException('Employee document not found');
    const updated = await this.prisma.employeeDocument.update({
      where: { id },
      data: {
        status,
        rejectionReason,
        reviewedById: user.id,
        reviewedAt: new Date(),
      },
      include: this.include(),
    });
    return this.toResponse(updated);
  }

  private async resolveWritableEmployee(
    requestedEmployeeId: number | undefined,
    user: AuthUser,
  ) {
    if (user.role === Role.EMPLOYEE) {
      if (!user.employeeId)
        throw new BadRequestException(
          'Your account is not linked to an employee profile',
        );
      if (requestedEmployeeId && requestedEmployeeId !== user.employeeId)
        throw new ForbiddenException('You can upload only your own documents');
      return user.employeeId;
    }
    if (user.role !== Role.MANAGER)
      throw new ForbiddenException(
        'Only employees and managers can upload documents',
      );
    if (
      (!requestedEmployeeId || requestedEmployeeId === user.employeeId) &&
      user.employeeId
    )
      return user.employeeId;
    if (!requestedEmployeeId)
      throw new BadRequestException('Select an employee');
    await this.assertDirectReport(requestedEmployeeId, user);
    return requestedEmployeeId;
  }

  private async resolveReadableEmployee(
    requestedEmployeeId: number | undefined,
    user: AuthUser,
  ): Promise<{ id: number; organizationId: number }> {
    if (
      [Role.HR, Role.ADMIN, Role.SUPER_ADMIN].some((role) => role === user.role)
    ) {
      if (!requestedEmployeeId)
        throw new BadRequestException('Select an employee');
      const employee = await this.employeesService.findOne(
        requestedEmployeeId,
        user,
      );
      return { id: employee.id, organizationId: employee.organizationId };
    }
    if (user.role === Role.MANAGER) {
      if (!user.employeeId) {
        throw new BadRequestException(
          'Your account is not linked to an employee profile',
        );
      }
      if (requestedEmployeeId && requestedEmployeeId !== user.employeeId) {
        return this.assertDirectReport(requestedEmployeeId, user);
      }
      return this.findEmployeeRecord(user.employeeId, user);
    }
    if (!user.employeeId)
      throw new BadRequestException(
        'Your account is not linked to an employee profile',
      );
    const employee = await this.employeesService.findOne(user.employeeId, user);
    return { id: employee.id, organizationId: employee.organizationId };
  }

  private async findEmployeeRecord(
    employeeId: number,
    user: AuthUser,
  ): Promise<{ id: number; organizationId: number }> {
    const employee = await this.prisma.employee.findFirst({
      where: {
        id: employeeId,
        organizationId: this.organizationId(user),
        deletedAt: null,
      },
      select: { id: true, organizationId: true },
    });
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  private async assertDirectReport(
    employeeId: number,
    user: AuthUser,
  ): Promise<{ id: number; organizationId: number }> {
    const employee = await this.prisma.employee.findFirst({
      where: {
        id: employeeId,
        organizationId: this.organizationId(user),
        deletedAt: null,
        user: {
          is: {
            OR: [
              { managerId: user.id },
              { reportingManagers: { some: { managerId: user.id } } },
            ],
          },
        },
      },
      select: { id: true, organizationId: true },
    });
    if (!employee)
      throw new ForbiddenException(
        'You can access documents only for your direct reports',
      );
    return employee;
  }

  private organizationId(user: AuthUser) {
    if (!user.organizationId)
      throw new ForbiddenException('An organization is required');
    return user.organizationId;
  }

  private fileContext(user: AuthUser): FileUserContext {
    return {
      userId: user.id,
      role: user.role,
      roles: user.roles,
      employeeId: user.employeeId,
      userName: user.name,
      organizationId: user.organizationId,
      isPlatformAdmin: user.isPlatformAdmin,
      isSuperAdmin: user.isSuperAdmin,
    };
  }

  private include() {
    return {
      employee: {
        select: { id: true, name: true, department: true, designation: true },
      },
      file: {
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          size: true,
          createdAt: true,
        },
      },
      submittedBy: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, name: true } },
    } as const;
  }

  private toResponse<T extends { file: { id: number } }>(document: T) {
    return {
      ...document,
      previewUrl: `/api/v1/files/preview/${document.file.id}`,
      downloadUrl: `/api/v1/files/download/${document.file.id}`,
    };
  }
}
