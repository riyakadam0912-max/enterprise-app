import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedRequest } from '../common/types/request';
import { FinanceAssignmentService } from './finance-assignment.service';
import { FinanceAssignmentDto } from './dto/finance-assignment.dto';

@Controller('finance-assignment')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class FinanceAssignmentController {
  constructor(private readonly service: FinanceAssignmentService) {}
  @Get('unassigned') unassigned(@Req() req: AuthenticatedRequest) {
    return this.service.unassigned(req.user);
  }
  @Post() assign(
    @Body() dto: FinanceAssignmentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.assign(dto, req.user);
  }
}
