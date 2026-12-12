import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUrl } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SubmitTaskWorkDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsUrl()
  @ApiPropertyOptional({ example: 'sample-submissionLink' })
  submissionLink?: string;

  @IsString()
  @ApiProperty({ example: 'sample-note' })
  note!: string;
}
