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
