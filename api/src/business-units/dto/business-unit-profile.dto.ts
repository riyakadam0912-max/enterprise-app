import { IsEmail, IsObject, IsOptional, IsString } from 'class-validator';

export class BusinessUnitProfileDto {
  @IsOptional() @IsString() legalName?: string;
  @IsOptional() @IsString() logoUrl?: string;
  @IsOptional() @IsString() gstin?: string;
  @IsOptional() @IsString() pan?: string;
  @IsOptional() @IsString() addressLines?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsObject() bankDetails?: Record<string, unknown>;
  @IsOptional() @IsString() upiId?: string;
  @IsOptional() @IsEmail() senderEmail?: string;
  @IsOptional() @IsString() senderName?: string;
  @IsOptional() @IsString() emailSignature?: string;
  @IsOptional() @IsString() defaultEmailMessage?: string;
  @IsOptional() @IsString() defaultWhatsappMessage?: string;
}
