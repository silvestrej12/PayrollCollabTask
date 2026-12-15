import {
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApprovalStatus, AttendanceEventType } from '@prisma/client';

export type VerificationMode = 'PIN' | 'PASSWORD';

export class ClockActionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  credential: string;

  @IsIn(['PIN', 'PASSWORD'])
  verificationMode: VerificationMode = 'PIN';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class QuickClockDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  employeeCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  credential: string;

  @IsIn(['PIN', 'PASSWORD'])
  verificationMode: VerificationMode = 'PIN';

  @IsEnum(AttendanceEventType)
  action: AttendanceEventType;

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
