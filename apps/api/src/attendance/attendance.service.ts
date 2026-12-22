import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApprovalStatus,
  AttendanceCorrectionType,
  AttendanceEventType,
  AttendanceRecordStatus,
  AttendanceScanOutcome,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  buildZonedTimestamp,
  computeAutoCloseWindow,
  computeDistanceMeters,
  countAbsentWorkdays,
  evaluateAttendance,
  getWorkDateKey,
  signAttendanceQrPayload,
  verifyAttendanceQrPayload,
  workDateKeyToDate,
} from './attendance-calculator.util';
import {
  AttendancePolicyConfig,
  DEFAULT_SHIFT_SCHEDULE,
  ShiftScheduleConfig,
} from './attendance-config';
import {
  AdminAttendanceRecordsQueryDto,
  AdminOverrideAttendanceDto,
  ApproveAttendanceRecordDto,
  CreateAttendanceCorrectionDto,
  ExceptionReportQueryDto,
  GenerateAttendanceQrDto,
  QrScanAttendanceDto,
  RegisterDeviceDto,
  ReopenAttendancePeriodDto,
  ReviewAttendanceCorrectionDto,
} from './dto/attendance.dto';

const PAYROLL_ELIGIBLE_STATUSES = new Set<AttendanceRecordStatus>([
  AttendanceRecordStatus.COMPLETE,
  AttendanceRecordStatus.APPROVED,
  AttendanceRecordStatus.ADJUSTED,
]);

@Injectable()
export class AttendanceService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private activeStaffCache = new Map<string, { data: any; expiresAt: number }>();
  private static readonly ACTIVE_STAFF_CACHE_TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
    private readonly auditService: AuditService,
  ) {}

  invalidateActiveStaffCache() {
    this.activeStaffCache.clear();
  }

  private getQrSigningSecret(): string {
    return (
      process.env.ATTENDANCE_QR_SECRET ??
      process.env.JWT_SECRET ??
      'dev-only-attendance-qr-secret'
    );
  }

  private async resolveEmployeeForUser(userId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
      include: {
        workSchedule: true,
        homeBranch: {
          select: {
            id: true,
            code: true,
            name: true,
            latitude: true,
            longitude: true,
            allowedIps: true,
          },
        },
      },
    });

    if (!employee) {
      throw new NotFoundException(
        'No linked employee profile found for this staff account.',
      );
    }

    return employee;
  }

  private toScheduleConfig(
    schedule?: {
      startTime: string;
      endTime: string;
      mealBreakMinutes: number;
      restDays: number[];
      isOvernight: boolean;
    } | null,
  ): ShiftScheduleConfig {
    if (!schedule) return DEFAULT_SHIFT_SCHEDULE;
    return {
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      mealBreakMinutes: schedule.mealBreakMinutes,
      restDays: schedule.restDays,
      isOvernight: schedule.isOvernight,
    };
  }

  private async assertWorkDateNotLocked(
    workDate: Date,
    branchId?: string | null,
  ): Promise<void> {
    const lockedPeriod = await this.prisma.payrollPeriod.findFirst({
      where: {
        attendanceLockedAt: { not: null },
        startDate: { lte: workDate },
        endDate: { gte: workDate },
        OR: branchId
          ? [{ branchId: null }, { branchId }]
          : [{ branchId: null }],
      },
      select: { id: true, code: true },
    });

    if (lockedPeriod) {
      throw new ForbiddenException(
        `Attendance for payroll period ${lockedPeriod.code} is locked. HR must reopen the period before making changes.`,
      );
    }
  }

  private async recordScanLog(params: {
    employeeId?: string | null;
    tokenId?: string | null;
    outcome: AttendanceScanOutcome;
    reason?: string;
    sourceIp?: string;
    deviceId?: string;
    latitude?: number;
    longitude?: number;
    distanceMeters?: number;
    occurredAt?: Date;
  }) {
    return this.prisma.attendanceScanLog.create({
      data: {
        employeeId: params.employeeId ?? null,
        tokenId: params.tokenId ?? null,
        outcome: params.outcome,
        reason: params.reason,
        sourceIp: params.sourceIp,
        deviceId: params.deviceId,
        latitude: params.latitude,
        longitude: params.longitude,
        distanceMeters: params.distanceMeters,
        occurredAt: params.occurredAt ?? new Date(),
      },
    });
  }

  private async getApprovedOvertimeMinutes(
    employeeId: string,
    workDate: Date,
  ): Promise<number> {
    const [otRequests, otAdjustments] = await Promise.all([
      this.prisma.overtimeRequest.findMany({
        where: {
          employeeId,
          workDate,
          status: ApprovalStatus.APPROVED,
        },
        select: { minutes: true },
      }),
      this.prisma.attendanceAdjustment.findMany({
        where: {
          employeeId,
          workDate,
          correctionType: AttendanceCorrectionType.OVERTIME,
          status: ApprovalStatus.APPROVED,
        },
        select: { requestedOtMinutes: true },
      }),
    ]);

    const fromOtRequests = otRequests.reduce((sum, r) => sum + r.minutes, 0);
    const fromAdjustments = otAdjustments.reduce(
      (sum, a) => sum + (a.requestedOtMinutes ?? 0),
      0,
    );
    return fromOtRequests + fromAdjustments;
  }

  /**
   * Direct non-QR clock-in / clock-out is disabled.
   */
  rejectNonQrPunch(): never {
    throw new BadRequestException(
      'Direct clock-in/clock-out is disabled. Time in and time out require scanning a valid attendance QR code.',
    );
  }

  /**
   * Generates a rotating, HMAC-signed, time-limited, single-use attendance QR token.
   */
  async generateAttendanceQrToken(
    dto: GenerateAttendanceQrDto,
    requester?: AuthenticatedUser,
    now = new Date(),
  ) {
    const policy = await this.settingsService.getAttendancePolicy();
    const ttlSeconds = Math.min(
      300,
      Math.max(15, dto.ttlSeconds ?? policy.qrTokenTtlSeconds),
    );
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const tokenId = randomBytes(16).toString('hex');
    const branchId = dto.branchId ?? requester?.homeBranchId ?? null;

    const { qrPayload, signature } = signAttendanceQrPayload(
      tokenId,
      expiresAt.getTime(),
      this.getQrSigningSecret(),
    );

    // Opportunistically clean up expired tokens older than 1 hour
    const cleanupBefore = new Date(now.getTime() - 60 * 60 * 1000);
    await this.prisma.attendanceQrToken.deleteMany({
      where: { expiresAt: { lt: cleanupBefore } },
    });

    await this.prisma.attendanceQrToken.create({
      data: {
        tokenId,
        branchId,
        issuedForUserId: dto.forUserId ?? null,
        signature,
        expiresAt,
      },
    });

    return {
      tokenId,
      qrPayload,
      branchId,
      ttlSeconds,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Non-PII status check for kiosk screens to immediately rotate after a token is consumed.
   */
  async getAttendanceQrTokenStatus(tokenId: string) {
    const token = await this.prisma.attendanceQrToken.findUnique({
      where: { tokenId: tokenId.trim() },
      select: { consumedAt: true, expiresAt: true },
    });

    if (!token) {
      return { status: 'EXPIRED' as const, consumed: false };
    }

    if (token.consumedAt) {
      return { status: 'CONSUMED' as const, consumed: true };
    }

    if (token.expiresAt.getTime() <= Date.now()) {
      return { status: 'EXPIRED' as const, consumed: false };
    }

    return { status: 'ACTIVE' as const, consumed: false };
  }

  /**
   * Explicit QR Time In / Time Out.
   * - Validates rotating signed QR token server-side (rejects invalid, expired, or reused tokens).
   * - Enforces optional company-configurable device registration, office IP, and geofence checks.
   * - Enforces configurable duplicate-scan cooldown (default 3 min).
   * - Auto-closes any stale open record from a previous day so open shifts never roll over.
   * - First valid scan of the day = TIME IN; next valid scan = TIME OUT with shift validation.
   */
  async scanAttendanceQr(
    userId: string,
    dto: QrScanAttendanceDto,
    meta: { ip?: string; userAgent?: string },
    now = new Date(),
  ) {
    const policy = await this.settingsService.getAttendancePolicy();
    const employee = await this.resolveEmployeeForUser(userId);

    // 1. Validate HMAC-signed QR payload format & signature
    const parsed = verifyAttendanceQrPayload(
      dto.qrPayload,
      this.getQrSigningSecret(),
    );
    if (!parsed) {
      await this.recordScanLog({
        employeeId: employee.id,
        outcome: AttendanceScanOutcome.REJECTED_INVALID,
        reason: 'Invalid or tampered attendance QR payload.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        occurredAt: now,
      });
      throw new BadRequestException('Invalid or tampered attendance QR code.');
    }

    // 2. Validate token existence, reuse, and expiration
    const token = await this.prisma.attendanceQrToken.findUnique({
      where: { tokenId: parsed.tokenId },
    });

    if (!token) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_INVALID,
        reason: 'QR token not found.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        occurredAt: now,
      });
      throw new UnauthorizedException('Attendance QR code is invalid.');
    }

    if (token.consumedAt) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_REUSED,
        reason: 'QR token has already been used.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        occurredAt: now,
      });
      throw new UnauthorizedException(
        'This QR code has already been used. Please scan a fresh code.',
      );
    }

    if (
      token.expiresAt.getTime() <= now.getTime() ||
      parsed.expiresAtSec * 1000 <= now.getTime()
    ) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_EXPIRED,
        reason: 'QR token has expired.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        occurredAt: now,
      });
      throw new UnauthorizedException(
        'This QR code has expired. Please scan the latest rotating QR code.',
      );
    }

    if (token.issuedForUserId && token.issuedForUserId !== userId) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_INVALID,
        reason: 'QR token belongs to another employee.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        occurredAt: now,
      });
      throw new ForbiddenException(
        'This QR code is bound to another employee.',
      );
    }

    // 3. Optional company-configurable security validations
    await this.enforceSecurityPolicies(policy, employee, userId, dto, meta, now, parsed.tokenId);

    // 4. Duplicate scan cooldown (default 3 minutes): ignore duplicate scans within cooldown
    const cooldownMs = policy.scanCooldownMinutes * 60_000;
    const recentEvent = await this.prisma.attendanceEvent.findFirst({
      where: { employeeId: employee.id },
      orderBy: { occurredAt: 'desc' },
    });

    if (
      recentEvent &&
      now.getTime() - recentEvent.occurredAt.getTime() < cooldownMs
    ) {
      const retryAfterSeconds = Math.ceil(
        (cooldownMs - (now.getTime() - recentEvent.occurredAt.getTime())) /
          1000,
      );

      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.IGNORED_DUPLICATE,
        reason: `Duplicate scan ignored within ${policy.scanCooldownMinutes}-minute cooldown.`,
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        occurredAt: now,
      });

      return {
        ignored: true,
        reason: 'DUPLICATE_WITHIN_COOLDOWN',
        cooldownMinutes: policy.scanCooldownMinutes,
        retryAfterSeconds,
        event: null,
        record: null,
        timezone: policy.timezone,
      };
    }

    // 5. Determine workDate in company timezone and prevent open records rolling over from previous days
    const workDateKey = getWorkDateKey(now, policy.timezone);
    const workDate = workDateKeyToDate(workDateKey);

    await this.autoCloseStaleRecordsForEmployee(employee.id, workDate, now, policy);

    // 6. Reject if workDate belongs to a locked payroll period
    try {
      await this.assertWorkDateNotLocked(workDate, employee.homeBranchId);
    } catch (err) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_PERIOD_LOCKED,
        reason: 'Payroll period attendance is locked.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        occurredAt: now,
      });
      throw err;
    }

    // 7. First valid scan of the day = CLOCK_IN; next valid scan = CLOCK_OUT
    const existingRecord = await this.prisma.attendanceRecord.findUnique({
      where: {
        employeeId_workDate: {
          employeeId: employee.id,
          workDate,
        },
      },
    });

    if (existingRecord?.timeIn && existingRecord?.timeOut) {
      await this.recordScanLog({
        employeeId: employee.id,
        tokenId: parsed.tokenId,
        outcome: AttendanceScanOutcome.REJECTED_ALREADY_COMPLETED,
        reason: 'Attendance for today already has both time in and time out.',
        sourceIp: meta.ip,
        deviceId: dto.deviceId,
        occurredAt: now,
      });
      throw new ConflictException(
        'You have already timed in and timed out for today. Submit a correction request if an adjustment is needed.',
      );
    }

    const schedule = this.toScheduleConfig(employee.workSchedule);
    const isClockIn = !existingRecord || !existingRecord.timeIn;
    const eventType = isClockIn
      ? AttendanceEventType.CLOCK_IN
      : AttendanceEventType.CLOCK_OUT;

    const approvedOtMinutes = isClockIn
      ? 0
      : await this.getApprovedOvertimeMinutes(employee.id, workDate);

    const evaluation = evaluateAttendance({
      workDateKey,
      timeIn: isClockIn ? now : existingRecord.timeIn!,
      timeOut: isClockIn ? null : now,
      schedule,
      policy,
      approvedOvertimeMinutes: approvedOtMinutes,
    });

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.attendanceQrToken.update({
        where: { tokenId: parsed.tokenId },
        data: {
          consumedAt: now,
          consumedByEmpId: employee.id,
        },
      });

      const event = await tx.attendanceEvent.create({
        data: {
          employeeId: employee.id,
          eventType,
          occurredAt: now,
          qrTokenId: parsed.tokenId,
          deviceId: dto.deviceId,
          latitude: dto.latitude,
          longitude: dto.longitude,
          sourceIp: meta.ip,
          userAgent: meta.userAgent,
          notes: dto.notes ?? `QR_SCAN_${eventType}`,
        },
      });

      const record = existingRecord
        ? await tx.attendanceRecord.update({
            where: { id: existingRecord.id },
            data: isClockIn
              ? {
                  timeIn: now,
                  originalTimeIn: existingRecord.originalTimeIn ?? now,
                  lateMinutes: evaluation.lateMinutes,
                  exceptionFlags: evaluation.exceptionFlags,
                  status: evaluation.status,
                }
              : {
                  timeOut: now,
                  originalTimeOut: existingRecord.originalTimeOut ?? now,
                  regularMinutes: evaluation.regularMinutes,
                  overtimeMinutes: evaluation.overtimeMinutes,
                  nightDiffMinutes: evaluation.nightDiffMinutes,
                  lateMinutes: evaluation.lateMinutes,
                  undertimeMinutes: evaluation.undertimeMinutes,
                  isEarlyOut: evaluation.isEarlyOut,
                  exceptionFlags: evaluation.exceptionFlags,
                  status: evaluation.status,
                },
          })
        : await tx.attendanceRecord.create({
            data: {
              employeeId: employee.id,
              workDate,
              timeIn: now,
              originalTimeIn: now,
              lateMinutes: evaluation.lateMinutes,
              exceptionFlags: evaluation.exceptionFlags,
              status: evaluation.status,
            },
          });

      await tx.attendanceScanLog.create({
        data: {
          employeeId: employee.id,
          tokenId: parsed.tokenId,
          outcome: AttendanceScanOutcome.ACCEPTED,
          reason: `Accepted ${eventType}`,
          sourceIp: meta.ip,
          deviceId: dto.deviceId,
          latitude: dto.latitude,
          longitude: dto.longitude,
          occurredAt: now,
        },
      });

      return { event, record };
    });

    return {
      ignored: false,
      action: eventType,
      status: isClockIn ? 'CLOCKED_IN' : 'CLOCKED_OUT',
      event: result.event,
      record: result.record,
      evaluation,
      timezone: policy.timezone,
    };
  }

  private async enforceSecurityPolicies(
    policy: AttendancePolicyConfig,
    employee: {
      id: string;
      homeBranch: {
        latitude: number | null;
        longitude: number | null;
        allowedIps: string[];
      };
    },
    userId: string,
    dto: QrScanAttendanceDto,
    meta: { ip?: string },
    now: Date,
    tokenId: string,
  ) {
    if (policy.requireRegisteredDevice) {
      if (!dto.deviceId) {
        await this.recordScanLog({
          employeeId: employee.id,
          tokenId,
          outcome: AttendanceScanOutcome.REJECTED_DEVICE,
          reason: 'Device ID missing while device registration is required.',
          sourceIp: meta.ip,
          occurredAt: now,
        });
        throw new ForbiddenException(
          'A registered device is required to scan attendance QR codes.',
        );
      }

      const registered = await this.prisma.registeredDevice.findFirst({
        where: { userId, deviceId: dto.deviceId, isActive: true },
      });

      if (!registered) {
        await this.recordScanLog({
          employeeId: employee.id,
          tokenId,
          outcome: AttendanceScanOutcome.REJECTED_DEVICE,
          reason: 'Device is not registered for this staff account.',
          sourceIp: meta.ip,
          deviceId: dto.deviceId,
          occurredAt: now,
        });
        throw new ForbiddenException(
          'This device is not registered for attendance scanning.',
        );
      }
    }

    if (policy.requireOfficeNetwork) {
      const allowedIps = new Set([
        ...policy.allowedOfficeIps,
        ...employee.homeBranch.allowedIps,
      ]);
      const clientIp = (meta.ip ?? '').trim();
      if (!clientIp || (allowedIps.size > 0 && !allowedIps.has(clientIp))) {
        await this.recordScanLog({
          employeeId: employee.id,
          tokenId,
          outcome: AttendanceScanOutcome.REJECTED_IP,
          reason: `IP ${clientIp || 'unknown'} is not in allowed office network list.`,
          sourceIp: meta.ip,
          deviceId: dto.deviceId,
          occurredAt: now,
        });
        throw new ForbiddenException(
          'Attendance scanning is restricted to the office network.',
        );
      }
    }

    if (policy.requireGeofence) {
      const branchLat = employee.homeBranch.latitude;
      const branchLon = employee.homeBranch.longitude;
      if (branchLat != null && branchLon != null) {
        if (dto.latitude == null || dto.longitude == null) {
          await this.recordScanLog({
            employeeId: employee.id,
            tokenId,
            outcome: AttendanceScanOutcome.REJECTED_GEOFENCE,
            reason: 'GPS coordinates missing while geofence is required.',
            sourceIp: meta.ip,
            deviceId: dto.deviceId,
            occurredAt: now,
          });
          throw new ForbiddenException(
            'Location coordinates are required to verify branch geofence.',
          );
        }

        const distanceMeters = computeDistanceMeters(
          dto.latitude,
          dto.longitude,
          branchLat,
          branchLon,
        );

        if (distanceMeters > policy.geofenceRadiusMeters) {
          await this.recordScanLog({
            employeeId: employee.id,
            tokenId,
            outcome: AttendanceScanOutcome.REJECTED_GEOFENCE,
            reason: `Outside geofence (${Math.round(distanceMeters)}m > ${policy.geofenceRadiusMeters}m).`,
            sourceIp: meta.ip,
            deviceId: dto.deviceId,
            latitude: dto.latitude,
            longitude: dto.longitude,
            distanceMeters,
            occurredAt: now,
          });
          throw new ForbiddenException(
            `You are outside the allowed office geofence (${Math.round(distanceMeters)}m away, max ${policy.geofenceRadiusMeters}m).`,
          );
        }
      }
    }
  }

  private async autoCloseStaleRecordsForEmployee(
    employeeId: string,
    todayWorkDate: Date,
    now: Date,
    policy: AttendancePolicyConfig,
  ) {
    const staleOpenRecords = await this.prisma.attendanceRecord.findMany({
      where: {
        employeeId,
        workDate: { lt: todayWorkDate },
        timeIn: { not: null },
        timeOut: null,
        isAutoClosed: false,
      },
      include: {
        employee: { include: { workSchedule: true } },
      },
    });

    for (const record of staleOpenRecords) {
      await this.autoCloseSingleRecord(record, now, policy);
    }
  }

  private async autoCloseSingleRecord(
    record: {
      id: string;
      employeeId: string;
      workDate: Date;
      timeIn: Date | null;
      status: AttendanceRecordStatus;
      employee: {
        homeBranchId: string;
        workSchedule: {
          startTime: string;
          endTime: string;
          mealBreakMinutes: number;
          restDays: number[];
          isOvernight: boolean;
        } | null;
      };
    },
    now: Date,
    policy: AttendancePolicyConfig,
  ): Promise<boolean> {
    if (!record.timeIn) return false;

    const lockedPeriod = await this.prisma.payrollPeriod.findFirst({
      where: {
        attendanceLockedAt: { not: null },
        startDate: { lte: record.workDate },
        endDate: { gte: record.workDate },
        OR: [{ branchId: null }, { branchId: record.employee.homeBranchId }],
      },
      select: { id: true },
    });
    if (lockedPeriod) return false;

    const workDateKey = record.workDate.toISOString().slice(0, 10);
    const schedule = this.toScheduleConfig(record.employee.workSchedule);
    const { autoCloseTimeOut } = computeAutoCloseWindow(
      workDateKey,
      schedule,
      policy,
    );

    // Ensure autoCloseTimeOut is never earlier than timeIn
    const effectiveTimeOut =
      autoCloseTimeOut.getTime() < record.timeIn.getTime()
        ? record.timeIn
        : autoCloseTimeOut;

    const evaluation = evaluateAttendance({
      workDateKey,
      timeIn: record.timeIn,
      timeOut: effectiveTimeOut,
      schedule,
      policy,
      approvedOvertimeMinutes: 0,
      isAutoClosed: true,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.attendanceRecord.update({
        where: { id: record.id },
        data: {
          timeOut: effectiveTimeOut,
          // Keep originalTimeOut null because the employee never scanned out
          regularMinutes: evaluation.regularMinutes,
          lateMinutes: evaluation.lateMinutes,
          undertimeMinutes: evaluation.undertimeMinutes,
          overtimeMinutes: 0,
          nightDiffMinutes: evaluation.nightDiffMinutes,
          isEarlyOut: false,
          isAutoClosed: true,
          autoClosedAt: now,
          exceptionFlags: evaluation.exceptionFlags,
          status: AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL,
        },
      });

      await tx.auditLog.create({
        data: {
          action: 'AUTO_CLOSE_MISSING_TIMEOUT',
          entityType: 'AttendanceRecord',
          entityId: record.id,
          oldValue: { status: record.status, timeOut: null },
          newValue: {
            status: AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL,
            timeOut: effectiveTimeOut.toISOString(),
            isAutoClosed: true,
          },
        },
      });
    });

    return true;
  }

  /**
   * Auto-closes all open attendance records that have passed the missing time-out cutoff
   * (default: 2 hours after shift end) OR belong to a prior calendar day.
   */
  async autoCloseMissingTimeOuts(referenceNow = new Date()) {
    const policy = await this.settingsService.getAttendancePolicy();
    const todayKey = getWorkDateKey(referenceNow, policy.timezone);

    const openRecords = await this.prisma.attendanceRecord.findMany({
      where: {
        timeIn: { not: null },
        timeOut: null,
        isAutoClosed: false,
      },
      include: {
        employee: {
          include: { workSchedule: true },
        },
      },
    });

    const closedRecordIds: string[] = [];

    for (const record of openRecords) {
      const workDateKey = record.workDate.toISOString().slice(0, 10);
      const schedule = this.toScheduleConfig(record.employee.workSchedule);
      const { cutoffAt } = computeAutoCloseWindow(
        workDateKey,
        schedule,
        policy,
      );

      const pastCutoff = referenceNow.getTime() >= cutoffAt.getTime();
      const isPriorDay = workDateKey < todayKey;

      if (pastCutoff || isPriorDay) {
        const closed = await this.autoCloseSingleRecord(
          record,
          referenceNow,
          policy,
        );
        if (closed) {
          closedRecordIds.push(record.id);
        }
      }
    }

    return {
      processedAt: referenceNow.toISOString(),
      closedCount: closedRecordIds.length,
      closedRecordIds,
    };
  }

  async getMyAttendance(userId: string) {
    const policy = await this.settingsService.getAttendancePolicy();
    const employee = await this.resolveEmployeeForUser(userId);
    const todayWorkDate = workDateKeyToDate(
      getWorkDateKey(new Date(), policy.timezone),
    );

    const [todayRecord, latestEvent, recentEvents, records, corrections, scanLogs] =
      await Promise.all([
        this.prisma.attendanceRecord.findUnique({
          where: {
            employeeId_workDate: {
              employeeId: employee.id,
              workDate: todayWorkDate,
            },
          },
        }),
        this.prisma.attendanceEvent.findFirst({
          where: { employeeId: employee.id },
          orderBy: { occurredAt: 'desc' },
        }),
        this.prisma.attendanceEvent.findMany({
          where: { employeeId: employee.id },
          orderBy: { occurredAt: 'desc' },
          take: 120,
        }),
        this.prisma.attendanceRecord.findMany({
          where: { employeeId: employee.id },
          orderBy: { workDate: 'desc' },
          take: 62,
        }),
        this.prisma.attendanceAdjustment.findMany({
          where: { employeeId: employee.id },
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: {
            approvals: {
              orderBy: { decidedAt: 'desc' },
              include: {
                approver: {
                  select: {
                    email: true,
                    employee: {
                      select: { firstName: true, lastName: true },
                    },
                  },
                },
              },
            },
          },
        }),
        this.prisma.attendanceScanLog.findMany({
          where: { employeeId: employee.id },
          orderBy: { occurredAt: 'desc' },
          take: 100,
        }),
      ]);

    const isTimedIn = Boolean(todayRecord?.timeIn && !todayRecord?.timeOut);

    return {
      timezone: policy.timezone,
      currentStatus: isTimedIn ? 'CLOCKED_IN' : 'CLOCKED_OUT',
      todayRecord,
      latestEvent,
      recentEvents,
      records,
      corrections,
      scanLogs,
    };
  }

  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    const device = await this.prisma.registeredDevice.upsert({
      where: {
        userId_deviceId: {
          userId,
          deviceId: dto.deviceId.trim(),
        },
      },
      update: {
        deviceLabel: dto.deviceLabel,
        isActive: true,
      },
      create: {
        userId,
        deviceId: dto.deviceId.trim(),
        deviceLabel: dto.deviceLabel,
        isActive: true,
      },
    });

    await this.auditService.log({
      userId,
      action: 'ATTENDANCE_DEVICE_REGISTERED',
      entityType: 'RegisteredDevice',
      entityId: device.id,
      newValue: { deviceId: device.deviceId, deviceLabel: device.deviceLabel },
    });

    return device;
  }

  async submitCorrectionRequest(
    userId: string,
    dto: CreateAttendanceCorrectionDto,
  ) {
    const employee = await this.resolveEmployeeForUser(userId);
    const workDate = workDateKeyToDate(dto.workDate.slice(0, 10));

    await this.assertWorkDateNotLocked(workDate, employee.homeBranchId);

    if (
      dto.correctionType === AttendanceCorrectionType.OVERTIME &&
      !dto.requestedOtMinutes &&
      !dto.requestedTimeOut
    ) {
      throw new BadRequestException(
        'Overtime requests must specify requestedOtMinutes or requestedTimeOut.',
      );
    }

    if (
      (dto.correctionType === AttendanceCorrectionType.MISSED_PUNCH ||
        dto.correctionType === AttendanceCorrectionType.WRONG_PUNCH) &&
      !dto.requestedTimeIn &&
      !dto.requestedTimeOut
    ) {
      throw new BadRequestException(
        'Provide at least a requestedTimeIn or requestedTimeOut.',
      );
    }

    const existingRecord = await this.prisma.attendanceRecord.findUnique({
      where: {
        employeeId_workDate: {
          employeeId: employee.id,
          workDate,
        },
      },
      select: { id: true },
    });

    const created = await this.prisma.attendanceAdjustment.create({
      data: {
        employeeId: employee.id,
        attendanceRecordId: existingRecord?.id ?? null,
        correctionType: dto.correctionType,
        workDate,
        requestedTimeIn: dto.requestedTimeIn
          ? new Date(dto.requestedTimeIn)
          : null,
        requestedTimeOut: dto.requestedTimeOut
          ? new Date(dto.requestedTimeOut)
          : null,
        requestedOtMinutes: dto.requestedOtMinutes ?? null,
        reason: dto.reason,
        attachmentUrl: dto.attachmentUrl ?? null,
        status: ApprovalStatus.PENDING,
      },
    });

    await this.auditService.log({
      userId,
      action: 'ATTENDANCE_CORRECTION_SUBMITTED',
      entityType: 'AttendanceAdjustment',
      entityId: created.id,
      newValue: {
        correctionType: created.correctionType,
        workDate: dto.workDate,
        reason: dto.reason,
        attachmentUrl: dto.attachmentUrl ?? null,
      },
    });

    return created;
  }

  /**
   * Approve or reject another staff member's attendance correction request.
   * Guardrails enforced:
   * - ACCOUNTANT is blocked from editing/reviewing attendance.
   * - BRANCH_MANAGER is strictly scoped to employees in their homeBranchId.
   * - Self-approval is prohibited for all roles.
   * - Locked payroll periods reject changes until HR reopens them.
   * - Original punches (originalTimeIn / originalTimeOut & attendance_events) are NEVER overwritten.
   * - Employee is notified upon approval or rejection.
   */
  async reviewCorrectionRequest(
    reviewer: AuthenticatedUser,
    adjustmentId: string,
    dto: ReviewAttendanceCorrectionDto,
  ) {
    if (reviewer.role === Role.ACCOUNTANT) {
      throw new ForbiddenException(
        'Accountants are not permitted to edit or approve attendance records.',
      );
    }

    if (dto.decision === ApprovalStatus.PENDING) {
      throw new BadRequestException(
        'Review decision must be APPROVED or REJECTED.',
      );
    }

    const adjustment = await this.prisma.attendanceAdjustment.findUnique({
      where: { id: adjustmentId },
      include: {
        employee: {
          include: { workSchedule: true },
        },
      },
    });

    if (!adjustment) {
      throw new NotFoundException('Attendance correction request not found.');
    }

    if (
      reviewer.role === Role.BRANCH_MANAGER &&
      adjustment.employee.homeBranchId !== reviewer.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers can only review attendance for employees in their home branch.',
      );
    }

    if (adjustment.employee.userId === reviewer.id) {
      throw new ForbiddenException(
        'Self-approval is prohibited. Another authorized approver must review your attendance correction request.',
      );
    }

    if (adjustment.status !== ApprovalStatus.PENDING) {
      throw new ConflictException(
        'This attendance correction request has already been reviewed.',
      );
    }

    await this.assertWorkDateNotLocked(
      adjustment.workDate,
      adjustment.employee.homeBranchId,
    );

    const policy = await this.settingsService.getAttendancePolicy();
    const previousStatus = adjustment.status;

    return this.prisma.$transaction(async (tx) => {
      const updatedAdjustment = await tx.attendanceAdjustment.update({
        where: { id: adjustmentId },
        data: { status: dto.decision },
      });

      const approval = await tx.attendanceApproval.create({
        data: {
          adjustmentId,
          approverId: reviewer.id,
          decision: dto.decision,
          remarks: dto.remarks,
        },
      });

      let updatedRecord = null;
      if (dto.decision === ApprovalStatus.APPROVED) {
        const existingRecord = await tx.attendanceRecord.findUnique({
          where: {
            employeeId_workDate: {
              employeeId: adjustment.employeeId,
              workDate: adjustment.workDate,
            },
          },
        });

        const workDateKey = adjustment.workDate.toISOString().slice(0, 10);
        const schedule = this.toScheduleConfig(
          adjustment.employee.workSchedule,
        );

        const nextTimeIn =
          adjustment.requestedTimeIn ?? existingRecord?.timeIn ?? null;
        const nextTimeOut =
          adjustment.requestedTimeOut ?? existingRecord?.timeOut ?? null;

        const existingOtRequests = await tx.overtimeRequest.findMany({
          where: {
            employeeId: adjustment.employeeId,
            workDate: adjustment.workDate,
            status: ApprovalStatus.APPROVED,
          },
          select: { minutes: true },
        });
        const approvedOtMinutes =
          existingOtRequests.reduce((sum, r) => sum + r.minutes, 0) +
          (adjustment.correctionType === AttendanceCorrectionType.OVERTIME
            ? (adjustment.requestedOtMinutes ?? 0)
            : 0);

        const evalResult = nextTimeIn
          ? evaluateAttendance({
              workDateKey,
              timeIn: nextTimeIn,
              timeOut: nextTimeOut,
              schedule,
              policy,
              approvedOvertimeMinutes: approvedOtMinutes,
            })
          : null;

        const recordData = {
          timeIn: nextTimeIn,
          timeOut: nextTimeOut,
          regularMinutes:
            evalResult?.regularMinutes ??
            (adjustment.correctionType ===
              AttendanceCorrectionType.OFFICIAL_BUSINESS ||
            adjustment.correctionType === AttendanceCorrectionType.WFH
              ? 480
              : 0),
          lateMinutes: evalResult?.lateMinutes ?? 0,
          undertimeMinutes: evalResult?.undertimeMinutes ?? 0,
          overtimeMinutes:
            evalResult?.overtimeMinutes ??
            (adjustment.correctionType === AttendanceCorrectionType.OVERTIME
              ? (adjustment.requestedOtMinutes ?? 0)
              : 0),
          nightDiffMinutes: evalResult?.nightDiffMinutes ?? 0,
          isEarlyOut: false,
          status: AttendanceRecordStatus.APPROVED,
        };

        if (existingRecord) {
          updatedRecord = await tx.attendanceRecord.update({
            where: { id: existingRecord.id },
            data: {
              ...recordData,
              // Never overwrite originalTimeIn / originalTimeOut
              originalTimeIn:
                existingRecord.originalTimeIn ?? existingRecord.timeIn,
              originalTimeOut:
                existingRecord.originalTimeOut ?? existingRecord.timeOut,
            },
          });
        } else {
          updatedRecord = await tx.attendanceRecord.create({
            data: {
              employeeId: adjustment.employeeId,
              workDate: adjustment.workDate,
              ...recordData,
              originalTimeIn: null,
              originalTimeOut: null,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            userId: reviewer.id,
            action: 'ATTENDANCE_RECORD_ADJUSTED',
            entityType: 'AttendanceRecord',
            entityId: updatedRecord.id,
            oldValue: existingRecord
              ? {
                  timeIn: existingRecord.timeIn?.toISOString() ?? null,
                  timeOut: existingRecord.timeOut?.toISOString() ?? null,
                  status: existingRecord.status,
                }
              : undefined,
            newValue: {
              timeIn: updatedRecord.timeIn?.toISOString() ?? null,
              timeOut: updatedRecord.timeOut?.toISOString() ?? null,
              status: updatedRecord.status,
              adjustmentId,
              correctionType: adjustment.correctionType,
              reason: adjustment.reason,
              remarks: dto.remarks ?? null,
            },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: reviewer.id,
          action: `ATTENDANCE_CORRECTION_${dto.decision}`,
          entityType: 'AttendanceAdjustment',
          entityId: adjustmentId,
          oldValue: { status: previousStatus },
          newValue: {
            status: dto.decision,
            remarks: dto.remarks ?? null,
            reason: adjustment.reason,
          },
        },
      });

      // Notify the employee about the supervisor's decision
      let notification = null;
      if (adjustment.employee.userId) {
        const workDateLabel = adjustment.workDate.toISOString().slice(0, 10);
        notification = await tx.notification.create({
          data: {
            userId: adjustment.employee.userId,
            type: `ATTENDANCE_CORRECTION_${dto.decision}`,
            title: `Attendance correction ${dto.decision.toLowerCase()}`,
            message: `Your ${adjustment.correctionType.replace(/_/g, ' ').toLowerCase()} request for ${workDateLabel} was ${dto.decision.toLowerCase()}.${dto.remarks ? ` Remarks: ${dto.remarks}` : ''}`,
            entityType: 'AttendanceAdjustment',
            entityId: adjustmentId,
          },
        });
      }

      return {
        adjustment: updatedAdjustment,
        approval,
        record: updatedRecord,
        notification,
      };
    });
  }

  /**
   * Supervisor direct approval for flagged records (e.g., early out or auto-closed missing time-out).
   */
  async approveAttendanceRecord(
    reviewer: AuthenticatedUser,
    recordId: string,
    dto: ApproveAttendanceRecordDto,
  ) {
    if (reviewer.role === Role.ACCOUNTANT) {
      throw new ForbiddenException(
        'Accountants are not permitted to approve attendance records.',
      );
    }

    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
      include: { employee: { select: { userId: true, homeBranchId: true } } },
    });

    if (!record) {
      throw new NotFoundException('Attendance record not found.');
    }

    if (
      reviewer.role === Role.BRANCH_MANAGER &&
      record.employee.homeBranchId !== reviewer.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers can only approve attendance in their home branch.',
      );
    }

    if (record.employee.userId === reviewer.id) {
      throw new ForbiddenException('Self-approval is prohibited.');
    }

    await this.assertWorkDateNotLocked(
      record.workDate,
      record.employee.homeBranchId,
    );

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceRecord.update({
        where: { id: recordId },
        data: { status: AttendanceRecordStatus.APPROVED },
      });

      await tx.auditLog.create({
        data: {
          userId: reviewer.id,
          action: 'ATTENDANCE_RECORD_APPROVED',
          entityType: 'AttendanceRecord',
          entityId: recordId,
          oldValue: { status: record.status },
          newValue: {
            status: AttendanceRecordStatus.APPROVED,
            remarks: dto.remarks ?? null,
          },
        },
      });

      if (record.employee.userId) {
        await tx.notification.create({
          data: {
            userId: record.employee.userId,
            type: 'ATTENDANCE_RECORD_APPROVED',
            title: 'Attendance record approved',
            message: `Your attendance record for ${record.workDate.toISOString().slice(0, 10)} has been approved by a supervisor.`,
            entityType: 'AttendanceRecord',
            entityId: recordId,
          },
        });
      }

      return updated;
    });
  }

  /**
   * Daily / Weekly Exception Report for HR and Supervisors.
   */
  async getExceptionReport(
    requester: AuthenticatedUser,
    query: ExceptionReportQueryDto,
  ) {
    const policy = await this.settingsService.getAttendancePolicy();
    const period = query.period ?? 'daily';
    const anchorDateKey = query.date
      ? query.date.slice(0, 10)
      : getWorkDateKey(new Date(), policy.timezone);

    const endDate = workDateKeyToDate(anchorDateKey);
    const startDate =
      period === 'weekly'
        ? new Date(endDate.getTime() - 6 * 24 * 60 * 60 * 1000)
        : endDate;

    const branchId =
      requester.role === Role.BRANCH_MANAGER
        ? requester.homeBranchId
        : query.branchId;

    const scanWindowStart = new Date(startDate.getTime() - 8 * 60 * 60 * 1000);
    const scanWindowEnd = new Date(
      endDate.getTime() + 24 * 60 * 60 * 1000 - 8 * 60 * 60 * 1000,
    );

    const [records, scanLogs] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: {
          workDate: { gte: startDate, lte: endDate },
          ...(branchId ? { employee: { homeBranchId: branchId } } : {}),
        },
        include: {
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
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.attendanceScanLog.findMany({
        where: {
          occurredAt: { gte: scanWindowStart, lt: scanWindowEnd },
          outcome: { not: AttendanceScanOutcome.ACCEPTED },
          ...(branchId ? { employee: { homeBranchId: branchId } } : {}),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: { occurredAt: 'desc' },
      }),
    ]);

    const missingTimeOuts = records.filter(
      (r) =>
        r.isAutoClosed ||
        r.status === AttendanceRecordStatus.INCOMPLETE ||
        r.status === AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL ||
        (r.timeIn && !r.timeOut),
    );

    const earlyOuts = records.filter(
      (r) =>
        r.isEarlyOut || r.exceptionFlags.includes('EARLY_OUT_NEEDS_REVIEW'),
    );

    const shortOrLongShifts = records.filter(
      (r) =>
        r.exceptionFlags.includes('VERY_SHORT_SHIFT') ||
        r.exceptionFlags.includes('VERY_LONG_SHIFT'),
    );

    const outOfGeofenceScans = scanLogs.filter(
      (s) => s.outcome === AttendanceScanOutcome.REJECTED_GEOFENCE,
    );

    const duplicateOrRejectedScans = scanLogs.filter(
      (s) => s.outcome !== AttendanceScanOutcome.REJECTED_GEOFENCE,
    );

    return {
      period,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      branchId: branchId ?? null,
      counts: {
        missingTimeOuts: missingTimeOuts.length,
        earlyOuts: earlyOuts.length,
        shortOrLongShifts: shortOrLongShifts.length,
        duplicateOrRejectedScans: duplicateOrRejectedScans.length,
        outOfGeofenceScans: outOfGeofenceScans.length,
      },
      missingTimeOuts,
      earlyOuts,
      shortOrLongShifts,
      duplicateOrRejectedScans,
      outOfGeofenceScans,
    };
  }

  /**
   * Locks attendance totals at payroll cutoff.
   * Only payroll-eligible records (COMPLETE, APPROVED, ADJUSTED) are counted;
   * unapproved / flagged / auto-closed records are excluded until approved.
   */
  async lockAttendancePeriod(
    requester: AuthenticatedUser,
    payrollPeriodId: string,
    now = new Date(),
  ) {
    const period = await this.prisma.payrollPeriod.findUnique({
      where: { id: payrollPeriodId },
    });

    if (!period) {
      throw new NotFoundException('Payroll period not found.');
    }

    if (period.attendanceLockedAt) {
      throw new ConflictException(
        'Attendance for this payroll period is already locked.',
      );
    }

    const [employees, records, approvedLeaves, holidays] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          employmentStatus: { in: ['ACTIVE', 'PROBATIONARY'] },
          ...(period.branchId ? { homeBranchId: period.branchId } : {}),
        },
        include: { workSchedule: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          workDate: { gte: period.startDate, lte: period.endDate },
          ...(period.branchId
            ? { employee: { homeBranchId: period.branchId } }
            : {}),
        },
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          status: ApprovalStatus.APPROVED,
          startDate: { lte: period.endDate },
          endDate: { gte: period.startDate },
        },
      }),
      this.prisma.holidayCalendar.findMany({
        where: {
          holidayDate: { gte: period.startDate, lte: period.endDate },
        },
      }),
    ]);

    const holidayKeys = new Set(
      holidays.map((h) => h.holidayDate.toISOString().slice(0, 10)),
    );

    const summaries = await this.prisma.$transaction(async (tx) => {
      const createdSummaries = [];

      for (const emp of employees) {
        const empRecords = records.filter((r) => r.employeeId === emp.id);
        const eligibleRecords = empRecords.filter((r) =>
          PAYROLL_ELIGIBLE_STATUSES.has(r.status),
        );
        const excludedCount = empRecords.length - eligibleRecords.length;

        const workedDateKeys = new Set(
          eligibleRecords.map((r) => r.workDate.toISOString().slice(0, 10)),
        );

        const leaveDateKeys = new Set<string>();
        for (const leave of approvedLeaves.filter(
          (l) => l.employeeId === emp.id,
        )) {
          let cursor = new Date(leave.startDate);
          while (cursor <= leave.endDate) {
            leaveDateKeys.add(cursor.toISOString().slice(0, 10));
            cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
          }
        }

        const absentDays = countAbsentWorkdays({
          startDate: period.startDate,
          endDate: period.endDate,
          schedule: this.toScheduleConfig(emp.workSchedule),
          workedDateKeys,
          approvedLeaveDateKeys: leaveDateKeys,
          holidayDateKeys: holidayKeys,
        });

        const regularMinutes = eligibleRecords.reduce(
          (sum, r) => sum + r.regularMinutes,
          0,
        );
        const lateMinutes = eligibleRecords.reduce(
          (sum, r) => sum + r.lateMinutes,
          0,
        );
        const undertimeMinutes = eligibleRecords.reduce(
          (sum, r) => sum + r.undertimeMinutes,
          0,
        );
        const overtimeMinutes = eligibleRecords.reduce(
          (sum, r) => sum + r.overtimeMinutes,
          0,
        );
        const nightDiffMinutes = eligibleRecords.reduce(
          (sum, r) => sum + r.nightDiffMinutes,
          0,
        );

        const summary = await tx.attendancePeriodSummary.upsert({
          where: {
            payrollPeriodId_employeeId: {
              payrollPeriodId,
              employeeId: emp.id,
            },
          },
          update: {
            regularMinutes,
            lateMinutes,
            undertimeMinutes,
            overtimeMinutes,
            nightDiffMinutes,
            absentDays,
            approvedDays: eligibleRecords.length,
            excludedDays: excludedCount,
            lockedAt: now,
            lockedById: requester.id,
          },
          create: {
            payrollPeriodId,
            employeeId: emp.id,
            regularMinutes,
            lateMinutes,
            undertimeMinutes,
            overtimeMinutes,
            nightDiffMinutes,
            absentDays,
            approvedDays: eligibleRecords.length,
            excludedDays: excludedCount,
            lockedAt: now,
            lockedById: requester.id,
          },
        });

        createdSummaries.push(summary);
      }

      await tx.payrollPeriod.update({
        where: { id: payrollPeriodId },
        data: {
          attendanceLockedAt: now,
          attendanceLockedById: requester.id,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: requester.id,
          action: 'ATTENDANCE_PERIOD_LOCKED',
          entityType: 'PayrollPeriod',
          entityId: payrollPeriodId,
          newValue: {
            lockedAt: now.toISOString(),
            employeeCount: createdSummaries.length,
          },
        },
      });

      return createdSummaries;
    });

    return {
      payrollPeriodId,
      lockedAt: now.toISOString(),
      employeeCount: summaries.length,
      summaries,
    };
  }

  /**
   * Reopens a locked attendance period with a mandatory reason recorded in the audit log.
   */
  async reopenAttendancePeriod(
    requester: AuthenticatedUser,
    payrollPeriodId: string,
    dto: ReopenAttendancePeriodDto,
  ) {
    const period = await this.prisma.payrollPeriod.findUnique({
      where: { id: payrollPeriodId },
    });

    if (!period) {
      throw new NotFoundException('Payroll period not found.');
    }

    if (!period.attendanceLockedAt) {
      throw new ConflictException(
        'Attendance for this payroll period is not locked.',
      );
    }

    const previousLockedAt = period.attendanceLockedAt.toISOString();

    await this.prisma.$transaction(async (tx) => {
      await tx.payrollPeriod.update({
        where: { id: payrollPeriodId },
        data: {
          attendanceLockedAt: null,
          attendanceLockedById: null,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: requester.id,
          action: 'ATTENDANCE_PERIOD_REOPENED',
          entityType: 'PayrollPeriod',
          entityId: payrollPeriodId,
          oldValue: { attendanceLockedAt: previousLockedAt },
          newValue: { attendanceLockedAt: null, reason: dto.reason },
        },
      });
    });

    return {
      payrollPeriodId,
      reopened: true,
      reason: dto.reason,
    };
  }

  /**
   * Admin: list all active staff and their live today Time In / Time Out status.
   */
  async getAdminActiveStaff(
    requester: AuthenticatedUser,
    branchIdFilter?: string,
  ) {
    const policy = await this.settingsService.getAttendancePolicy();
    const todayKey = getWorkDateKey(new Date(), policy.timezone);
    const todayWorkDate = workDateKeyToDate(todayKey);

    const branchId =
      requester.role === Role.BRANCH_MANAGER
        ? requester.homeBranchId
        : branchIdFilter;

    const cacheKey = `${todayKey}:${branchId ?? 'all'}`;
    const cached = this.activeStaffCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as {
        workDate: string;
        timezone: string;
        summary: {
          totalStaff: number;
          timedInCount: number;
          timedOutCount: number;
          notTimedInCount: number;
          flaggedCount: number;
        };
        staff: Array<{
          userId: string | null;
          employeeId: string;
          employeeCode: string;
          fullName: string;
          email: string | null;
          role: string;
          branch: { id: string; code: string; name: string } | null;
          schedule: { name: string; startTime: string; endTime: string } | null;
          shiftState: 'TIMED_IN' | 'TIMED_OUT' | 'NOT_TIMED_IN';
          recordId: string | null;
          timeIn: string | null;
          timeOut: string | null;
          lateMinutes: number;
          undertimeMinutes: number;
          isEarlyOut: boolean;
          isAutoClosed: boolean;
          status: AttendanceRecordStatus | null;
          exceptionFlags: string[];
        }>;
      };
    }

    const [employees, todayRecords] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          ...(branchId ? { homeBranchId: branchId } : {}),
          OR: [
            {
              user: {
                registrationStatus: ApprovalStatus.APPROVED,
                isActive: true,
              },
            },
            {
              userId: null,
              employmentStatus: { in: ['ACTIVE', 'PROBATIONARY'] },
            },
          ],
        },
        select: {
          id: true,
          userId: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          homeBranch: { select: { id: true, code: true, name: true } },
          workSchedule: {
            select: { name: true, startTime: true, endTime: true },
          },
          user: {
            select: {
              id: true,
              email: true,
              role: { select: { code: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { employeeCode: 'asc' }],
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          workDate: todayWorkDate,
          ...(branchId ? { employee: { homeBranchId: branchId } } : {}),
        },
        select: {
          id: true,
          employeeId: true,
          timeIn: true,
          timeOut: true,
          lateMinutes: true,
          undertimeMinutes: true,
          isEarlyOut: true,
          isAutoClosed: true,
          status: true,
          exceptionFlags: true,
        },
      }),
    ]);

    const recordByEmpId = new Map(todayRecords.map((r) => [r.employeeId, r]));

    const staff = employees.map((emp) => {
      const rec = recordByEmpId.get(emp.id) ?? null;
      const shiftState: 'TIMED_IN' | 'TIMED_OUT' | 'NOT_TIMED_IN' =
        rec?.timeIn && !rec?.timeOut
          ? 'TIMED_IN'
          : rec?.timeIn && rec?.timeOut
            ? 'TIMED_OUT'
            : 'NOT_TIMED_IN';

      return {
        userId: emp.user?.id ?? emp.userId ?? null,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: `${emp.firstName} ${emp.lastName}`,
        email: emp.user?.email ?? null,
        role: emp.user?.role?.code ?? 'EMPLOYEE',
        branch: emp.homeBranch,
        schedule: emp.workSchedule,
        shiftState,
        recordId: rec?.id ?? null,
        timeIn: rec?.timeIn?.toISOString() ?? null,
        timeOut: rec?.timeOut?.toISOString() ?? null,
        lateMinutes: rec?.lateMinutes ?? 0,
        undertimeMinutes: rec?.undertimeMinutes ?? 0,
        isEarlyOut: rec?.isEarlyOut ?? false,
        isAutoClosed: rec?.isAutoClosed ?? false,
        status: rec?.status ?? null,
        exceptionFlags: rec?.exceptionFlags ?? [],
      };
    });

    const summary = {
      totalStaff: staff.length,
      timedInCount: staff.filter((s) => s.shiftState === 'TIMED_IN').length,
      timedOutCount: staff.filter((s) => s.shiftState === 'TIMED_OUT').length,
      notTimedInCount: staff.filter((s) => s.shiftState === 'NOT_TIMED_IN')
        .length,
      flaggedCount: staff.filter(
        (s) =>
          s.status === AttendanceRecordStatus.NEEDS_REVIEW ||
          s.status === AttendanceRecordStatus.INCOMPLETE_NEEDS_APPROVAL,
      ).length,
    };

    const response = {
      workDate: todayKey,
      timezone: policy.timezone,
      summary,
      staff,
    };

    this.activeStaffCache.set(cacheKey, {
      data: response,
      expiresAt: Date.now() + AttendanceService.ACTIVE_STAFF_CACHE_TTL_MS,
    });

    return response;
  }

  /**
   * Admin: inspect Time In / Time Out records across staff with filters.
   */
  async getAdminAttendanceRecords(
    requester: AuthenticatedUser,
    query: AdminAttendanceRecordsQueryDto,
  ) {
    const policy = await this.settingsService.getAttendancePolicy();
    const todayKey = getWorkDateKey(new Date(), policy.timezone);
    const toDate = workDateKeyToDate((query.to ?? todayKey).slice(0, 10));
    const fromDate = query.from
      ? workDateKeyToDate(query.from.slice(0, 10))
      : new Date(toDate.getTime() - 14 * 24 * 60 * 60 * 1000);

    const branchId =
      requester.role === Role.BRANCH_MANAGER
        ? requester.homeBranchId
        : query.branchId;

    const statusFilter =
      query.status && query.status !== 'ALL'
        ? (query.status as AttendanceRecordStatus)
        : undefined;

    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        workDate: { gte: fromDate, lte: toDate },
        ...(statusFilter ? { status: statusFilter } : {}),
        employee: {
          ...(branchId ? { homeBranchId: branchId } : {}),
          ...(query.employeeCode?.trim()
            ? {
                employeeCode: {
                  contains: query.employeeCode.trim(),
                  mode: 'insensitive',
                },
              }
            : {}),
        },
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            homeBranch: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [{ workDate: 'desc' }, { updatedAt: 'desc' }],
      take: 200,
    });

    return {
      from: fromDate.toISOString().slice(0, 10),
      to: toDate.toISOString().slice(0, 10),
      timezone: policy.timezone,
      count: records.length,
      records,
    };
  }

  /**
   * Admin: list staff attendance correction requests for review.
   */
  async getAdminCorrections(
    requester: AuthenticatedUser,
    status?: string,
  ) {
    const branchId =
      requester.role === Role.BRANCH_MANAGER
        ? requester.homeBranchId
        : undefined;

    const statusFilter =
      status && status !== 'ALL' ? (status as ApprovalStatus) : undefined;

    const corrections = await this.prisma.attendanceAdjustment.findMany({
      where: {
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(branchId ? { employee: { homeBranchId: branchId } } : {}),
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            homeBranch: { select: { id: true, code: true, name: true } },
          },
        },
        approvals: {
          include: {
            approver: { select: { id: true, email: true } },
          },
          orderBy: { decidedAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return { count: corrections.length, corrections };
  }

  /**
   * Admin: list payroll periods and their attendance cutoff lock status.
   */
  async getAdminPayrollPeriods(requester: AuthenticatedUser) {
    const branchId =
      requester.role === Role.BRANCH_MANAGER
        ? requester.homeBranchId
        : undefined;

    const periods = await this.prisma.payrollPeriod.findMany({
      where: branchId ? { OR: [{ branchId: null }, { branchId }] } : {},
      include: {
        branch: { select: { id: true, code: true, name: true } },
        attendanceLockedBy: { select: { id: true, email: true } },
        _count: { select: { attendanceSummaries: true } },
      },
      orderBy: { startDate: 'desc' },
      take: 24,
    });

    return { count: periods.length, periods };
  }

  /**
   * Admin: manipulate/override a specific staff member's Time In / Time Out for a workDate
   * (useful for supervisor adjustments and testing shift validation, Time Out, and calendar status).
   * Preserves originalTimeIn / originalTimeOut and records an immutable AuditLog entry.
   */
  async adminOverrideAttendanceTime(
    requester: AuthenticatedUser,
    dto: AdminOverrideAttendanceDto,
  ) {
    if (requester.role === Role.ACCOUNTANT) {
      throw new ForbiddenException(
        'Accountants are not permitted to edit attendance records.',
      );
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: dto.employeeId },
      include: { workSchedule: true },
    });

    if (!employee) {
      throw new NotFoundException('Employee not found.');
    }

    if (
      requester.role === Role.BRANCH_MANAGER &&
      employee.homeBranchId !== requester.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers can only edit attendance for employees in their home branch.',
      );
    }

    const policy = await this.settingsService.getAttendancePolicy();
    const workDateKey = dto.workDate.slice(0, 10);
    const workDate = workDateKeyToDate(workDateKey);

    await this.assertWorkDateNotLocked(workDate, employee.homeBranchId);

    const parseTimeField = (
      raw: string | null | undefined,
      isEnd = false,
      refStart: Date | null = null,
    ): Date | null => {
      if (raw == null || raw.trim() === '') return null;
      const trimmed = raw.trim();
      if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
        const [h, m] = trimmed.split(':').map(Number);
        const hhmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        let ts = buildZonedTimestamp(workDateKey, hhmm, policy.timezone, 0);
        if (isEnd && refStart && ts.getTime() < refStart.getTime()) {
          ts = buildZonedTimestamp(workDateKey, hhmm, policy.timezone, 1);
        }
        return ts;
      }
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(`Invalid timestamp format: ${trimmed}`);
      }
      return parsed;
    };

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: {
        employeeId_workDate: {
          employeeId: employee.id,
          workDate,
        },
      },
    });

    const nextTimeIn =
      dto.timeIn !== undefined
        ? parseTimeField(dto.timeIn, false, null)
        : (existing?.timeIn ?? null);
    const nextTimeOut =
      dto.timeOut !== undefined
        ? parseTimeField(dto.timeOut, true, nextTimeIn)
        : (existing?.timeOut ?? null);

    const schedule = this.toScheduleConfig(employee.workSchedule);
    const existingApprovedOt = await this.getApprovedOvertimeMinutes(
      employee.id,
      workDate,
    );
    const approvedOt = dto.approvedOvertimeMinutes ?? existingApprovedOt;

    const evaluation = nextTimeIn
      ? evaluateAttendance({
          workDateKey,
          timeIn: nextTimeIn,
          timeOut: nextTimeOut,
          schedule,
          policy,
          approvedOvertimeMinutes: approvedOt,
        })
      : null;

    const finalStatus =
      dto.statusOverride && dto.statusOverride !== 'AUTO'
        ? (dto.statusOverride as AttendanceRecordStatus)
        : (evaluation?.status ?? AttendanceRecordStatus.ABSENT);

    const recordData = {
      timeIn: nextTimeIn,
      timeOut: nextTimeOut,
      regularMinutes: evaluation?.regularMinutes ?? 0,
      overtimeMinutes: evaluation?.overtimeMinutes ?? 0,
      nightDiffMinutes: evaluation?.nightDiffMinutes ?? 0,
      lateMinutes: evaluation?.lateMinutes ?? 0,
      undertimeMinutes: evaluation?.undertimeMinutes ?? 0,
      isEarlyOut: evaluation?.isEarlyOut ?? false,
      isAutoClosed: false,
      autoClosedAt: null,
      exceptionFlags: evaluation?.exceptionFlags ?? [],
      status: finalStatus,
    };

    const record = await this.prisma.$transaction(async (tx) => {
      const saved = existing
        ? await tx.attendanceRecord.update({
            where: { id: existing.id },
            data: {
              ...recordData,
              // Never overwrite original QR punches
              originalTimeIn: existing.originalTimeIn ?? existing.timeIn,
              originalTimeOut: existing.originalTimeOut ?? existing.timeOut,
            },
          })
        : await tx.attendanceRecord.create({
            data: {
              employeeId: employee.id,
              workDate,
              ...recordData,
              originalTimeIn: null,
              originalTimeOut: null,
            },
          });

      await tx.auditLog.create({
        data: {
          userId: requester.id,
          action: 'ADMIN_ATTENDANCE_TIME_OVERRIDE',
          entityType: 'AttendanceRecord',
          entityId: saved.id,
          oldValue: existing
            ? {
                timeIn: existing.timeIn?.toISOString() ?? null,
                timeOut: existing.timeOut?.toISOString() ?? null,
                status: existing.status,
              }
            : undefined,
          newValue: {
            timeIn: saved.timeIn?.toISOString() ?? null,
            timeOut: saved.timeOut?.toISOString() ?? null,
            status: saved.status,
            regularMinutes: saved.regularMinutes,
            lateMinutes: saved.lateMinutes,
            undertimeMinutes: saved.undertimeMinutes,
            overtimeMinutes: saved.overtimeMinutes,
            reason: dto.reason ?? 'Admin time adjustment',
          },
        },
      });

      return saved;
    });

    const totalWorkedMinutes = record.regularMinutes + record.overtimeMinutes;
    return {
      record,
      evaluation,
      calendarPreview: {
        turnsGreen:
          Boolean(record.timeIn && record.timeOut) && totalWorkedMinutes >= 480,
        workedMinutes: totalWorkedMinutes,
      },
    };
  }

  async getMyNotifications(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found.');
    }
    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }
}
