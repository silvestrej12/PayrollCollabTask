import type {
  AttendanceRecord,
  AttendanceScanResult,
  MonthlyAttendanceResult,
  ScanPayload,
  TotpCodeSnapshot,
  TotpSetupResult,
  TotpVerifyResult,
} from '../types/payroll.ts';

/**
 * Authenticator service contract (TOTP enrollment, code generation, verification).
 */
export interface TotpService {
  isEnrolled(): Promise<boolean>;
  setup(accountLabel?: string): Promise<TotpSetupResult>;
  getCurrentCode(): Promise<TotpCodeSnapshot>;
  verify(code: string): Promise<TotpVerifyResult>;
  clearEnrollment(): Promise<void>;
}

/**
 * Attendance clock-in/out service contract driven by scanned site QR payloads.
 */
export interface AttendanceService {
  scanQr(payload: ScanPayload): Promise<AttendanceScanResult>;
  getTodayStatus(): Promise<{
    serverTimestamp: string;
    record: AttendanceRecord | null;
  }>;
}

/**
 * Attendance history and monthly calendar records service contract.
 */
export interface RecordsService {
  getMonthlyAttendance(month: string): Promise<MonthlyAttendanceResult>;
}

export interface MobileServices {
  totp: TotpService;
  attendance: AttendanceService;
  records: RecordsService;
}
