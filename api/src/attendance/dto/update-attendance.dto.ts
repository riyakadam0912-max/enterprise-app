import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  Min,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

const STATUSES = [
  'PRESENT',
  'ABSENT',
  'HALF_DAY',
  'LEAVE',
  'HOLIDAY',
  'WEEKLY_OFF',
  'UPCOMING',
  'NOT_STARTED',
  'NOT_SCHEDULED',
] as const;

class UpdateAttendanceBreakDto {
  @IsDateString({ strict: true })
  startedAt!: string;

  @IsOptional()
  @IsDateString({ strict: true })
  endedAt?: string | null;
}

export class UpdateAttendanceDto {
  @IsOptional()
  @IsDateString({ strict: true })
  expectedSessionUpdatedAt?: string;
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
  @IsOptional()
  @IsDateString({ strict: true })
  @ApiPropertyOptional({ example: '2026-04-14' })
  date?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @ApiPropertyOptional({ example: 'sample-checkIn' })
  checkIn?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @ApiPropertyOptional({ example: 'sample-checkOut' })
  checkOut?: string;

  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];

  @IsOptional()
  @IsIn(['FULL_DAY', 'HALF_DAY'])
  shootDuration?: 'FULL_DAY' | 'HALF_DAY' | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => UpdateAttendanceBreakDto)
  @ApiPropertyOptional({
    type: [UpdateAttendanceBreakDto],
    example: [
      {
        startedAt: '2026-10-06T13:00:00.000Z',
        endedAt: '2026-10-06T14:00:00.000Z',
      },
    ],
  })
  breaks?: UpdateAttendanceBreakDto[];
}
