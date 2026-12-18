-- ============================================================================
-- Migration: Decouple Login/Logout from Attendance + Explicit QR Attendance
-- Non-destructive additive migration; preserves all existing attendance data.
-- ============================================================================

-- 1. Extend AttendanceRecordStatus enum
ALTER TYPE "AttendanceRecordStatus" ADD VALUE IF NOT EXISTS 'INCOMPLETE_NEEDS_APPROVAL';
ALTER TYPE "AttendanceRecordStatus" ADD VALUE IF NOT EXISTS 'NEEDS_REVIEW';
ALTER TYPE "AttendanceRecordStatus" ADD VALUE IF NOT EXISTS 'ABSENT';

-- 2. Create new enums
DO $$ BEGIN
  CREATE TYPE "AttendanceCorrectionType" AS ENUM (
    'MISSED_PUNCH',
    'WRONG_PUNCH',
    'OFFICIAL_BUSINESS',
    'WFH',
    'OVERTIME'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "AttendanceScanOutcome" AS ENUM (
    'ACCEPTED',
    'IGNORED_DUPLICATE',
    'REJECTED_EXPIRED',
    'REJECTED_REUSED',
    'REJECTED_INVALID',
    'REJECTED_DEVICE',
    'REJECTED_IP',
    'REJECTED_GEOFENCE',
    'REJECTED_ALREADY_COMPLETED',
    'REJECTED_PERIOD_LOCKED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Branch geofence & IP allowlist columns
ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "allowedIps" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 4. ClientSetting configurable attendance & QR security defaults
ALTER TABLE "client_settings"
  ADD COLUMN IF NOT EXISTS "qrTokenTtlSeconds" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "scanCooldownMinutes" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "lateGraceMinutes" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "earlyOutThresholdMinutes" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "missingTimeoutCutoffMinutes" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS "missingTimeoutClosePolicy" TEXT NOT NULL DEFAULT 'SHIFT_END',
  ADD COLUMN IF NOT EXISTS "minShiftMinutes" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS "maxShiftMinutes" INTEGER NOT NULL DEFAULT 720,
  ADD COLUMN IF NOT EXISTS "requireRegisteredDevice" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "requireOfficeNetwork" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowedOfficeIps" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "requireGeofence" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "geofenceRadiusMeters" INTEGER NOT NULL DEFAULT 100;

-- 5. AttendanceEvent QR/device/geo metadata
ALTER TABLE "attendance_events"
  ADD COLUMN IF NOT EXISTS "qrTokenId" TEXT,
  ADD COLUMN IF NOT EXISTS "deviceId" TEXT,
  ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;

-- 6. AttendanceRecord immutable originals, early-out & auto-close flags
ALTER TABLE "attendance_records"
  ADD COLUMN IF NOT EXISTS "originalTimeIn" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "originalTimeOut" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "isEarlyOut" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isAutoClosed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoClosedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "exceptionFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Preserve existing punch timestamps in originalTimeIn / originalTimeOut
UPDATE "attendance_records"
SET
  "originalTimeIn" = COALESCE("originalTimeIn", "timeIn"),
  "originalTimeOut" = COALESCE("originalTimeOut", "timeOut")
WHERE "originalTimeIn" IS NULL OR "originalTimeOut" IS NULL;

CREATE INDEX IF NOT EXISTS "attendance_records_status_workDate_idx"
  ON "attendance_records" ("status", "workDate");

-- 7. AttendanceAdjustment correction type, attachment, and OT minutes
ALTER TABLE "attendance_adjustments"
  ADD COLUMN IF NOT EXISTS "correctionType" "AttendanceCorrectionType" NOT NULL DEFAULT 'MISSED_PUNCH',
  ADD COLUMN IF NOT EXISTS "requestedOtMinutes" INTEGER,
  ADD COLUMN IF NOT EXISTS "attachmentUrl" TEXT;

-- 8. PayrollPeriod attendance lock fields
ALTER TABLE "payroll_periods"
  ADD COLUMN IF NOT EXISTS "attendanceLockedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "attendanceLockedById" TEXT;

DO $$ BEGIN
  ALTER TABLE "payroll_periods"
    ADD CONSTRAINT "payroll_periods_attendanceLockedById_fkey"
    FOREIGN KEY ("attendanceLockedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 9. New tables: attendance_qr_tokens, attendance_scan_logs, registered_devices, notifications, attendance_period_summaries
CREATE TABLE IF NOT EXISTS "attendance_qr_tokens" (
  "id" TEXT NOT NULL,
  "tokenId" TEXT NOT NULL,
  "branchId" TEXT,
  "issuedForUserId" TEXT,
  "signature" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "consumedAt" TIMESTAMPTZ(6),
  "consumedByEmpId" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_qr_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_qr_tokens_tokenId_key" UNIQUE ("tokenId"),
  CONSTRAINT "attendance_qr_tokens_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "attendance_qr_tokens_expiresAt_idx" ON "attendance_qr_tokens" ("expiresAt");
CREATE INDEX IF NOT EXISTS "attendance_qr_tokens_branchId_idx" ON "attendance_qr_tokens" ("branchId");

CREATE TABLE IF NOT EXISTS "attendance_scan_logs" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT,
  "tokenId" TEXT,
  "outcome" "AttendanceScanOutcome" NOT NULL,
  "reason" TEXT,
  "sourceIp" TEXT,
  "deviceId" TEXT,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "distanceMeters" DOUBLE PRECISION,
  "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_scan_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_scan_logs_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "attendance_scan_logs_occurredAt_idx" ON "attendance_scan_logs" ("occurredAt");
CREATE INDEX IF NOT EXISTS "attendance_scan_logs_outcome_occurredAt_idx" ON "attendance_scan_logs" ("outcome", "occurredAt");
CREATE INDEX IF NOT EXISTS "attendance_scan_logs_employeeId_occurredAt_idx" ON "attendance_scan_logs" ("employeeId", "occurredAt");

CREATE TABLE IF NOT EXISTS "registered_devices" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "deviceLabel" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "registered_devices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "registered_devices_userId_deviceId_key" UNIQUE ("userId", "deviceId"),
  CONSTRAINT "registered_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "registered_devices_userId_idx" ON "registered_devices" ("userId");

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "entityType" TEXT,
  "entityId" TEXT,
  "isRead" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "notifications_userId_isRead_createdAt_idx" ON "notifications" ("userId", "isRead", "createdAt");

CREATE TABLE IF NOT EXISTS "attendance_period_summaries" (
  "id" TEXT NOT NULL,
  "payrollPeriodId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "regularMinutes" INTEGER NOT NULL DEFAULT 0,
  "lateMinutes" INTEGER NOT NULL DEFAULT 0,
  "undertimeMinutes" INTEGER NOT NULL DEFAULT 0,
  "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
  "nightDiffMinutes" INTEGER NOT NULL DEFAULT 0,
  "absentDays" INTEGER NOT NULL DEFAULT 0,
  "approvedDays" INTEGER NOT NULL DEFAULT 0,
  "excludedDays" INTEGER NOT NULL DEFAULT 0,
  "lockedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedById" TEXT,
  CONSTRAINT "attendance_period_summaries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_period_summaries_payrollPeriodId_employeeId_key" UNIQUE ("payrollPeriodId", "employeeId"),
  CONSTRAINT "attendance_period_summaries_payrollPeriodId_fkey" FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "attendance_period_summaries_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "attendance_period_summaries_payrollPeriodId_idx" ON "attendance_period_summaries" ("payrollPeriodId");
