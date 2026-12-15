export enum Role {
  OWNER = 'OWNER',
  ACCOUNTANT = 'ACCOUNTANT',
  PAYROLL_OFFICER = 'PAYROLL_OFFICER',
  BRANCH_MANAGER = 'BRANCH_MANAGER',
  EMPLOYEE = 'EMPLOYEE',
}

/**
 * All 5 staff roles have personal self-service access:
 * clock in/out, viewing own attendance history & payslips,
 * and submitting personal attendance/OT/leave requests.
 */
export const ALL_STAFF_ROLES: Role[] = [
  Role.OWNER,
  Role.ACCOUNTANT,
  Role.PAYROLL_OFFICER,
  Role.BRANCH_MANAGER,
  Role.EMPLOYEE,
];
