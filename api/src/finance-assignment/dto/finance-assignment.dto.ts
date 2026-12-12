import { Type } from 'class-transformer';
import { IsArray, IsInt, IsOptional, ValidateNested } from 'class-validator';

export class CustomerAssignmentDto {
  @IsInt() customerId!: number;
  @IsArray() @IsInt({ each: true }) businessUnitIds!: number[];
}
export class DocumentAssignmentDto {
  @IsInt() documentId!: number;
  @IsInt() businessUnitId!: number;
}
export class FinanceAssignmentDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomerAssignmentDto)
  customers?: CustomerAssignmentDto[];
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DocumentAssignmentDto)
  quotes?: DocumentAssignmentDto[];
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DocumentAssignmentDto)
  invoices?: DocumentAssignmentDto[];
}
