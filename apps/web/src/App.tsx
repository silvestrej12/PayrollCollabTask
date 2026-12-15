import { useMemo, useState } from 'react';
import { ClockInOutCard } from './components/ClockInOutCard';
import { STAFF_ROLE_LABELS, StaffRole } from './types/auth';

type NavSection =
  | 'dashboard'
  | 'people'
  | 'payroll'
  | 'time'
  | 'reports'
  | 'settings';

const ALL_ROLES: StaffRole[] = [
  'OWNER',
  'ACCOUNTANT',
  'PAYROLL_OFFICER',
  'BRANCH_MANAGER',
  'EMPLOYEE',
];

const ROLE_SCOPE_NOTES: Record<StaffRole, string> = {
  OWNER: 'All branches — approved payrolls are locked from editing.',
  ACCOUNTANT:
    'All branches — approves payroll and journal entries; attendance editing is blocked.',
  PAYROLL_OFFICER:
    'All branches — computes payroll runs; cannot self-approve own runs.',
  BRANCH_MANAGER: 'Scoped strictly to assigned home branch.',
  EMPLOYEE: 'Scoped strictly to personal attendance records and payslips.',
};

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'people', label: 'People' },
  { id: 'payroll', label: 'Payroll' },
  { id: 'time', label: 'Time' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Settings' },
];

const PAYROLL_COST_HISTORY = [
  { month: 'Jul', amount: 412000, label: '₱412k' },
  { month: 'Aug', amount: 428500, label: '₱428.5k' },
  { month: 'Sep', amount: 441000, label: '₱441k' },
  { month: 'Oct', amount: 452800, label: '₱452.8k' },
  { month: 'Nov', amount: 467300, label: '₱467.3k' },
  { month: 'Dec', amount: 482300, label: '₱482.3k', isCurrent: true },
];

const RECENT_PAYSLIPS = [
  {
    id: 'EMP-001',
    initials: 'MC',
    name: 'Maria Clara Santos',
    role: 'Store supervisor',
    period: 'Dec 1 – 15, 2026',
    netPay: '₱18,450.00',
    status: 'Paid' as const,
  },
  {
    id: 'EMP-014',
    initials: 'JR',
    name: 'Jose Reyes',
    role: 'Cashier',
    period: 'Dec 1 – 15, 2026',
    netPay: '₱12,180.50',
    status: 'Pending' as const,
  },
  {
    id: 'EMP-022',
    initials: 'AL',
    name: 'Ana Lim',
    role: 'Inventory clerk',
    period: 'Dec 1 – 15, 2026',
    netPay: '₱13,920.00',
    status: 'Paid' as const,
  },
  {
    id: 'EMP-031',
    initials: 'CD',
    name: 'Carlo Dizon',
    role: 'Delivery rider',
    period: 'Dec 1 – 15, 2026',
    netPay: '₱11,640.25',
    status: 'Pending' as const,
  },
];

const RUN_STEPS = [
  { label: 'Hours imported', state: 'complete' as const },
  { label: 'Taxes calculated', state: 'complete' as const },
  { label: 'Approvals', state: 'current' as const },
  { label: 'Pay out', state: 'upcoming' as const },
];

export function App() {
  const [activeRole, setActiveRole] = useState<StaffRole>('OWNER');
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [payrollSubmitted, setPayrollSubmitted] = useState(false);

  const filteredPayslips = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return RECENT_PAYSLIPS;
    return RECENT_PAYSLIPS.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query) ||
        item.role.toLowerCase().includes(query),
    );
  }, [searchQuery]);

  const maxChartAmount = 600000;

  return (
    <div className="min-h-screen bg-bg text-ink md:flex">
      {/* 240px Deep Navy Sidebar (Desktop) */}
      <aside className="hidden w-[240px] shrink-0 flex-col justify-between bg-navy px-4 py-6 text-white md:flex">
        <div>
          {/* Paylo Brand Mark */}
          <div className="flex items-center gap-3 px-2">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-violet text-base font-extrabold text-violet-ink"
              aria-hidden="true"
            >
              P
            </div>
            <div>
              <span className="block text-[17px] font-extrabold leading-tight tracking-tight text-white">
                Paylo
              </span>
              <span className="block text-xs text-white/70">
                Payroll &amp; books
              </span>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="mt-8 space-y-1">
            {NAV_ITEMS.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`relative flex w-full items-center rounded-input px-3.5 py-2.5 text-left text-sm font-semibold transition ${
                    isActive
                      ? 'bg-white/12 text-white'
                      : 'text-white/75 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 left-0 top-1.5 w-1 rounded-r-full bg-violet"
                    />
                  )}
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Cutoff Reminder Card */}
        <div className="rounded-[12px] bg-white/10 p-4">
          <p className="text-xs font-semibold text-white">Cutoff in 3 days</p>
          <p className="mt-1 text-xs text-white/75">
            Dec 1 – 15 semi-monthly run
          </p>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/20">
            <div className="h-full w-3/4 rounded-full bg-violet" />
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        {/* 64px Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface px-5 md:px-7">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {/* Mobile Brand Mark */}
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-navy text-sm font-extrabold text-violet md:hidden"
              aria-hidden="true"
            >
              P
            </div>

            <div className="relative w-full max-w-xs">
              <label htmlFor="paylo-search" className="sr-only">
                Search employees or payslips
              </label>
              <input
                id="paylo-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employees, payslips..."
                className="h-10 w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink placeholder:text-muted focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/40"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden rounded-input border border-border bg-bg px-3 py-1.5 text-[13px] font-semibold text-ink sm:inline-flex">
              Dec 1 – 15, 2026
            </span>

            <div className="flex items-center gap-2">
              <label
                htmlFor="role-preview"
                className="hidden text-[13px] font-medium text-muted lg:inline"
              >
                Role
              </label>
              <select
                id="role-preview"
                value={activeRole}
                onChange={(e) => setActiveRole(e.target.value as StaffRole)}
                className="h-10 rounded-input border border-border bg-surface px-3 text-[13px] font-semibold text-ink focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
              >
                {ALL_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {STAFF_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>

            {/* Notification Bell with Violet Dot */}
            <button
              type="button"
              aria-label="Notifications"
              className="relative flex h-10 w-10 items-center justify-center rounded-input border border-border bg-surface text-ink transition hover:bg-bg"
            >
              <svg
                className="h-[18px] w-[18px]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              <span
                aria-hidden="true"
                className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-violet-strong"
              />
            </button>

            {/* User Avatar */}
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white"
              title="Maria Clara Santos"
            >
              MC
            </div>
          </div>
        </header>

        {/* Page Content (max 1240px) */}
        <main className="mx-auto w-full max-w-[1240px] space-y-6 px-5 py-7 md:px-7">
          {/* Greeting & Role Scope */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-extrabold leading-[36px] tracking-tight text-ink">
                Good morning, Maria
              </h1>
              <p className="mt-1 text-[15px] text-muted">
                {STAFF_ROLE_LABELS[activeRole]} &middot;{' '}
                {ROLE_SCOPE_NOTES[activeRole]}
              </p>
            </div>

            <span className="inline-flex items-center gap-2 rounded-full bg-paid-bg px-3.5 py-1.5 text-xs font-bold text-paid-fg">
              Auto-sync active
            </span>
          </div>

          {activeNav === 'time' ? (
            <ClockInOutCard role={activeRole} />
          ) : (
            <>
              {/* Hero Run Card + Right Side Cards (stack under 1000px) */}
              <div className="grid gap-5 lg:grid-cols-12">
                {/* Deep Navy Hero Card */}
                <section className="flex flex-col justify-between rounded-card bg-navy p-6 text-white shadow-paylo lg:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold text-white/80">
                          Next payroll run
                        </span>
                        <span className="rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold text-white">
                          {payrollSubmitted ? 'Submitted' : 'Scheduled'}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-baseline gap-3">
                        <p className="text-[40px] font-extrabold leading-[48px] tabular-nums tracking-tight text-white sm:text-[46px] sm:leading-[54px]">
                          ₱482,300.00
                        </p>
                        <span className="text-sm font-bold text-violet">
                          ▲ 3.2% vs Nov
                        </span>
                      </div>

                      <p className="mt-2 text-sm text-white/75">
                        42 employees &middot; Direct deposit ready
                      </p>
                    </div>

                    <div className="flex flex-col items-start gap-3 sm:items-end">
                      <div className="sm:text-right">
                        <p className="text-xs font-medium text-white/70">
                          Payday
                        </p>
                        <p className="text-sm font-bold text-white">
                          Sun, Dec 20, 2026
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setPayrollSubmitted(true)}
                        className="h-[46px] rounded-btn bg-violet px-6 text-sm font-bold text-violet-ink transition hover:brightness-105"
                      >
                        {payrollSubmitted
                          ? 'Payroll run submitted'
                          : 'Run payroll'}
                      </button>
                    </div>
                  </div>

                  {/* 4-Segment Progress Steps */}
                  <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {RUN_STEPS.map((step) => {
                      const isDone =
                        step.state === 'complete' ||
                        (payrollSubmitted && step.state === 'current');
                      const isCurrent =
                        step.state === 'current' && !payrollSubmitted;
                      return (
                        <div key={step.label}>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                            <div
                              className={`h-full rounded-full bg-violet transition-all ${
                                isDone
                                  ? 'w-full'
                                  : isCurrent
                                    ? 'w-1/2'
                                    : 'w-0'
                              }`}
                            />
                          </div>
                          <p
                            className={`mt-2 text-xs font-medium ${
                              isDone || isCurrent
                                ? 'text-white'
                                : 'text-white/60'
                            }`}
                          >
                            {step.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Right Side Cards */}
                <div className="flex flex-col gap-5 lg:col-span-4">
                  {/* Pending Approvals Card */}
                  <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[17px] font-bold text-ink">
                        Pending approvals
                      </h2>
                      <span className="rounded-full bg-pending-bg px-2.5 py-0.5 text-xs font-bold text-pending-fg">
                        10 items
                      </span>
                    </div>

                    <ul className="mt-4 divide-y divide-border text-sm">
                      <li className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-ink">
                          8 timesheets
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveNav('time')}
                          className="font-semibold text-royal transition hover:underline"
                        >
                          Review
                        </button>
                      </li>
                      <li className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-ink">
                          2 overtime requests
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveNav('time')}
                          className="font-semibold text-royal transition hover:underline"
                        >
                          Review
                        </button>
                      </li>
                    </ul>
                  </section>

                  {/* Taxes & Deductions Card */}
                  <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-[17px] font-bold text-ink">
                        Taxes &amp; deductions
                      </h2>
                      <span className="text-xs font-medium text-muted">
                        Dec 1 – 15
                      </span>
                    </div>

                    <p className="mt-2 text-[30px] font-extrabold leading-[38px] tabular-nums text-ink">
                      ₱94,120.00
                    </p>

                    <div
                      className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-bg"
                      role="img"
                      aria-label="Breakdown: 52% withholding tax, 31% SSS and PhilHealth, 17% Pag-IBIG"
                    >
                      <div className="h-full w-[52%] bg-navy" />
                      <div className="h-full w-[31%] bg-royal" />
                      <div className="h-full w-[17%] bg-violet-strong" />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-navy" />
                        BIR tax
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-royal" />
                        SSS &amp; PhilHealth
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-violet-strong" />
                        Pag-IBIG
                      </span>
                    </div>
                  </section>
                </div>
              </div>

              {/* Passwordless Shift Clock-In/Out */}
              <ClockInOutCard role={activeRole} />

              {/* Payroll Cost Chart (Last 6 Months) */}
              <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[17px] font-bold text-ink">
                      Payroll cost, last 6 months
                    </h2>
                    <p className="text-[13px] text-muted">
                      Completed months in royal blue, current period in violet
                    </p>
                  </div>
                  <span className="text-[13px] font-semibold tabular-nums text-muted">
                    Jul – Dec 2026
                  </span>
                </div>

                <div
                  className="mt-6"
                  role="img"
                  aria-label="Six-month payroll cost chart rising from 412,000 pesos in July to 482,300 pesos in December."
                >
                  <div className="relative grid h-52 grid-cols-6 items-end gap-3 border-b border-border pb-3 pt-6 sm:gap-6">
                    {/* Subtle horizontal gridlines */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-3 top-6 flex flex-col justify-between"
                    >
                      <div className="border-t border-dashed border-border" />
                      <div className="border-t border-dashed border-border" />
                      <div className="border-t border-dashed border-border" />
                    </div>

                    {PAYROLL_COST_HISTORY.map((item) => {
                      const heightPct = Math.round(
                        (item.amount / maxChartAmount) * 100,
                      );
                      return (
                        <div
                          key={item.month}
                          className="relative z-10 flex h-full flex-col items-center justify-end gap-2"
                        >
                          <span className="hidden text-xs font-semibold tabular-nums text-muted sm:inline">
                            {item.label}
                          </span>
                          <div
                            className={`w-full max-w-[52px] rounded-t-[8px] transition-all ${
                              item.isCurrent ? 'bg-violet-strong' : 'bg-royal'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2.5 grid grid-cols-6 gap-3 text-center text-[13px] font-medium text-muted sm:gap-6">
                    {PAYROLL_COST_HISTORY.map((item) => (
                      <span
                        key={item.month}
                        className={
                          item.isCurrent ? 'font-bold text-ink' : undefined
                        }
                      >
                        {item.month}
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              {/* Recent Payslips Table */}
              <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
                <div className="flex flex-wrap items-center justify-between gap-2 p-[22px]">
                  <h2 className="text-[17px] font-bold text-ink">
                    Recent payslips
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav('payroll')}
                    className="text-sm font-semibold text-royal transition hover:underline"
                  >
                    View all 42 payslips
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] border-collapse text-left">
                    <thead>
                      <tr className="border-y border-border bg-bg text-[13px] font-semibold text-muted">
                        <th className="px-[22px] py-3">Employee</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Period</th>
                        <th className="px-4 py-3 text-right">Net pay</th>
                        <th className="px-[22px] py-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm font-medium">
                      {filteredPayslips.map((row) => {
                        const isPending = row.status === 'Pending';
                        return (
                          <tr
                            key={row.id}
                            className="h-[60px] transition hover:bg-bg/70"
                          >
                            <td className="px-[22px] py-3">
                              <div className="flex items-center gap-3">
                                <span
                                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                    isPending
                                      ? 'bg-violet-100 text-violet-700'
                                      : 'bg-navy text-white'
                                  }`}
                                >
                                  {row.initials}
                                </span>
                                <div>
                                  <p className="font-semibold text-ink">
                                    {row.name}
                                  </p>
                                  <p className="text-xs tabular-nums text-muted">
                                    {row.id}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-muted">{row.role}</td>
                            <td className="px-4 py-3 tabular-nums text-muted">
                              {row.period}
                            </td>
                            <td className="px-4 py-3 text-right font-bold tabular-nums text-ink">
                              {row.netPay}
                            </td>
                            <td className="px-[22px] py-3 text-right">
                              <span
                                className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${
                                  isPending
                                    ? 'bg-pending-bg text-pending-fg'
                                    : 'bg-paid-bg text-paid-fg'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </main>
      </div>

      {/* Bottom Tab Bar (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface py-1.5 md:hidden"
      >
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center text-xs font-semibold transition ${
                isActive ? 'text-royal' : 'text-muted'
              }`}
            >
              <span>{item.label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-1 w-5 rounded-full bg-violet-strong"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
