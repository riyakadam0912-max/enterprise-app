import { Module } from '@nestjs/common';
import { QuotesService } from './quotes.service';
import { QuotesController } from './quotes.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { PublicQuotesController } from './public-quotes.controller';
import { PublicQuotesService } from './public-quotes.service';
import { MailModule } from '../mail/mail.module';
import { FileManagementModule } from '../file-management/file-management.module';
import { BusinessUnitsModule } from '../business-units/business-units.module';
import { DispatchModule } from '../client-dispatch/dispatch.module';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    FileManagementModule,
    BusinessUnitsModule,
    DispatchModule,
  ],
  controllers: [QuotesController, PublicQuotesController],
  providers: [QuotesService, PublicQuotesService],
})
export class QuotesModule {}
