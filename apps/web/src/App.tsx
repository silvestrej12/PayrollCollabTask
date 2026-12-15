import { useState } from 'react';
import {
  ClockInOutCard,
  SignedInSession,
} from './components/ClockInOutCard';
import { AttendanceLogItem, STAFF_ROLE_LABELS, StaffRole } from './types/auth';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

const ALL_ROLES: StaffRole[] = [
  'OWNER',
  'ACCOUNTANT',
  'PAYROLL_OFFICER',
  'BRANCH_MANAGER',
  'EMPLOYEE',
];

const ROLE_SCOPE_NOTES: Record<StaffRole, string> = {
  OWNER: 'All branches — approved payrolls are locked from direct editing.',
  ACCOUNTANT:
    'All branches — approves payroll & accounting entries; attendance editing is blocked.',
  PAYROLL_OFFICER:
    'All branches — computes payroll runs; cannot approve own prepared runs.',
  BRANCH_MANAGER:
    'Strictly scoped to assigned home branch — manages staff attendance, OT, and leave.',
  EMPLOYEE:
    'Strictly scoped to personal records — views own attendance history, leave, and payslips.',
};

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

export function App() {
  const [session, setSession] = useState<SignedInSession | null>(null);
  const [activeRole, setActiveRole] = useState<StaffRole>('OWNER');
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);

  const handleSignedIn = (
    nextSession: SignedInSession,
    initialLog?: AttendanceLogItem,
  ) => {
    setSession(nextSession);
    if (initialLog) {
      setLogs((prev) => [initialLog, ...prev.slice(0, 9)]);
    }
  };

  const handleLogOut = async () => {
    if (session?.accessToken) {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }).catch(() => undefined);
    }

    if (session?.isClockedIn) {
      setLogs((prev) => [
        {
          id: crypto.randomUUID(),
          eventType: 'CLOCK_OUT',
          occurredAt: new Date().toISOString(),
        },
        ...prev.slice(0, 9),
      ]);
    }

    setSession(null);
  };

  // Full-page Sign-In experience when signed out
  if (!session) {
    return <ClockInOutCard onSignedIn={handleSignedIn} />;
  }

  return (
    <div className="min-h-screen w-full bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-6 py-5 sm:px-10">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Payroll &amp; Basic Accounting
            </h1>
            <p className="mt-1 text-base text-slate-600">
              Signed in as <strong>{session.employeeCode}</strong> &bull;{' '}
              {STAFF_ROLE_LABELS[activeRole]}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span
              className={`inline-flex items-center rounded-full px-4 py-1.5 text-sm font-semibold ${
                session.isClockedIn
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
              }`}
            >
              {session.isClockedIn
                ? 'On Shift (Clocked In)'
                : 'Off-Shift (View Only)'}
            </span>

            <select
              aria-label="Preview role"
              value={activeRole}
              onChange={(e) => setActiveRole(e.target.value as StaffRole)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-base font-medium text-slate-800"
            >
              {ALL_ROLES.map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void handleLogOut()}
              className="rounded-xl bg-slate-900 px-5 py-2.5 text-base font-semibold text-white transition hover:bg-slate-800"
            >
              {session.isClockedIn ? 'Log Out & Auto Clock Out' : 'Log Out'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-6 py-10 sm:px-10">
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-6 py-5 text-base text-indigo-950">
          <strong className="font-semibold">
            {STAFF_ROLE_LABELS[activeRole]} Permissions:
          </strong>{' '}
          {ROLE_SCOPE_NOTES[activeRole]}
        </div>

        <section className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">
              Track A: People, Branches &amp; Time
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              Multi-branch isolation, 5-role RBAC, shift sign-in/out for all
              staff, manager attendance corrections with mandatory reason, OT
              &amp; leave queues.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">
              Track B: Rates &amp; Payroll Engine
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              Effective-dated NWPC minimum wage, DOLE premiums, SSS / PhilHealth
              / Pag-IBIG, BIR withholding tax, exact Decimal arithmetic, and
              idempotent payroll runs.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">
              Track B: Maker-Checker &amp; Books
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              Payroll Officer prepares, Accountant approves, auto-generated
              balanced Journal Entries (debits = credits), and immutable audit
              logs.
            </p>
          </div>
        </section>

        {logs.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">
              Recent Shift Activity (Asia/Manila)
            </h2>
            <ul className="mt-4 divide-y divide-slate-200 text-base">
              {logs.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between py-4"
                >
                  <span className="font-semibold text-slate-800">
                    {item.eventType === 'CLOCK_IN'
                      ? 'Sign In → Clock In'
                      : 'Log Out → Auto Clock Out'}
                  </span>
                  <span className="tabular-nums text-slate-600">
                    {manilaTimeFormatter.format(new Date(item.occurredAt))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
