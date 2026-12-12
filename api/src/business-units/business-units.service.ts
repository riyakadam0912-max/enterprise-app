import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { BusinessUnitStatus, Prisma } from '@prisma/client';
import type { AuthUser } from '../common/types/auth';
import { Role } from '../common/enums/role.enum';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBusinessUnitDto } from './dto/create-business-unit.dto';
import { UpdateBusinessUnitDto } from './dto/update-business-unit.dto';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { BusinessUnitProfileDto } from './dto/business-unit-profile.dto';

export type BusinessUnitScope = {
  organizationId: number;
  allUnits: boolean;
  unitIds: number[];
  assignedUnitId: number | null;
};

type ScopedRequestContext = {
  businessUnitId?: number | null;
  allBusinessUnits?: boolean;
};

const businessUnitInclude = {
  parent: { select: { id: true, name: true, code: true } },
  children: { select: { id: true, name: true, code: true, status: true } },
  _count: { select: { users: true, employees: true, children: true } },
} satisfies Prisma.BusinessUnitInclude;

const organizationWideRoles = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.HR,
  Role.COMPLIANCE_MANAGER,
];

@Injectable()
export class BusinessUnitsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly auditLogsService?: AuditLogsService,
  ) {}

  private isPlatformAdmin(user: AuthUser) {
    return (
      user.role === Role.SUPER_ADMIN ||
      user.isPlatformAdmin === true ||
      user.isSuperAdmin === true ||
      user.roles.includes(Role.SUPER_ADMIN)
    );
  }

  private isOrganizationWideBUAdmin(user: AuthUser): boolean {
    return this.isWideScopedRole(user);
  }

  private async getActiveAdministratorUnitIds(
    user: AuthUser,
    organizationId: number,
  ): Promise<number[]> {
    const assignments = await this.prisma.businessUnitAdmin.findMany({
      where: { userId: user.userId, organizationId },
      select: { businessUnitId: true },
    });
    if (assignments.length === 0) return [];

    const activeUnits = await this.prisma.businessUnit.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        id: { in: assignments.map((assignment) => assignment.businessUnitId) },
      },
      select: { id: true },
    });
    return (activeUnits ?? []).map((unit) => unit.id);
  }

  private async assertCanManageBusinessUnits(
    user: AuthUser,
    organizationId: number,
  ): Promise<void> {
    const organizationManagementRoles = new Set<string>([
      Role.SUPER_ADMIN,
      Role.ADMIN,
      Role.HR,
    ]);
    if (
      user.isPlatformAdmin === true ||
      user.isSuperAdmin === true ||
      organizationManagementRoles.has(user.role) ||
      user.roles.some((role) => organizationManagementRoles.has(role))
    ) {
      return;
    }

    if (
      (await this.getActiveAdministratorUnitIds(user, organizationId))
        .length === 0
    ) {
      throw new ForbiddenException(
        'Only organization administrators and active Business Unit administrators can manage Business Units',
      );
    }
  }

  private async resolveOrganizationId(
    requestedOrganizationId: number,
    user: AuthUser,
  ) {
    if (
      !Number.isInteger(requestedOrganizationId) ||
      requestedOrganizationId < 1
    ) {
      throw new ForbiddenException('A valid organization is required');
    }

    if (
      !this.isPlatformAdmin(user) &&
      user.organizationId !== requestedOrganizationId
    ) {
      throw new ForbiddenException('Organization access denied');
    }

    const organization = await this.prisma.organization.findFirst({
      where: { id: requestedOrganizationId, deletedAt: null },
      select: { id: true },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    return organization.id;
  }

  private async getUnit(id: number, organizationId: number) {
    const unit = await this.prisma.businessUnit.findFirst({
      where: { id, organizationId },
      include: businessUnitInclude,
    });
    if (!unit) {
      throw new NotFoundException('Business Unit not found');
    }
    return unit;
  }

  private async validateParent(
    parentId: number | null | undefined,
    organizationId: number,
    currentId?: number,
  ) {
    if (parentId == null) return;
    if (currentId != null && parentId === currentId) {
      throw new ConflictException('A Business Unit cannot be its own parent');
    }

    const parent = await this.prisma.businessUnit.findFirst({
      where: { id: parentId, organizationId },
      select: { id: true, parentId: true },
    });
    if (!parent) {
      throw new NotFoundException('Parent Business Unit not found');
    }

    const seen = new Set<number>(currentId == null ? [] : [currentId]);
    let ancestor: { id: number; parentId: number | null } | null = parent;
    while (ancestor) {
      if (seen.has(ancestor.id)) {
        throw new ConflictException(
          'Business Unit hierarchy cannot contain a cycle',
        );
      }
      seen.add(ancestor.id);
      ancestor =
        ancestor.parentId == null
          ? null
          : await this.prisma.businessUnit.findFirst({
              where: { id: ancestor.parentId, organizationId },
              select: { id: true, parentId: true },
            });
    }
  }

  async list(organizationId: number, user: AuthUser) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    return this.prisma.businessUnit.findMany({
      where: { organizationId: scopedOrganizationId },
      include: businessUnitInclude,
      orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
    });
  }

  async listAdministrators(
    businessUnitId: number,
    organizationId: number,
    user: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    await this.getUnit(businessUnitId, scopedOrganizationId);
    return this.prisma.businessUnitAdmin.findMany({
      where: { businessUnitId, organizationId: scopedOrganizationId },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listAdministratorCandidates(
    businessUnitId: number,
    organizationId: number,
    user: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    await this.getUnit(businessUnitId, scopedOrganizationId);
    return this.prisma.user.findMany({
      where: {
        organizationId: scopedOrganizationId,
        isActive: true,
        deletedAt: null,
        role: {
          notIn: organizationWideRoles,
        },
        userRoles: {
          none: {
            role: { name: { in: organizationWideRoles } },
          },
        },
        businessUnitAdminAssignments: {
          none: { businessUnitId, organizationId: scopedOrganizationId },
        },
      },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    });
  }

  async assignAdministrator(
    businessUnitId: number,
    organizationId: number,
    userId: number,
    actor: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      actor,
    );
    await this.assertCanManageBusinessUnits(actor, scopedOrganizationId);
    const businessUnit = await this.prisma.businessUnit.findFirst({
      where: {
        id: businessUnitId,
        organizationId: scopedOrganizationId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (!businessUnit) {
      throw new NotFoundException('Active Business Unit not found');
    }
    const targetUser = await this.prisma.user.findFirst({
      where: {
        id: userId,
        organizationId: scopedOrganizationId,
        deletedAt: null,
      },
      select: {
        id: true,
        role: true,
        isActive: true,
        userRoles: { select: { role: { select: { name: true } } } },
      },
    });
    if (!targetUser) {
      throw new NotFoundException('User not found in this organization');
    }
    if (!targetUser.isActive) {
      throw new ForbiddenException(
        'Only active users can administer a Business Unit',
      );
    }
    const targetRoles = new Set([
      targetUser.role,
      ...(targetUser.userRoles ?? []).map((assignment) => assignment.role.name),
    ]);
    if (organizationWideRoles.some((role) => targetRoles.has(role))) {
      throw new ForbiddenException(
        'Organization-wide roles cannot be assigned as scoped Business Unit administrators',
      );
    }
    const assignment = await this.prisma.businessUnitAdmin.upsert({
      where: { userId_businessUnitId: { userId, businessUnitId } },
      create: {
        userId,
        businessUnitId,
        organizationId: scopedOrganizationId,
      },
      update: {},
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    });
    await this.auditLogsService?.logCreate(
      {
        userId: actor.userId,
        userName: actor.name,
        userRole: actor.role,
        module: 'Business Units',
        entityType: 'BusinessUnit',
        entityId: businessUnitId,
        action: 'BUSINESS_UNIT_ADMIN_ASSIGNED',
        description: `Assigned user ${userId} as administrator of Business Unit ${businessUnitId}`,
        status: 'SUCCESS',
      },
      actor,
    );
    return assignment;
  }

  async removeAdministrator(
    businessUnitId: number,
    organizationId: number,
    userId: number,
    actor: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      actor,
    );
    await this.assertCanManageBusinessUnits(actor, scopedOrganizationId);
    await this.getUnit(businessUnitId, scopedOrganizationId);
    const result = await this.prisma.businessUnitAdmin.deleteMany({
      where: {
        userId,
        businessUnitId,
        organizationId: scopedOrganizationId,
      },
    });
    if (result.count === 0) {
      throw new NotFoundException(
        'Business Unit administrator assignment not found',
      );
    }
    await this.auditLogsService?.logCreate(
      {
        userId: actor.userId,
        userName: actor.name,
        userRole: actor.role,
        module: 'Business Units',
        entityType: 'BusinessUnit',
        entityId: businessUnitId,
        action: 'BUSINESS_UNIT_ADMIN_REVOKED',
        description: `Revoked user ${userId} as administrator of Business Unit ${businessUnitId}`,
        status: 'SUCCESS',
      },
      actor,
    );
    return { success: true };
  }

  async create(
    organizationId: number,
    dto: CreateBusinessUnitDto,
    user: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    await this.validateParent(dto.parentId, scopedOrganizationId);

    try {
      return await this.prisma.businessUnit.create({
        data: {
          organizationId: scopedOrganizationId,
          parentId: dto.parentId ?? null,
          name: dto.name.trim(),
          code: dto.code.trim().toUpperCase(),
          description: dto.description?.trim() || null,
          type: dto.type?.trim() || null,
          status: (dto.status ?? 'ACTIVE') as BusinessUnitStatus,
        },
        include: businessUnitInclude,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A Business Unit with this code already exists in the organization',
        );
      }
      throw error;
    }
  }

  async get(id: number, organizationId: number, user: AuthUser) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    return this.getUnit(id, scopedOrganizationId);
  }

  async update(
    id: number,
    organizationId: number,
    dto: UpdateBusinessUnitDto,
    user: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    const existing = await this.getUnit(id, scopedOrganizationId);
    await this.validateParent(dto.parentId, scopedOrganizationId, existing.id);

    try {
      return await this.prisma.businessUnit.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          code: dto.code?.trim().toUpperCase(),
          description:
            dto.description === undefined
              ? undefined
              : dto.description.trim() || null,
          type: dto.type === undefined ? undefined : dto.type.trim() || null,
          status: dto.status as BusinessUnitStatus | undefined,
          parentId: dto.parentId === undefined ? undefined : dto.parentId,
        },
        include: businessUnitInclude,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A Business Unit with this code already exists in the organization',
        );
      }
      throw error;
    }
  }

  async getProfile(id: number, organizationId: number, user: AuthUser) {
    return this.get(id, organizationId, user);
  }

  async updateProfile(
    id: number,
    organizationId: number,
    dto: BusinessUnitProfileDto,
    user: AuthUser,
  ) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    const groupRoles = new Set<Role>([Role.ADMIN, Role.SUPER_ADMIN]);
    if (
      !groupRoles.has(user.role) &&
      !user.roles.some((role) => groupRoles.has(role as Role))
    ) {
      throw new ForbiddenException(
        'Only group admins can update unit profiles',
      );
    }
    await this.getUnit(id, scopedOrganizationId);
    const allowed = (process.env.GMAIL_ALLOWED_SENDERS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
    if (dto.senderEmail && !allowed.includes(dto.senderEmail.toLowerCase())) {
      throw new BadRequestException(
        'Sender email is not in GMAIL_ALLOWED_SENDERS',
      );
    }
    return this.prisma.businessUnit.update({
      where: { id },
      data: {
        legalName: dto.legalName,
        logoUrl: dto.logoUrl,
        gstin: dto.gstin,
        pan: dto.pan,
        addressLines: dto.addressLines,
        phone: dto.phone,
        website: dto.website,
        bankDetails: dto.bankDetails as Prisma.InputJsonValue,
        upiId: dto.upiId,
        senderEmail: dto.senderEmail?.toLowerCase(),
        senderName: dto.senderName,
        emailSignature: dto.emailSignature,
        defaultEmailMessage: dto.defaultEmailMessage,
        defaultWhatsappMessage: dto.defaultWhatsappMessage,
      },
      include: businessUnitInclude,
    });
  }

  async remove(id: number, organizationId: number, user: AuthUser) {
    const scopedOrganizationId = await this.resolveOrganizationId(
      organizationId,
      user,
    );
    await this.assertCanManageBusinessUnits(user, scopedOrganizationId);
    const existing = await this.getUnit(id, scopedOrganizationId);
    const childCount = await this.prisma.businessUnit.count({
      where: { organizationId: scopedOrganizationId, parentId: existing.id },
    });
    if (childCount > 0) {
      throw new ConflictException(
        'Move or remove child Business Units before deleting this unit',
      );
    }

    await this.prisma.businessUnit.delete({
      where: { id },
    });
    return { success: true, message: 'Business Unit deleted successfully' };
  }

  async getAccessibleBusinessUnitsForUser(
    user: AuthUser,
    scopedOrganizationId: number,
  ): Promise<{
    units: Array<{
      id: number;
      name: string;
      code: string;
      parentId: number | null;
      status: string;
    }>;
    canSelectAll: boolean;
    assignedUnitId: number | null;
    isBusinessUnitAdmin: boolean;
  }> {
    const orgId = await this.resolveOrganizationId(scopedOrganizationId, user);
    const assignedUnitId = this.resolveAssignedUnitId(user);
    const isBusinessUnitAdminForOrganization =
      (await this.getActiveAdministratorUnitIds(user, orgId)).length > 0;
    const hasBusinessUnitAdminAssignment =
      isBusinessUnitAdminForOrganization ||
      (
        await this.prisma.businessUnitAdmin.findMany({
          where: {
            userId: user.userId,
            businessUnit: { status: 'ACTIVE' },
            organization: { status: 'ACTIVE', deletedAt: null },
          },
          select: { organizationId: true },
        })
      ).length > 0;
    if (
      this.isOrganizationWideBUAdmin(user) ||
      isBusinessUnitAdminForOrganization
    ) {
      const allUnits = await this.prisma.businessUnit.findMany({
        where: { organizationId: orgId, status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          code: true,
          parentId: true,
          status: true,
        },
        orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
      });
      return {
        units: allUnits,
        canSelectAll: true,
        assignedUnitId,
        isBusinessUnitAdmin: hasBusinessUnitAdminAssignment,
      };
    }
    const scope = await this.resolveScope(
      { ...user, businessUnitId: null, allBusinessUnits: false },
      orgId,
    );
    const units = scope.unitIds.length
      ? await this.prisma.businessUnit.findMany({
          where: {
            organizationId: orgId,
            id: { in: scope.unitIds },
            status: 'ACTIVE',
          },
          select: {
            id: true,
            name: true,
            code: true,
            parentId: true,
            status: true,
          },
          orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
        })
      : [];
    return {
      units,
      canSelectAll: scope.unitIds.length > 1,
      assignedUnitId,
      isBusinessUnitAdmin: hasBusinessUnitAdminAssignment,
    };
  }

  async resolveUserScopedBusinessUnit(
    user: AuthUser,
    targetBusinessUnitId: number | null,
    scopedOrganizationId: number,
  ): Promise<{ businessUnitId: number | null; allBusinessUnits: boolean }> {
    const orgId = await this.resolveOrganizationId(scopedOrganizationId, user);
    const scope = await this.resolveScope(
      { ...user, businessUnitId: null, allBusinessUnits: false },
      orgId,
    );
    if (scope.allUnits) {
      if (targetBusinessUnitId == null) {
        return { businessUnitId: null, allBusinessUnits: true };
      }
      const bu = await this.prisma.businessUnit.findFirst({
        where: {
          id: targetBusinessUnitId,
          organizationId: orgId,
          status: 'ACTIVE' as any,
        },
        select: { id: true },
      });
      if (!bu) {
        throw new ForbiddenException(
          'Target Business Unit does not exist or is not accessible in this organization',
        );
      }
      return { businessUnitId: bu.id, allBusinessUnits: false };
    }
    if (targetBusinessUnitId == null) {
      return { businessUnitId: null, allBusinessUnits: false };
    }
    if (!scope.unitIds.includes(targetBusinessUnitId)) {
      throw new ForbiddenException(
        'You are not authorized to access the selected Business Unit',
      );
    }
    return { businessUnitId: targetBusinessUnitId, allBusinessUnits: false };
  }

  private isWideScopedRole(user: AuthUser): boolean {
    const wide = new Set<string>([
      Role.SUPER_ADMIN,
      Role.ADMIN,
      Role.HR,
      Role.COMPLIANCE_MANAGER,
    ]);
    if (user.isPlatformAdmin === true || user.isSuperAdmin === true)
      return true;
    if (user.role && wide.has(user.role as string)) return true;
    if (Array.isArray(user.roles) && user.roles.some((r) => wide.has(r)))
      return true;
    return false;
  }

  private resolveAssignedUnitId(user: AuthUser): number | null {
    const directBU =
      typeof (user as any).employeeBusinessUnitId === 'number'
        ? (user as any).employeeBusinessUnitId
        : null;
    if (directBU != null) return directBU;
    const primaryBU =
      typeof (user as any).primaryBusinessUnitId === 'number'
        ? (user as any).primaryBusinessUnitId
        : null;
    if (primaryBU != null) return primaryBU;
    return null;
  }

  private async getAssignedBusinessUnitRoots(
    user: AuthUser,
    organizationId: number,
  ): Promise<number[]> {
    const assignments = await this.prisma.businessUnitAdmin.findMany({
      where: { userId: user.userId, organizationId },
      select: { businessUnitId: true },
    });
    return Array.from(
      new Set([
        ...assignments.map((assignment) => assignment.businessUnitId),
        ...(this.resolveAssignedUnitId(user) == null
          ? []
          : [this.resolveAssignedUnitId(user)!]),
      ]),
    );
  }

  private async collectDescendantIds(
    organizationId: number,
    rootIds: number[],
  ): Promise<number[]> {
    if (rootIds.length === 0) return [];
    const included = new Set<number>(rootIds);
    const queue = [...rootIds];
    while (queue.length > 0) {
      const parentId = queue.shift()!;
      const children = await this.prisma.businessUnit.findMany({
        where: {
          organizationId,
          parentId,
          status: 'ACTIVE' as BusinessUnitStatus,
        },
        select: { id: true },
      });
      for (const child of children) {
        if (!included.has(child.id)) {
          included.add(child.id);
          queue.push(child.id);
        }
      }
    }
    return Array.from(included);
  }

  private async resolveOrganization(
    user: AuthUser,
    explicitOrganizationId?: number,
  ): Promise<number> {
    const requested =
      typeof explicitOrganizationId === 'number'
        ? explicitOrganizationId
        : user.organizationId;
    if (requested == null || !Number.isInteger(requested) || requested < 1) {
      throw new ForbiddenException('A valid organization is required');
    }
    if (!this.isPlatformAdmin(user) && user.organizationId !== requested) {
      throw new ForbiddenException('Organization access denied');
    }
    const org = await this.prisma.organization.findFirst({
      where: { id: requested, deletedAt: null },
      select: { id: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org.id;
  }

  async resolveScope(
    user: AuthUser & ScopedRequestContext,
    explicitOrganizationId?: number,
  ): Promise<BusinessUnitScope> {
    const organizationId = await this.resolveOrganization(
      user,
      explicitOrganizationId,
    );
    const wideScoped = this.isWideScopedRole(user);
    const assignedUnitId = this.resolveAssignedUnitId(user);

    if (wideScoped) {
      const contextSingleBU =
        user.allBusinessUnits === false &&
        typeof user.businessUnitId === 'number'
          ? user.businessUnitId
          : null;
      if (contextSingleBU != null) {
        const valid = await this.prisma.businessUnit.findFirst({
          where: {
            id: contextSingleBU,
            organizationId,
            status: 'ACTIVE' as BusinessUnitStatus,
          },
          select: { id: true },
        });
        if (!valid) {
          throw new ForbiddenException(
            'Selected Business Unit is not available in this organization',
          );
        }
        const ids = await this.collectDescendantIds(organizationId, [
          contextSingleBU,
        ]);
        return {
          organizationId,
          allUnits: false,
          unitIds: ids,
          assignedUnitId,
        };
      }
      return { organizationId, allUnits: true, unitIds: [], assignedUnitId };
    }

    const administratorUnitIds = await this.getActiveAdministratorUnitIds(
      user,
      organizationId,
    );
    if (administratorUnitIds.length > 0) {
      if (
        user.allBusinessUnits === false &&
        typeof user.businessUnitId === 'number'
      ) {
        const selected = await this.prisma.businessUnit.findFirst({
          where: {
            id: user.businessUnitId,
            organizationId,
            status: 'ACTIVE' as BusinessUnitStatus,
          },
          select: { id: true },
        });
        if (!selected) {
          throw new ForbiddenException(
            'Selected Business Unit is not available in this organization',
          );
        }
        return {
          organizationId,
          allUnits: false,
          unitIds: await this.collectDescendantIds(organizationId, [
            selected.id,
          ]),
          assignedUnitId,
        };
      }
      return { organizationId, allUnits: true, unitIds: [], assignedUnitId };
    }

    const roots = await this.getAssignedBusinessUnitRoots(user, organizationId);
    const validRoots = roots.length
      ? await this.prisma.businessUnit.findMany({
          where: {
            organizationId,
            id: { in: roots },
            status: 'ACTIVE' as BusinessUnitStatus,
          },
          select: { id: true },
        })
      : [];
    if (validRoots.length === 0) {
      return {
        organizationId,
        allUnits: false,
        unitIds: [],
        assignedUnitId: null,
      };
    }

    const authorized = await this.collectDescendantIds(
      organizationId,
      validRoots.map((unit) => unit.id),
    );
    if (
      user.allBusinessUnits === false &&
      typeof user.businessUnitId === 'number'
    ) {
      if (!authorized.includes(user.businessUnitId)) {
        throw new ForbiddenException(
          'You are not authorized to access the selected Business Unit',
        );
      }
      const narrowed = await this.collectDescendantIds(organizationId, [
        user.businessUnitId,
      ]);
      return {
        organizationId,
        allUnits: false,
        unitIds: narrowed,
        assignedUnitId,
      };
    }
    return {
      organizationId,
      allUnits: false,
      unitIds: authorized,
      assignedUnitId,
    };
  }

  buildDirectBUWhere(scope: BusinessUnitScope): {
    organizationId: number;
    businessUnitId?: number | { in: number[] };
  } {
    const base: {
      organizationId: number;
      businessUnitId?: number | { in: number[] };
    } = { organizationId: scope.organizationId };
    if (scope.allUnits) return base;
    if (scope.unitIds.length === 0) {
      base.businessUnitId = -1 as any;
      return base;
    }
    base.businessUnitId = { in: scope.unitIds };
    return base;
  }

  buildEmployeeBUWhere(scope: BusinessUnitScope): Prisma.EmployeeWhereInput {
    const base: Prisma.EmployeeWhereInput = {
      organizationId: scope.organizationId,
      deletedAt: null,
    };
    if (scope.allUnits) return base;
    if (scope.unitIds.length === 0) {
      return { ...base, id: -1 };
    }
    return { ...base, businessUnitId: { in: scope.unitIds } };
  }

  buildEmployeeJoinedWhere(
    scope: BusinessUnitScope,
    _employeeRelationAlias?: string,
  ): Prisma.EmployeeWhereInput {
    return this.buildEmployeeBUWhere(scope);
  }

  async getEmployeeScopeFilterIds(
    scope: BusinessUnitScope,
  ): Promise<number[] | null> {
    if (scope.allUnits) return null;
    if (scope.unitIds.length === 0) return [-1];
    const employees = await this.prisma.employee.findMany({
      where: {
        organizationId: scope.organizationId,
        deletedAt: null,
        businessUnitId: { in: scope.unitIds },
      },
      select: { id: true },
    });
    return employees.map((e) => e.id);
  }

  async assertRecordAccessible(
    scope: BusinessUnitScope,
    recordBU: number | null | undefined,
    resourceName = 'record',
  ): Promise<void> {
    if (scope.allUnits) return;
    if (recordBU == null) {
      throw new ForbiddenException(
        `You are not authorized to access this ${resourceName}`,
      );
    }
    if (!scope.unitIds.includes(recordBU)) {
      throw new ForbiddenException(
        `You are not authorized to access this ${resourceName}`,
      );
    }
  }
}
