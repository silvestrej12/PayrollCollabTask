export type AttendanceStatus = 'present' | 'absent';

/**
 * Shared contract type for an employee's daily attendance record.
 * Timestamps use ISO 8601 strings (server timestamp is source of truth).
 */
export interface AttendanceRecord {
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  timeIn: string | null;
  timeOut: string | null;
}

/**
 * Shared contract type for QR code payloads scanned at a work site.
 */
export interface ScanPayload {
  siteId: string;
  token: string;
  expiresAt: string; // ISO 8601 timestamp
}

export interface HolidayEntry {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface TotpSetupResult {
  secret: string;
  otpauthUrl: string;
  accountLabel: string;
  issuer: string;
}

export interface TotpCodeSnapshot {
  code: string;
  secondsRemaining: number;
  periodSeconds: number;
}

export interface TotpVerifyResult {
  valid: boolean;
  serverTimestamp: string;
  message: string;
}

export interface AttendanceScanResult {
  accepted: boolean;
  action: 'clock_in' | 'clock_out';
  serverTimestamp: string;
  record: AttendanceRecord;
  message: string;
}

export interface MonthlyAttendanceResult {
  month: string; // YYYY-MM
  serverTimestamp: string;
  records: AttendanceRecord[];
  holidays: HolidayEntry[];
}

export type SimulationMode = 'normal' | 'loading' | 'empty' | 'error';

export interface SimulationConfig {
  offline: boolean;
  mode: SimulationMode;
}

export type ServiceErrorCode =
  | 'OFFLINE'
  | 'NETWORK_ERROR'
  | 'EXPIRED_QR'
  | 'INVALID_QR'
  | 'INVALID_TOTP'
  | 'NOT_CONFIGURED';

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
  }
}
