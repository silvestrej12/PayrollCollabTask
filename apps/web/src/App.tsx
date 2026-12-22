import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type { SignedInSession } from './components/ClockInOutCard';
import {
  AttendanceLogItem,
  BranchScope,
  normalizeStaffRole,
  PayrollRunStatus,
  STAFF_ROLE_LABELS,
  StaffRole,
} from './types/auth';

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

type NavSection =
  | 'dashboard'
  | 'payroll'
  | 'time'
  | 'people'
  | 'reports'
  | 'admin'
  | 'settings';

const SECTION_PREFETCHERS: Partial<Record<NavSection, () => Promise<unknown>>> =
  {
    admin: loadAdminPage,
    people: loadPeoplePage,
    payroll: loadPayrollPage,
    time: loadTimePage,
    reports: loadReportsPage,
    settings: loadSettingsPage,
  };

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
  dashboard: 'Paylo PH — Dashboard & Payroll Overview',
  admin: 'Paylo PH — Admin Attendance Console',
  people: 'Paylo PH — People & Branches',
  payroll: 'Paylo PH — Payroll Run & Payslips',
  time: 'Paylo PH — Time & Attendance',
  reports: 'Paylo PH — Reports & Journal Entries',
  settings: 'Paylo PH — Payroll Settings & Statutory Rates',
};

const SESSION_STORAGE_KEY = 'paylo_web_session_v1';

function loadPersistedSession(): SignedInSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SignedInSession;
    if (!parsed || typeof parsed.employeeCode !== 'string') return null;
    return {
      ...parsed,
      role: normalizeStaffRole(parsed.role),
    };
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
    <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-[#dce6f2] bg-white p-8 text-base font-semibold text-[#5b708b] shadow-sm">
      Loading page...
    </div>
  );
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

// Controlled via VITE_DEV_BYPASS=true in apps/web/.env for local dev; defaults to requiring sign-in
const REQUIRE_SIGN_IN =
  (import.meta.env.VITE_DEV_BYPASS as string | undefined) !== 'true';

const DEV_BYPASS_SESSION: SignedInSession = {
  accessToken: null,
  employeeCode: 'EMP-001',
  role: 'ADMIN',
  isClockedIn: true,
  clockInAt: null,
};

const ADMIN_ROUTE_SESSION: SignedInSession = {
  accessToken: null,
  employeeCode: 'ADM-001',
  role: 'ADMIN',
  isClockedIn: false,
  clockInAt: null,
};

const ROLE_SCOPE_NOTES: Record<StaffRole, string> = {
  ADMIN: 'Full payroll, branch scope, attendance console, and reporting access.',
  EMPLOYEE: 'Personal attendance records and finalized payslips only.',
};

const NAV_ITEMS: { id: NavSection; label: string; adminOnly?: boolean }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'payroll', label: 'Payroll' },
  { id: 'time', label: 'Time & Attendance' },
  { id: 'people', label: 'People', adminOnly: true },
  { id: 'reports', label: 'Reports', adminOnly: true },
  { id: 'admin', label: 'Admin Console', adminOnly: true },
  { id: 'settings', label: 'Settings', adminOnly: true },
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

export function App() {
  const [session, setSession] = useState<SignedInSession | null>(() => {
    const saved = loadPersistedSession();
    if (saved) return saved;
    if (getNavSectionFromLocation() === 'admin') return ADMIN_ROUTE_SESSION;
    return REQUIRE_SIGN_IN ? null : DEV_BYPASS_SESSION;
  });
  const [activeRole, setActiveRole] = useState<StaffRole>(() =>
    normalizeStaffRole(loadPersistedSession()?.role ?? 'ADMIN'),
  );
  const [activeNav, setActiveNav] = useState<NavSection>(() =>
    getNavSectionFromLocation(),
  );
  const [adminInitialTab, setAdminInitialTab] = useState<
    'staff' | 'records' | 'accounts' | 'settings' | 'tools' | 'history'
  >('staff');
  const [branchScope, setBranchScope] = useState<BranchScope>('ALL');
  const [payrollStatus, setPayrollStatus] = useState<PayrollRunStatus>('DRAFT');
  const [liveRunId, setLiveRunId] = useState<string | null>(null);
  const [approvingPayroll, setApprovingPayroll] = useState(false);
  const [payrollActionNotice, setPayrollActionNotice] = useState<string | null>(
    null,
  );
  const [payrollActionError, setPayrollActionError] = useState<string | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);
  const [showLogoutPrompt, setShowLogoutPrompt] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = activeRole === 'ADMIN';
  const isApproved = payrollStatus === 'APPROVED';

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || isAdmin,
  );

  // Lock background scroll while a modal or mobile drawer is open
  useEffect(() => {
    if (!showLogoutPrompt && !mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showLogoutPrompt, mobileMenuOpen]);

  const navigateTo = useCallback((section: NavSection) => {
    setActiveNav(section);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      const targetPath = section === 'dashboard' ? '/' : `/${section}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  }, []);

  const handleRoleSwitch = useCallback(
    (nextRole: StaffRole) => {
      setActiveRole(nextRole);
      setPayrollActionError(null);
      if (nextRole === 'EMPLOYEE') {
        const currentIsAdminOnly = NAV_ITEMS.find(
          (item) => item.id === activeNav,
        )?.adminOnly;
        if (currentIsAdminOnly) {
          navigateTo('payroll');
        }
      }
    },
    [activeNav, navigateTo],
  );

  const handleAdminAuthenticated = useCallback(
    (nextSession: SignedInSession) => {
      const normalized = {
        ...nextSession,
        role: normalizeStaffRole(nextSession.role),
      };
      setSession(normalized);
      savePersistedSession(normalized);
      setActiveRole(normalized.role);
    },
    [],
  );

  useEffect(() => {
    document.title = session
      ? SECTION_TITLES[activeNav]
      : 'Paylo PH — Sign In & Attendance Kiosk';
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
    const normalized = {
      ...nextSession,
      role: normalizeStaffRole(nextSession.role),
    };
    setSession(normalized);
    savePersistedSession(normalized);
    setActiveRole(normalized.role);
    if (initialLog) {
      setLogs((prev) => [initialLog, ...prev.slice(0, 9)]);
    }
  };

  const handleApproveAndLockPayroll = async () => {
    if (!isAdmin || isApproved) return;
    setPayrollActionError(null);
    setPayrollActionNotice(null);

    if (session?.accessToken && liveRunId) {
      setApprovingPayroll(true);
      try {
        const res = await fetch(
          `${API_BASE}/payroll-runs/${liveRunId}/approve`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${session.accessToken}` },
          },
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          setPayrollActionError(
            body?.message ?? 'Could not approve payroll run on the server.',
          );
          return;
        }
      } catch {
        // Fall through to local lock if offline
      } finally {
        setApprovingPayroll(false);
      }
    }

    setPayrollStatus('APPROVED');
    setPayrollActionNotice(
      'Payroll run approved and locked. Inline bonus edits and branch scope are now disabled, and employee payslips are finalized.',
    );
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
    const base = isAdmin
      ? RECENT_PAYSLIPS
      : RECENT_PAYSLIPS.filter((item) => item.id === session?.employeeCode);
    const query = searchQuery.trim().toLowerCase();
    if (!query) return base;
    return base.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query) ||
        item.role.toLowerCase().includes(query),
    );
  }, [isAdmin, searchQuery, session?.employeeCode]);

  if (!session) {
    return (
      <Suspense fallback={<PageLoadingFallback />}>
        <ClockInOutCard onSignedIn={handleSignedIn} />
      </Suspense>
    );
  }

  const maxChartAmount = 600000;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Clean Text Branding */}
        <div className="flex items-start justify-between px-3 pb-7 pt-1">
          <div>
            <span className="block text-[20px] font-extrabold leading-tight tracking-tight text-white">
              Paylo PH
            </span>
            <span className="mt-0.5 block text-xs font-medium text-blue-200/75">
              Philippine Payroll System
            </span>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-blue-200 hover:bg-white/10 md:hidden"
          >
            Close
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary navigation" className="space-y-1.5">
          {visibleNavItems.map((item) => {
            const isActive = activeNav === item.id;
            const label =
              item.id === 'payroll' && !isAdmin ? 'My Payslips' : item.label;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onMouseEnter={() => void SECTION_PREFETCHERS[item.id]?.()}
                onFocus={() => void SECTION_PREFETCHERS[item.id]?.()}
                onClick={() => navigateTo(item.id)}
                className={`flex w-full items-center rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#1d70d6] font-semibold text-white shadow-sm'
                    : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Session Info + Crisp White Log Out */}
      <div className="space-y-3 pt-6">
        <div className="px-2">
          <p className="truncate text-sm font-semibold text-white">
            {session.employeeCode}
          </p>
          <p className="mt-0.5 text-xs text-blue-200/75">
            {session.isClockedIn ? 'On shift' : 'View only'} &middot;{' '}
            {STAFF_ROLE_LABELS[activeRole]}
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogOutClick}
          className="h-10 w-full rounded-lg bg-white text-sm font-semibold text-[#0d356b] shadow-sm transition hover:bg-blue-50"
        >
          Log out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-[#eff5fb] text-[#0f2544] md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#0d356b] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Desktop Full-Height Deep Navy Sidebar */}
      <aside className="hidden w-[224px] shrink-0 bg-[#0d356b] px-4 py-6 text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Trigger (no top header bar on desktop) */}
      <div className="flex items-center justify-between bg-[#0d356b] px-4 py-3 text-white md:hidden">
        <div>
          <span className="text-base font-extrabold tracking-tight">
            Paylo PH
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="rounded-lg bg-white/15 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-white/25"
        >
          Menu
        </button>
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-[#0f2544]/50 backdrop-blur-sm md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="flex h-full w-[250px] flex-col bg-[#0d356b] px-4 py-6 text-white shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <main
        id="main-content"
        className="min-w-0 flex-1 px-5 py-6 sm:px-8 lg:px-10 lg:py-8"
      >
        <div className="mx-auto max-w-[1160px] space-y-6">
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
                onRoleChange={handleRoleSwitch}
                currentEmployeeCode={session.employeeCode}
                accessToken={session.accessToken}
                branchScope={branchScope}
                onBranchScopeChange={setBranchScope}
                status={payrollStatus}
                onStatusChange={setPayrollStatus}
                onLiveRunIdChange={setLiveRunId}
                onApproveAndLock={() => void handleApproveAndLockPayroll()}
                approvingPayroll={approvingPayroll}
                actionNotice={payrollActionNotice}
                actionError={payrollActionError}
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
              <SettingsPage
                activeRole={activeRole}
                accessToken={session.accessToken}
              />
            </Suspense>
          ) : (
            <>
              {/* Dashboard Header Row with Inline Role Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-[26px] font-extrabold tracking-tight text-[#0f2544]">
                    Good morning, {session.employeeCode}
                  </h1>
                  <p className="mt-0.5 text-sm text-[#5b708b]">
                    {STAFF_ROLE_LABELS[activeRole]} &middot;{' '}
                    {ROLE_SCOPE_NOTES[activeRole]}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Switch role"
                    value={activeRole}
                    onChange={(e) =>
                      handleRoleSwitch(e.target.value as StaffRole)
                    }
                    className="h-10 rounded-lg border border-[#d5e1ee] bg-white px-3.5 text-sm font-semibold text-[#0f2544] focus:border-[#1d70d6] focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20"
                  >
                    <option value="ADMIN">Admin</option>
                    <option value="EMPLOYEE">Employee</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => navigateTo('payroll')}
                    className="h-10 rounded-lg bg-[#1d70d6] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#165db5]"
                  >
                    {isAdmin ? 'Open payroll run' : 'My payslips'}
                  </button>
                </div>
              </div>

              {/* Hero Run Card + Right Side Cards */}
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Light Next Payroll Run Card */}
                <section className="flex flex-col justify-between rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-sm lg:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold text-[#5b708b]">
                          Next payroll run
                        </span>
                        <span
                          className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                            isApproved
                              ? 'bg-[#dcfce7] text-[#15803d]'
                              : 'bg-[#fef3c7] text-[#92400e]'
                          }`}
                        >
                          {isApproved
                            ? 'Approved & locked'
                            : 'Draft: bonuses editable'}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-baseline gap-3">
                        <p className="text-4xl font-extrabold tabular-nums tracking-tight text-[#0e529d]">
                          ₱482,300.00
                        </p>
                        <span className="text-sm font-semibold text-[#1d70d6]">
                          +3.2% vs Nov
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm text-[#5b708b]">
                        42 employees &middot; Direct deposit ready
                      </p>
                    </div>

                    <div className="sm:text-right">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#5b708b]">
                        Payday
                      </p>
                      <p className="mt-0.5 text-base font-bold text-[#0f2544]">
                        Sun, Dec 20, 2026
                      </p>
                    </div>
                  </div>

                  {/* 4-Segment Progress Steps */}
                  <div className="mt-7 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {RUN_STEPS.map((step) => {
                      const isDone =
                        step.state === 'complete' ||
                        (isApproved && step.state === 'current');
                      const isCurrent = step.state === 'current' && !isApproved;
                      return (
                        <div key={step.label}>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#e9f0f8]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isDone
                                  ? 'w-full bg-[#0e529d]'
                                  : isCurrent
                                    ? 'w-1/2 bg-[#1d70d6]'
                                    : 'w-0'
                              }`}
                            />
                          </div>
                          <p
                            className={`mt-2 text-xs font-semibold ${
                              isDone || isCurrent
                                ? 'text-[#0f2544]'
                                : 'text-[#5b708b]'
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
                  <section className="rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-sm">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-[#0f2544]">
                        Pending approvals
                      </h2>
                      <span className="rounded-md bg-[#fef3c7] px-2.5 py-0.5 text-xs font-semibold text-[#92400e]">
                        10 items
                      </span>
                    </div>

                    <ul className="mt-3 divide-y divide-[#e9f0f8] text-sm">
                      <li className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-[#0f2544]">
                          8 timesheets
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateTo('time')}
                          className="font-semibold text-[#1d70d6] hover:underline"
                        >
                          Review
                        </button>
                      </li>
                      <li className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-[#0f2544]">
                          2 overtime requests
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateTo('time')}
                          className="font-semibold text-[#1d70d6] hover:underline"
                        >
                          Review
                        </button>
                      </li>
                    </ul>
                  </section>

                  {/* Taxes & Deductions Card */}
                  <section className="rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-base font-bold text-[#0f2544]">
                        Taxes &amp; deductions
                      </h2>
                      <span className="text-xs font-medium text-[#5b708b]">
                        Dec 1 – 15
                      </span>
                    </div>

                    <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#b91c1c]">
                      ₱94,120.00
                    </p>

                    <div
                      className="mt-3.5 flex h-2 w-full overflow-hidden rounded-full bg-[#e9f0f8]"
                      role="img"
                      aria-label="Breakdown: 52% withholding tax, 31% SSS and PhilHealth, 17% Pag-IBIG"
                    >
                      <div className="h-full w-[52%] bg-[#b91c1c]" />
                      <div className="h-full w-[31%] bg-[#dc2626]" />
                      <div className="h-full w-[17%] bg-[#f87171]" />
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-[#5b708b]">
                      <span>BIR tax</span>
                      <span>SSS &amp; PhilHealth</span>
                      <span>Pag-IBIG</span>
                    </div>
                  </section>
                </div>
              </div>

              {/* Payroll Cost Chart (Last 6 Months) */}
              <section className="rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#0f2544]">
                      Payroll cost, last 6 months
                    </h2>
                    <p className="text-xs text-[#5b708b]">
                      Completed months in soft blue, current period in royal blue
                    </p>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-[#5b708b]">
                    Jul – Dec 2026
                  </span>
                </div>

                <div
                  className="mt-5"
                  role="img"
                  aria-label="Six-month payroll cost chart rising from 412,000 pesos in July to 482,300 pesos in December."
                >
                  <div className="relative grid h-48 grid-cols-6 items-end gap-4 border-b border-[#e9f0f8] pb-3 pt-6 sm:gap-6">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-3 top-6 flex flex-col justify-between"
                    >
                      <div className="border-t border-dashed border-[#e9f0f8]" />
                      <div className="border-t border-dashed border-[#e9f0f8]" />
                      <div className="border-t border-dashed border-[#e9f0f8]" />
                    </div>

                    {PAYROLL_COST_HISTORY.map((item) => {
                      const heightPct = Math.round(
                        (item.amount / maxChartAmount) * 100,
                      );
                      return (
                        <div
                          key={item.month}
                          className="relative z-10 flex h-full flex-col items-center justify-end gap-1.5"
                        >
                          <span className="hidden text-xs font-semibold tabular-nums text-[#5b708b] sm:inline">
                            {item.label}
                          </span>
                          <div
                            className={`w-full max-w-[48px] rounded-t-md transition-all ${
                              item.isCurrent ? 'bg-[#1d70d6]' : 'bg-[#bfd6f2]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2.5 grid grid-cols-6 gap-4 text-center text-xs font-medium text-[#5b708b] sm:gap-6">
                    {PAYROLL_COST_HISTORY.map((item) => (
                      <span
                        key={item.month}
                        className={
                          item.isCurrent
                            ? 'font-bold text-[#0f2544]'
                            : undefined
                        }
                      >
                        {item.month}
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              {/* Recent Payslips Table */}
              <section className="overflow-hidden rounded-2xl border border-[#dce6f2] bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
                  <div>
                    <h2 className="text-base font-bold text-[#0f2544]">
                      {isAdmin ? 'Recent payslips' : 'My recent payslips'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5b708b]">
                      Dec 1 – 15, 2026 semi-monthly summary
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {isAdmin && (
                      <div>
                        <label htmlFor="dashboard-search" className="sr-only">
                          Search employees or payslips
                        </label>
                        <input
                          id="dashboard-search"
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search employees..."
                          className="h-9 w-52 rounded-lg border border-[#d5e1ee] bg-[#f7fafd] px-3 text-sm text-[#0f2544] placeholder:text-[#7b8fa8] focus:border-[#1d70d6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1d70d6]/20"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => navigateTo('payroll')}
                      className="text-sm font-semibold text-[#1d70d6] hover:underline"
                    >
                      {isAdmin ? 'View full payroll' : 'Open My Payslips'}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="bg-[#e9f0f8] text-xs font-semibold text-[#3b5578]">
                        <th className="px-6 py-3">Employee</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Period</th>
                        <th className="px-4 py-3 text-right">Net pay</th>
                        <th className="px-6 py-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e9f0f8] text-sm">
                      {filteredPayslips.map((row) => {
                        const isPending = row.status === 'Pending';
                        return (
                          <tr
                            key={row.id}
                            className="transition hover:bg-[#f7fafd]"
                          >
                            <td className="px-6 py-3.5">
                              <p className="font-semibold text-[#0f2544]">
                                {row.name}
                              </p>
                              <p className="text-xs tabular-nums text-[#5b708b]">
                                {row.id}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-[#5b708b]">
                              {row.role}
                            </td>
                            <td className="px-4 py-3.5 tabular-nums text-[#5b708b]">
                              {row.period}
                            </td>
                            <td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#0e529d]">
                              {row.netPay}
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <span
                                className={`inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                                  isPending
                                    ? 'bg-[#fef3c7] text-[#92400e]'
                                    : 'bg-[#dcfce7] text-[#15803d]'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredPayslips.length === 0 && (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-6 py-8 text-center text-sm text-[#5b708b]"
                          >
                            No matching payslips found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </main>

      {/* Logout Reminder Modal */}
      {showLogoutPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-prompt-title"
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-[#0f2544]/55 px-4 backdrop-blur-sm"
        >
          <div className="w-[95vw] max-w-lg rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-2xl">
            <h2
              id="logout-prompt-title"
              className="text-lg font-extrabold text-[#0f2544]"
            >
              You haven&apos;t timed out. Time out now?
            </h2>
            <p className="mt-2 text-sm text-[#5b708b]">
              Logging out will not automatically time you out. To finish your
              shift, scan the rotating Attendance QR code on the Time page.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowLogoutPrompt(false)}
                className="h-10 rounded-lg border border-[#d5e1ee] bg-[#f7fafd] px-4 text-sm font-semibold text-[#0f2544] hover:bg-[#e9f0f8]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void performLogoutOnly()}
                className="h-10 rounded-lg border border-[#d5e1ee] bg-white px-4 text-sm font-semibold text-[#5b708b] hover:text-[#0f2544]"
              >
                Log out only
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutPrompt(false);
                  navigateTo('time');
                }}
                className="h-10 rounded-lg bg-[#1d70d6] px-4 text-sm font-semibold text-white hover:bg-[#165db5]"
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
