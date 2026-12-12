import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Role } from '../common/enums/role.enum';
import type { AuthUser } from '../common/types/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { FinanceAssignmentDto } from './dto/finance-assignment.dto';

@Injectable()
export class FinanceAssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}
  private organization(user: AuthUser): number {
    if (!user.organizationId)
      throw new ForbiddenException('User has no organization');
    const groupRoles = new Set<Role>([Role.ADMIN, Role.SUPER_ADMIN]);
    if (
      !groupRoles.has(user.role) &&
      !user.roles.some((role) => groupRoles.has(role as Role))
    )
      throw new ForbiddenException(
        'Only group admins can assign finance records',
      );
    return user.organizationId;
  }
  async unassigned(user: AuthUser) {
    const organizationId = this.organization(user);
    const [customers, quotes, invoices, units] = await Promise.all([
      this.prisma.customer.findMany({
        where: {
          organizationId,
          deletedAt: null,
          businessUnitAssignments: { none: {} },
        },
        select: { id: true, customerName: true },
      }),
      this.prisma.quote.findMany({
        where: { organizationId, deletedAt: null, businessUnitId: null },
        select: { id: true, name: true, customerId: true },
      }),
      this.prisma.invoice.findMany({
        where: { organizationId, deletedAt: null, businessUnitId: null },
        select: { id: true, invoiceNo: true, customerId: true },
      }),
      this.prisma.businessUnit.findMany({
        where: { organizationId, status: 'ACTIVE' },
        select: { id: true, name: true, code: true },
      }),
    ]);
    return {
      customers,
      quotes,
      invoices,
      units,
      counts: {
        customers: customers.length,
        quotes: quotes.length,
        invoices: invoices.length,
      },
    };
  }
  async assign(dto: FinanceAssignmentDto, user: AuthUser) {
    const organizationId = this.organization(user);
    const unitIds = new Set<number>();
    (dto.customers ?? []).forEach((x) =>
      x.businessUnitIds.forEach((id) => unitIds.add(id)),
    );
    (dto.quotes ?? []).forEach((x) => unitIds.add(x.businessUnitId));
    (dto.invoices ?? []).forEach((x) => unitIds.add(x.businessUnitId));
    const units = await this.prisma.businessUnit.findMany({
      where: { organizationId, id: { in: [...unitIds] }, status: 'ACTIVE' },
      select: { id: true },
    });
    if (units.length !== unitIds.size)
      throw new BadRequestException(
        'All business units must belong to the organization',
      );
    await this.prisma.$transaction(async (tx) => {
      for (const item of dto.customers ?? []) {
        if (item.businessUnitIds.length === 0)
          throw new BadRequestException(
            'A customer must have at least one business unit',
          );
        const customer = await tx.customer.findFirst({
          where: { id: item.customerId, organizationId, deletedAt: null },
          select: { id: true },
        });
        if (!customer)
          throw new BadRequestException(
            'Customer not found in this organization',
          );
        await tx.customerBusinessUnit.createMany({
          data: item.businessUnitIds.map((businessUnitId) => ({
            customerId: item.customerId,
            businessUnitId,
            organizationId,
          })),
          skipDuplicates: true,
        });
      }
      for (const item of dto.quotes ?? []) {
        const quote = await tx.quote.findFirst({
          where: { id: item.documentId, organizationId, deletedAt: null },
          select: { id: true, customerId: true },
        });
        if (!quote)
          throw new BadRequestException('Quote not found in this organization');
        if (quote.customerId) {
          const link = await tx.customerBusinessUnit.findUnique({
            where: {
              customerId_businessUnitId: {
                customerId: quote.customerId,
                businessUnitId: item.businessUnitId,
              },
            },
          });
          if (!link)
            throw new BadRequestException(
              'Quote unit must be assigned to its customer',
            );
        }
        await tx.quote.update({
          where: { id: item.documentId },
          data: { businessUnitId: item.businessUnitId },
        });
      }
      for (const item of dto.invoices ?? []) {
        const invoice = await tx.invoice.findFirst({
          where: { id: item.documentId, organizationId, deletedAt: null },
          select: { id: true, customerId: true },
        });
        if (!invoice)
          throw new BadRequestException(
            'Invoice not found in this organization',
          );
        if (invoice.customerId) {
          const link = await tx.customerBusinessUnit.findUnique({
            where: {
              customerId_businessUnitId: {
                customerId: invoice.customerId,
                businessUnitId: item.businessUnitId,
              },
            },
          });
          if (!link)
            throw new BadRequestException(
              'Invoice unit must be assigned to its customer',
            );
        }
        await tx.invoice.update({
          where: { id: item.documentId },
          data: { businessUnitId: item.businessUnitId },
        });
      }
    });
    await this.audit.logCustomAction(
      {
        organizationId,
        userId: user.userId,
        module: 'FINANCE_ASSIGNMENT',
        entityType: 'FinanceAssignment',
        action: 'BULK_ASSIGN',
        description: 'Finance records assigned to business units',
      },
      user,
    );
    return this.unassigned(user);
  }
}
