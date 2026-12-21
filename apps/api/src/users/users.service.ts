import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, EmploymentStatus, RoleCode } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { hashSecret } from '../auth/crypto.util';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffAccountDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  private listCache = new Map<
    string,
    { data: unknown[]; expiresAt: number }
  >();
  private static readonly LIST_CACHE_TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  invalidateListCache() {
    this.listCache.clear();
  }

  async createStaffAccount(
    actor: AuthenticatedUser,
    dto: CreateStaffAccountDto,
  ) {
    const email = dto.email.toLowerCase().trim();

    const [existingUser, existingEmployee, roleRecord, branch] =
      await Promise.all([
        this.prisma.user.findUnique({ where: { email } }),
        this.prisma.employee.findUnique({
          where: { employeeCode: dto.employeeCode.trim() },
        }),
        this.prisma.role.findUnique({
          where: { code: dto.role as unknown as RoleCode },
        }),
        this.prisma.branch.findUnique({ where: { id: dto.homeBranchId } }),
      ]);

    if (existingUser) {
      throw new ConflictException('A user with this email already exists.');
    }
    if (existingEmployee) {
      throw new ConflictException(
        'An employee with this employeeCode already exists.',
      );
    }
    if (!roleRecord) {
      throw new NotFoundException(`Role "${dto.role}" is not seeded yet.`);
    }
    if (!branch) {
      throw new NotFoundException('Assigned home branch not found.');
    }

    const passwordHash = await hashSecret(dto.password);
    const clockPinHash = dto.clockPin ? await hashSecret(dto.clockPin) : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          clockPinHash,
          roleId: roleRecord.id,
          homeBranchId: branch.id,
        },
      });

      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          homeBranchId: branch.id,
          employeeCode: dto.employeeCode.trim(),
          firstName: dto.firstName.trim(),
          middleName: dto.middleName?.trim() || null,
          lastName: dto.lastName.trim(),
          hireDate: new Date(dto.hireDate),
          employmentClassification: dto.employmentClassification.trim(),
        },
      });

      return { user, employee };
    });

    await this.auditService.log({
      userId: actor.id,
      action: 'STAFF_ACCOUNT_CREATED',
      entityType: 'User',
      entityId: created.user.id,
      newValue: {
        email,
        role: dto.role,
        homeBranchId: branch.id,
        employeeCode: created.employee.employeeCode,
        hasClockPin: Boolean(clockPinHash),
      },
    });

    this.invalidateListCache();
    return {
      id: created.user.id,
      email: created.user.email,
      role: dto.role,
      homeBranchId: created.user.homeBranchId,
      hasClockPin: Boolean(clockPinHash),
      employee: {
        id: created.employee.id,
        employeeCode: created.employee.employeeCode,
        firstName: created.employee.firstName,
        lastName: created.employee.lastName,
      },
    };
  }

  async listStaffAccounts(actor: AuthenticatedUser) {
    const cacheKey =
      actor.role === Role.BRANCH_MANAGER && actor.homeBranchId
        ? `branch:${actor.homeBranchId}`
        : 'all';
    const cached = this.listCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const branchFilter =
      actor.role === Role.BRANCH_MANAGER && actor.homeBranchId
        ? { homeBranchId: actor.homeBranchId }
        : {};

    const users = await this.prisma.user.findMany({
      where: branchFilter,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        isActive: true,
        registrationStatus: true,
        clockPinHash: true,
        createdAt: true,
        role: { select: { code: true } },
        homeBranch: { select: { id: true, code: true, name: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            employmentStatus: true,
          },
        },
      },
    });

    const mapped = users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role.code,
      isActive: u.isActive,
      registrationStatus: u.registrationStatus,
      hasClockPin: Boolean(u.clockPinHash),
      homeBranch: u.homeBranch,
      employee: u.employee,
      createdAt: u.createdAt,
    }));

    this.listCache.set(cacheKey, {
      data: mapped,
      expiresAt: Date.now() + UsersService.LIST_CACHE_TTL_MS,
    });
    return mapped;
  }

  async approveRegistration(
    actor: AuthenticatedUser,
    targetUserId: string,
    remarks?: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { employee: true },
    });

    if (!existing) {
      throw new NotFoundException('User account not found.');
    }

    if (
      actor.role === Role.BRANCH_MANAGER &&
      existing.homeBranchId !== actor.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers can only approve registrations in their home branch.',
      );
    }

    const previousStatus = existing.registrationStatus;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          registrationStatus: ApprovalStatus.APPROVED,
          isActive: true,
        },
      });

      if (existing.employee) {
        await tx.employee.update({
          where: { id: existing.employee.id },
          data: { employmentStatus: EmploymentStatus.ACTIVE },
        });
      }

      await tx.notification.create({
        data: {
          userId: targetUserId,
          type: 'ACCOUNT_REGISTRATION_APPROVED',
          title: 'Account Approved',
          message:
            'Your mobile staff registration has been approved. You can now sign in and scan Attendance QR codes.',
          entityType: 'User',
          entityId: targetUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'STAFF_REGISTRATION_APPROVED',
          entityType: 'User',
          entityId: targetUserId,
          oldValue: {
            registrationStatus: previousStatus,
            isActive: existing.isActive,
          },
          newValue: {
            registrationStatus: ApprovalStatus.APPROVED,
            isActive: true,
            remarks: remarks ?? null,
          },
        },
      });
    });

    this.invalidateListCache();
    return {
      id: targetUserId,
      registrationStatus: ApprovalStatus.APPROVED,
      isActive: true,
    };
  }

  async rejectRegistration(
    actor: AuthenticatedUser,
    targetUserId: string,
    remarks?: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { employee: true },
    });

    if (!existing) {
      throw new NotFoundException('User account not found.');
    }

    if (
      actor.role === Role.BRANCH_MANAGER &&
      existing.homeBranchId !== actor.homeBranchId
    ) {
      throw new ForbiddenException(
        'Branch Managers can only reject registrations in their home branch.',
      );
    }

    const previousStatus = existing.registrationStatus;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          registrationStatus: ApprovalStatus.REJECTED,
          isActive: false,
        },
      });

      if (existing.employee) {
        await tx.employee.update({
          where: { id: existing.employee.id },
          data: { employmentStatus: EmploymentStatus.INACTIVE },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'STAFF_REGISTRATION_REJECTED',
          entityType: 'User',
          entityId: targetUserId,
          oldValue: {
            registrationStatus: previousStatus,
            isActive: existing.isActive,
          },
          newValue: {
            registrationStatus: ApprovalStatus.REJECTED,
            isActive: false,
            remarks: remarks ?? null,
          },
        },
      });
    });

    this.invalidateListCache();
    return {
      id: targetUserId,
      registrationStatus: ApprovalStatus.REJECTED,
      isActive: false,
    };
  }

  async deleteAccount(actor: AuthenticatedUser, targetUserId: string) {
    if (actor.id === targetUserId) {
      throw new BadRequestException(
        'You cannot delete your own currently signed-in admin account.',
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        role: { select: { code: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            _count: { select: { payrolls: true, paymentRecords: true } },
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('User account not found.');
    }

    if (
      existing.employee &&
      (existing.employee._count.payrolls > 0 ||
        existing.employee._count.paymentRecords > 0)
    ) {
      throw new ConflictException(
        'This account has historical payroll or payment records and cannot be permanently deleted. Deactivate it instead to preserve accounting history.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // Unlink nullable audit / period / QR references so deletion succeeds cleanly
      await tx.auditLog.updateMany({
        where: { userId: targetUserId },
        data: { userId: null },
      });
      await tx.qrLoginChallenge.updateMany({
        where: { approvedById: targetUserId },
        data: { approvedById: null },
      });
      await tx.payrollPeriod.updateMany({
        where: { preparedById: targetUserId },
        data: { preparedById: null },
      });
      await tx.payrollPeriod.updateMany({
        where: { approvedById: targetUserId },
        data: { approvedById: null },
      });
      await tx.payrollPeriod.updateMany({
        where: { attendanceLockedById: targetUserId },
        data: { attendanceLockedById: null },
      });
      await tx.attendanceApproval.deleteMany({
        where: { approverId: targetUserId },
      });

      if (existing.employee) {
        await tx.employee.delete({
          where: { id: existing.employee.id },
        });
      }

      await tx.user.delete({
        where: { id: targetUserId },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: 'STAFF_ACCOUNT_DELETED',
          entityType: 'User',
          entityId: targetUserId,
          oldValue: {
            email: existing.email,
            role: existing.role.code,
            employeeCode: existing.employee?.employeeCode ?? null,
          },
        },
      });
    });

    this.invalidateListCache();
    return {
      deleted: true,
      id: targetUserId,
      email: existing.email,
      employeeCode: existing.employee?.employeeCode ?? null,
    };
  }

  async deactivateAccount(actor: AuthenticatedUser, targetUserId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('User account not found.');
    }

    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { isActive: false },
    });

    await this.auditService.log({
      userId: actor.id,
      action: 'STAFF_ACCOUNT_DEACTIVATED',
      entityType: 'User',
      entityId: targetUserId,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: false },
    });

    this.invalidateListCache();
    return { id: targetUserId, isActive: false };
  }
}