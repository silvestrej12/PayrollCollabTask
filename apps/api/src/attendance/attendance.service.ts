import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, AttendanceEventType } from '@prisma/client';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import {
  ClockActionDto,
  CreateAttendanceCorrectionDto,
  ReviewAttendanceCorrectionDto,
} from './dto/attendance.dto';

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveEmployeeForUser(userId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { userId },
      select: { id: true, userId: true, employeeCode: true, homeBranchId: true },
    });

    if (!employee) {
      throw new NotFoundException(
        'No linked employee profile found for this staff account.',
      );
    }

    return employee;
  }

  /**
   * Server-timestamped clock-in available to ALL 5 staff roles.
   * Prevents duplicate consecutive clock-in events without a clock-out.
   */
  async clockIn(
    userId: string,
    dto: ClockActionDto,
    meta: { ip?: string; userAgent?: string },
  ) {
    const employee = await this.resolveEmployeeForUser(userId);
    const lastEvent = await this.prisma.attendanceEvent.findFirst({
      where: { employeeId: employee.id },
      orderBy: { occurredAt: 'desc' },
    });

    if (lastEvent?.eventType === AttendanceEventType.CLOCK_IN) {
      throw new ConflictException(
        'You are already clocked in. Please clock out before clocking in again.',
      );
    }

    const serverNow = new Date();
    const event = await this.prisma.attendanceEvent.create({
      data: {
        employeeId: employee.id,
        eventType: AttendanceEventType.CLOCK_IN,
        occurredAt: serverNow,
        sourceIp: meta.ip,
        userAgent: meta.userAgent,
        notes: dto.notes,
      },
    });

    return {
      event,
      timezone: 'Asia/Manila',
      status: 'CLOCKED_IN',
    };
  }

  /**
   * Server-timestamped clock-out available to ALL 5 staff roles.
   * Prevents clocking out when not currently clocked in.
   */
  async clockOut(
    userId: string,
    dto: ClockActionDto,
    meta: { ip?: string; userAgent?: string },
  ) {
    const employee = await this.resolveEmployeeForUser(userId);
    const lastEvent = await this.prisma.attendanceEvent.findFirst({
      where: { employeeId: employee.id },
      orderBy: { occurredAt: 'desc' },
    });

    if (!lastEvent || lastEvent.eventType !== AttendanceEventType.CLOCK_IN) {
      throw new ConflictException(
        'You are not currently clocked in. Please clock in first.',
      );
    }

    const serverNow = new Date();
    const event = await this.prisma.attendanceEvent.create({
      data: {
        employeeId: employee.id,
        eventType: AttendanceEventType.CLOCK_OUT,
        occurredAt: serverNow,
        sourceIp: meta.ip,
        userAgent: meta.userAgent,
        notes: dto.notes,
      },
    });

    return {
      event,
      timezone: 'Asia/Manila',
      status: 'CLOCKED_OUT',
    };
  }

  async getMyAttendance(userId: string) {
    const employee = await this.resolveEmployeeForUser(userId);

    const [latestEvent, recentEvents, records] = await Promise.all([
      this.prisma.attendanceEvent.findFirst({
        where: { employeeId: employee.id },
        orderBy: { occurredAt: 'desc' },
      }),
      this.prisma.attendanceEvent.findMany({
        where: { employeeId: employee.id },
        orderBy: { occurredAt: 'desc' },
        take: 20,
      }),
      this.prisma.attendanceRecord.findMany({
        where: { employeeId: employee.id },
        orderBy: { workDate: 'desc' },
        take: 31,
      }),
    ]);

    return {
      timezone: 'Asia/Manila',
      currentStatus:
        latestEvent?.eventType === AttendanceEventType.CLOCK_IN
          ? 'CLOCKED_IN'
          : 'CLOCKED_OUT',
      latestEvent,
      recentEvents,
      records,
    };
  }

  async submitCorrectionRequest(
    userId: string,
    dto: CreateAttendanceCorrectionDto,
  ) {
    const employee = await this.resolveEmployeeForUser(userId);

    if (!dto.requestedTimeIn && !dto.requestedTimeOut) {
      throw new BadRequestException(
        'Provide at least a requestedTimeIn or requestedTimeOut.',
      );
    }

    return this.prisma.attendanceAdjustment.create({
      data: {
        employeeId: employee.id,
        workDate: new Date(dto.workDate),
        requestedTimeIn: dto.requestedTimeIn
          ? new Date(dto.requestedTimeIn)
          : null,
        requestedTimeOut: dto.requestedTimeOut
          ? new Date(dto.requestedTimeOut)
          : null,
        reason: dto.reason,
        status: ApprovalStatus.PENDING,
      },
    });
  }

  /**
   * Approve or reject another staff member's attendance correction request.
   * Guardrails enforced:
   * - ACCOUNTANT is blocked from editing/reviewing attendance.
   * - BRANCH_MANAGER is strictly scoped to employees in their homeBranchId.
   * - Self-approval is prohibited for all roles.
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
      include: { employee: { select: { userId: true, homeBranchId: true } } },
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

    const previousStatus = adjustment.status;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceAdjustment.update({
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

      await tx.auditLog.create({
        data: {
          userId: reviewer.id,
          action: `ATTENDANCE_CORRECTION_${dto.decision}`,
          entityType: 'AttendanceAdjustment',
          entityId: adjustmentId,
          oldValue: { status: previousStatus },
          newValue: { status: dto.decision, remarks: dto.remarks ?? null },
        },
      });

      return { adjustment: updated, approval };
    });
  }
}
