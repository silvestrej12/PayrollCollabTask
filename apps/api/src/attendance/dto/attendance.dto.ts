import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApprovalStatus } from '@prisma/client';

export class ClockActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateAttendanceCorrectionDto {
  @IsDateString()
  workDate: string;

  @IsOptional()
  @IsDateString()
  requestedTimeIn?: string;

  @IsOptional()
  @IsDateString()
  requestedTimeOut?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

export class ReviewAttendanceCorrectionDto {
  @IsEnum(ApprovalStatus)
  decision: ApprovalStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}
