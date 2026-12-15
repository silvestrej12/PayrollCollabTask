import { useState } from 'react';
import { ClockInOutCard } from './components/ClockInOutCard';
import { STAFF_ROLE_LABELS, StaffRole } from './types/auth';

const ALL_ROLES: StaffRole[] = [
  'OWNER',
  'ACCOUNTANT',
  'PAYROLL_OFFICER',
  'BRANCH_MANAGER',
  'EMPLOYEE',
];

const ROLE_SCOPE_NOTES: Record<StaffRole, string> = {
  OWNER: 'All branches (approved payrolls are locked from editing)',
  ACCOUNTANT: 'All branches (approves payroll & books; attendance editing blocked)',
  PAYROLL_OFFICER: 'All branches (computes payroll; cannot self-approve own runs)',
  BRANCH_MANAGER: 'Scoped strictly to assigned home_branch_id',
  EMPLOYEE: 'Scoped strictly to own personal records & payslips',
};

export function App() {
  const [activeRole, setActiveRole] = useState<StaffRole>('OWNER');

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Payroll &amp; Basic Accounting
            </h1>
            <p className="text-xs text-slate-500">
              Multi-Branch Philippine Small Business System (Semi-Monthly)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="role-preview"
              className="text-xs font-medium text-slate-600"
            >
              Role Preview:
            </label>
            <select
              id="role-preview"
              value={activeRole}
              onChange={(e) => setActiveRole(e.target.value as StaffRole)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {ALL_ROLES.map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900">
          <span className="font-semibold">{STAFF_ROLE_LABELS[activeRole]} Scope:</span>{' '}
          {ROLE_SCOPE_NOTES[activeRole]}
        </div>

        <ClockInOutCard role={activeRole} />

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">
              Track A: People, Branches &amp; Time
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Multi-branch isolation, 5-role RBAC, clock-in/out for all staff,
              manager attendance corrections with mandatory reason, OT &amp; leave queues.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">
              Track B: Rates &amp; Payroll Engine
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Effective-dated NWPC minimum wage, DOLE premiums, SSS/PhilHealth/Pag-IBIG,
              BIR withholding tax, Decimal arithmetic, and idempotent payroll runs.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">
              Track B: Maker-Checker &amp; Books
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Payroll Officer prepares, Accountant approves, auto-generated balanced
              Journal Entries (debits = credits), and immutable audit logs.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
