import {
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export enum DispatchDocumentType {
  INVOICE = 'INVOICE',
  QUOTE = 'QUOTE',
}

export class DispatchQueryDto {
  @IsEnum(DispatchDocumentType) type!: DispatchDocumentType;
  @IsInt() id!: number;
}

export class CreateDispatchDto extends DispatchQueryDto {
  @IsEmail() to!: string;
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(10000) message?: string;
}
