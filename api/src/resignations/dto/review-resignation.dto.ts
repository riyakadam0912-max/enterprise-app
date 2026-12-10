import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class ApproveResignationDto {
  @IsDateString()
  confirmedLastWorkingDate!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  handoverEmployeeId?: number;

  @IsOptional()
  @IsBoolean()
  disableAccessImmediately?: boolean;
}

export class RejectResignationDto {
  @IsString()
  @MaxLength(1000)
  reason!: string;
}
