import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedRequest } from '../common/types/request';
import { AttendanceService } from './attendance.service';
import { AssignShiftDto } from './dto/assign-shift.dto';
import { AttendanceSummaryQueryDto } from './dto/attendance-summary.dto';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';
import { CreateShiftDto } from './dto/create-shift.dto';
import { CreateHolidayDto } from './dto/create-holiday.dto';
import { QueryAttendanceDto } from './dto/query-attendance.dto';
import { UpdateAttendanceDto } from './dto/update-attendance.dto';
import { ReopenAttendanceDto } from './dto/reopen-attendance.dto';
import { UpdateShiftDto } from './dto/update-shift.dto';
import { UpdateHolidayDto } from './dto/update-holiday.dto';
import { MarkShootAttendanceDto } from './dto/mark-shoot-attendance.dto';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiTags('HR - Attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  private scopedUser(req: AuthenticatedRequest) {
    return {
      ...req.user,
      organizationId: req.organizationId ?? req.user.organizationId ?? 0,
      homeOrganizationId:
        req.homeOrganizationId ?? req.user.homeOrganizationId ?? null,
      businessUnitId: req.businessUnitId ?? req.user.businessUnitId,
      allBusinessUnits: req.allBusinessUnits ?? req.user.allBusinessUnits,
    };
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET corporate holidays' })
  @Get('holidays')
  listHolidays(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.listHolidays(this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Reopen checked-out attendance so the employee can continue working',
  })
  @ApiResponse({ status: 200, description: 'Attendance reopened.' })
  @ApiResponse({ status: 400, description: 'Attendance cannot be reopened.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Attendance not found.' })
  @ApiBody({ type: ReopenAttendanceDto })
  @Post(':id/reopen')
  reopen(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReopenAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.reopenAttendance(
      id,
      dto,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST corporate holiday' })
  @ApiBody({ type: CreateHolidayDto })
  @Post('holidays')
  createHoliday(
    @Body() dto: CreateHolidayDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.createHoliday(dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'PATCH corporate holiday' })
  @ApiBody({ type: UpdateHolidayDto })
  @Patch('holidays/:id')
  updateHoliday(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateHolidayDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.updateHoliday(id, dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'DELETE corporate holiday' })
  @Delete('holidays/:id')
  deleteHoliday(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.deleteHoliday(id, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST check-in' })
  @ApiResponse({ status: 201, description: 'POST request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: CheckInDto })
  @Post('check-in')
  checkIn(
    @Body() dto: CheckInDto,
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.checkIn(dto, req.user);
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Mark today as a full-day or half-day shoot' })
  @ApiBody({ type: MarkShootAttendanceDto })
  @Post('shoot')
  markShootAttendance(
    @Body() dto: MarkShootAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.markShootAttendance(
      dto,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST check-out' })
  @ApiResponse({ status: 201, description: 'POST request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: CheckOutDto })
  @Post('check-out')
  checkOut(
    @Body() dto: CheckOutDto,
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.checkOut(dto, req.user);
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST start attendance break' })
  @Post('break/start')
  startBreak(
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.startBreak(req.user);
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.EMPLOYEE, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST stop attendance break' })
  @Post('break/stop')
  stopBreak(
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.stopBreak(req.user);
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST shifts' })
  @ApiResponse({ status: 201, description: 'POST request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: CreateShiftDto })
  @Post('shifts')
  createShift(@Body() dto: CreateShiftDto, @Req() req: AuthenticatedRequest) {
    return this.attendanceService.createShift(dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET shifts' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('shifts')
  listShifts(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.listShifts(this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST shifts/assign' })
  @ApiResponse({ status: 201, description: 'POST request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: AssignShiftDto })
  @Post('shifts/assign')
  assignShift(@Body() dto: AssignShiftDto, @Req() req: AuthenticatedRequest) {
    return this.attendanceService.assignShift(dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'PATCH shifts/:id' })
  @ApiResponse({ status: 200, description: 'PATCH request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: UpdateShiftDto })
  @Patch('shifts/:id')
  updateShift(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateShiftDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.updateShift(id, dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'DELETE shifts/:id' })
  @ApiResponse({ status: 200, description: 'DELETE request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Delete('shifts/:id')
  deleteShift(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.deleteShift(id, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET /' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get()
  findAll(
    @Query() query: QueryAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.findAll(query, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET my attendance history' })
  @Get('me/history')
  getMyAttendanceHistory(
    @Query() query: QueryAttendanceDto,
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.getMyAttendanceHistory(query, req.user);
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET me' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('me')
  findMine(
    @Query() query: QueryAttendanceDto,
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.findMine(query, req.user);
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET my' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('my')
  findMySnapshot(
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.getMySnapshot(req.user);
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET my task-tracked work time for today' })
  @Get('task-work')
  getMyTaskWorkSummary(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.getMyTaskWorkSummary(this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET my weekly and monthly work-hour balances' })
  @Get('work-hours')
  getMyWorkHourBalances(
    @Req()
    req: {
      user: {
        userId: number;
        role: Role;
        employeeId?: number | null;
        organizationId: number;
      };
    },
  ) {
    return this.attendanceService.getMyWorkHourBalances(req.user);
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'GET current weekly work-hour balances for the team',
  })
  @Get('work-hours/team')
  getTeamWeeklyWorkHours(
    @Req() req: AuthenticatedRequest,
    @Query('week') week: string | undefined,
  ) {
    return this.attendanceService.getTeamWeeklyWorkHours(
      this.scopedUser(req),
      week,
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET summary' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('summary')
  summary(
    @Query() query: AttendanceSummaryQueryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.getSummary(query, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET today' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('today')
  findToday(
    @Query('date') date: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.getToday(this.scopedUser(req), date);
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'GET employee/:id' })
  @ApiResponse({ status: 200, description: 'GET request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Get('monthly-report')
  monthlyReport(
    @Query() query: QueryAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.getMonthlyReport(query, this.scopedUser(req));
  }

  @Get('employee/:id')
  findByEmployee(
    @Param('id', ParseIntPipe) id: number,
    @Query('month') month: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.getEmployeeAttendance(
      id,
      this.scopedUser(req),
      month,
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'PATCH :id' })
  @ApiResponse({ status: 200, description: 'PATCH request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @ApiBody({ type: UpdateAttendanceDto })
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    // Keep this endpoint compatible with older clients that do not send the
    // optimistic-lock token. New clients still send expectedVersion and the
    // service rejects stale versions; the service also owns record lookup and
    // scope validation, so the controller should not turn a valid edit into a
    // generic 400 solely because the optional field is absent.
    return this.attendanceService.update(id, dto, this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @Get('employee/:employeeId/sessions')
  sessions(
    @Param('employeeId', ParseIntPipe) employeeId: number,
    @Query('date') date: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.getEmployeeSessions(
      employeeId,
      date,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @Post(':id/recover-session')
  recoverSession(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.recoverLegacySession(
      id,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @Patch('sessions/:sessionId')
  correctSession(
    @Param('sessionId', ParseIntPipe) sessionId: number,
    @Body() dto: UpdateAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.correctSession(
      sessionId,
      dto,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create or update attendance for an employee day' })
  @ApiBody({ type: UpdateAttendanceDto })
  @Post('employee/:employeeId/record')
  createAttendanceForEmployeeDate(
    @Param('employeeId', ParseIntPipe) employeeId: number,
    @Body() dto: UpdateAttendanceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.attendanceService.createAttendanceForEmployeeDate(
      employeeId,
      dto,
      this.scopedUser(req),
    );
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'POST automation/run' })
  @ApiResponse({ status: 201, description: 'POST request successful.' })
  @ApiResponse({ status: 400, description: 'Bad request.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Resource not found.' })
  @Post('automation/run')
  runAutomation(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.runDailyAutomation(this.scopedUser(req));
  }

  @Roles(Role.ADMIN, Role.HR, Role.SUPER_ADMIN)
  @Get('automation/status')
  automationStatus(@Req() req: AuthenticatedRequest) {
    return this.attendanceService.getAutomationStatus(this.scopedUser(req));
  }
}
