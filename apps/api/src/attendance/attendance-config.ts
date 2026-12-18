export type MissingTimeoutClosePolicy = 'SHIFT_END' | 'CUTOFF_TIME';

export interface AttendancePolicyConfig {
  timezone: string;
  qrTokenTtlSeconds: number;
  scanCooldownMinutes: number;
  lateGraceMinutes: number;
  earlyOutThresholdMinutes: number;
  missingTimeoutCutoffMinutes: number;
  missingTimeoutClosePolicy: MissingTimeoutClosePolicy;
  minShiftMinutes: number;
  maxShiftMinutes: number;
  requireRegisteredDevice: boolean;
  requireOfficeNetwork: boolean;
  allowedOfficeIps: string[];
  requireGeofence: boolean;
  geofenceRadiusMeters: number;
}

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  timezone: 'Asia/Manila',
  qrTokenTtlSeconds: 60,
  scanCooldownMinutes: 3,
  lateGraceMinutes: 10,
  earlyOutThresholdMinutes: 30,
  missingTimeoutCutoffMinutes: 120,
  missingTimeoutClosePolicy: 'SHIFT_END',
  minShiftMinutes: 120,
  maxShiftMinutes: 720,
  requireRegisteredDevice: false,
  requireOfficeNetwork: false,
  allowedOfficeIps: [],
  requireGeofence: false,
  geofenceRadiusMeters: 100,
};

export interface ShiftScheduleConfig {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  mealBreakMinutes: number;
  restDays: number[];
  isOvernight: boolean;
}

export const DEFAULT_SHIFT_SCHEDULE: ShiftScheduleConfig = {
  startTime: '08:00',
  endTime: '17:00',
  mealBreakMinutes: 60,
  restDays: [0, 6],
  isOvernight: false,
};
