import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ApprovalStatus,
  AttendanceCorrectionType,
  AttendanceEventType,
} from '@prisma/client';

export type VerificationMode = 'PIN' | 'PASSWORD';

export class GenerateAttendanceQrDto {
  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(300)
  ttlSeconds?: number;

  @IsOptional()
  @IsString()
  forUserId?: string;
}

export class QrScanAttendanceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  qrPayload: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  deviceId?: string;

  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RegisterDeviceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  deviceId: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  deviceLabel?: string;
}

export class CreateAttendanceCorrectionDto {
  @IsEnum(AttendanceCorrectionType)
  correctionType: AttendanceCorrectionType =
    AttendanceCorrectionType.MISSED_PUNCH;

  @IsDateString()
  workDate: string;

  @IsOptional()
  @IsDateString()
  requestedTimeIn?: string;

  @IsOptional()
  @IsDateString()
  requestedTimeOut?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  requestedOtMinutes?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(1024)
  attachmentUrl?: string;
}

export class ReviewAttendanceCorrectionDto {
  @IsEnum(ApprovalStatus)
  decision: ApprovalStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}

export class ApproveAttendanceRecordDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}

export class ExceptionReportQueryDto {
  @IsOptional()
  @IsIn(['daily', 'weekly'])
  period?: 'daily' | 'weekly';

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  branchId?: string;
}

export class AdminAttendanceRecordsQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  employeeCode?: string;
}

export class AdminOverrideAttendanceDto {
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  @IsDateString()
  workDate: string;

  /**
   * Local HH:mm (e.g. "08:00") or ISO timestamp. Pass null to clear.
   */
  @IsOptional()
  @IsString()
  timeIn?: string | null;

  /**
   * Local HH:mm (e.g. "17:00") or ISO timestamp. Pass null or empty string to clear Time Out.
   */
  @IsOptional()
  @IsString()
  timeOut?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  approvedOvertimeMinutes?: number;

  @IsOptional()
  @IsString()
  statusOverride?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ReopenAttendancePeriodDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

/**
 * Legacy DTOs retained for backwards-compatible controller signatures (endpoints now reject non-QR punches).
 */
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
