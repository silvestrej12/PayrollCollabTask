export type StaffRole =
  | 'OWNER'
  | 'ACCOUNTANT'
  | 'PAYROLL_OFFICER'
  | 'BRANCH_MANAGER'
  | 'EMPLOYEE';

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: 'Owner',
  ACCOUNTANT: 'Accountant',
  PAYROLL_OFFICER: 'Payroll Officer',
  BRANCH_MANAGER: 'Branch Manager',
  EMPLOYEE: 'Employee',
};

export interface AttendanceLogItem {
  id: string;
  eventType: 'CLOCK_IN' | 'CLOCK_OUT';
  occurredAt: string;
}
