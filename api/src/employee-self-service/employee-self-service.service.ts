import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { AttendanceCheckoutSource, type Prisma } from '@prisma/client';
import type { AuthUser } from '../common/types/auth';
import { PrismaService } from '../prisma/prisma.service';
import { ApplyLeaveDto } from './dto/apply-leave.dto';
import { SubmitExpenseDto } from './dto/submit-expense.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  attendanceDateFromKey,
  attendanceStatusForWorkedHours,
  calculateLateMinutesInTimezone,
  dateKeyInTimezone,
} from '../attendance/attendance-time.utils';
import { LeaveRequestsService } from '../leave-requests/leave-requests.service';
import { LeaveEntitlementsService } from '../leave-requests/leave-entitlements.service';
import { TasksService } from '../tasks/tasks.service';
import { calculateNetWorkingHours } from '../attendance/attendance-work-time.utils';
import { AttendanceService } from '../attendance/attendance.service';

@Injectable()
export class EmployeeSelfServiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leaveRequestsService: LeaveRequestsService,
    private readonly leaveEntitlementsService: LeaveEntitlementsService,
    private readonly tasksService: TasksService,
    private readonly attendanceService: AttendanceService,
  ) {}

  private async resolveOrganizationId(user: AuthUser): Promise<number> {
    if (
      typeof user.organizationId === 'number' &&
      Number.isInteger(user.organizationId) &&
      user.organizationId > 0
    ) {
      return user.organizationId;
    }
    const userId = user.userId ?? user.id;
    if (!userId) {
      throw new BadRequestException('User has no associated organization');
    }
    const userRow = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { organizationId: true },
    });
    if (!userRow) {
      throw new BadRequestException('User has no associated organization');
    }
    const organizationId = userRow.organizationId;
    if (
      typeof organizationId !== 'number' ||
      !Number.isInteger(organizationId) ||
      organizationId <= 0
    ) {
      throw new BadRequestException('User has no associated organization');
    }
    return organizationId;
  }

  /**
   * Helper method to resolve employeeId from user context
   * Handles cases where user.employeeId is null by looking up employee by email
   */
  private async resolveEmployeeId(user: AuthUser): Promise<number> {
    const organizationId = await this.resolveOrganizationId(user);

    if (user.employeeId != null) {
      const employee = await this.prisma.employee.findFirst({
        where: {
          id: user.employeeId,
          organizationId,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (employee) {
        return employee.id;
      }
    }

    if (user.email) {
      const employee = await this.prisma.employee.findFirst({
        where: {
          email: user.email,
          organizationId,
          deletedAt: null,
        },
        orderBy: { id: 'asc' },
        select: { id: true },
      });

      if (employee) {
        await this.prisma.user.update({
          where: { id: user.userId || user.id },
          data: { employeeId: employee.id },
        });

        return employee.id;
      }
    }

    throw new NotFoundException(
      'No active employee record was found for your account in this organization. Please contact HR to set up your employee profile.',
    );
  }

  /**
   * ATTENDANCE OPERATIONS
   */

  async checkIn(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const organizationId = await this.resolveOrganizationId(user);
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const timezone = organization?.timezone ?? 'UTC';
    const now = new Date();
    const today = attendanceDateFromKey(dateKeyInTimezone(now, timezone));
    const assignedShift = employee.shiftId
      ? await this.prisma.shift.findUnique({
          where: { id: employee.shiftId },
          select: {
            type: true,
            name: true,
            startTime: true,
            endTime: true,
            gracePeriodMinutes: true,
            weeklyHolidayDay: true,
          },
        })
      : null;
    if (assignedShift?.type === 'FLEXIBLE') {
      const attendance = await this.attendanceService.checkIn(
        {},
        { ...user, organizationId },
      );
      return {
        success: true,
        message: `Check-in recorded at ${now.toLocaleTimeString()}`,
        data: {
          checkIn: attendance.checkIn,
          lateMinutes: attendance.lateMinutes,
          shift: {
            name: assignedShift.name,
            startTime: assignedShift.startTime,
            endTime: assignedShift.endTime,
          },
        },
      };
    }

    // Check if already checked in today
    const existingAttendance = await this.prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId,
          date: today,
        },
      },
    });

    if (existingAttendance && existingAttendance.checkIn) {
      throw new BadRequestException('Already checked in today');
    }

    let lateMinutes = 0;
    let shift: {
      type: string;
      name: string | null;
      startTime: string | null;
      endTime: string | null;
      gracePeriodMinutes: number | null;
      weeklyHolidayDay: number;
    } | null = null;

    // Calculate late minutes if shift is assigned
    if (employee.shiftId) {
      shift = assignedShift;

      if (shift && shift.weeklyHolidayDay === today.getUTCDay()) {
        throw new BadRequestException('Today is the employee weekly holiday');
      }

      lateMinutes = calculateLateMinutesInTimezone(
        now,
        today.toISOString().slice(0, 10),
        shift,
        timezone,
      );
    }

    // Upsert attendance record
    const attendance = await this.prisma.attendance.upsert({
      where: {
        employeeId_date: {
          employeeId,
          date: today,
        },
      },
      update: {
        checkIn: now,
        lateMinutes,
        status: 'PRESENT',
        shiftId: employee.shiftId || undefined,
      },
      create: {
        organizationId,
        employeeId,
        date: today,
        checkIn: now,
        lateMinutes,
        status: 'PRESENT',
        shiftId: employee.shiftId || undefined,
      },
      include: {
        employee: true,
        shift: true,
      },
    });

    return {
      success: true,
      message: `Check-in recorded at ${now.toLocaleTimeString()}`,
      data: {
        checkIn: attendance.checkIn,
        lateMinutes: attendance.lateMinutes,
        shift:
          employee.shiftId && shift
            ? {
                name: shift.name,
                startTime: shift.startTime,
                endTime: shift.endTime,
              }
            : null,
      },
    };
  }

  async checkOut(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const organizationId = await this.resolveOrganizationId(user);
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const timezone = organization?.timezone ?? 'UTC';
    const now = new Date();
    const today = attendanceDateFromKey(dateKeyInTimezone(now, timezone));
    const assignedShift = employee.shiftId
      ? await this.prisma.shift.findUnique({
          where: { id: employee.shiftId },
          select: { type: true },
        })
      : null;
    if (assignedShift?.type === 'FLEXIBLE') {
      const attendance = await this.attendanceService.checkOut(
        {},
        { ...user, organizationId },
      );
      return {
        success: true,
        message: `Check-out recorded at ${now.toLocaleTimeString()}`,
        data: {
          checkIn: attendance.checkIn,
          checkOut: attendance.checkOut,
          workingHours: attendance.workingHours,
          overtimeHours: attendance.overtimeHours,
          late: attendance.lateMinutes > 0,
          lateMinutes: attendance.lateMinutes,
        },
      };
    }

    const attendance = await this.prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId,
          date: today,
        },
      },
      include: { shift: true, breaks: true },
    });

    if (!attendance) {
      throw new BadRequestException('No check-in record found for today');
    }

    if (!attendance.checkIn) {
      throw new BadRequestException('Cannot check out without checking in');
    }

    if (attendance.checkOut) {
      throw new BadRequestException('Already checked out today');
    }

    const checkInTime = new Date(attendance.checkIn);

    const breaks = attendance.breaks ?? [];
    const openBreak = breaks.find((item) => item.endedAt === null);
    const closedBreaks = breaks.map((item) => ({
      startedAt: item.startedAt,
      endedAt: item.endedAt ?? now,
    }));
    const workingHours = calculateNetWorkingHours(
      checkInTime,
      now,
      closedBreaks,
    );

    let overtimeHours = 0;
    const requiredHours = attendance.shift?.requiredHours || 8;
    const minPresentHours = attendance.shift?.minPresentHours ?? 5;
    const status = attendanceStatusForWorkedHours(
      workingHours,
      minPresentHours,
    );

    if (workingHours > requiredHours) {
      overtimeHours = parseFloat((workingHours - requiredHours).toFixed(2));
    }

    const updatedAttendance = await this.prisma.$transaction(async (tx) => {
      if (openBreak) {
        await tx.attendanceBreak.update({
          where: { id: openBreak.id },
          data: { endedAt: now },
        });
      }
      await this.tasksService.stopActiveTimerForEmployee(
        employeeId,
        organizationId,
        now,
        tx,
      );
      return tx.attendance.update({
        where: {
          employeeId_date: {
            employeeId,
            date: today,
          },
        },
        data: {
          checkOut: now,
          checkoutSource: AttendanceCheckoutSource.USER,
          checkoutActorId: user.userId ?? user.id,
          workingHours,
          overtimeHours,
          shortfallHours: parseFloat(
            Math.max(0, requiredHours - workingHours).toFixed(2),
          ),
          status,
        },
        include: {
          employee: true,
          shift: true,
        },
      });
    });

    return {
      success: true,
      message: `Check-out recorded at ${now.toLocaleTimeString()}`,
      data: {
        checkIn: updatedAttendance.checkIn,
        checkOut: updatedAttendance.checkOut,
        workingHours: updatedAttendance.workingHours,
        overtimeHours: updatedAttendance.overtimeHours,
        late: updatedAttendance.lateMinutes > 0,
        lateMinutes: updatedAttendance.lateMinutes,
      },
    };
  }

  async getMyAttendanceToday(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const organizationId = await this.resolveOrganizationId(user);
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const timezone = organization?.timezone ?? 'UTC';
    const today = attendanceDateFromKey(
      dateKeyInTimezone(new Date(), timezone),
    );

    const attendance = await this.prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId,
          date: today,
        },
      },
      include: {
        employee: { include: { shift: true } },
        shift: true,
      },
    });

    if (!attendance) {
      // Return not checked in status
      const employee = await this.prisma.employee.findUnique({
        where: { id: employeeId },
        include: { shift: true },
      });

      return {
        status: 'NOT_CHECKED_IN',
        checkIn: null,
        checkOut: null,
        workingHours: 0,
        isShootDay: false,
        shootDuration: null,
        shift: employee?.shift
          ? {
              name: employee.shift.name,
              startTime: employee.shift.startTime,
              endTime: employee.shift.endTime,
              requiredHours: employee.shift.requiredHours,
            }
          : null,
      };
    }

    return {
      status: attendance.checkOut ? 'CHECKED_OUT' : 'CHECKED_IN',
      checkIn: attendance.checkIn,
      checkOut: attendance.checkOut,
      workingHours: attendance.workingHours,
      isShootDay: attendance.isShootDay,
      shootDuration: attendance.shootDuration,
      lateMinutes: attendance.lateMinutes,
      overtimeHours: attendance.overtimeHours,
      shift: attendance.shift
        ? {
            name: attendance.shift.name,
            startTime: attendance.shift.startTime,
            endTime: attendance.shift.endTime,
            requiredHours: attendance.shift.requiredHours,
          }
        : null,
    };
  }

  async getMyAttendanceHistory(user: AuthUser, limit: number = 30) {
    const employeeId = await this.resolveEmployeeId(user);
    const attendances = await this.prisma.attendance.findMany({
      where: { employeeId },
      include: { shift: true },
      orderBy: { date: 'desc' },
      take: limit,
    });

    return attendances.map((att) => ({
      date: att.date,
      status: att.status,
      checkIn: att.checkIn,
      checkOut: att.checkOut,
      workingHours: att.workingHours,
      lateMinutes: att.lateMinutes,
      overtimeHours: att.overtimeHours,
      isShootDay: att.isShootDay,
      shootDuration: att.shootDuration,
      shift: att.shift
        ? {
            name: att.shift.name,
            startTime: att.shift.startTime,
            endTime: att.shift.endTime,
          }
        : null,
    }));
  }

  /**
   * LEAVE OPERATIONS
   */

  async applyLeave(user: AuthUser, dto: ApplyLeaveDto) {
    const employeeId = await this.resolveEmployeeId(user);
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);

    if (endDate < startDate) {
      throw new BadRequestException('End date cannot be before start date');
    }
    const requestType = dto.requestType ?? 'LEAVE';
    const duration =
      requestType === 'WORK_FROM_HOME'
        ? 'FULL_DAY'
        : (dto.duration ?? 'FULL_DAY');
    const organizationId = await this.resolveOrganizationId(user);
    const days = await this.leaveEntitlementsService.countScheduledLeaveDays(
      employeeId,
      organizationId,
      startDate,
      endDate,
      duration,
    );
    if (days <= 0) {
      throw new BadRequestException(
        'The selected dates contain no scheduled workdays',
      );
    }

    const leaveType =
      requestType === 'WORK_FROM_HOME'
        ? 'OTHER'
        : this.normalizeLeaveType(dto.leaveType);
    const leaveRequest = await this.leaveRequestsService.create(
      {
        requestType,
        startDate: dto.startDate,
        endDate: dto.endDate,
        duration,
        leaveType,
        reason: dto.reason,
        employeeId,
      },
      user,
    );

    return {
      success: true,
      message: `${requestType === 'WORK_FROM_HOME' ? 'Work-from-home' : 'Leave'} request submitted for ${days} day(s)`,
      data: {
        id: leaveRequest.id,
        requestType: leaveRequest.requestType,
        leaveType: leaveRequest.leaveType,
        startDate: leaveRequest.startDate,
        endDate: leaveRequest.endDate,
        duration: leaveRequest.duration,
        status: leaveRequest.status,
        days,
      },
    };
  }

  private normalizeLeaveType(leaveType: string) {
    const normalized = leaveType
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const aliases: Record<string, string> = {
      CASUAL: 'CASUAL',
      SICK: 'SICK',
      PAID: 'PAID',
      UNPAID: 'UNPAID',
      MATERNITY: 'MATERNITY',
      PATERNITY: 'PATERNITY',
      MEDICAL: 'MEDICAL',
      OTHER: 'OTHER',
      COMPENSATORY_OFF: 'COMP_OFF',
      COMPOFF: 'COMP_OFF',
      COMP_OFF: 'COMP_OFF',
    };
    const value = aliases[normalized];
    if (!value) {
      throw new BadRequestException('Unsupported leave type');
    }
    return value as ApplyLeaveDto['leaveType'];
  }

  async getMyLeaveBalance(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const organizationId = await this.resolveOrganizationId(user);
    return this.leaveEntitlementsService.getBalance(employeeId, organizationId);
  }

  async getMyLeaveHistory(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const organizationId = await this.resolveOrganizationId(user);
    const leaves = await this.prisma.leaveRequest.findMany({
      where: { employeeId, organizationId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(
      leaves.map(async (leave) => {
        const days =
          await this.leaveEntitlementsService.countScheduledLeaveDays(
            employeeId,
            organizationId,
            leave.startDate,
            leave.endDate,
            leave.duration,
          );
        return {
          id: leave.id,
          requestType: leave.requestType,
          leaveType: leave.leaveType,
          startDate: leave.startDate,
          endDate: leave.endDate,
          reason: leave.reason,
          status: leave.status,
          duration: leave.duration,
          days,
          appliedOn: leave.appliedOn,
        };
      }),
    );
  }

  /**
   * PAYSLIP OPERATIONS
   */

  async getMyPayslips(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const payslips = await this.prisma.payslip.findMany({
      where: { employeeId },
      include: { payrollEntry: true },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });

    return payslips.map((payslip) => ({
      id: payslip.id,
      month: payslip.month,
      year: payslip.year,
      grossEarnings: payslip.grossEarnings,
      netPay: payslip.netPay,
      status: payslip.payrollEntry.status,
      generatedAt: payslip.generatedAt,
      downloadedAt: payslip.downloadedAt,
    }));
  }

  async getPayslipDetails(payslipId: number, user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const payslip = await this.prisma.payslip.findUnique({
      where: { id: payslipId },
    });

    if (!payslip) {
      throw new NotFoundException('Payslip not found');
    }

    if (payslip.employeeId !== employeeId) {
      throw new UnauthorizedException('You can only view your own payslips');
    }

    return {
      month: payslip.month,
      year: payslip.year,
      earnings: {
        basic: payslip.basicSalary,
        hra: payslip.hra,
        allowances: payslip.allowances,
        bonus: payslip.bonus,
        overtime: payslip.overtime,
        reimbursements: payslip.reimbursements,
        total: payslip.grossEarnings,
      },
      deductions: {
        pf: payslip.pfDeduction,
        esi: payslip.esiDeduction,
        professionalTax: payslip.professionalTax,
        tds: payslip.tdsDeduction,
        lossOfPay: payslip.lossOfPay,
        lateMarkPenalty: payslip.lateMarkPenalty,
        other: payslip.otherDeductions,
        total: payslip.totalDeductions,
      },
      netPay: payslip.netPay,
      attendance: {
        workingDays: payslip.workingDays,
        presentDays: payslip.presentDays,
        absenceDays: payslip.absenceDays,
        paidLeave: payslip.paidLeaveTaken,
        unpaidLeave: payslip.unpaidLeaveTaken,
        lateCount: payslip.lateCount,
        overtimeHours: payslip.overtimeHours,
      },
      generatedAt: payslip.generatedAt,
    };
  }

  async getLastPayslip(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const lastPayslip = await this.prisma.payslip.findFirst({
      where: { employeeId },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      take: 1,
    });

    if (!lastPayslip) {
      return null;
    }

    return {
      id: lastPayslip.id,
      month: lastPayslip.month,
      year: lastPayslip.year,
      netPay: lastPayslip.netPay,
      generatedAt: lastPayslip.generatedAt,
    };
  }

  /**
   * EXPENSE OPERATIONS
   */

  async submitExpense(user: AuthUser, dto: SubmitExpenseDto) {
    const employeeId = await this.resolveEmployeeId(user);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const userId = employee.user?.id ?? null;

    const organizationId = await this.resolveOrganizationId(user);
    const expense = await this.prisma.expense.create({
      data: {
        organizationId,
        employeeId,
        submittedByUserId: userId,
        amount: dto.amount,
        category: dto.category,
        description: dto.description,
        expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : new Date(),
        currency: dto.currency || 'INR',
        status: 'PENDING',
      },
    });

    return {
      success: true,
      message: 'Expense submitted successfully',
      data: {
        id: expense.id,
        amount: expense.amount,
        category: expense.category,
        status: expense.status,
        createdAt: expense.createdAt,
      },
    };
  }

  async getMyExpenses(user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const expenses = await this.prisma.expense.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    });

    return expenses.map((exp) => ({
      id: exp.id,
      date: exp.expenseDate,
      category: exp.category,
      description: exp.description,
      amount: exp.amount,
      currency: exp.currency,
      status: exp.status,
      submittedAt: exp.createdAt,
      approvedAt: exp.approvedAt,
      rejectionReason: exp.rejectionReason,
    }));
  }

  async getExpenseDetails(expenseId: number, user: AuthUser) {
    const employeeId = await this.resolveEmployeeId(user);
    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    if (expense.employeeId !== employeeId) {
      throw new UnauthorizedException('You can only view your own expenses');
    }

    return {
      id: expense.id,
      date: expense.expenseDate,
      category: expense.category,
      description: expense.description,
      amount: expense.amount,
      currency: expense.currency,
      status: expense.status,
      receiptImage: expense.receiptImage,
      submittedAt: expense.createdAt,
      approvedAt: expense.approvedAt,
      rejectionReason: expense.rejectionReason,
      approvalTrail: expense.approvalTrail,
    };
  }

  /**
   * PROFILE OPERATIONS
   */

  async getMyProfile(user: AuthUser) {
    try {
      const employeeId = await this.resolveEmployeeId(user);
      const employee = await this.prisma.employee.findUnique({
        where: { id: employeeId },
        include: {
          user: true,
          shift: true,
        },
      });

      if (!employee) {
        throw new NotFoundException('Employee not found');
      }

      return {
        id: employee.id,
        name: employee.name,
        email: employee.email,
        phone: employee.phone,
        phoneNumber: employee.phoneNumber,
        position: employee.position,
        designation: employee.designation,
        department: employee.department,
        hireDate: employee.hireDate,
        manager: employee.manager,
        shift: employee.shift
          ? {
              id: employee.shift.id,
              name: employee.shift.name,
              type: employee.shift.type,
            }
          : null,
        address: employee.address,
        emergencyContact: employee.emergencyContact,
        emergencyContactPhone: employee.emergencyContactPhone,
        user: employee.user,
      };
    } catch (e) {
      console.error('Error in getMyProfile:', e);
      // If user doesn't have an employee, return user profile
      const existingUser = await this.prisma.user.findUnique({
        where: { id: user.userId || user.id },
      });

      if (!existingUser) {
        throw new NotFoundException('User not found');
      }

      return {
        id: existingUser.id,
        name: existingUser.name,
        email: existingUser.email,
        phone: existingUser.phone,
        phoneNumber: existingUser.phone,
        position: null,
        designation: null,
        department: null,
        hireDate: null,
        manager: null,
        shift: null,
        address: existingUser.address,
        emergencyContact: null,
        emergencyContactPhone: null,
        user: existingUser,
      };
    }
  }

  async updateMyProfile(user: AuthUser, dto: UpdateProfileDto) {
    try {
      const employeeId = await this.resolveEmployeeId(user);
      const employee = await this.prisma.employee.findUnique({
        where: { id: employeeId },
      });

      if (!employee) {
        throw new NotFoundException('Employee not found');
      }

      // Build update data for only provided fields
      const updateData: Prisma.EmployeeUpdateInput = {};
      if (dto.phoneNumber !== undefined)
        updateData.phoneNumber = dto.phoneNumber;
      if (dto.address !== undefined) updateData.address = dto.address;
      if (dto.emergencyContact !== undefined)
        updateData.emergencyContact = dto.emergencyContact;
      if (dto.emergencyContactPhone !== undefined)
        updateData.emergencyContactPhone = dto.emergencyContactPhone;

      // Update only allowed fields
      const updated = await this.prisma.employee.update({
        where: { id: employeeId },
        data: updateData,
        include: {
          user: true,
          shift: true,
        },
      });

      return {
        success: true,
        message: 'Profile updated successfully',
        data: {
          id: updated.id,
          name: updated.name,
          phoneNumber: updated.phoneNumber,
        },
      };
    } catch (e) {
      console.error('Error in updateMyProfile:', e);
      // If user doesn't have employee, update user profile
      const userId = user.userId || user.id;
      const updateUserData: Prisma.UserUpdateInput = {};
      if (dto.phoneNumber !== undefined) updateUserData.phone = dto.phoneNumber;
      if (dto.address !== undefined) updateUserData.address = dto.address;

      const updatedUser = await this.prisma.user.update({
        where: { id: userId },
        data: updateUserData,
      });

      return {
        success: true,
        message: 'Profile updated successfully',
        data: {
          id: updatedUser.id,
          name: updatedUser.name,
          phone: updatedUser.phone,
        },
      };
    }
  }
}
