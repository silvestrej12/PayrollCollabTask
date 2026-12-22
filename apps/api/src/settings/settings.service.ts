import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  AttendancePolicyConfig,
  DEFAULT_ATTENDANCE_POLICY,
  MissingTimeoutClosePolicy,
} from '../attendance/attendance-config';
import { PrismaService } from '../prisma/prisma.service';
import {
  UpdateAttendanceSettingsDto,
  UpdatePayrollSettingsDto,
} from './dto/settings.dto';

export interface PayrollSettingsConfig {
  companyName: string;
  timezone: string;
  payrollFrequency: 'SEMI_MONTHLY' | 'MONTHLY' | 'WEEKLY';
  firstCutoffStartDay: number;
  firstCutoffEndDay: number;
  firstPayday: number;
  secondCutoffStartDay: number;
  secondCutoffEndDay: number;
  secondPayday: number;
  contributionSplitPolicy: 'SPLIT_50_50' | 'END_OF_MONTH_FULL';
  isRetailServiceUnder10: boolean;
}

const DEFAULT_PAYROLL_SETTINGS: PayrollSettingsConfig = {
  companyName: 'Paylo Demo Small Business',
  timezone: 'Asia/Manila',
  payrollFrequency: 'SEMI_MONTHLY',
  firstCutoffStartDay: 26,
  firstCutoffEndDay: 10,
  firstPayday: 15,
  secondCutoffStartDay: 11,
  secondCutoffEndDay: 25,
  secondPayday: 30,
  contributionSplitPolicy: 'SPLIT_50_50',
  isRetailServiceUnder10: false,
};

@Injectable()
export class SettingsService implements OnModuleInit {
  private policyCache: { value: AttendancePolicyConfig; expiresAt: number } | null =
    null;
  private static readonly POLICY_CACHE_TTL_MS = 60_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  onModuleInit() {
    // Pre-warm policy cache & DB pool asynchronously on server start
    void this.getAttendancePolicy().catch(() => undefined);
  }

  async getAttendancePolicy(): Promise<AttendancePolicyConfig> {
    if (this.policyCache && this.policyCache.expiresAt > Date.now()) {
      return { ...this.policyCache.value };
    }

    const setting = await this.prisma.clientSetting.findFirst();
    if (!setting) {
      const fallback = { ...DEFAULT_ATTENDANCE_POLICY };
      this.policyCache = {
        value: fallback,
        expiresAt: Date.now() + SettingsService.POLICY_CACHE_TTL_MS,
      };
      return { ...fallback };
    }

    const resolved: AttendancePolicyConfig = {
      timezone: setting.timezone || DEFAULT_ATTENDANCE_POLICY.timezone,
      qrTokenTtlSeconds:
        setting.qrTokenTtlSeconds ?? DEFAULT_ATTENDANCE_POLICY.qrTokenTtlSeconds,
      scanCooldownMinutes:
        setting.scanCooldownMinutes ??
        DEFAULT_ATTENDANCE_POLICY.scanCooldownMinutes,
      lateGraceMinutes:
        setting.lateGraceMinutes ?? DEFAULT_ATTENDANCE_POLICY.lateGraceMinutes,
      earlyOutThresholdMinutes:
        setting.earlyOutThresholdMinutes ??
        DEFAULT_ATTENDANCE_POLICY.earlyOutThresholdMinutes,
      missingTimeoutCutoffMinutes:
        setting.missingTimeoutCutoffMinutes ??
        DEFAULT_ATTENDANCE_POLICY.missingTimeoutCutoffMinutes,
      missingTimeoutClosePolicy:
        (setting.missingTimeoutClosePolicy as MissingTimeoutClosePolicy) ??
        DEFAULT_ATTENDANCE_POLICY.missingTimeoutClosePolicy,
      minShiftMinutes:
        setting.minShiftMinutes ?? DEFAULT_ATTENDANCE_POLICY.minShiftMinutes,
      maxShiftMinutes:
        setting.maxShiftMinutes ?? DEFAULT_ATTENDANCE_POLICY.maxShiftMinutes,
      requireRegisteredDevice:
        setting.requireRegisteredDevice ??
        DEFAULT_ATTENDANCE_POLICY.requireRegisteredDevice,
      requireOfficeNetwork:
        setting.requireOfficeNetwork ??
        DEFAULT_ATTENDANCE_POLICY.requireOfficeNetwork,
      allowedOfficeIps:
        setting.allowedOfficeIps ?? DEFAULT_ATTENDANCE_POLICY.allowedOfficeIps,
      requireGeofence:
        setting.requireGeofence ?? DEFAULT_ATTENDANCE_POLICY.requireGeofence,
      geofenceRadiusMeters:
        setting.geofenceRadiusMeters ??
        DEFAULT_ATTENDANCE_POLICY.geofenceRadiusMeters,
    };

    this.policyCache = {
      value: resolved,
      expiresAt: Date.now() + SettingsService.POLICY_CACHE_TTL_MS,
    };
    return { ...resolved };
  }

  async updateAttendancePolicy(
    userId: string,
    dto: UpdateAttendanceSettingsDto,
  ): Promise<AttendancePolicyConfig> {
    const existing = await this.prisma.clientSetting.findFirst();
    const before = await this.getAttendancePolicy();

    if (existing) {
      await this.prisma.clientSetting.update({
        where: { id: existing.id },
        data: dto,
      });
    } else {
      await this.prisma.clientSetting.create({
        data: {
          companyName: 'Default Company',
          ...dto,
        },
      });
    }

    this.policyCache = null;
    const after = await this.getAttendancePolicy();

    await this.auditService.log({
      userId,
      action: 'ATTENDANCE_SETTINGS_UPDATED',
      entityType: 'ClientSetting',
      entityId: existing?.id ?? 'default',
      oldValue: before as unknown as Prisma.InputJsonValue,
      newValue: after as unknown as Prisma.InputJsonValue,
    });

    return after;
  }

  async getPayrollSettings(): Promise<PayrollSettingsConfig> {
    const setting = await this.prisma.clientSetting.findFirst();
    if (!setting) {
      return { ...DEFAULT_PAYROLL_SETTINGS };
    }

    return {
      companyName: setting.companyName || DEFAULT_PAYROLL_SETTINGS.companyName,
      timezone: setting.timezone || DEFAULT_PAYROLL_SETTINGS.timezone,
      payrollFrequency:
        setting.payrollFrequency ?? DEFAULT_PAYROLL_SETTINGS.payrollFrequency,
      firstCutoffStartDay:
        setting.firstCutoffStartDay ??
        DEFAULT_PAYROLL_SETTINGS.firstCutoffStartDay,
      firstCutoffEndDay:
        setting.firstCutoffEndDay ?? DEFAULT_PAYROLL_SETTINGS.firstCutoffEndDay,
      firstPayday: setting.firstPayday ?? DEFAULT_PAYROLL_SETTINGS.firstPayday,
      secondCutoffStartDay:
        setting.secondCutoffStartDay ??
        DEFAULT_PAYROLL_SETTINGS.secondCutoffStartDay,
      secondCutoffEndDay:
        setting.secondCutoffEndDay ??
        DEFAULT_PAYROLL_SETTINGS.secondCutoffEndDay,
      secondPayday:
        setting.secondPayday ?? DEFAULT_PAYROLL_SETTINGS.secondPayday,
      contributionSplitPolicy:
        setting.contributionSplitPolicy ??
        DEFAULT_PAYROLL_SETTINGS.contributionSplitPolicy,
      isRetailServiceUnder10:
        setting.isRetailServiceUnder10 ??
        DEFAULT_PAYROLL_SETTINGS.isRetailServiceUnder10,
    };
  }

  async updatePayrollSettings(
    userId: string,
    dto: UpdatePayrollSettingsDto,
  ): Promise<PayrollSettingsConfig> {
    const existing = await this.prisma.clientSetting.findFirst();
    const before = await this.getPayrollSettings();

    const saved = existing
      ? await this.prisma.clientSetting.update({
          where: { id: existing.id },
          data: dto,
        })
      : await this.prisma.clientSetting.create({
          data: {
            companyName: dto.companyName ?? DEFAULT_PAYROLL_SETTINGS.companyName,
            ...dto,
          },
        });

    if (dto.timezone) {
      this.policyCache = null;
    }

    const after = await this.getPayrollSettings();

    await this.auditService.log({
      userId,
      action: 'PAYROLL_SETTINGS_UPDATED',
      entityType: 'ClientSetting',
      entityId: saved.id,
      oldValue: before as unknown as Prisma.InputJsonValue,
      newValue: after as unknown as Prisma.InputJsonValue,
    });

    return after;
  }
}
