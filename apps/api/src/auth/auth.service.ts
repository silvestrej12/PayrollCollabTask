import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AttendanceEventType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  hashSecret,
  isValidClockPin,
  signJwt,
  verifySecret,
} from './crypto.util';
import {
  ConfirmTotpDto,
  CreateQrChallengeDto,
  LoginDto,
  PinLoginDto,
  SetClockPinDto,
} from './dto/auth.dto';
import { QrChallengeService } from './qr-challenge.service';
import {
  buildOtpAuthUri,
  generateTotpSecret,
  parseMobileQrPayload,
  verifyTotpCode,
} from './totp.util';

const MAX_FAILED_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly qrChallengeService: QrChallengeService,
  ) {}

  private getJwtSecret(): string {
    return process.env.JWT_SECRET ?? 'dev-only-change-jwt-secret';
  }

  /**
   * Sign-In (= Clock-In by default when autoClockIn !== false).
   * Supports:
   * 1. Mobile Authenticator QR scan (`qrPayload`) — fast shift sign-in + auto clock-in.
   * 2. Email + Password (+ refreshing 6-digit `totpCode` when TOTP is enabled).
   */
  async login(dto: LoginDto, meta?: { ip?: string; userAgent?: string }) {
    const autoClockIn = dto.autoClockIn ?? true;

    let parsedQr: ReturnType<typeof parseMobileQrPayload> | null = null;
    if (dto.qrPayload) {
      try {
        parsedQr = parseMobileQrPayload(dto.qrPayload);
      } catch {
        throw new BadRequestException('Invalid mobile authenticator QR code.');
      }
    }

    const user = parsedQr?.employeeCode
      ? await this.prisma.user.findFirst({
          where: { employee: { employeeCode: parsedQr.employeeCode } },
          include: {
            role: true,
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        })
      : await this.prisma.user.findUnique({
          where: {
            email: (parsedQr?.email ?? dto.email ?? '').toLowerCase().trim(),
          },
          include: {
            role: true,
            employee: {
              select: {
                id: true,
                employeeCode: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    const providedTotp = parsedQr?.totpCode ?? dto.totpCode;

    if (parsedQr) {
      // QR sign-in relies on the mobile authenticator's 30s rotating TOTP code
      if (!user.totpEnabled || !user.totpSecret) {
        throw new UnauthorizedException(
          'Mobile authenticator is not paired for this account.',
        );
      }
      const matchedStep = verifyTotpCode(user.totpSecret, parsedQr.totpCode, {
        lastUsedStep: user.lastTotpStep,
      });
      if (matchedStep === null) {
        throw new UnauthorizedException(
          'Expired, invalid, or already-used QR authenticator code.',
        );
      }
      await this.prisma.user.update({
        where: { id: user.id },
        data: { lastTotpStep: matchedStep },
      });
    } else {
      if (!dto.password) {
        throw new UnauthorizedException('Email and password are required.');
      }
      const passwordValid = await verifySecret(dto.password, user.passwordHash);
      if (!passwordValid) {
        throw new UnauthorizedException('Invalid email or password.');
      }

      // If mobile authenticator is enabled and staff is signing in to clock in, verify the 6-digit refreshing code
      if (autoClockIn && user.totpEnabled && user.totpSecret) {
        if (!providedTotp) {
          throw new UnauthorizedException(
            'Enter the 6-digit refreshing code from your mobile authenticator app to sign in and clock in.',
          );
        }
        const matchedStep = verifyTotpCode(user.totpSecret, providedTotp, {
          lastUsedStep: user.lastTotpStep,
        });
        if (matchedStep === null) {
          throw new UnauthorizedException(
            'Expired, invalid, or already-used 6-digit authenticator code.',
          );
        }
        await this.prisma.user.update({
          where: { id: user.id },
          data: { lastTotpStep: matchedStep },
        });
      }
    }

    // Automatically record CLOCK_IN when autoClockIn is enabled and staff isn't already clocked in
    let clockInEvent = null;
    if (autoClockIn && user.employee) {
      const lastEvent = await this.prisma.attendanceEvent.findFirst({
        where: { employeeId: user.employee.id },
        orderBy: { occurredAt: 'desc' },
      });

      if (lastEvent?.eventType !== AttendanceEventType.CLOCK_IN) {
        clockInEvent = await this.prisma.attendanceEvent.create({
          data: {
            employeeId: user.employee.id,
            eventType: AttendanceEventType.CLOCK_IN,
            occurredAt: new Date(),
            sourceIp: meta?.ip,
            userAgent: meta?.userAgent,
            notes: parsedQr ? 'AUTO_SIGN_IN_QR' : 'AUTO_SIGN_IN',
          },
        });
      }
    }

    const accessToken = signJwt(
      {
        sub: user.id,
        email: user.email,
        role: user.role.code,
        homeBranchId: user.homeBranchId,
        employeeId: user.employee?.id,
      },
      this.getJwtSecret(),
    );

    return {
      accessToken,
      attendance: {
        autoClockInApplied: Boolean(clockInEvent),
        clockInEvent,
        timezone: 'Asia/Manila',
      },
      user: {
        id: user.id,
        email: user.email,
        role: user.role.code,
        homeBranchId: user.homeBranchId,
        hasClockPin: Boolean(user.clockPinHash),
        totpEnabled: user.totpEnabled,
        employee: user.employee,
      },
    };
  }

  /**
   * Passwordless Web Sign-In (= Auto Clock-In) using ONLY Employee Code + 6-digit Refreshing TOTP PIN.
   * No email or password required on the website; PIN is verified in < 0.1ms via TOTP math.
   */
  async pinLogin(dto: PinLoginDto, meta?: { ip?: string; userAgent?: string }) {
    const autoClockIn = dto.autoClockIn ?? true;
    const employee = await this.prisma.employee.findUnique({
      where: { employeeCode: dto.employeeCode.trim() },
      include: {
        user: {
          include: { role: true },
        },
      },
    });

    if (!employee?.user || !employee.user.isActive) {
      throw new UnauthorizedException('Invalid employee code or refreshing PIN.');
    }

    const user = employee.user;
    if (!user.totpEnabled || !user.totpSecret) {
      throw new UnauthorizedException(
        'Mobile authenticator is not paired for this account.',
      );
    }

    const matchedStep = verifyTotpCode(user.totpSecret, dto.totpCode, {
      lastUsedStep: user.lastTotpStep,
    });
    if (matchedStep === null) {
      throw new UnauthorizedException(
        'Expired, invalid, or already-used 6-digit refreshing PIN.',
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastTotpStep: matchedStep },
    });

    return this.issueSessionAndOptionalClockIn(
      user.id,
      user.email,
      user.role.code,
      user.homeBranchId,
      {
        id: employee.id,
        employeeCode: employee.employeeCode,
        firstName: employee.firstName,
        lastName: employee.lastName,
      },
      autoClockIn,
      'AUTO_SIGN_IN_REFRESHING_PIN',
      meta,
    );
  }

  /**
   * Website generates a short-lived random QR challenge persisted in Supabase PostgreSQL.
   */
  createQrChallenge(dto: CreateQrChallengeDto) {
    const ttlMs = (dto.ttlSeconds ?? 60) * 1000;
    return this.qrChallengeService.create(dto.autoClockIn ?? true, ttlMs);
  }

  /**
   * Signed-in mobile app scans the Website QR and approves the challenge,
   * automatically clocking the staff member in if autoClockIn is enabled.
   */
  async approveQrChallenge(
    mobileUserId: string,
    challengeId: string,
    meta?: { ip?: string; userAgent?: string },
  ) {
    const pending = await this.qrChallengeService.getPending(challengeId);

    const user = await this.prisma.user.findUnique({
      where: { id: mobileUserId },
      include: {
        role: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found.');
    }

    const sessionPayload = await this.issueSessionAndOptionalClockIn(
      user.id,
      user.email,
      user.role.code,
      user.homeBranchId,
      user.employee,
      pending.autoClockIn,
      'AUTO_SIGN_IN_WEB_QR',
      meta,
    );

    await this.qrChallengeService.approve(
      challengeId,
      user.id,
      JSON.parse(JSON.stringify(sessionPayload)),
    );

    return {
      approved: true,
      challengeId,
      attendance: sessionPayload.attendance,
    };
  }

  /**
   * Website polls this endpoint until the mobile app approves the QR challenge.
   */
  pollQrChallenge(challengeId: string) {
    return this.qrChallengeService.poll(challengeId);
  }

  private async issueSessionAndOptionalClockIn(
    userId: string,
    email: string,
    roleCode: string,
    homeBranchId: string | null,
    employee: {
      id: string;
      employeeCode: string;
      firstName: string;
      lastName: string;
    } | null,
    autoClockIn: boolean,
    clockInNote: string,
    meta?: { ip?: string; userAgent?: string },
  ) {
    let clockInEvent = null;
    if (autoClockIn && employee) {
      const lastEvent = await this.prisma.attendanceEvent.findFirst({
        where: { employeeId: employee.id },
        orderBy: { occurredAt: 'desc' },
      });

      if (lastEvent?.eventType !== AttendanceEventType.CLOCK_IN) {
        clockInEvent = await this.prisma.attendanceEvent.create({
          data: {
            employeeId: employee.id,
            eventType: AttendanceEventType.CLOCK_IN,
            occurredAt: new Date(),
            sourceIp: meta?.ip,
            userAgent: meta?.userAgent,
            notes: clockInNote,
          },
        });
      }
    }

    const accessToken = signJwt(
      {
        sub: userId,
        email,
        role: roleCode,
        homeBranchId,
        employeeId: employee?.id,
      },
      this.getJwtSecret(),
    );

    return {
      accessToken,
      attendance: {
        autoClockInApplied: Boolean(clockInEvent),
        clockInEvent,
        timezone: 'Asia/Manila',
      },
      user: {
        id: userId,
        email,
        role: roleCode,
        homeBranchId,
        employee,
      },
    };
  }

  /**
   * Log-Out (= Automatic Clock-Out).
   * Records a server-timestamped CLOCK_OUT event if the staff member is currently clocked in.
   */
  async logout(userId: string, meta?: { ip?: string; userAgent?: string }) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
      select: { id: true, employeeCode: true },
    });

    let clockOutEvent = null;
    if (employee) {
      const lastEvent = await this.prisma.attendanceEvent.findFirst({
        where: { employeeId: employee.id },
        orderBy: { occurredAt: 'desc' },
      });

      if (lastEvent?.eventType === AttendanceEventType.CLOCK_IN) {
        clockOutEvent = await this.prisma.attendanceEvent.create({
          data: {
            employeeId: employee.id,
            eventType: AttendanceEventType.CLOCK_OUT,
            occurredAt: new Date(),
            sourceIp: meta?.ip,
            userAgent: meta?.userAgent,
            notes: 'AUTO_LOGOUT_CLOCK_OUT',
          },
        });

        await this.auditService.log({
          userId,
          action: 'USER_LOGOUT_AUTO_CLOCK_OUT',
          entityType: 'AttendanceEvent',
          entityId: clockOutEvent.id,
          newValue: {
            eventType: AttendanceEventType.CLOCK_OUT,
            occurredAt: clockOutEvent.occurredAt.toISOString(),
          },
        });
      }
    }

    return {
      loggedOut: true,
      autoClockOutApplied: Boolean(clockOutEvent),
      clockOutEvent,
      timezone: 'Asia/Manila',
    };
  }

  /**
   * Generates a Base32 TOTP secret & otpauth:// QR URI to pair the companion mobile authenticator app.
   */
  async enrollTotp(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found.');
    }

    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpSecret: secret,
        totpEnabled: false,
        lastTotpStep: null,
      },
    });

    return {
      secret,
      otpAuthUri: buildOtpAuthUri(secret, user.email),
      periodSeconds: 30,
      digits: 6,
    };
  }

  async confirmTotp(userId: string, dto: ConfirmTotpDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, totpSecret: true, totpEnabled: true },
    });

    if (!user || !user.totpSecret) {
      throw new BadRequestException(
        'Start mobile authenticator enrollment first.',
      );
    }

    const matchedStep = verifyTotpCode(user.totpSecret, dto.totpCode);
    if (matchedStep === null) {
      throw new UnauthorizedException(
        'Invalid or expired 6-digit authenticator code.',
      );
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        totpEnabled: true,
        lastTotpStep: matchedStep,
      },
    });

    await this.auditService.log({
      userId,
      action: 'USER_TOTP_PAIRED',
      entityType: 'User',
      entityId: userId,
      oldValue: { totpEnabled: user.totpEnabled },
      newValue: { totpEnabled: true },
    });

    return { totpEnabled: true };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        homeBranch: { select: { id: true, code: true, name: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            homeBranchId: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found.');
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role.code,
      homeBranch: user.homeBranch,
      hasClockPin: Boolean(user.clockPinHash),
      totpEnabled: user.totpEnabled,
      employee: user.employee,
    };
  }

  /**
   * Returns the authenticated staff member's mobile companion profile,
   * including their unique per-account TOTP secret stored in Supabase.
   * Auto-provisions a unique secret if the account does not have one yet.
   */
  async getMobileProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        homeBranch: { select: { id: true, code: true, name: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found.');
    }

    let totpSecret = user.totpSecret;
    if (!totpSecret || !user.totpEnabled) {
      totpSecret = totpSecret ?? generateTotpSecret();
      await this.prisma.user.update({
        where: { id: user.id },
        data: { totpSecret, totpEnabled: true },
      });
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role.code,
      homeBranch: user.homeBranch,
      employee: user.employee,
      totpSecret,
      periodSeconds: 30,
      digits: 6,
    };
  }

  async setClockPin(userId: string, dto: SetClockPinDto) {
    if (!isValidClockPin(dto.pin)) {
      throw new BadRequestException('Clock-in PIN must be 4 to 6 digits.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        passwordHash: true,
        clockPinHash: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found.');
    }

    const passwordValid = await verifySecret(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!passwordValid) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    const hadPin = Boolean(user.clockPinHash);
    const clockPinHash = await hashSecret(dto.pin);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        clockPinHash,
        failedPinAttempts: 0,
        pinLockedUntil: null,
      },
    });

    await this.auditService.log({
      userId,
      action: hadPin ? 'USER_CLOCK_PIN_UPDATED' : 'USER_CLOCK_PIN_SET',
      entityType: 'User',
      entityId: userId,
      oldValue: { hasClockPin: hadPin },
      newValue: { hasClockPin: true },
    });

    return { message: 'Clock-in PIN saved successfully.', hasClockPin: true };
  }

  /**
   * Verifies a staff member's PIN or Password for Clock-In / Clock-Out.
   * Enforces brute-force lockout (5 wrong PINs -> 15 min PIN lock; password still works).
   */
  async verifyClockCredential(
    userId: string,
    credential: string,
    mode: 'PIN' | 'PASSWORD',
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        isActive: true,
        passwordHash: true,
        clockPinHash: true,
        failedPinAttempts: true,
        pinLockedUntil: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Staff account is inactive or not found.');
    }

    if (mode === 'PASSWORD') {
      const ok = await verifySecret(credential, user.passwordHash);
      if (!ok) {
        throw new UnauthorizedException(
          'Invalid password for clock verification.',
        );
      }
      return;
    }

    if (!user.clockPinHash) {
      throw new BadRequestException(
        'No clock-in PIN configured for this account. Use your password or set a 4-6 digit PIN first.',
      );
    }

    const now = new Date();
    if (user.pinLockedUntil && user.pinLockedUntil > now) {
      throw new ForbiddenException(
        'Clock-in PIN is temporarily locked due to too many failed attempts. Please use your password or try again later.',
      );
    }

    const pinOk = await verifySecret(credential, user.clockPinHash);
    if (!pinOk) {
      const nextAttempts = user.failedPinAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_PIN_ATTEMPTS;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedPinAttempts: shouldLock ? 0 : nextAttempts,
          pinLockedUntil: shouldLock
            ? new Date(now.getTime() + PIN_LOCKOUT_MINUTES * 60 * 1000)
            : null,
        },
      });

      throw new UnauthorizedException(
        shouldLock
          ? 'Too many incorrect PIN attempts. PIN locked for 15 minutes; you may still verify with your password.'
          : 'Invalid clock-in PIN.',
      );
    }

    if (user.failedPinAttempts > 0 || user.pinLockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedPinAttempts: 0, pinLockedUntil: null },
      });
    }
  }
}
