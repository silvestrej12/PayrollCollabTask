import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  /**
   * 6-digit refreshing TOTP PIN from the companion mobile authenticator app.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Authenticator code must be a 6-digit refreshing PIN.',
  })
  totpCode?: string;

  /**
   * Scanned QR payload from the companion mobile authenticator app
   * (e.g., `EMP-001:123456` or JSON `{"employeeCode":"EMP-001","totpCode":"123456"}`).
   */
  @IsOptional()
  @IsString()
  qrPayload?: string;

  /**
   * Defaults to true: signing in automatically records CLOCK_IN.
   * Set false for off-shift view-only access (e.g., viewing payslips from home).
   */
  @IsOptional()
  @IsBoolean()
  autoClockIn?: boolean;
}

export class ConfirmTotpDto {
  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Authenticator code must be a 6-digit numeric PIN.',
  })
  totpCode: string;
}

export class PinLoginDto {
  @IsString()
  employeeCode: string;

  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Refreshing PIN must be 6 numeric digits from your mobile app.',
  })
  totpCode: string;

  @IsOptional()
  @IsBoolean()
  autoClockIn?: boolean;
}

export class CreateQrChallengeDto {
  @IsOptional()
  @IsBoolean()
  autoClockIn?: boolean;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(300)
  ttlSeconds?: number;
}

export class AdminPinLoginDto {
  @IsString()
  adminCode: string;

  @IsString()
  @Matches(/^\d{4,6}$/, {
    message: 'Admin PIN must be 4 to 6 numeric digits.',
  })
  pin: string;
}

export class RegisterMobileAccountDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  firstName: string;

  @IsString()
  lastName: string;

  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsString()
  contactNumber?: string;
}

export class SetClockPinDto {
  @IsString()
  @MinLength(6)
  currentPassword: string;

  @IsString()
  @Matches(/^\d{4,6}$/, {
    message: 'Clock-in PIN must be 4 to 6 numeric digits.',
  })
  pin: string;
}
