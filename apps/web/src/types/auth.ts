export type StaffRole = 'ADMIN' | 'EMPLOYEE';

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  ADMIN: 'Admin',
  EMPLOYEE: 'Employee',
};

export type BranchScope = 'ALL' | 'MAIN' | 'MND';

export type PayrollRunStatus = 'DRAFT' | 'APPROVED';

export function normalizeStaffRole(role?: string | null): StaffRole {
  return role === 'EMPLOYEE' ? 'EMPLOYEE' : 'ADMIN';
}

export interface AttendanceLogItem {
  id: string;
  eventType: 'CLOCK_IN' | 'CLOCK_OUT';
  occurredAt: string;
}
