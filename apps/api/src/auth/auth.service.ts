import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApprovalStatus, EmploymentStatus, RoleCode } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  hashSecret,
  isValidClockPin,
  signJwt,
  verifySecret,
} from './crypto.util';
import {
  AdminPinLoginDto,
  ConfirmTotpDto,
  CreateQrChallengeDto,
  LoginDto,
  PinLoginDto,
  RegisterMobileAccountDto,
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
   * Mobile Staff Self-Registration.
   * Creates a User + Employee in PENDING status (isActive = false) until an Admin approves it.
   */
  async registerMobileAccount(dto: RegisterMobileAccountDto) {
    const email = dto.email.toLowerCase().trim();
    const firstName = dto.firstName.trim();
    const lastName = dto.lastName.trim();
    if (!firstName || !lastName) {
      throw new BadRequestException('First name and last name are required.');
    }

    const existingEmail = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingEmail) {
      throw new ConflictException('An account with this email already exists.');
    }

    const [employeeRole, defaultBranch] = await Promise.all([
      this.prisma.role.findUnique({ where: { code: RoleCode.EMPLOYEE } }),
      this.prisma.branch.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    if (!employeeRole) {
      throw new NotFoundException('Employee role is not configured yet.');
    }
    if (!defaultBranch) {
      throw new NotFoundException('No active branch is configured yet.');
    }

    let employeeCode = dto.employeeCode?.trim().toUpperCase();
    if (employeeCode) {
      const existingEmp = await this.prisma.employee.findUnique({
        where: { employeeCode },
        select: { id: true },
      });
      if (existingEmp) {
        throw new ConflictException(
          `Employee code "${employeeCode}" is already taken.`,
        );
      }
    } else {
      // Auto-generate a unique EMP-XXXX code
      for (let i = 0; i < 10; i++) {
        const candidate = `EMP-${Math.floor(1000 + Math.random() * 9000)}`;
        const exists = await this.prisma.employee.findUnique({
          where: { employeeCode: candidate },
          select: { id: true },
        });
        if (!exists) {
          employeeCode = candidate;
          break;
        }
      }
      employeeCode = employeeCode ?? `EMP-${Date.now().toString().slice(-5)}`;
    }

    const passwordHash = await hashSecret(dto.password);
    const totpSecret = generateTotpSecret();

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          totpSecret,
          totpEnabled: true,
          roleId: employeeRole.id,
          homeBranchId: defaultBranch.id,
          isActive: false,
          registrationStatus: ApprovalStatus.PENDING,
        },
      });

      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          homeBranchId: defaultBranch.id,
          employeeCode,
          firstName,
          lastName,
          contactNumber: dto.contactNumber?.trim() || null,
          hireDate: new Date(),
          employmentStatus: EmploymentStatus.PROBATIONARY,
          employmentClassification: 'REGULAR',
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'MOBILE_ACCOUNT_REGISTERED',
          entityType: 'User',
          entityId: user.id,
          newValue: {
            email,
            employeeCode,
            firstName,
            lastName,
            registrationStatus: ApprovalStatus.PENDING,
          },
        },
      });

      return { user, employee };
    });

    return {
      registered: true,
      registrationStatus: ApprovalStatus.PENDING,
      message:
        'Registration submitted! Please wait for an administrator to approve your account before signing in.',
      user: {
        id: created.user.id,
        email: created.user.email,
        employeeCode: created.employee.employeeCode,
        fullName: `${created.employee.firstName} ${created.employee.lastName}`,
      },
    };
  }

  /**
   * Sign-In (authentication only — decoupled from attendance).
   * Time in and time out happen exclusively through validated attendance QR scans.
   */
  async login(dto: LoginDto, _meta?: { ip?: string; userAgent?: string }) {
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

    if (!user) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    if (user.registrationStatus === ApprovalStatus.PENDING) {
      throw new UnauthorizedException(
        'Your account registration is pending admin approval.',
      );
    }

    if (user.registrationStatus === ApprovalStatus.REJECTED) {
      throw new UnauthorizedException(
        'Your account registration was rejected by an administrator.',
      );
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Your account is inactive or disabled.');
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

      // Verify optional 6-digit TOTP code when provided
      if (providedTotp && user.totpEnabled && user.totpSecret) {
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

    const openRecord = user.employee
      ? await this.findOpenAttendanceRecord(user.employee.id)
      : null;

    return {
      accessToken,
      attendance: {
        autoClockInApplied: false,
        clockInEvent: null,
        isTimedIn: Boolean(openRecord),
        activeRecordId: openRecord?.id ?? null,
        timeIn: openRecord?.timeIn?.toISOString() ?? null,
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
   * Passwordless Web Sign-In using Employee Code + 6-digit Refreshing TOTP PIN.
   * Decoupled from attendance: does NOT create or modify attendance records.
   */
  async pinLogin(dto: PinLoginDto, _meta?: { ip?: string; userAgent?: string }) {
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

    return this.issueSession(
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
    );
  }

  /**
   * Web Admin Console Sign-In using Admin Code (e.g., ADM-001) + static PIN (e.g., 102030).
   * Restricted to OWNER, PAYROLL_OFFICER, ACCOUNTANT, and BRANCH_MANAGER roles.
   * Decoupled from attendance: never creates or modifies attendance records.
   */
  async adminPinLogin(dto: AdminPinLoginDto) {
    const code = dto.adminCode.trim().toUpperCase();
    const employee = await this.prisma.employee.findUnique({
      where: { employeeCode: code },
      include: {
        user: {
          include: { role: true },
        },
      },
    });

    if (!employee?.user || !employee.user.isActive) {
      throw new UnauthorizedException('Invalid admin code or PIN.');
    }

    const user = employee.user;
    if (user.role.code === 'EMPLOYEE') {
      throw new ForbiddenException(
        'This account does not have Admin Console privileges.',
      );
    }

    await this.verifyClockCredential(user.id, dto.pin.trim(), 'PIN');

    await this.auditService.log({
      userId: user.id,
      action: 'ADMIN_CONSOLE_LOGIN',
      entityType: 'User',
      entityId: user.id,
      newValue: { adminCode: employee.employeeCode, role: user.role.code },
    });

    return this.issueSession(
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
    );
  }

  /**
   * Website generates a short-lived random QR login challenge persisted in Supabase PostgreSQL.
   * Login QR is strictly for authentication; attendance requires a dedicated attendance QR scan.
   */
  createQrChallenge(dto: CreateQrChallengeDto) {
    const ttlMs = (dto.ttlSeconds ?? 60) * 1000;
    return this.qrChallengeService.create(false, ttlMs);
  }

  /**
   * Signed-in mobile app scans the Website Login QR and approves authentication only.
   * Does NOT create or modify attendance records.
   */
  async approveQrChallenge(
    mobileUserId: string,
    challengeId: string,
    _meta?: { ip?: string; userAgent?: string },
  ) {
    await this.qrChallengeService.getPending(challengeId);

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

    const sessionPayload = await this.issueSession(
      user.id,
      user.email,
      user.role.code,
      user.homeBranchId,
      user.employee,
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

  private async findOpenAttendanceRecord(employeeId: string) {
    return this.prisma.attendanceRecord.findFirst({
      where: {
        employeeId,
        timeIn: { not: null },
        timeOut: null,
      },
      orderBy: { workDate: 'desc' },
      select: { id: true, workDate: true, timeIn: true },
    });
  }

  private async issueSession(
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
  ) {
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

    const openRecord = employee
      ? await this.findOpenAttendanceRecord(employee.id)
      : null;

    return {
      accessToken,
      attendance: {
        autoClockInApplied: false,
        clockInEvent: null,
        isTimedIn: Boolean(openRecord),
        activeRecordId: openRecord?.id ?? null,
        timeIn: openRecord?.timeIn?.toISOString() ?? null,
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
   * Log-Out (decoupled from attendance).
   * NEVER creates or modifies any attendance event or attendance record.
   * Reports whether the staff member is still timed in so the UI can display
   * a confirmation prompt ("You haven't timed out. Time out now?") if desired.
   */
  async logout(userId: string, _meta?: { ip?: string; userAgent?: string }) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
      select: { id: true, employeeCode: true },
    });

    const openRecord = employee
      ? await this.findOpenAttendanceRecord(employee.id)
      : null;

    await this.auditService.log({
      userId,
      action: 'USER_LOGOUT',
      entityType: 'User',
      entityId: userId,
      newValue: {
        stillTimedIn: Boolean(openRecord),
        activeRecordId: openRecord?.id ?? null,
      },
    });

    return {
      loggedOut: true,
      autoClockOutApplied: false,
      clockOutEvent: null,
      stillTimedIn: Boolean(openRecord),
      activeRecordId: openRecord?.id ?? null,
      timeIn: openRecord?.timeIn?.toISOString() ?? null,
      promptMessage: openRecord
        ? "You haven't timed out. Time out now?"
        : null,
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
