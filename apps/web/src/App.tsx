import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { PayloLogo } from './assets/svg/PayloLogo';
import type { SignedInSession } from './components/ClockInOutCard';
import { AttendanceLogItem, STAFF_ROLE_LABELS, StaffRole } from './types/auth';

const loadClockInOutCard = () => import('./components/ClockInOutCard');
const loadAdminPage = () => import('./pages/AdminPage');
const loadPayrollPage = () => import('./pages/PayrollPage');
const loadPeoplePage = () => import('./pages/PeoplePage');
const loadReportsPage = () => import('./pages/ReportsPage');
const loadSettingsPage = () => import('./pages/SettingsPage');
const loadTimePage = () => import('./pages/TimePage');

const ClockInOutCard = lazy(() =>
  loadClockInOutCard().then((m) => ({ default: m.ClockInOutCard })),
);
const AdminPage = lazy(() =>
  loadAdminPage().then((m) => ({ default: m.AdminPage })),
);
const PayrollPage = lazy(() =>
  loadPayrollPage().then((m) => ({ default: m.PayrollPage })),
);
const PeoplePage = lazy(() =>
  loadPeoplePage().then((m) => ({ default: m.PeoplePage })),
);
const ReportsPage = lazy(() =>
  loadReportsPage().then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  loadSettingsPage().then((m) => ({ default: m.SettingsPage })),
);
const TimePage = lazy(() =>
  loadTimePage().then((m) => ({ default: m.TimePage })),
);

const SECTION_PREFETCHERS: Partial<Record<NavSection, () => Promise<unknown>>> =
  {
    admin: loadAdminPage,
    people: loadPeoplePage,
    payroll: loadPayrollPage,
    time: loadTimePage,
    reports: loadReportsPage,
    settings: loadSettingsPage,
  };

// Start fetching the active route chunk immediately (in parallel with React bootstrap)
if (typeof window !== 'undefined') {
  const initialPath = (
    window.location.pathname.replace(/^\/+/, '') ||
    window.location.hash.replace(/^#\/?/, '')
  )
    .split('/')[0]
    .toLowerCase() as NavSection;
  void SECTION_PREFETCHERS[initialPath]?.();
}

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Paylo — Dashboard & Payroll Overview',
  admin: 'Paylo — Admin Attendance Console',
  people: 'Paylo — People & Branches',
  payroll: 'Paylo — Payroll Run & Payslips',
  time: 'Paylo — Time & Attendance',
  reports: 'Paylo — Reports & Journal Entries',
  settings: 'Paylo — Payroll Settings & Statutory Rates',
};

const SESSION_STORAGE_KEY = 'paylo_web_session_v1';

function loadPersistedSession(): SignedInSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SignedInSession;
    return parsed && typeof parsed.employeeCode === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function savePersistedSession(session: SignedInSession | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(session),
      );
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function PageLoadingFallback() {
  return (
    <div className="flex min-h-[260px] items-center justify-center rounded-card border border-border bg-surface p-8 text-base font-semibold text-muted shadow-paylo">
      Loading page...
    </div>
  );
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

// Set to true to require full-page QR / Refreshing PIN sign-in before entering the app
const REQUIRE_SIGN_IN = false;

const DEV_BYPASS_SESSION: SignedInSession = {
  accessToken: null,
  employeeCode: 'EMP-001',
  isClockedIn: true,
  clockInAt: null,
};

type NavSection =
  | 'dashboard'
  | 'admin'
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
  OWNER: 'All branches — approved payrolls are locked from direct editing.',
  ACCOUNTANT:
    'All branches — approves payroll and journal entries; attendance editing is blocked.',
  PAYROLL_OFFICER:
    'All branches — computes payroll runs; cannot approve own prepared runs.',
  BRANCH_MANAGER: 'Scoped strictly to assigned home branch.',
  EMPLOYEE: 'Scoped strictly to personal attendance records and payslips.',
};

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'admin', label: 'Admin' },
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

const VALID_SECTIONS: NavSection[] = [
  'dashboard',
  'admin',
  'people',
  'payroll',
  'time',
  'reports',
  'settings',
];

function getNavSectionFromLocation(): NavSection {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = (
    window.location.pathname.replace(/^\/+/, '') ||
    window.location.hash.replace(/^#\/?/, '')
  )
    .split('/')[0]
    .toLowerCase();
  if ((VALID_SECTIONS as string[]).includes(raw)) {
    return raw as NavSection;
  }
  return 'dashboard';
}

const ADMIN_ROUTE_SESSION: SignedInSession = {
  accessToken: null,
  employeeCode: 'ADM-001',
  role: 'OWNER',
  isClockedIn: false,
  clockInAt: null,
};

export function App() {
  const [session, setSession] = useState<SignedInSession | null>(() => {
    const saved = loadPersistedSession();
    if (saved) return saved;
    if (getNavSectionFromLocation() === 'admin') return ADMIN_ROUTE_SESSION;
    return REQUIRE_SIGN_IN ? null : DEV_BYPASS_SESSION;
  });
  const [activeRole, setActiveRole] = useState<StaffRole>(
    () => loadPersistedSession()?.role ?? 'OWNER',
  );
  const [activeNav, setActiveNav] = useState<NavSection>(() =>
    getNavSectionFromLocation(),
  );
  const [adminInitialTab, setAdminInitialTab] = useState<
    'staff' | 'records' | 'accounts' | 'settings' | 'tools'
  >('staff');
  const [searchQuery, setSearchQuery] = useState('');
  const [payrollSubmitted, setPayrollSubmitted] = useState(false);
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);
  const [showLogoutPrompt, setShowLogoutPrompt] = useState(false);

  const handleAdminAuthenticated = useCallback(
    (nextSession: SignedInSession) => {
      setSession(nextSession);
      savePersistedSession(nextSession);
      if (nextSession.role) setActiveRole(nextSession.role);
    },
    [],
  );

  const navigateTo = useCallback((section: NavSection) => {
    setActiveNav(section);
    if (typeof window !== 'undefined') {
      const targetPath = section === 'dashboard' ? '/' : `/${section}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    document.title = session
      ? SECTION_TITLES[activeNav]
      : 'Paylo — Sign In & Attendance Kiosk';
  }, [activeNav, session]);

  useEffect(() => {
    const onPopState = () => {
      const next = getNavSectionFromLocation();
      setActiveNav(next);
      if (next === 'admin') {
        setSession((prev) => prev ?? ADMIN_ROUTE_SESSION);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSignedIn = (
    nextSession: SignedInSession,
    initialLog?: AttendanceLogItem,
  ) => {
    setSession(nextSession);
    savePersistedSession(nextSession);
    if (nextSession.role) {
      setActiveRole(nextSession.role);
    }
    if (initialLog) {
      setLogs((prev) => [initialLog, ...prev.slice(0, 9)]);
    }
  };

  const performLogoutOnly = async () => {
    if (session?.accessToken) {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }).catch(() => undefined);
    }

    setShowLogoutPrompt(false);
    savePersistedSession(null);
    setSession(null);
  };

  const handleLogOutClick = () => {
    if (session?.isClockedIn) {
      setShowLogoutPrompt(true);
      return;
    }
    void performLogoutOnly();
  };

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

  // Full-page Paylo Sign-In experience when signed out
  if (!session) {
    return (
      <Suspense fallback={<PageLoadingFallback />}>
        <ClockInOutCard onSignedIn={handleSignedIn} />
      </Suspense>
    );
  }

  const maxChartAmount = 600000;

  return (
    <div className="min-h-screen bg-bg text-ink md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-btn focus:bg-navy focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>
      {/* 240px Deep Navy Sidebar (Desktop) */}
      <aside className="hidden w-[240px] shrink-0 flex-col justify-between bg-navy px-4 py-6 text-white md:flex">
        <div>
          {/* Paylo Brand Mark */}
          <div className="flex items-center gap-3 px-2">
            <PayloLogo size={40} variant="violet" className="shrink-0" />
            <div>
              <span className="block text-lg font-extrabold leading-tight tracking-tight text-white">
                Paylo
              </span>
              <span className="block text-sm text-white/75">
                Payroll &amp; books
              </span>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="mt-8 space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onMouseEnter={() => void SECTION_PREFETCHERS[item.id]?.()}
                  onFocus={() => void SECTION_PREFETCHERS[item.id]?.()}
                  onClick={() => navigateTo(item.id)}
                  className={`relative flex w-full items-center rounded-input px-4 py-3 text-left text-base font-semibold transition ${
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
          <p className="text-sm font-semibold text-white">Cutoff in 3 days</p>
          <p className="mt-1 text-sm text-white/75">
            Dec 1 – 15 semi-monthly run
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/20">
            <div className="h-full w-3/4 rounded-full bg-violet" />
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex min-h-[72px] flex-wrap items-center justify-between gap-4 border-b border-border bg-surface px-5 py-3 md:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {/* Mobile Brand Mark */}
            <PayloLogo
              size={36}
              variant="navy"
              className="shrink-0 md:hidden"
            />

            <div className="relative w-full max-w-sm">
              <label htmlFor="paylo-search" className="sr-only">
                Search employees or payslips
              </label>
              <input
                id="paylo-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employees, payslips..."
                className="h-11 w-full rounded-input border border-border bg-bg px-4 text-base text-ink placeholder:text-muted focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/40"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center rounded-full px-3.5 py-1.5 text-sm font-bold ${
                session.isClockedIn
                  ? 'bg-paid-bg text-paid-fg'
                  : 'bg-pending-bg text-pending-fg'
              }`}
            >
              {session.isClockedIn ? 'On shift (clocked in)' : 'View only'}
            </span>

            <select
              aria-label="Preview role"
              value={activeRole}
              onChange={(e) => setActiveRole(e.target.value as StaffRole)}
              className="h-11 rounded-input border border-border bg-surface px-3.5 text-base font-semibold text-ink focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
            >
              {ALL_ROLES.map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleLogOutClick}
              className="h-11 rounded-btn bg-navy px-5 text-base font-bold text-white transition hover:brightness-110"
            >
              Log out
            </button>
          </div>
        </header>

        {/* Page Content (max 1240px) */}
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1240px] space-y-7 px-5 py-8 md:px-8"
        >
          {/* Greeting & Role Scope */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] font-extrabold leading-[36px] tracking-tight text-ink">
                Good morning, {session.employeeCode}
              </h1>
              <p className="mt-1 text-base text-muted">
                {STAFF_ROLE_LABELS[activeRole]} &middot;{' '}
                {ROLE_SCOPE_NOTES[activeRole]}
              </p>
            </div>

            <span className="inline-flex items-center gap-2 rounded-full bg-paid-bg px-4 py-1.5 text-sm font-bold text-paid-fg">
              Dec 1 – 15, 2026
            </span>
          </div>

          {activeNav === 'admin' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <AdminPage
                accessToken={session.accessToken}
                currentEmployeeCode={session.employeeCode}
                initialTab={adminInitialTab}
                onAdminAuthenticated={handleAdminAuthenticated}
              />
            </Suspense>
          ) : activeNav === 'people' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <PeoplePage
                activeRole={activeRole}
                currentEmployeeCode={session.employeeCode}
                searchQuery={searchQuery}
              />
            </Suspense>
          ) : activeNav === 'payroll' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <PayrollPage
                activeRole={activeRole}
                currentEmployeeCode={session.employeeCode}
                accessToken={session.accessToken}
              />
            </Suspense>
          ) : activeNav === 'time' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <TimePage
                activeRole={activeRole}
                currentEmployeeCode={session.employeeCode}
                accessToken={session.accessToken}
                logs={logs}
              />
            </Suspense>
          ) : activeNav === 'reports' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <ReportsPage
                activeRole={activeRole}
                currentEmployeeCode={session.employeeCode}
                onOpenAdminApprovals={() => {
                  setAdminInitialTab('accounts');
                  navigateTo('admin');
                }}
              />
            </Suspense>
          ) : activeNav === 'settings' ? (
            <Suspense fallback={<PageLoadingFallback />}>
              <SettingsPage activeRole={activeRole} />
            </Suspense>
          ) : (
            <>
              {/* Hero Run Card + Right Side Cards */}
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Deep Navy Hero Card */}
                <section className="flex flex-col justify-between rounded-card bg-navy p-7 text-white shadow-paylo lg:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="text-base font-semibold text-white/85">
                          Next payroll run
                        </span>
                        <span className="rounded-full bg-white/15 px-3 py-1 text-sm font-bold text-white">
                          {payrollSubmitted ? 'Submitted' : 'Scheduled'}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-baseline gap-3">
                        <p className="text-[40px] font-extrabold leading-[48px] tabular-nums tracking-tight text-white sm:text-[46px] sm:leading-[54px]">
                          ₱482,300.00
                        </p>
                        <span className="text-base font-bold text-violet">
                          ▲ 3.2% vs Nov
                        </span>
                      </div>

                      <p className="mt-2 text-base text-white/80">
                        42 employees &middot; Direct deposit ready
                      </p>
                    </div>

                    <div className="flex flex-col items-start gap-3 sm:items-end">
                      <div className="sm:text-right">
                        <p className="text-sm font-medium text-white/75">
                          Payday
                        </p>
                        <p className="text-base font-bold text-white">
                          Sun, Dec 20, 2026
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setPayrollSubmitted(true)}
                        className="h-[48px] rounded-btn bg-violet px-6 text-base font-extrabold text-violet-ink transition hover:brightness-105"
                      >
                        {payrollSubmitted
                          ? 'Payroll run submitted'
                          : 'Run payroll'}
                      </button>
                    </div>
                  </div>

                  {/* 4-Segment Progress Steps */}
                  <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {RUN_STEPS.map((step) => {
                      const isDone =
                        step.state === 'complete' ||
                        (payrollSubmitted && step.state === 'current');
                      const isCurrent =
                        step.state === 'current' && !payrollSubmitted;
                      return (
                        <div key={step.label}>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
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
                            className={`mt-2 text-sm font-medium ${
                              isDone || isCurrent
                                ? 'text-white'
                                : 'text-white/65'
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
                <div className="flex flex-col gap-6 lg:col-span-4">
                  {/* Pending Approvals Card */}
                  <section className="rounded-card border border-border bg-surface p-6 shadow-paylo">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-bold text-ink">
                        Pending approvals
                      </h2>
                      <span className="rounded-full bg-pending-bg px-3 py-1 text-sm font-bold text-pending-fg">
                        10 items
                      </span>
                    </div>

                    <ul className="mt-4 divide-y divide-border text-base">
                      <li className="flex items-center justify-between py-3">
                        <span className="font-medium text-ink">
                          8 timesheets
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateTo('time')}
                          className="font-bold text-royal transition hover:underline"
                        >
                          Review
                        </button>
                      </li>
                      <li className="flex items-center justify-between py-3">
                        <span className="font-medium text-ink">
                          2 overtime requests
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateTo('time')}
                          className="font-bold text-royal transition hover:underline"
                        >
                          Review
                        </button>
                      </li>
                    </ul>
                  </section>

                  {/* Taxes & Deductions Card */}
                  <section className="rounded-card border border-border bg-surface p-6 shadow-paylo">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-lg font-bold text-ink">
                        Taxes &amp; deductions
                      </h2>
                      <span className="text-sm font-medium text-muted">
                        Dec 1 – 15
                      </span>
                    </div>

                    <p className="mt-2 text-[32px] font-extrabold leading-[40px] tabular-nums text-ink">
                      ₱94,120.00
                    </p>

                    <div
                      className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-bg"
                      role="img"
                      aria-label="Breakdown: 52% withholding tax, 31% SSS and PhilHealth, 17% Pag-IBIG"
                    >
                      <div className="h-full w-[52%] bg-navy" />
                      <div className="h-full w-[31%] bg-royal" />
                      <div className="h-full w-[17%] bg-violet-strong" />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-navy" />
                        BIR tax
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-royal" />
                        SSS &amp; PhilHealth
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-violet-strong" />
                        Pag-IBIG
                      </span>
                    </div>
                  </section>
                </div>
              </div>

              {/* Payroll Cost Chart (Last 6 Months) */}
              <section className="rounded-card border border-border bg-surface p-6 shadow-paylo">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-ink">
                      Payroll cost, last 6 months
                    </h2>
                    <p className="text-base text-muted">
                      Completed months in royal blue, current period in violet
                    </p>
                  </div>
                  <span className="text-base font-semibold tabular-nums text-muted">
                    Jul – Dec 2026
                  </span>
                </div>

                <div
                  className="mt-6"
                  role="img"
                  aria-label="Six-month payroll cost chart rising from 412,000 pesos in July to 482,300 pesos in December."
                >
                  <div className="relative grid h-56 grid-cols-6 items-end gap-4 border-b border-border pb-3 pt-6 sm:gap-6">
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
                          <span className="hidden text-sm font-semibold tabular-nums text-muted sm:inline">
                            {item.label}
                          </span>
                          <div
                            className={`w-full max-w-[56px] rounded-t-[8px] transition-all ${
                              item.isCurrent ? 'bg-violet-strong' : 'bg-royal'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 grid grid-cols-6 gap-4 text-center text-base font-medium text-muted sm:gap-6">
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
                <div className="flex flex-wrap items-center justify-between gap-2 p-6">
                  <h2 className="text-lg font-bold text-ink">
                    Recent payslips
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigateTo('payroll')}
                    className="text-base font-bold text-royal transition hover:underline"
                  >
                    View all 42 payslips
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                        <th className="px-6 py-3.5">Employee</th>
                        <th className="px-4 py-3.5">Role</th>
                        <th className="px-4 py-3.5">Period</th>
                        <th className="px-4 py-3.5 text-right">Net pay</th>
                        <th className="px-6 py-3.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-base font-medium">
                      {filteredPayslips.map((row) => {
                        const isPending = row.status === 'Pending';
                        return (
                          <tr
                            key={row.id}
                            className="h-[64px] transition hover:bg-bg/70"
                          >
                            <td className="px-6 py-3.5">
                              <div className="flex items-center gap-3.5">
                                <span
                                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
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
                                  <p className="text-sm tabular-nums text-muted">
                                    {row.id}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-muted">
                              {row.role}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-muted">
                              {row.period}
                            </td>
                            <td className="px-4 py-3.5 text-right font-bold tabular-nums text-ink">
                              {row.netPay}
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <span
                                className={`inline-flex rounded-full px-3.5 py-1 text-sm font-bold ${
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
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigateTo(item.id)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-sm font-semibold transition ${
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
      {/* Logout Reminder Modal: Never auto-times out on logout */}
      {showLogoutPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-prompt-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-card border border-border bg-surface p-6 shadow-2xl">
            <h2
              id="logout-prompt-title"
              className="text-xl font-extrabold text-ink"
            >
              You haven&apos;t timed out. Time out now?
            </h2>
            <p className="mt-2 text-base text-muted">
              Logging out will not automatically time you out. To finish your
              shift, scan the rotating Attendance QR code on the Time page.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowLogoutPrompt(false)}
                className="h-11 rounded-btn border border-border bg-bg px-4 text-sm font-bold text-ink hover:bg-surface"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void performLogoutOnly()}
                className="h-11 rounded-btn border border-border bg-surface px-4 text-sm font-bold text-muted hover:text-ink"
              >
                Log out only
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutPrompt(false);
                  navigateTo('time');
                }}
                className="h-11 rounded-btn bg-violet px-5 text-sm font-extrabold text-violet-ink hover:brightness-95"
              >
                Time out via QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
