import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class MarkShootAttendanceDto {
  @ApiProperty({ enum: ['FULL_DAY', 'HALF_DAY'] })
  @IsIn(['FULL_DAY', 'HALF_DAY'])
  duration!: 'FULL_DAY' | 'HALF_DAY';

  @ApiPropertyOptional({
    description: 'Optional client, location, or shoot reference',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
