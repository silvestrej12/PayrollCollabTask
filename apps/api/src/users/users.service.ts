import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { hashSecret } from '../auth/crypto.util';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffAccountDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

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
    const branchFilter =
      actor.role === Role.BRANCH_MANAGER && actor.homeBranchId
        ? { homeBranchId: actor.homeBranchId }
        : {};

    const users = await this.prisma.user.findMany({
      where: branchFilter,
      orderBy: { createdAt: 'desc' },
      include: {
        role: { select: { code: true, name: true } },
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

    return users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role.code,
      isActive: u.isActive,
      hasClockPin: Boolean(u.clockPinHash),
      homeBranch: u.homeBranch,
      employee: u.employee,
      createdAt: u.createdAt,
    }));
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

    return { id: targetUserId, isActive: false };
  }
}
