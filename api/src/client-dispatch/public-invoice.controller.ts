import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DispatchService } from './dispatch.service';

@Controller('public/invoices')
export class PublicInvoiceController {
  constructor(private readonly dispatch: DispatchService) {}

  @Get(':token')
  findOne(@Param('token') token: string) {
    return this.dispatch.publicInvoice(token);
  }

  @Get(':token/pdf')
  async pdf(@Param('token') token: string, @Res() response: Response) {
    const buffer = await this.dispatch.publicInvoicePdf(token);
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="invoice.pdf"',
    });
    response.end(buffer);
  }
}
