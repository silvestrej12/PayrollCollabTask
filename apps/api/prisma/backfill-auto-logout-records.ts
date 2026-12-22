/**
 * Idempotent Backfill Script: Flag Historical Auto-Logout Attendance Records
 *
 * Identifies historical `attendance_events` where `notes = 'AUTO_LOGOUT_CLOCK_OUT'`
 * (created before login/logout was decoupled from attendance).
 *
 * Safety guarantees:
 * 1. Never mutates or deletes raw `attendance_events`.
 * 2. Never modifies records belonging to FINALIZED, APPROVED, or attendance-locked PayrollPeriods
 *    (those are reported as `skippedLocked` for HR awareness only).
 * 3. For open/unfinalized periods, preserves `originalTimeOut`, adds the
 *    `LEGACY_AUTO_LOGOUT_TIMEOUT` exception flag, sets status = `NEEDS_REVIEW`,
 *    and writes an immutable `AuditLog` entry.
 *
 * Usage:
 *   npx ts-node apps/api/prisma/backfill-auto-logout-records.ts [--dry-run]
 */
import {
  AttendanceEventType,
  AttendanceRecordStatus,
  PayrollStatus,
  PrismaClient,
} from '@prisma/client';

const prisma = new PrismaClient();
const DRY_RUN = process.argv.includes('--dry-run');

function toManilaWorkDate(date: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return new Date(`${parts}T00:00:00.000Z`);
}

async function main() {
  console.log(
    `[backfill] Starting legacy AUTO_LOGOUT_CLOCK_OUT backfill (dryRun=${DRY_RUN})...`,
  );

  const legacyEvents = await prisma.attendanceEvent.findMany({
    where: {
      eventType: AttendanceEventType.CLOCK_OUT,
      notes: 'AUTO_LOGOUT_CLOCK_OUT',
    },
    orderBy: { occurredAt: 'asc' },
  });

  console.log(
    `[backfill] Found ${legacyEvents.length} legacy AUTO_LOGOUT_CLOCK_OUT events.`,
  );

  const lockedPeriods = await prisma.payrollPeriod.findMany({
    where: {
      OR: [
        { attendanceLockedAt: { not: null } },
        {
          status: {
            in: [PayrollStatus.APPROVED, PayrollStatus.FINALIZED],
          },
        },
      ],
    },
    select: { id: true, code: true, startDate: true, endDate: true },
  });

  let flaggedCount = 0;
  let skippedLockedCount = 0;
  let alreadyFlaggedCount = 0;

  for (const evt of legacyEvents) {
    const workDate = toManilaWorkDate(evt.occurredAt);
    const inLockedPeriod = lockedPeriods.some(
      (p) => workDate >= p.startDate && workDate <= p.endDate,
    );

    if (inLockedPeriod) {
      skippedLockedCount += 1;
      continue;
    }

    const existing = await prisma.attendanceRecord.findUnique({
      where: {
        employeeId_workDate: {
          employeeId: evt.employeeId,
          workDate,
        },
      },
    });

    if (
      existing?.exceptionFlags.includes('LEGACY_AUTO_LOGOUT_TIMEOUT') ||
      existing?.status === AttendanceRecordStatus.APPROVED ||
      existing?.status === AttendanceRecordStatus.ADJUSTED
    ) {
      alreadyFlaggedCount += 1;
      continue;
    }

    if (!DRY_RUN) {
      if (existing) {
        const nextFlags = Array.from(
          new Set([...existing.exceptionFlags, 'LEGACY_AUTO_LOGOUT_TIMEOUT']),
        );
        await prisma.$transaction(async (tx) => {
          await tx.attendanceRecord.update({
            where: { id: existing.id },
            data: {
              originalTimeIn: existing.originalTimeIn ?? existing.timeIn,
              originalTimeOut: existing.originalTimeOut ?? existing.timeOut,
              exceptionFlags: nextFlags,
              status: AttendanceRecordStatus.NEEDS_REVIEW,
            },
          });

          await tx.auditLog.create({
            data: {
              action: 'BACKFILL_AUTO_LOGOUT_FLAGGED',
              entityType: 'AttendanceRecord',
              entityId: existing.id,
              oldValue: {
                status: existing.status,
                exceptionFlags: existing.exceptionFlags,
              },
              newValue: {
                status: AttendanceRecordStatus.NEEDS_REVIEW,
                exceptionFlags: nextFlags,
                sourceEventId: evt.id,
              },
            },
          });
        });
      } else {
        // Materialize an AttendanceRecord from the legacy CLOCK_IN / AUTO_LOGOUT_CLOCK_OUT pair
        const dayStart = new Date(workDate.getTime() - 8 * 60 * 60 * 1000);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        const firstIn = await prisma.attendanceEvent.findFirst({
          where: {
            employeeId: evt.employeeId,
            eventType: AttendanceEventType.CLOCK_IN,
            occurredAt: { gte: dayStart, lt: dayEnd },
          },
          orderBy: { occurredAt: 'asc' },
        });

        await prisma.$transaction(async (tx) => {
          const created = await tx.attendanceRecord.create({
            data: {
              employeeId: evt.employeeId,
              workDate,
              timeIn: firstIn?.occurredAt ?? null,
              timeOut: evt.occurredAt,
              originalTimeIn: firstIn?.occurredAt ?? null,
              originalTimeOut: evt.occurredAt,
              exceptionFlags: ['LEGACY_AUTO_LOGOUT_TIMEOUT'],
              status: AttendanceRecordStatus.NEEDS_REVIEW,
            },
          });

          await tx.auditLog.create({
            data: {
              action: 'BACKFILL_AUTO_LOGOUT_FLAGGED',
              entityType: 'AttendanceRecord',
              entityId: created.id,
              newValue: {
                status: AttendanceRecordStatus.NEEDS_REVIEW,
                exceptionFlags: ['LEGACY_AUTO_LOGOUT_TIMEOUT'],
                sourceEventId: evt.id,
              },
            },
          });
        });
      }
    }

    flaggedCount += 1;
  }

  console.log('[backfill] Summary:', {
    dryRun: DRY_RUN,
    totalLegacyEvents: legacyEvents.length,
    flaggedForReview: flaggedCount,
    skippedLockedOrFinalized: skippedLockedCount,
    alreadyFlaggedOrApproved: alreadyFlaggedCount,
  });
}

main()
  .catch((err) => {
    console.error('[backfill] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
