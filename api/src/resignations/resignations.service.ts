import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ResignationStatus, Role } from '@prisma/client';
import type { AuthUser } from '../common/types/auth';
import { PrismaService } from '../prisma/prisma.service';
import { CreateResignationDto } from './dto/create-resignation.dto';
import { ApproveResignationDto } from './dto/review-resignation.dto';

const ACTIVE_STATUSES: ResignationStatus[] = [
  ResignationStatus.SUBMITTED,
  ResignationStatus.APPROVED,
  ResignationStatus.OFFBOARDING_SCHEDULED,
];

@Injectable()
export class ResignationsService {
  constructor(private readonly prisma: PrismaService) {}

  private organizationId(user: AuthUser): number {
    if (!user.organizationId)
      throw new ForbiddenException('An organization is required');
    return user.organizationId;
  }

  async create(dto: CreateResignationDto, user: AuthUser) {
    if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException(
        'Administrators cannot submit resignation requests',
      );
    }
    if (!user.employeeId)
      throw new BadRequestException(
        'Your account is not linked to an employee profile',
      );

    const resignationDate = new Date(dto.resignationDate);
    const proposedLastWorkingDate = new Date(dto.proposedLastWorkingDate);
    if (proposedLastWorkingDate < resignationDate) {
      throw new BadRequestException(
        'Proposed last working date cannot be before the resignation date',
      );
    }
    const organizationId = this.organizationId(user);
    const employee = await this.prisma.employee.findFirst({
      where: { id: user.employeeId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException('Employee profile not found');
    const existing = await this.prisma.resignation.findFirst({
      where: { employeeId: employee.id, status: { in: ACTIVE_STATUSES } },
      select: { id: true },
    });
    if (existing)
      throw new BadRequestException(
        'You already have an active resignation request',
      );

    return this.prisma.resignation.create({
      data: {
        employeeId: employee.id,
        organizationId,
        resignationDate,
        proposedLastWorkingDate,
        reason: dto.reason.trim(),
        remarks: dto.remarks?.trim() || null,
        submittedByUserId: user.id,
      },
      include: this.include(),
    });
  }

  findAll(user: AuthUser) {
    const organizationId = this.organizationId(user);
    const reviewer =
      user.role === Role.HR ||
      user.role === Role.ADMIN ||
      user.role === Role.SUPER_ADMIN;
    return this.prisma.resignation.findMany({
      where: {
        organizationId,
        ...(reviewer ? {} : { employeeId: user.employeeId ?? -1 }),
      },
      include: this.include(),
      orderBy: { createdAt: 'desc' },
    });
  }

  async approve(id: number, dto: ApproveResignationDto, user: AuthUser) {
    const resignation = await this.getReviewable(id, user);
    const confirmed = new Date(dto.confirmedLastWorkingDate);
    if (confirmed < resignation.resignationDate) {
      throw new BadRequestException(
        'Confirmed last working date cannot be before the resignation date',
      );
    }
    if (dto.handoverEmployeeId === resignation.employeeId) {
      throw new BadRequestException(
        'Handover employee must be different from the resigning employee',
      );
    }
    if (dto.handoverEmployeeId)
      await this.assertHandoverEmployee(
        dto.handoverEmployeeId,
        resignation.organizationId,
      );

    const dueNow =
      dto.disableAccessImmediately === true || confirmed <= new Date();
    await this.prisma.resignation.update({
      where: { id },
      data: {
        confirmedLastWorkingDate: confirmed,
        reviewedByUserId: user.id,
        reviewedAt: new Date(),
        status: dueNow
          ? ResignationStatus.APPROVED
          : ResignationStatus.OFFBOARDING_SCHEDULED,
      },
    });
    if (dueNow)
      return this.completeOffboarding(id, user, dto.handoverEmployeeId, true);
    return this.prisma.resignation.findUniqueOrThrow({
      where: { id },
      include: this.include(),
    });
  }

  async reject(id: number, reason: string, user: AuthUser) {
    await this.getReviewable(id, user);
    return this.prisma.resignation.update({
      where: { id },
      data: {
        status: ResignationStatus.REJECTED,
        rejectionReason: reason.trim(),
        reviewedByUserId: user.id,
        reviewedAt: new Date(),
      },
      include: this.include(),
    });
  }

  async withdraw(id: number, user: AuthUser) {
    const resignation = await this.prisma.resignation.findFirst({
      where: {
        id,
        organizationId: this.organizationId(user),
        employeeId: user.employeeId ?? -1,
      },
    });
    if (!resignation)
      throw new NotFoundException('Resignation request not found');
    if (resignation.status !== ResignationStatus.SUBMITTED) {
      throw new BadRequestException(
        'Only submitted resignation requests can be withdrawn',
      );
    }
    return this.prisma.resignation.update({
      where: { id },
      data: { status: ResignationStatus.WITHDRAWN },
      include: this.include(),
    });
  }

  async completeOffboarding(
    id: number,
    user: AuthUser,
    handoverEmployeeId?: number,
    fromApproval = false,
  ) {
    const organizationId = this.organizationId(user);
    const resignation = await this.prisma.resignation.findFirst({
      where: { id, organizationId },
      include: { employee: { include: { user: true } } },
    });
    if (!resignation)
      throw new NotFoundException('Resignation request not found');
    if (
      resignation.status !== ResignationStatus.APPROVED &&
      resignation.status !== ResignationStatus.OFFBOARDING_SCHEDULED
    ) {
      throw new BadRequestException(
        'Resignation must be approved before offboarding',
      );
    }
    if (
      !fromApproval &&
      resignation.confirmedLastWorkingDate &&
      resignation.confirmedLastWorkingDate > new Date()
    ) {
      throw new BadRequestException(
        'The confirmed last working date has not been reached',
      );
    }
    if (handoverEmployeeId)
      await this.assertHandoverEmployee(handoverEmployeeId, organizationId);
    const userId = resignation.employee.user?.id ?? null;
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const sessions = await tx.attendanceSession.updateMany({
        where: { employeeId: resignation.employeeId, endedAt: null },
        data: { endedAt: now, checkoutSource: 'AUTO' },
      });
      await tx.attendanceSessionBreak.updateMany({
        where: {
          attendanceSession: { employeeId: resignation.employeeId },
          endedAt: null,
        },
        data: { endedAt: now },
      });
      const shifts = await tx.employeeShiftAssignment.updateMany({
        where: { employeeId: resignation.employeeId, effectiveTo: null },
        data: { effectiveTo: resignation.confirmedLastWorkingDate ?? now },
      });
      const memberships = await tx.projectMember.deleteMany({
        where: { employeeId: resignation.employeeId },
      });
      const tasks = await tx.task.updateMany({
        where: {
          assignedToId: resignation.employeeId,
          deletedAt: null,
          status: { notIn: ['COMPLETED', 'APPROVED', 'CANCELLED'] },
        },
        data: { assignedToId: handoverEmployeeId ?? null },
      });
      const leads = await tx.lead.updateMany({
        where: { assignedToId: resignation.employeeId, deletedAt: null },
        data: { assignedToId: handoverEmployeeId ?? null },
      });
      const deals = await tx.deal.updateMany({
        where: { assignedToId: resignation.employeeId, deletedAt: null },
        data: { assignedToId: handoverEmployeeId ?? null },
      });
      let shootAssignments = { count: 0 };
      if (userId) {
        shootAssignments = await tx.taskCrewAssignment.deleteMany({
          where: { userId },
        });
        await tx.task.updateMany({
          where: {
            assignedToUserId: userId,
            deletedAt: null,
            status: { notIn: ['COMPLETED', 'APPROVED', 'CANCELLED'] },
          },
          data: { assignedToUserId: null },
        });
        await tx.userReportingManager.deleteMany({
          where: { OR: [{ employeeId: userId }, { managerId: userId }] },
        });
        await tx.authSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.user.update({
          where: { id: userId },
          data: { isActive: false, refreshToken: null, managerId: null },
        });
      }
      await tx.employee.update({
        where: { id: resignation.employeeId },
        data: {
          status: 'RESIGNED',
          exitDate: resignation.confirmedLastWorkingDate ?? now,
          shiftId: null,
          assignedProjects: { set: [] },
        },
      });
      return {
        closedAttendanceSessions: sessions.count,
        endedShiftAssignments: shifts.count,
        removedProjectMemberships: memberships.count,
        reassignedTasks: tasks.count,
        reassignedLeads: leads.count,
        reassignedDeals: deals.count,
        removedShootAssignments: shootAssignments.count,
        accessRevoked: Boolean(userId),
      };
    });

    return this.prisma.resignation.update({
      where: { id },
      data: {
        status: ResignationStatus.COMPLETED,
        completedAt: now,
        offboardingSummary: result,
      },
      include: this.include(),
    });
  }

  private async getReviewable(id: number, user: AuthUser) {
    const resignation = await this.prisma.resignation.findFirst({
      where: { id, organizationId: this.organizationId(user) },
    });
    if (!resignation)
      throw new NotFoundException('Resignation request not found');
    if (resignation.status !== ResignationStatus.SUBMITTED)
      throw new BadRequestException(
        'This resignation has already been reviewed',
      );
    return resignation;
  }

  private async assertHandoverEmployee(
    employeeId: number,
    organizationId: number,
  ) {
    const employee = await this.prisma.employee.findFirst({
      where: {
        id: employeeId,
        organizationId,
        deletedAt: null,
        status: { not: 'RESIGNED' },
      },
      select: { id: true },
    });
    if (!employee)
      throw new BadRequestException(
        'Handover employee is not active in this organization',
      );
  }

  private include() {
    return {
      employee: {
        select: { id: true, name: true, department: true, designation: true },
      },
      submittedBy: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, name: true } },
    } as const;
  }
}
