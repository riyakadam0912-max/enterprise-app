import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { DispatchService } from './dispatch.service';
import { CreateDispatchDto, DispatchDocumentType } from './dispatch.dto';
import type { AuthenticatedRequest } from '../common/types/request';

@Controller('dispatch')
export class DispatchController {
  constructor(private readonly dispatch: DispatchService) {}
  @Get('preview')
  preview(
    @Query('type') type: DispatchDocumentType,
    @Query('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.dispatch.preview(type, Number(id), req.user);
  }
  @Post()
  send(@Body() dto: CreateDispatchDto, @Req() req: AuthenticatedRequest) {
    return this.dispatch.sendEmail(dto, req.user);
  }

  @Post('request')
  request(@Body() dto: CreateDispatchDto, @Req() req: AuthenticatedRequest) {
    return this.dispatch.requestApproval(dto, req.user);
  }

  @Get('requests')
  requests(@Req() req: AuthenticatedRequest) {
    return this.dispatch.requests(req.user);
  }

  @Post(':id/reject')
  reject(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.dispatch.reject(Number(id), reason, req.user);
  }

  @Post(':id/approve')
  approve(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.dispatch.approve(Number(id), req.user);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.dispatch.cancel(Number(id), req.user);
  }

  @Post(':id/whatsapp-opened')
  whatsappOpened(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.dispatch.whatsappOpened(Number(id), req.user);
  }

  @Get()
  history(
    @Query('type') type: DispatchDocumentType,
    @Query('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.dispatch.history(type, Number(id), req.user);
  }

  @Post(':id/retry')
  retry(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.dispatch.retry(Number(id), req.user);
  }
}
