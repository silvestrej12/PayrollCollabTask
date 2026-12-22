import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditLogInput {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: Prisma.InputJsonValue;
  newValue?: Prisma.InputJsonValue;
}

export interface ListAuditLogsFilter {
  entityType?: string;
  action?: string;
  userId?: string;
  search?: string;
  limit?: number;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditLogInput) {
    return this.prisma.auditLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        oldValue: input.oldValue,
        newValue: input.newValue,
      },
    });
  }

  async listLogs(filter: ListAuditLogsFilter = {}) {
    const requestedSize = Number(filter.pageSize ?? filter.limit) || 20;
    const pageSize = Math.min(Math.max(requestedSize, 1), 100);
    const requestedPage = Math.max(Number(filter.page) || 1, 1);
    const where: Prisma.AuditLogWhereInput = {};

    if (filter.entityType?.trim()) {
      where.entityType = filter.entityType.trim();
    }
    if (filter.action?.trim()) {
      where.action = {
        contains: filter.action.trim(),
        mode: 'insensitive',
      };
    }
    if (filter.userId?.trim()) {
      where.userId = filter.userId.trim();
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim();
      where.OR = [
        { action: { contains: q, mode: 'insensitive' } },
        { entityType: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const total = await this.prisma.auditLog.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const skip = (page - 1) * pageSize;

    const logs = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: pageSize,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: { select: { code: true, name: true } },
            employee: {
              select: { employeeCode: true, firstName: true, lastName: true },
            },
          },
        },
      },
    });

    return {
      total,
      page,
      pageSize,
      totalPages,
      logs: logs.map((entry) => ({
        id: entry.id,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        oldValue: entry.oldValue,
        newValue: entry.newValue,
        createdAt: entry.createdAt,
        actor: entry.user
          ? {
              id: entry.user.id,
              email: entry.user.email,
              role: entry.user.role.code,
              employeeCode: entry.user.employee?.employeeCode ?? null,
              name: entry.user.employee
                ? `${entry.user.employee.firstName} ${entry.user.employee.lastName}`
                : entry.user.email,
            }
          : null,
      })),
    };
  }
}
