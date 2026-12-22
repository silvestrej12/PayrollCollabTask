import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class UpdateAttendanceSettingsDto {
  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(300)
  qrTokenTtlSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  scanCooldownMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  lateGraceMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  earlyOutThresholdMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(720)
  missingTimeoutCutoffMinutes?: number;

  @IsOptional()
  @IsIn(['SHIFT_END', 'CUTOFF_TIME'])
  missingTimeoutClosePolicy?: 'SHIFT_END' | 'CUTOFF_TIME';

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(480)
  minShiftMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(240)
  @Max(1440)
  maxShiftMinutes?: number;

  @IsOptional()
  @IsBoolean()
  requireRegisteredDevice?: boolean;

  @IsOptional()
  @IsBoolean()
  requireOfficeNetwork?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedOfficeIps?: string[];

  @IsOptional()
  @IsBoolean()
  requireGeofence?: boolean;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(5000)
  geofenceRadiusMeters?: number;
}

export class UpdatePayrollSettingsDto {
  @IsOptional()
  @IsString()
  companyName?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsIn(['SEMI_MONTHLY', 'MONTHLY', 'WEEKLY'])
  payrollFrequency?: 'SEMI_MONTHLY' | 'MONTHLY' | 'WEEKLY';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  firstCutoffStartDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  firstCutoffEndDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  firstPayday?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  secondCutoffStartDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  secondCutoffEndDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  secondPayday?: number;

  @IsOptional()
  @IsIn(['SPLIT_50_50', 'END_OF_MONTH_FULL'])
  contributionSplitPolicy?: 'SPLIT_50_50' | 'END_OF_MONTH_FULL';

  @IsOptional()
  @IsBoolean()
  isRetailServiceUnder10?: boolean;
}
