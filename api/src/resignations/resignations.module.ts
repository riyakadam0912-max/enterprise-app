import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ResignationsController } from './resignations.controller';
import { ResignationsService } from './resignations.service';

@Module({
  imports: [PrismaModule],
  controllers: [ResignationsController],
  providers: [ResignationsService],
  exports: [ResignationsService],
})
export class ResignationsModule {}
