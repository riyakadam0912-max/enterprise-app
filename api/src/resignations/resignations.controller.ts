import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedRequest } from '../common/types/request';
import { CreateResignationDto } from './dto/create-resignation.dto';
import {
  ApproveResignationDto,
  RejectResignationDto,
} from './dto/review-resignation.dto';
import { ResignationsService } from './resignations.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('resignations')
export class ResignationsController {
  constructor(private readonly service: ResignationsService) {}

  @Roles(Role.EMPLOYEE, Role.MANAGER, Role.HR, Role.COMPLIANCE_MANAGER)
  @Post()
  create(@Body() dto: CreateResignationDto, @Req() req: AuthenticatedRequest) {
    return this.service.create(dto, req.user);
  }

  @Roles(
    Role.SUPER_ADMIN,
    Role.ADMIN,
    Role.HR,
    Role.MANAGER,
    Role.EMPLOYEE,
    Role.COMPLIANCE_MANAGER,
  )
  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.service.findAll(req.user);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Patch(':id/approve')
  approve(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ApproveResignationDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.approve(id, dto, req.user);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Patch(':id/reject')
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectResignationDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.reject(id, dto.reason, req.user);
  }

  @Roles(Role.EMPLOYEE, Role.MANAGER, Role.HR, Role.COMPLIANCE_MANAGER)
  @Patch(':id/withdraw')
  withdraw(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.withdraw(id, req.user);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Patch(':id/complete-offboarding')
  complete(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: Pick<ApproveResignationDto, 'handoverEmployeeId'>,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.completeOffboarding(
      id,
      req.user,
      dto.handoverEmployeeId,
    );
  }
}
