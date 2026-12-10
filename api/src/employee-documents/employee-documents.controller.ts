import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedRequest } from '../common/types/request';
import { RejectEmployeeDocumentDto } from './dto/review-employee-document.dto';
import { EmployeeDocumentsService } from './employee-documents.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('employee-documents')
export class EmployeeDocumentsController {
  constructor(private readonly service: EmployeeDocumentsService) {}

  @Roles(Role.EMPLOYEE, Role.MANAGER)
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { documentType: string; employeeId?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.upload(
      file,
      body.documentType,
      body.employeeId ? Number(body.employeeId) : undefined,
      req.user,
    );
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR, Role.MANAGER, Role.EMPLOYEE)
  @Get()
  findAll(
    @Query('employeeId') employeeId: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.findAll(
      employeeId ? Number(employeeId) : undefined,
      req.user,
    );
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Get('review-queue')
  reviewQueue(@Req() req: AuthenticatedRequest) {
    return this.service.reviewQueue(req.user);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Patch(':id/approve')
  approve(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.approve(id, req.user);
  }

  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @Patch(':id/reject')
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectEmployeeDocumentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.reject(id, dto.reason, req.user);
  }
}
