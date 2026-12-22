import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuditHistoryPanel } from '../components/AuditHistoryPanel';
import { SignedInSession } from '../components/ClockInOutCard';
import {
  OFFICIAL_SOURCES_EVENT,
  SourceUpdateRequest,
  formatReadableDate,
  loadSourceUpdateRequests,
  reviewSourceUpdateRequest,
} from '../lib/officialReportSources';
import { normalizeStaffRole, StaffRole } from '../types/auth';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';

export type AdminTab =
  | 'staff'
  | 'records'
  | 'accounts'
  | 'settings'
  | 'tools'
  | 'history';

interface AdminPageProps {
  accessToken: string | null;
  currentEmployeeCode: string;
  initialTab?: AdminTab;
  onAdminAuthenticated: (session: SignedInSession) => void;
}

interface ActiveStaffItem {
  userId: string | null;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  email: string | null;
  role: string;
  branch: { id: string; code: string; name: string } | null;
  schedule: { name: string; startTime: string; endTime: string } | null;
  shiftState: 'TIMED_IN' | 'TIMED_OUT' | 'NOT_TIMED_IN';
  recordId: string | null;
  timeIn: string | null;
  timeOut: string | null;
  lateMinutes: number;
  undertimeMinutes: number;
  isEarlyOut: boolean;
  isAutoClosed: boolean;
  status: string | null;
  exceptionFlags: string[];
}

interface ActiveStaffResponse {
  workDate: string;
  timezone: string;
  summary: {
    totalStaff: number;
    timedInCount: number;
    timedOutCount: number;
    notTimedInCount: number;
    flaggedCount: number;
  };
  staff: ActiveStaffItem[];
}

interface AttendanceRecordRow {
  id: string;
  workDate: string;
  timeIn: string | null;
  timeOut: string | null;
  originalTimeIn: string | null;
  originalTimeOut: string | null;
  regularMinutes: number;
  overtimeMinutes: number;
  nightDiffMinutes: number;
  lateMinutes: number;
  undertimeMinutes: number;
  isEarlyOut: boolean;
  isAutoClosed: boolean;
  exceptionFlags: string[];
  status: string;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    homeBranch: { id: string; code: string; name: string } | null;
  };
}

interface AttendancePolicySettings {
  timezone: string;
  qrTokenTtlSeconds: number;
  scanCooldownMinutes: number;
  lateGraceMinutes: number;
  earlyOutThresholdMinutes: number;
  missingTimeoutCutoffMinutes: number;
  missingTimeoutClosePolicy: 'SHIFT_END' | 'CUTOFF_TIME';
  minShiftMinutes: number;
  maxShiftMinutes: number;
  requireRegisteredDevice: boolean;
  requireOfficeNetwork: boolean;
  allowedOfficeIps: string[];
  requireGeofence: boolean;
  geofenceRadiusMeters: number;
}

interface CorrectionRow {
  id: string;
  correctionType: string;
  workDate: string;
  requestedTimeIn: string | null;
  requestedTimeOut: string | null;
  requestedOtMinutes: number | null;
  reason: string;
  attachmentUrl: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  employee: {
    employeeCode: string;
    firstName: string;
    lastName: string;
    homeBranch: { name: string } | null;
  };
}

interface ExceptionReportData {
  period: string;
  startDate: string;
  endDate: string;
  counts: {
    missingTimeOuts: number;
    earlyOuts: number;
    shortOrLongShifts: number;
    duplicateOrRejectedScans: number;
    outOfGeofenceScans: number;
  };
  duplicateOrRejectedScans: Array<{
    id: string;
    outcome: string;
    reason: string | null;
    occurredAt: string;
    employee?: { employeeCode: string; firstName: string; lastName: string } | null;
  }>;
  outOfGeofenceScans: Array<{
    id: string;
    outcome: string;
    reason: string | null;
    distanceMeters: number | null;
    occurredAt: string;
    employee?: { employeeCode: string; firstName: string; lastName: string } | null;
  }>;
}

interface StaffAccountRow {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  registrationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  hasClockPin: boolean;
  homeBranch: { id: string; code: string; name: string } | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    employmentStatus: string;
  } | null;
  createdAt: string;
}

interface PayrollPeriodRow {
  id: string;
  code: string;
  startDate: string;
  endDate: string;
  status: string;
  attendanceLockedAt: string | null;
  attendanceLockedBy?: { email: string } | null;
  _count?: { attendanceSummaries: number };
}

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const manilaHhmmFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function toManilaHhmm(iso: string | null): string {
  if (!iso) return '';
  const formatted = manilaHhmmFormatter.format(new Date(iso));
  return formatted.startsWith('24:') ? `00:${formatted.slice(3)}` : formatted;
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  return manilaTimeFormatter.format(new Date(iso));
}

function formatDateOnly(iso: string): string {
  return iso.slice(0, 10);
}

function SpinnerIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      className={`animate-spin ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-90"
        fill="currentColor"
        d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

export function AdminPage({
  accessToken,
  currentEmployeeCode,
  initialTab = 'staff',
  onAdminAuthenticated,
}: AdminPageProps) {
  const [adminToken, setAdminToken] = useState<string | null>(accessToken);
  const [adminCodeInput, setAdminCodeInput] = useState('');
  const [adminPinInput, setAdminPinInput] = useState('');
  const [connectingAdmin, setConnectingAdmin] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [sourceUpdateRequests, setSourceUpdateRequests] = useState<
    SourceUpdateRequest[]
  >(() => loadSourceUpdateRequests());

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const syncRequests = () => {
      setSourceUpdateRequests(loadSourceUpdateRequests());
    };
    window.addEventListener(OFFICIAL_SOURCES_EVENT, syncRequests);
    window.addEventListener('storage', syncRequests);
    return () => {
      window.removeEventListener(OFFICIAL_SOURCES_EVENT, syncRequests);
      window.removeEventListener('storage', syncRequests);
    };
  }, []);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  // Active staff
  const [activeStaff, setActiveStaff] = useState<ActiveStaffResponse | null>(
    () => {
      try {
        const raw = window.sessionStorage.getItem('paylo_admin_active_staff');
        return raw ? (JSON.parse(raw) as ActiveStaffResponse) : null;
      } catch {
        return null;
      }
    },
  );
  const [loadingStaff, setLoadingStaff] = useState(false);

  // Time In / Out Records
  const [records, setRecords] = useState<AttendanceRecordRow[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [filterFrom, setFilterFrom] = useState(() => {
    const d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [filterTo, setFilterTo] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterEmpCode, setFilterEmpCode] = useState('');
  const [debouncedEmpCode, setDebouncedEmpCode] = useState('');

  // In-memory freshness timestamps & AbortControllers to prevent duplicate/stale fetches
  const lastFetchedRef = useRef<Record<string, number>>({});
  const recordsAbortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedEmpCode(filterEmpCode.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [filterEmpCode]);

  // Policy Settings
  const [policy, setPolicy] = useState<AttendancePolicySettings | null>(null);
  const [allowedIpsText, setAllowedIpsText] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Corrections, Exceptions & Periods
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionReportData | null>(
    null,
  );
  const [exceptionPeriod, setExceptionPeriod] = useState<'daily' | 'weekly'>(
    'weekly',
  );
  const [periods, setPeriods] = useState<PayrollPeriodRow[]>([]);
  const [runningAutoClose, setRunningAutoClose] = useState(false);

  // Staff Accounts & Pending Registrations
  const [accounts, setAccounts] = useState<StaffAccountRow[]>(() => {
    try {
      const raw = window.sessionStorage.getItem('paylo_admin_accounts');
      return raw ? (JSON.parse(raw) as StaffAccountRow[]) : [];
    } catch {
      return [];
    }
  });
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StaffAccountRow | null>(
    null,
  );
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Admin Time Manipulation Modal state
  const [editTarget, setEditTarget] = useState<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    workDate: string;
    timeIn: string;
    timeOut: string;
    approvedOvertimeMinutes: number;
    statusOverride: string;
    reason: string;
  } | null>(null);
  const [savingTimeEdit, setSavingTimeEdit] = useState(false);

  useEffect(() => {
    if (accessToken) {
      setAdminToken(accessToken);
    }
  }, [accessToken]);

  const handleAdminSignIn = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!adminCodeInput.trim() || !adminPinInput.trim()) {
        setBanner({
          kind: 'error',
          text: 'Enter both your Admin Code and Admin PIN.',
        });
        return;
      }

      setConnectingAdmin(true);
      setBanner(null);
      try {
        const res = await fetch(`${API_BASE}/auth/admin-pin-login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminCode: adminCodeInput.trim(),
            pin: adminPinInput.trim(),
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          accessToken?: string;
          user?: {
            email?: string;
            role?: StaffRole;
            employee?: { employeeCode?: string };
          };
          attendance?: { isTimedIn?: boolean; timeIn?: string | null };
          message?: string | string[];
        } | null;

        if (res.ok && body?.accessToken) {
          setAdminToken(body.accessToken);
          setAdminPinInput('');
          setBanner(null);
          onAdminAuthenticated({
            accessToken: body.accessToken,
            employeeCode:
              body.user?.employee?.employeeCode ?? adminCodeInput.trim(),
            email: body.user?.email,
            role: normalizeStaffRole(body.user?.role),
            isClockedIn: Boolean(body.attendance?.isTimedIn),
            clockInAt: body.attendance?.timeIn ?? null,
          });
        } else {
          const msg = Array.isArray(body?.message)
            ? body.message.join(', ')
            : body?.message;
          setBanner({
            kind: 'error',
            text: msg ?? 'Invalid Admin Code or PIN.',
          });
        }
      } catch {
        setBanner({
          kind: 'error',
          text: 'Cannot reach API server. Make sure `npm run dev:api` is running.',
        });
      } finally {
        setConnectingAdmin(false);
      }
    },
    [adminCodeInput, adminPinInput, onAdminAuthenticated],
  );

  const authHeaders = useCallback(
    (tok: string) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tok}`,
    }),
    [],
  );

  const loadActiveStaff = useCallback(
    async (options?: { background?: boolean; force?: boolean }) => {
      if (!adminToken) return;
      const now = Date.now();
      if (
        !options?.force &&
        now - (lastFetchedRef.current.staff ?? 0) < 15_000
      ) {
        return;
      }
      if (inFlightRef.current.has('staff')) return;
      inFlightRef.current.add('staff');
      if (!options?.background) setLoadingStaff(true);
      try {
        const res = await fetch(`${API_BASE}/attendance/admin/active-staff`, {
          headers: authHeaders(adminToken),
        });
        if (res.status === 401) {
          setAdminToken(null);
          setBanner({
            kind: 'error',
            text: 'Admin session expired or invalid. Please sign in again.',
          });
          return;
        }
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as {
            message?: string | string[];
          } | null;
          const msg = Array.isArray(errBody?.message)
            ? errBody?.message.join(', ')
            : errBody?.message;
          throw new Error(msg ?? `Failed to load active staff (${res.status})`);
        }
        const data = (await res.json()) as ActiveStaffResponse;
        setActiveStaff(data);
        try {
          window.sessionStorage.setItem(
            'paylo_admin_active_staff',
            JSON.stringify(data),
          );
        } catch {
          // Ignore storage quota errors
        }
        lastFetchedRef.current.staff = Date.now();
      } catch (err) {
        if (!options?.background) {
          setBanner({
            kind: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Could not load active staff list.',
          });
        }
      } finally {
        inFlightRef.current.delete('staff');
        if (!options?.background) setLoadingStaff(false);
      }
    },
    [adminToken, authHeaders],
  );

  const loadRecords = useCallback(async () => {
    if (!adminToken) return;
    recordsAbortRef.current?.abort();
    const controller = new AbortController();
    recordsAbortRef.current = controller;

    setLoadingRecords(true);
    try {
      const params = new URLSearchParams();
      if (filterFrom) params.set('from', filterFrom);
      if (filterTo) params.set('to', filterTo);
      if (filterStatus && filterStatus !== 'ALL')
        params.set('status', filterStatus);
      if (debouncedEmpCode) params.set('employeeCode', debouncedEmpCode);

      const res = await fetch(
        `${API_BASE}/attendance/admin/records?${params.toString()}`,
        { headers: authHeaders(adminToken), signal: controller.signal },
      );
      if (!res.ok) throw new Error('Failed to load records');
      const data = (await res.json()) as { records: AttendanceRecordRow[] };
      setRecords(data.records);
      lastFetchedRef.current.records = Date.now();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setBanner({
        kind: 'error',
        text: 'Could not load Time In / Time Out records.',
      });
    } finally {
      if (recordsAbortRef.current === controller) {
        setLoadingRecords(false);
      }
    }
  }, [
    adminToken,
    authHeaders,
    filterFrom,
    filterTo,
    filterStatus,
    debouncedEmpCode,
  ]);

  const loadPolicy = useCallback(
    async (force = false) => {
      if (!adminToken) return;
      if (
        !force &&
        Date.now() - (lastFetchedRef.current.policy ?? 0) < 30_000
      ) {
        return;
      }
      if (inFlightRef.current.has('policy')) return;
      inFlightRef.current.add('policy');
      try {
        const res = await fetch(`${API_BASE}/settings/attendance`, {
          headers: authHeaders(adminToken),
        });
        if (!res.ok) return;
        const data = (await res.json()) as AttendancePolicySettings;
        setPolicy(data);
        setAllowedIpsText((data.allowedOfficeIps ?? []).join(', '));
        lastFetchedRef.current.policy = Date.now();
      } catch {
        // Ignore
      } finally {
        inFlightRef.current.delete('policy');
      }
    },
    [adminToken, authHeaders],
  );

  const loadAccounts = useCallback(
    async (options?: { background?: boolean; force?: boolean }) => {
      if (!adminToken) return;
      const now = Date.now();
      if (
        !options?.force &&
        now - (lastFetchedRef.current.accounts ?? 0) < 15_000
      ) {
        return;
      }
      if (inFlightRef.current.has('accounts')) return;
      inFlightRef.current.add('accounts');
      if (!options?.background) setLoadingAccounts(true);
      try {
        const res = await fetch(`${API_BASE}/users`, {
          headers: authHeaders(adminToken),
        });
        if (res.status === 401) {
          setAdminToken(null);
          setBanner({
            kind: 'error',
            text: 'Admin session expired or invalid. Please sign in again.',
          });
          return;
        }
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as {
            message?: string | string[];
          } | null;
          const msg = Array.isArray(errBody?.message)
            ? errBody?.message.join(', ')
            : errBody?.message;
          throw new Error(
            msg ?? `Could not load staff accounts & registrations (${res.status}).`,
          );
        }
        const data = (await res.json()) as StaffAccountRow[];
        setAccounts(data);
        try {
          window.sessionStorage.setItem(
            'paylo_admin_accounts',
            JSON.stringify(data),
          );
        } catch {
          // Ignore storage quota errors
        }
        lastFetchedRef.current.accounts = Date.now();
      } catch (err) {
        if (!options?.background) {
          setBanner({
            kind: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Could not load staff accounts & registrations.',
          });
        }
      } finally {
        inFlightRef.current.delete('accounts');
        if (!options?.background) setLoadingAccounts(false);
      }
    },
    [adminToken, authHeaders],
  );

  const loadToolsData = useCallback(
    async (force = false) => {
      if (!adminToken) return;
      const cacheKey = `tools:${exceptionPeriod}`;
      if (
        !force &&
        Date.now() - (lastFetchedRef.current[cacheKey] ?? 0) < 20_000
      ) {
        return;
      }
      if (inFlightRef.current.has('tools')) return;
      inFlightRef.current.add('tools');
      try {
        const [corrRes, excRes, perRes] = await Promise.all([
          fetch(`${API_BASE}/attendance/admin/corrections`, {
            headers: authHeaders(adminToken),
          }),
          fetch(
            `${API_BASE}/attendance/exceptions?period=${exceptionPeriod}`,
            { headers: authHeaders(adminToken) },
          ),
          fetch(`${API_BASE}/attendance/admin/periods`, {
            headers: authHeaders(adminToken),
          }),
        ]);

        if (corrRes.ok) {
          const d = (await corrRes.json()) as { corrections: CorrectionRow[] };
          setCorrections(d.corrections);
        }
        if (excRes.ok) {
          setExceptions((await excRes.json()) as ExceptionReportData);
        }
        if (perRes.ok) {
          const d = (await perRes.json()) as { periods: PayrollPeriodRow[] };
          setPeriods(d.periods);
        }
        lastFetchedRef.current[cacheKey] = Date.now();
      } catch {
        setBanner({
          kind: 'error',
          text: 'Could not load corrections, exceptions, or periods.',
        });
      } finally {
        inFlightRef.current.delete('tools');
      }
    },
    [adminToken, authHeaders, exceptionPeriod],
  );

  // Initial load for active staff & pending badge count once token is ready
  useEffect(() => {
    if (!adminToken) return;
    void Promise.all([
      loadActiveStaff({ background: Boolean(activeStaff) }),
      loadAccounts({ background: accounts.length > 0 }),
    ]);
  }, [adminToken, loadActiveStaff, loadAccounts]);

  // Tab-scoped background polling (25s, silent SWR) only for live tabs while visible
  useEffect(() => {
    if (!adminToken) return;
    if (activeTab !== 'staff' && activeTab !== 'accounts') return;

    const pollActiveTab = () => {
      if (document.visibilityState !== 'visible') return;
      if (activeTab === 'staff') {
        void loadActiveStaff({ background: true, force: true });
      } else if (activeTab === 'accounts') {
        void loadAccounts({ background: true, force: true });
      }
    };

    const refreshTimer = window.setInterval(pollActiveTab, 25_000);
    document.addEventListener('visibilitychange', pollActiveTab);

    return () => {
      window.clearInterval(refreshTimer);
      document.removeEventListener('visibilitychange', pollActiveTab);
    };
  }, [adminToken, activeTab, loadActiveStaff, loadAccounts]);

  // Lazy-load tab data on demand (served from cache if fresh)
  useEffect(() => {
    if (!adminToken) return;
    if (activeTab === 'staff') void loadActiveStaff({ background: Boolean(activeStaff) });
    if (activeTab === 'accounts') void loadAccounts({ background: accounts.length > 0 });
    if (activeTab === 'records') void loadRecords();
    if (activeTab === 'settings') void loadPolicy();
    if (activeTab === 'tools') void loadToolsData();
  }, [
    adminToken,
    activeTab,
    loadActiveStaff,
    loadAccounts,
    loadRecords,
    loadPolicy,
    loadToolsData,
  ]);

  const pendingAccounts = useMemo(
    () => accounts.filter((a) => a.registrationStatus === 'PENDING'),
    [accounts],
  );

  const pendingSourceUpdates = useMemo(
    () => sourceUpdateRequests.filter((r) => r.status === 'PENDING'),
    [sourceUpdateRequests],
  );

  const reviewedSourceUpdates = useMemo(
    () => sourceUpdateRequests.filter((r) => r.status !== 'PENDING'),
    [sourceUpdateRequests],
  );

  const totalPendingApprovals =
    pendingAccounts.length + pendingSourceUpdates.length;

  const handleReviewSourceUpdate = (
    req: SourceUpdateRequest,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    const { requests } = reviewSourceUpdateRequest(
      req.id,
      decision,
      currentEmployeeCode,
    );
    setSourceUpdateRequests(requests);
    setBanner({
      kind: 'ok',
      text:
        decision === 'APPROVED'
          ? `Approved & published updated source for "${req.reportTitle}" (${req.proposedSourceReference}, Published ${formatReadableDate(req.proposedPublishedDate)}). Reports page is now updated.`
          : `Rejected source update request for "${req.reportTitle}". Existing official source remains active.`,
    });
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !policy) return;
    setSavingPolicy(true);
    setBusyMessage('Saving attendance & QR security policies...');
    setBanner(null);
    try {
      const allowedOfficeIps = allowedIpsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch(`${API_BASE}/settings/attendance`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          ...policy,
          allowedOfficeIps,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        throw new Error(
          Array.isArray(err?.message)
            ? err.message.join(', ')
            : (err?.message ?? 'Failed to save settings.'),
        );
      }
      const updated = (await res.json()) as AttendancePolicySettings;
      setPolicy(updated);
      setAllowedIpsText(updated.allowedOfficeIps.join(', '));
      setBanner({
        kind: 'ok',
        text: 'Attendance & QR security policies saved and recorded in Audit Log.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save settings.',
      });
    } finally {
      setSavingPolicy(false);
      setBusyMessage(null);
    }
  };

  const openTimeEditor = (target: {
    employeeId: string;
    employeeCode: string;
    fullName: string;
    workDate: string;
    timeInIso: string | null;
    timeOutIso: string | null;
    overtimeMinutes?: number;
  }) => {
    setEditTarget({
      employeeId: target.employeeId,
      employeeCode: target.employeeCode,
      fullName: target.fullName,
      workDate: target.workDate.slice(0, 10),
      timeIn: toManilaHhmm(target.timeInIso),
      timeOut: toManilaHhmm(target.timeOutIso),
      approvedOvertimeMinutes: target.overtimeMinutes ?? 0,
      statusOverride: 'AUTO',
      reason: 'Admin time adjustment / test',
    });
  };

  const handleSaveTimeOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !editTarget) return;
    setSavingTimeEdit(true);
    setBusyMessage(
      `Saving time adjustment for ${editTarget.employeeCode} (${editTarget.workDate})...`,
    );
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/attendance/admin/records/override`, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          employeeId: editTarget.employeeId,
          workDate: editTarget.workDate,
          timeIn: editTarget.timeIn.trim() || null,
          timeOut: editTarget.timeOut.trim() || null,
          approvedOvertimeMinutes: editTarget.approvedOvertimeMinutes,
          statusOverride: editTarget.statusOverride,
          reason: editTarget.reason.trim() || 'Admin time adjustment',
        }),
      });

      const body = (await res.json().catch(() => null)) as {
        record?: {
          status: string;
          regularMinutes: number;
          lateMinutes: number;
          undertimeMinutes: number;
          overtimeMinutes: number;
        };
        calendarPreview?: { turnsGreen: boolean; workedMinutes: number };
        message?: string | string[];
      } | null;

      if (!res.ok) {
        const msg = Array.isArray(body?.message)
          ? body.message.join(', ')
          : body?.message;
        setBanner({
          kind: 'error',
          text: msg ?? 'Could not update staff attendance time.',
        });
        return;
      }

      const greenNote = body?.calendarPreview?.turnsGreen
        ? 'Calendar day turns GREEN (8h+ completed)!'
        : editTarget.timeIn && !editTarget.timeOut
          ? 'Staff is now TIMED IN and ready to test QR Time Out.'
          : `Status: ${body?.record?.status ?? 'UPDATED'} (${body?.calendarPreview?.workedMinutes ?? 0}m worked).`;

      setBanner({
        kind: 'ok',
        text: `Updated ${editTarget.employeeCode} (${editTarget.workDate}): ${greenNote}`,
      });
      setEditTarget(null);
      void loadActiveStaff({ force: true });
      void loadRecords();
    } catch {
      setBanner({
        kind: 'error',
        text: 'Network error while saving staff attendance time.',
      });
    } finally {
      setSavingTimeEdit(false);
      setBusyMessage(null);
    }
  };

  const handleApproveRegistration = async (account: StaffAccountRow) => {
    if (!adminToken) return;
    setBusyMessage(
      `Approving registration for ${account.employee?.employeeCode ?? account.email}...`,
    );
    try {
      const res = await fetch(
        `${API_BASE}/users/${account.id}/approve-registration`,
        {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ remarks: 'Approved via Web Admin Console' }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not approve registration.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: `Approved registration for ${account.employee?.employeeCode ?? account.email}. They can now sign in on mobile.`,
      });
      void loadAccounts({ force: true });
      void loadActiveStaff({ force: true });
    } catch {
      setBanner({ kind: 'error', text: 'Failed to approve registration.' });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRejectRegistration = async (account: StaffAccountRow) => {
    if (!adminToken) return;
    setBusyMessage(
      `Rejecting registration for ${account.employee?.employeeCode ?? account.email}...`,
    );
    try {
      const res = await fetch(
        `${API_BASE}/users/${account.id}/reject-registration`,
        {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ remarks: 'Rejected via Web Admin Console' }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not reject registration.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: `Rejected registration for ${account.employee?.employeeCode ?? account.email}.`,
      });
      void loadAccounts({ force: true });
    } catch {
      setBanner({ kind: 'error', text: 'Failed to reject registration.' });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!adminToken || !deleteTarget) return;
    setDeletingAccount(true);
    setBusyMessage(
      `Deleting account ${deleteTarget.employee?.employeeCode ?? deleteTarget.email}...`,
    );
    try {
      const res = await fetch(`${API_BASE}/users/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: authHeaders(adminToken),
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not delete account.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: `Deleted account ${deleteTarget.employee?.employeeCode ?? deleteTarget.email} (recorded in Audit Log).`,
      });
      setDeleteTarget(null);
      void loadAccounts({ force: true });
      void loadActiveStaff({ force: true });
      void loadRecords();
    } catch {
      setBanner({ kind: 'error', text: 'Network error while deleting account.' });
    } finally {
      setDeletingAccount(false);
      setBusyMessage(null);
    }
  };

  const handleApproveRecord = async (recordId: string) => {
    if (!adminToken) return;
    setBusyMessage('Approving attendance record...');
    try {
      const res = await fetch(
        `${API_BASE}/attendance/records/${recordId}/approve`,
        {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ remarks: 'Approved from Admin Console' }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not approve record.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: 'Attendance record approved and employee notified.',
      });
      void loadRecords();
      void loadActiveStaff({ force: true });
    } catch {
      setBanner({ kind: 'error', text: 'Failed to approve record.' });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleReviewCorrection = async (
    id: string,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    if (!adminToken) return;
    setBusyMessage(
      decision === 'APPROVED'
        ? 'Approving attendance correction...'
        : 'Rejecting attendance correction...',
    );
    try {
      const res = await fetch(
        `${API_BASE}/attendance/corrections/${id}/review`,
        {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({
            decision,
            remarks: `Reviewed via Admin Console (${decision})`,
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not review correction.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: `Correction ${decision.toLowerCase()} — audit log updated & employee notified.`,
      });
      void loadToolsData(true);
      void loadRecords();
    } catch {
      setBanner({ kind: 'error', text: 'Failed to review correction.' });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRunAutoClose = async () => {
    if (!adminToken) return;
    setRunningAutoClose(true);
    setBusyMessage('Running missing time-out auto-close job...');
    try {
      const res = await fetch(`${API_BASE}/attendance/auto-close-missing`, {
        method: 'POST',
        headers: authHeaders(adminToken),
      });
      const data = (await res.json().catch(() => null)) as {
        closedCount?: number;
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: data?.message ?? 'Auto-close job failed.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: `Missing time-out auto-close completed: ${data?.closedCount ?? 0} open record(s) closed for supervisor review.`,
      });
      void loadActiveStaff({ force: true });
      void loadRecords();
      void loadToolsData(true);
    } catch {
      setBanner({ kind: 'error', text: 'Could not run auto-close job.' });
    } finally {
      setRunningAutoClose(false);
      setBusyMessage(null);
    }
  };

  const handleTogglePeriodLock = async (period: PayrollPeriodRow) => {
    if (!adminToken) return;
    const isLocked = Boolean(period.attendanceLockedAt);
    const endpoint = isLocked
      ? `${API_BASE}/attendance/periods/${period.id}/reopen`
      : `${API_BASE}/attendance/periods/${period.id}/lock`;

    const payload = isLocked
      ? { reason: 'Reopened by Admin from Web Admin Console' }
      : {};

    setBusyMessage(
      isLocked
        ? `Reopening payroll period ${period.code}...`
        : `Locking attendance totals for ${period.code}...`,
    );
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setBanner({
          kind: 'error',
          text: body?.message ?? 'Could not update period lock.',
        });
        return;
      }
      setBanner({
        kind: 'ok',
        text: isLocked
          ? `Reopened period ${period.code} (audit logged).`
          : `Locked attendance totals for period ${period.code}.`,
      });
      void loadToolsData(true);
    } catch {
      setBanner({ kind: 'error', text: 'Failed to update period lock.' });
    } finally {
      setBusyMessage(null);
    }
  };

  if (!adminToken) {
    return (
      <section className="mx-auto max-w-lg rounded-card border border-border bg-surface p-8 shadow-paylo">
        <p className="text-xs font-bold uppercase tracking-wide text-royal">
          Admin Console Authentication
        </p>
        <h2 className="mt-1 text-2xl font-extrabold text-ink">
          Sign in to Admin Console
        </h2>
        <p className="mt-2 text-sm text-muted">
          Enter your administrator employee code and PIN to access live staff
          attendance, records, and payroll approvals.
        </p>

        {banner && (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`mt-4 rounded-input px-4 py-3 text-sm font-semibold ${
              banner.kind === 'error'
                ? 'bg-error-bg text-error-fg'
                : 'bg-paid-bg text-paid-fg'
            }`}
          >
            {banner.text}
          </div>
        )}

        <form onSubmit={(e) => void handleAdminSignIn(e)} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="admin-code-input"
              className="block text-sm font-bold text-ink"
            >
              Admin Code
            </label>
            <input
              id="admin-code-input"
              type="text"
              autoComplete="username"
              required
              value={adminCodeInput}
              onChange={(e) => setAdminCodeInput(e.target.value)}
              placeholder="e.g. ADM-001"
              className="mt-1.5 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="admin-pin-input"
              className="block text-sm font-bold text-ink"
            >
              Admin PIN
            </label>
            <input
              id="admin-pin-input"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              required
              value={adminPinInput}
              onChange={(e) => setAdminPinInput(e.target.value)}
              placeholder="Enter 4–6 digit Admin PIN"
              className="mt-1.5 h-11 w-full rounded-input border border-border bg-bg px-3.5 text-base tabular-nums text-ink focus:border-royal focus:bg-surface focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={connectingAdmin}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-btn bg-navy px-5 text-base font-bold text-white transition hover:brightness-110 disabled:opacity-60"
          >
            {connectingAdmin && <SpinnerIcon />}
            {connectingAdmin ? 'Signing in...' : 'Sign in to Admin'}
          </button>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Global Action Loading Popup Overlay */}
      {busyMessage && (
        <div
          role="status"
          aria-live="polite"
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-navy/35 px-4 backdrop-blur-[2px]"
        >
          <div className="flex items-center gap-4 rounded-card border border-border bg-surface px-7 py-5 shadow-paylo">
            <SpinnerIcon className="h-6 w-6 shrink-0 text-royal" />
            <div>
              <p className="text-base font-bold text-ink">{busyMessage}</p>
              <p className="text-sm text-muted">Please wait a moment…</p>
            </div>
          </div>
        </div>
      )}

      {/* Header & Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-border bg-surface p-5 shadow-paylo">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-royal">
              Live Admin Console &middot; {currentEmployeeCode}
            </p>
          </div>
          <h2 className="mt-0.5 text-xl font-extrabold text-ink">
            Attendance Operations, Records &amp; Policy Controls
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['staff', 'Active Staff'],
              ['records', 'Time In / Out Records'],
              [
                'accounts',
                `Approvals & Accounts${
                  totalPendingApprovals > 0
                    ? ` (${totalPendingApprovals})`
                    : ''
                }`,
              ],
              ['settings', 'Customize Policies'],
              ['tools', 'Corrections & Exceptions'],
              ['history', 'History & Audit Log'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`h-10 rounded-btn px-4 text-sm font-bold transition ${
                activeTab === id
                  ? 'bg-navy text-white'
                  : 'border border-border bg-bg text-ink hover:bg-surface'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between rounded-card px-5 py-3.5 text-sm font-semibold ${
            banner.kind === 'error'
              ? 'bg-error-bg text-error-fg'
              : 'bg-paid-bg text-paid-fg'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="ml-4 text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 6: Unified Activity & Audit History */}
      {activeTab === 'history' && (
        <AuditHistoryPanel accessToken={adminToken} />
      )}

      {/* TAB 1: Active Staff & Live Rotating Attendance QR */}
      {activeTab === 'staff' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-card border border-border bg-surface p-5 shadow-paylo">
              <p className="text-sm font-semibold text-muted">Active Staff</p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums text-ink">
                {activeStaff?.summary.totalStaff ?? '—'}
              </p>
            </div>
            <div className="rounded-card border border-border bg-surface p-5 shadow-paylo">
              <p className="text-sm font-semibold text-muted">
                Currently Timed In
              </p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums text-success-fg">
                {activeStaff?.summary.timedInCount ?? '—'}
              </p>
            </div>
            <div className="rounded-card border border-border bg-surface p-5 shadow-paylo">
              <p className="text-sm font-semibold text-muted">
                Timed Out Today
              </p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums text-royal">
                {activeStaff?.summary.timedOutCount ?? '—'}
              </p>
            </div>
            <div className="rounded-card border border-border bg-surface p-5 shadow-paylo">
              <p className="text-sm font-semibold text-muted">
                Flagged / Needs Review
              </p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums text-warning-fg">
                {activeStaff?.summary.flaggedCount ?? '—'}
              </p>
            </div>
          </div>

          {/* Active Staff Table (Full Width) */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h3 className="text-lg font-bold tabular-nums text-ink">
                  Live Staff Status (
                  {activeStaff?.workDate ??
                    new Intl.DateTimeFormat('en-CA', {
                      timeZone: 'Asia/Manila',
                    }).format(new Date())}
                  )
                </h3>
                <p className="text-sm text-muted">
                  Real-time Time In / Time Out status across all active staff.
                  Staff scan the rotating Attendance QR on the landing screen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadActiveStaff({ force: true })}
                disabled={loadingStaff}
                className="inline-flex h-10 min-w-[124px] items-center justify-center gap-2 rounded-btn bg-navy px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
              >
                {loadingStaff && <SpinnerIcon />}
                {loadingStaff ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-y border-border bg-bg font-semibold text-muted">
                    <th className="px-5 py-3">Staff</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Time In</th>
                    <th className="px-3 py-3">Time Out</th>
                    <th className="px-3 py-3">Flags</th>
                    <th className="px-5 py-3 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(activeStaff?.staff ?? []).map((s) => (
                    <tr key={s.employeeId} className="hover:bg-bg/60">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-ink">{s.fullName}</p>
                        <p className="text-xs text-muted">
                          {s.employeeCode} &middot; {s.role} &middot;{' '}
                          {s.branch?.name ?? '—'}
                        </p>
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${
                            s.shiftState === 'TIMED_IN'
                              ? 'bg-paid-bg text-paid-fg'
                              : s.shiftState === 'TIMED_OUT'
                                ? 'bg-violet/20 text-ink'
                                : 'bg-bg text-muted'
                          }`}
                        >
                          {s.shiftState === 'TIMED_IN'
                            ? 'Timed In'
                            : s.shiftState === 'TIMED_OUT'
                              ? 'Timed Out'
                              : 'Not Timed In'}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 tabular-nums font-semibold text-ink">
                        {formatTime(s.timeIn)}
                      </td>
                      <td className="px-3 py-3.5 tabular-nums font-semibold text-ink">
                        {formatTime(s.timeOut)}
                      </td>
                      <td className="px-3 py-3.5">
                        {s.exceptionFlags.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {s.exceptionFlags.map((f) => (
                              <span
                                key={f}
                                className="rounded bg-pending-bg px-2 py-0.5 text-xs font-bold text-pending-fg"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted">Clean</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openTimeEditor({
                                employeeId: s.employeeId,
                                employeeCode: s.employeeCode,
                                fullName: s.fullName,
                                workDate:
                                  activeStaff?.workDate ??
                                  new Date().toISOString().slice(0, 10),
                                timeInIso: s.timeIn,
                                timeOutIso: s.timeOut,
                              })
                            }
                            className="rounded-btn border border-border bg-bg px-3 py-1.5 text-xs font-bold text-royal hover:bg-surface"
                          >
                            Edit Time
                          </button>
                          {s.userId &&
                            s.employeeCode !== currentEmployeeCode && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    id: s.userId!,
                                    email: s.email ?? s.employeeCode,
                                    role: s.role,
                                    isActive: true,
                                    registrationStatus: 'APPROVED',
                                    hasClockPin: false,
                                    homeBranch: s.branch,
                                    employee: {
                                      id: s.employeeId,
                                      employeeCode: s.employeeCode,
                                      firstName: s.fullName.split(' ')[0] ?? s.fullName,
                                      lastName:
                                        s.fullName
                                          .split(' ')
                                          .slice(1)
                                          .join(' ') || '',
                                      employmentStatus: 'ACTIVE',
                                    },
                                    createdAt: new Date().toISOString(),
                                  })
                                }
                                className="rounded-btn bg-error-bg px-3 py-1.5 text-xs font-bold text-error-fg hover:brightness-95"
                              >
                                Delete
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pending Official Report Source Updates Banner */}
          {pendingSourceUpdates.length > 0 && (
            <section className="rounded-card border-2 border-royal/40 bg-paid-bg/50 p-5 shadow-paylo">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wide text-royal">
                    Action Required &bull; Official NCR Report Source Updates
                  </p>
                  <h3 className="mt-0.5 text-lg font-extrabold text-ink">
                    {pendingSourceUpdates.length} Pending Official Source
                    Update(s)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('accounts')}
                  className="h-9 rounded-btn bg-navy px-4 text-xs font-bold text-white"
                >
                  Review in Approvals
                </button>
              </div>

              <div className="mt-3 divide-y divide-border rounded-input border border-border bg-surface">
                {pendingSourceUpdates.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-ink">
                        {req.reportTitle}
                      </p>
                      <p className="text-xs text-muted">
                        Proposed: <strong>{req.proposedSourceReference}</strong>{' '}
                        &middot; Published{' '}
                        {formatReadableDate(req.proposedPublishedDate)} &middot;
                        Submitted by {req.requestedByCode} ({req.requestedByRole}
                        )
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewSourceUpdate(req, 'APPROVED')
                        }
                        className="rounded-btn bg-violet px-4 py-1.5 text-xs font-extrabold text-violet-ink hover:brightness-95"
                      >
                        Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewSourceUpdate(req, 'REJECTED')
                        }
                        className="rounded-btn bg-error-bg px-4 py-1.5 text-xs font-bold text-error-fg hover:brightness-95"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Pending Mobile Registration Approvals (placed below Active Staff to avoid above-the-fold CLS) */}
          {pendingAccounts.length > 0 && (
            <section className="rounded-card border-2 border-amber-400/60 bg-pending-bg p-5 shadow-paylo">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wide text-pending-fg">
                    Action Required &bull; Mobile Account Approvals
                  </p>
                  <h3 className="mt-0.5 text-lg font-extrabold text-ink">
                    {pendingAccounts.length} Pending Mobile Registration(s)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('accounts')}
                  className="h-9 rounded-btn bg-navy px-4 text-xs font-bold text-white"
                >
                  Open Approvals &amp; Accounts
                </button>
              </div>

              <div className="mt-3 divide-y divide-border rounded-input border border-border bg-surface">
                {pendingAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-ink">
                        {acc.employee
                          ? `${acc.employee.firstName} ${acc.employee.lastName} (${acc.employee.employeeCode})`
                          : acc.email}
                      </p>
                      <p className="text-xs text-muted">
                        {acc.email} &middot; Registered{' '}
                        {formatDateOnly(acc.createdAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleApproveRegistration(acc)}
                        className="rounded-btn bg-violet px-4 py-1.5 text-xs font-extrabold text-violet-ink hover:brightness-95"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectRegistration(acc)}
                        className="rounded-btn bg-error-bg px-4 py-1.5 text-xs font-bold text-error-fg hover:brightness-95"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: Time In / Out Records */}
      {activeTab === 'records' && (
        <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border p-5">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="admin-filter-from"
                  className="block text-xs font-bold text-muted"
                >
                  From
                </label>
                <input
                  id="admin-filter-from"
                  type="date"
                  value={filterFrom}
                  onChange={(e) => setFilterFrom(e.target.value)}
                  className="mt-1 h-10 rounded-input border border-border bg-bg px-3 text-sm text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-filter-to"
                  className="block text-xs font-bold text-muted"
                >
                  To
                </label>
                <input
                  id="admin-filter-to"
                  type="date"
                  value={filterTo}
                  onChange={(e) => setFilterTo(e.target.value)}
                  className="mt-1 h-10 rounded-input border border-border bg-bg px-3 text-sm text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-filter-status"
                  className="block text-xs font-bold text-muted"
                >
                  Status
                </label>
                <select
                  id="admin-filter-status"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="mt-1 h-10 rounded-input border border-border bg-bg px-3 text-sm text-ink"
                >
                  <option value="ALL">All statuses</option>
                  <option value="COMPLETE">Complete</option>
                  <option value="APPROVED">Approved</option>
                  <option value="INCOMPLETE">Incomplete</option>
                  <option value="INCOMPLETE_NEEDS_APPROVAL">
                    Incomplete (Needs Approval)
                  </option>
                  <option value="NEEDS_REVIEW">Needs Review</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="admin-filter-empcode"
                  className="block text-xs font-bold text-muted"
                >
                  Employee Code
                </label>
                <input
                  id="admin-filter-empcode"
                  type="text"
                  value={filterEmpCode}
                  onChange={(e) => setFilterEmpCode(e.target.value)}
                  placeholder="e.g. EMP-001"
                  className="mt-1 h-10 rounded-input border border-border bg-bg px-3 text-sm text-ink"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void loadRecords()}
              disabled={loadingRecords}
              className="h-10 rounded-btn bg-navy px-4 text-sm font-bold text-white hover:brightness-110"
            >
              {loadingRecords ? 'Loading...' : 'Apply Filters'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-bg font-semibold text-muted">
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-3 py-3">Work Date</th>
                  <th className="px-3 py-3">Time In / Out</th>
                  <th className="px-3 py-3">Regular / Late / UT / OT / NSD</th>
                  <th className="px-3 py-3">Status &amp; Flags</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {records.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-8 text-center text-muted"
                    >
                      No attendance records found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  records.map((rec) => {
                    const needsApproval =
                      rec.status === 'NEEDS_REVIEW' ||
                      rec.status === 'INCOMPLETE_NEEDS_APPROVAL';
                    return (
                      <tr key={rec.id} className="hover:bg-bg/60">
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-ink">
                            {rec.employee.firstName} {rec.employee.lastName}
                          </p>
                          <p className="text-xs text-muted">
                            {rec.employee.employeeCode} &middot;{' '}
                            {rec.employee.homeBranch?.name ?? '—'}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 tabular-nums font-semibold text-ink">
                          {formatDateOnly(rec.workDate)}
                        </td>
                        <td className="px-3 py-3.5 tabular-nums">
                          <p className="font-semibold text-ink">
                            In: {formatTime(rec.timeIn)} &bull; Out:{' '}
                            {formatTime(rec.timeOut)}
                          </p>
                          {(rec.originalTimeIn !== rec.timeIn ||
                            rec.originalTimeOut !== rec.timeOut) && (
                            <p className="text-xs text-muted">
                              Orig: {formatTime(rec.originalTimeIn)} /{' '}
                              {formatTime(rec.originalTimeOut)}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3.5 tabular-nums text-xs text-ink">
                          Reg {rec.regularMinutes}m &bull; Late{' '}
                          {rec.lateMinutes}m &bull; UT {rec.undertimeMinutes}m
                          &bull; OT {rec.overtimeMinutes}m &bull; NSD{' '}
                          {rec.nightDiffMinutes}m
                        </td>
                        <td className="px-3 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              rec.status === 'APPROVED' ||
                              rec.status === 'COMPLETE'
                                ? 'bg-paid-bg text-paid-fg'
                                : needsApproval
                                  ? 'bg-pending-bg text-pending-fg'
                                  : 'bg-bg text-muted'
                            }`}
                          >
                            {rec.status}
                          </span>
                          {rec.exceptionFlags.length > 0 && (
                            <p className="mt-1 text-xs font-semibold text-warning-fg">
                              {rec.exceptionFlags.join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                openTimeEditor({
                                  employeeId: rec.employee.id,
                                  employeeCode: rec.employee.employeeCode,
                                  fullName: `${rec.employee.firstName} ${rec.employee.lastName}`,
                                  workDate: rec.workDate,
                                  timeInIso: rec.timeIn,
                                  timeOutIso: rec.timeOut,
                                  overtimeMinutes: rec.overtimeMinutes,
                                })
                              }
                              className="rounded-btn border border-border bg-bg px-3 py-1.5 text-xs font-bold text-royal hover:bg-surface"
                            >
                              Edit Time
                            </button>
                            {needsApproval && (
                              <button
                                type="button"
                                onClick={() => void handleApproveRecord(rec.id)}
                                className="rounded-btn bg-violet px-3 py-1.5 text-xs font-extrabold text-violet-ink hover:brightness-95"
                              >
                                Approve
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: Accounts & Mobile Registrations */}
      {activeTab === 'accounts' && (
        <div className="space-y-6">
          {/* Official Report & NCR Source Update Approvals */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
              <div>
                <h3 className="text-lg font-bold text-ink">
                  Official Report &amp; NCR Source Update Approvals (
                  {pendingSourceUpdates.length} pending)
                </h3>
                <p className="text-sm text-muted">
                  Review and approve updates to official NCR minimum wage orders
                  and statutory fee sources submitted from the Reports page.
                </p>
              </div>
              <span className="rounded-full bg-paid-bg px-3.5 py-1 text-xs font-bold text-paid-fg">
                NCR Compliance Control
              </span>
            </div>

            {pendingSourceUpdates.length === 0 ? (
              <p className="px-5 py-6 text-center text-sm text-muted">
                No pending official report source update requests right now.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {pendingSourceUpdates.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-pending-bg px-2.5 py-0.5 text-xs font-bold text-pending-fg">
                          Pending Admin Approval
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            req.proposedIsUpdatedForNcr
                              ? 'bg-paid-bg text-paid-fg'
                              : 'bg-error-bg text-error-fg'
                          }`}
                        >
                          {req.proposedIsUpdatedForNcr
                            ? 'Marked Updated for NCR'
                            : 'Needs NCR Update'}
                        </span>
                        <span className="text-xs text-muted">
                          Submitted by <strong>{req.requestedByCode}</strong> (
                          {req.requestedByRole}) on{' '}
                          {formatDateOnly(req.requestedAt)}
                        </span>
                      </div>

                      <h4 className="text-base font-extrabold text-ink">
                        {req.reportTitle}
                      </h4>

                      <div className="grid gap-3 rounded-input border border-border bg-bg p-3.5 text-xs sm:grid-cols-2">
                        <div>
                          <p className="font-bold uppercase tracking-wide text-muted">
                            Current Official Source
                          </p>
                          <p className="mt-1 font-semibold text-ink">
                            {req.currentSourceReference}
                          </p>
                          <p className="text-muted">
                            Published:{' '}
                            {formatReadableDate(req.currentPublishedDate)}
                          </p>
                        </div>
                        <div>
                          <p className="font-bold uppercase tracking-wide text-royal">
                            Proposed Update
                          </p>
                          <p className="mt-1 font-bold text-ink">
                            {req.proposedSourceReference}
                          </p>
                          <p className="text-ink">
                            Published:{' '}
                            <strong>
                              {formatReadableDate(req.proposedPublishedDate)}
                            </strong>{' '}
                            &middot; Effective:{' '}
                            {formatReadableDate(req.proposedEffectiveDate)}
                          </p>
                        </div>
                      </div>

                      {req.proposedSummaryNote && (
                        <p className="text-sm text-ink">
                          <strong className="text-muted">New Summary:</strong>{' '}
                          {req.proposedSummaryNote}
                        </p>
                      )}
                      <p className="text-sm text-muted">
                        <strong className="text-ink">Reason:</strong>{' '}
                        {req.reason}
                      </p>
                    </div>

                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewSourceUpdate(req, 'APPROVED')
                        }
                        className="h-10 rounded-btn bg-violet px-4 text-xs font-extrabold text-violet-ink hover:brightness-95"
                      >
                        Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReviewSourceUpdate(req, 'REJECTED')
                        }
                        className="h-10 rounded-btn bg-error-bg px-4 text-xs font-bold text-error-fg hover:brightness-95"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {reviewedSourceUpdates.length > 0 && (
              <div className="border-t border-border bg-bg/50 px-5 py-4">
                <p className="text-xs font-bold uppercase tracking-wide text-muted">
                  Recent Source Approval Decisions
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-muted">
                  {reviewedSourceUpdates.slice(0, 5).map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>
                        <strong className="text-ink">{item.reportTitle}</strong>{' '}
                        ({item.proposedSourceReference} &middot; Published{' '}
                        {formatReadableDate(item.proposedPublishedDate)})
                      </span>
                      <span
                        className={`font-bold ${
                          item.status === 'APPROVED'
                            ? 'text-success-fg'
                            : 'text-error-fg'
                        }`}
                      >
                        {item.status} by {item.reviewedByCode ?? 'Admin'} (
                        {item.reviewedAt ? formatDateOnly(item.reviewedAt) : '—'}
                        )
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Pending Mobile Registrations */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
              <div>
                <h3 className="text-lg font-bold text-ink">
                  Pending Mobile Registrations (
                  {
                    accounts.filter((a) => a.registrationStatus === 'PENDING')
                      .length
                  }
                  )
                </h3>
                <p className="text-sm text-muted">
                  Approve or reject new staff accounts registered from the
                  mobile app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAccounts({ force: true })}
                disabled={loadingAccounts}
                className="h-10 min-w-[116px] rounded-btn bg-navy px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
              >
                {loadingAccounts ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-bg font-semibold text-muted">
                    <th className="px-5 py-3">Applicant</th>
                    <th className="px-3 py-3">Email</th>
                    <th className="px-3 py-3">Branch</th>
                    <th className="px-3 py-3">Registered</th>
                    <th className="px-5 py-3 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {accounts.filter((a) => a.registrationStatus === 'PENDING')
                    .length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-6 text-center text-muted"
                      >
                        No pending mobile registrations right now.
                      </td>
                    </tr>
                  ) : (
                    accounts
                      .filter((a) => a.registrationStatus === 'PENDING')
                      .map((acc) => (
                        <tr key={acc.id} className="hover:bg-bg/60">
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-ink">
                              {acc.employee
                                ? `${acc.employee.firstName} ${acc.employee.lastName}`
                                : acc.email}
                            </p>
                            <p className="text-xs text-muted">
                              {acc.employee?.employeeCode ?? '—'} &middot;{' '}
                              {acc.role}
                            </p>
                          </td>
                          <td className="px-3 py-3.5 text-ink">{acc.email}</td>
                          <td className="px-3 py-3.5 text-muted">
                            {acc.homeBranch?.name ?? '—'}
                          </td>
                          <td className="px-3 py-3.5 tabular-nums text-muted">
                            {formatDateOnly(acc.createdAt)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleApproveRegistration(acc)
                                }
                                className="rounded-btn bg-violet px-3.5 py-1.5 text-xs font-extrabold text-violet-ink hover:brightness-95"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRejectRegistration(acc)
                                }
                                className="rounded-btn bg-error-bg px-3.5 py-1.5 text-xs font-bold text-error-fg hover:brightness-95"
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* All Existing Accounts (with Delete) */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="border-b border-border p-5">
              <h3 className="text-lg font-bold text-ink">
                All Staff Accounts ({accounts.length})
              </h3>
              <p className="text-sm text-muted">
                Manage existing accounts. Deleting an account permanently
                removes its user and attendance profile (logged in Audit Log).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-bg font-semibold text-muted">
                    <th className="px-5 py-3">Staff</th>
                    <th className="px-3 py-3">Email</th>
                    <th className="px-3 py-3">Role &amp; Branch</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {accounts.map((acc) => {
                    const isSelf =
                      acc.employee?.employeeCode === currentEmployeeCode;
                    return (
                      <tr key={acc.id} className="hover:bg-bg/60">
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-ink">
                            {acc.employee
                              ? `${acc.employee.firstName} ${acc.employee.lastName}`
                              : acc.email}
                          </p>
                          <p className="text-xs text-muted">
                            {acc.employee?.employeeCode ?? 'No employee profile'}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-ink">{acc.email}</td>
                        <td className="px-3 py-3.5 text-muted">
                          {acc.role} &middot; {acc.homeBranch?.name ?? '—'}
                        </td>
                        <td className="px-3 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              acc.registrationStatus === 'PENDING'
                                ? 'bg-pending-bg text-pending-fg'
                                : acc.registrationStatus === 'REJECTED' ||
                                    !acc.isActive
                                  ? 'bg-error-bg text-error-fg'
                                  : 'bg-paid-bg text-paid-fg'
                            }`}
                          >
                            {acc.registrationStatus === 'PENDING'
                              ? 'Pending Approval'
                              : acc.registrationStatus === 'REJECTED'
                                ? 'Rejected'
                                : acc.isActive
                                  ? 'Active'
                                  : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            {acc.registrationStatus === 'APPROVED' &&
                              acc.employee && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openTimeEditor({
                                      employeeId: acc.employee!.id,
                                      employeeCode: acc.employee!.employeeCode,
                                      fullName: `${acc.employee!.firstName} ${acc.employee!.lastName}`,
                                      workDate:
                                        activeStaff?.workDate ??
                                        new Date().toISOString().slice(0, 10),
                                      timeInIso: null,
                                      timeOutIso: null,
                                    })
                                  }
                                  className="rounded-btn border border-border bg-bg px-3 py-1.5 text-xs font-bold text-royal hover:bg-surface"
                                >
                                  Edit Time
                                </button>
                              )}
                            {acc.registrationStatus !== 'APPROVED' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleApproveRegistration(acc)
                                }
                                className="rounded-btn bg-violet px-3 py-1.5 text-xs font-extrabold text-violet-ink"
                              >
                                Approve
                              </button>
                            )}
                            {isSelf ? (
                              <span className="text-xs font-semibold text-muted">
                                Current Admin
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(acc)}
                                className="rounded-btn bg-error-bg px-3 py-1.5 text-xs font-bold text-error-fg hover:brightness-95"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Customize Policies & Security Settings */}
      {activeTab === 'settings' && policy && (
        <form
          onSubmit={(e) => void handleSavePolicy(e)}
          className="space-y-6 rounded-card border border-border bg-surface p-6 shadow-paylo"
        >
          <div>
            <h3 className="text-lg font-bold text-ink">
              Customize Attendance &amp; QR Security Policies
            </h3>
            <p className="text-sm text-muted">
              Changes take effect immediately across QR generation, scan
              validation, shift calculation, and auto-close.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-sm font-bold text-ink">
                QR Rotation TTL (seconds)
              </label>
              <input
                type="number"
                min={15}
                max={300}
                value={policy.qrTokenTtlSeconds}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    qrTokenTtlSeconds: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Duplicate Scan Cooldown (min)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={policy.scanCooldownMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    scanCooldownMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Late Grace Period (min)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={policy.lateGraceMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    lateGraceMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Early Out Flag Threshold (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={policy.earlyOutThresholdMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    earlyOutThresholdMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Missing Time-Out Cutoff (min after shift)
              </label>
              <input
                type="number"
                min={15}
                max={720}
                value={policy.missingTimeoutCutoffMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    missingTimeoutCutoffMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Missing Time-Out Close Policy
              </label>
              <select
                value={policy.missingTimeoutClosePolicy}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    missingTimeoutClosePolicy: e.target.value as
                      | 'SHIFT_END'
                      | 'CUTOFF_TIME',
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              >
                <option value="SHIFT_END">Scheduled Shift End Time</option>
                <option value="CUTOFF_TIME">Cutoff Timestamp</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Very Short Shift Flag (&lt; min)
              </label>
              <input
                type="number"
                min={15}
                max={480}
                value={policy.minShiftMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    minShiftMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Very Long Shift Flag (&gt; min)
              </label>
              <input
                type="number"
                min={240}
                max={1440}
                value={policy.maxShiftMinutes}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    maxShiftMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink">
                Geofence Radius (meters)
              </label>
              <input
                type="number"
                min={10}
                max={5000}
                value={policy.geofenceRadiusMeters}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    geofenceRadiusMeters: Number(e.target.value),
                  })
                }
                className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-base text-ink"
              />
            </div>
          </div>

          <div className="grid gap-3 border-t border-border pt-5 md:grid-cols-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-input border border-border bg-bg p-3.5 text-sm font-bold text-ink">
              <input
                type="checkbox"
                checked={policy.requireRegisteredDevice}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    requireRegisteredDevice: e.target.checked,
                  })
                }
                className="h-5 w-5"
              />
              Require Registered Device
            </label>

            <label className="flex cursor-pointer items-center gap-3 rounded-input border border-border bg-bg p-3.5 text-sm font-bold text-ink">
              <input
                type="checkbox"
                checked={policy.requireOfficeNetwork}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    requireOfficeNetwork: e.target.checked,
                  })
                }
                className="h-5 w-5"
              />
              Require Office Network / IP
            </label>

            <label className="flex cursor-pointer items-center gap-3 rounded-input border border-border bg-bg p-3.5 text-sm font-bold text-ink">
              <input
                type="checkbox"
                checked={policy.requireGeofence}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    requireGeofence: e.target.checked,
                  })
                }
                className="h-5 w-5"
              />
              Require Branch Geofence
            </label>
          </div>

          <div>
            <label className="block text-sm font-bold text-ink">
              Allowed Office IPs (comma-separated)
            </label>
            <input
              type="text"
              value={allowedIpsText}
              onChange={(e) => setAllowedIpsText(e.target.value)}
              placeholder="192.168.1.10, 203.177.12.4"
              className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 font-mono text-sm text-ink"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPolicy}
              className="h-12 rounded-btn bg-violet px-7 text-base font-extrabold text-violet-ink hover:brightness-95 disabled:opacity-60"
            >
              {savingPolicy ? 'Saving Policies...' : 'Save Attendance Policies'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: Corrections, Exceptions, Auto-Close & Period Lock */}
      {activeTab === 'tools' && (
        <div className="space-y-6">
          {/* Quick Actions & Exception Summary */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-card border border-border bg-surface p-6 shadow-paylo lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-ink">
                    Attendance Exception Report
                  </h3>
                  <p className="text-sm text-muted">
                    {exceptions
                      ? `${exceptions.startDate} to ${exceptions.endDate}`
                      : 'Loading...'}
                  </p>
                </div>
                <div className="flex gap-2">
                  {(['daily', 'weekly'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setExceptionPeriod(p)}
                      className={`h-9 rounded-btn px-3 text-xs font-bold capitalize ${
                        exceptionPeriod === p
                          ? 'bg-navy text-white'
                          : 'border border-border bg-bg text-ink'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {exceptions && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-input bg-bg p-3 text-center">
                    <p className="text-xs text-muted">Missing Out</p>
                    <p className="mt-1 text-2xl font-extrabold text-ink">
                      {exceptions.counts.missingTimeOuts}
                    </p>
                  </div>
                  <div className="rounded-input bg-bg p-3 text-center">
                    <p className="text-xs text-muted">Early Outs</p>
                    <p className="mt-1 text-2xl font-extrabold text-warning-fg">
                      {exceptions.counts.earlyOuts}
                    </p>
                  </div>
                  <div className="rounded-input bg-bg p-3 text-center">
                    <p className="text-xs text-muted">Short/Long</p>
                    <p className="mt-1 text-2xl font-extrabold text-ink">
                      {exceptions.counts.shortOrLongShifts}
                    </p>
                  </div>
                  <div className="rounded-input bg-bg p-3 text-center">
                    <p className="text-xs text-muted">Dup/Rejected</p>
                    <p className="mt-1 text-2xl font-extrabold text-error-fg">
                      {exceptions.counts.duplicateOrRejectedScans}
                    </p>
                  </div>
                  <div className="rounded-input bg-bg p-3 text-center">
                    <p className="text-xs text-muted">Out Geofence</p>
                    <p className="mt-1 text-2xl font-extrabold text-error-fg">
                      {exceptions.counts.outOfGeofenceScans}
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section className="flex flex-col justify-between rounded-card border border-border bg-surface p-6 shadow-paylo lg:col-span-4">
              <div>
                <h3 className="text-lg font-bold text-ink">
                  Missing Time-Out Job
                </h3>
                <p className="mt-1 text-sm text-muted">
                  Auto-close open shifts past the cutoff window and flag them as
                  incomplete / needs approval.
                </p>
              </div>
              <button
                type="button"
                disabled={runningAutoClose}
                onClick={() => void handleRunAutoClose()}
                className="mt-4 h-11 w-full rounded-btn bg-navy px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
              >
                {runningAutoClose
                  ? 'Running Auto-Close...'
                  : 'Run Auto-Close Now'}
              </button>
            </section>
          </div>

          {/* Correction Requests Queue */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="flex items-center justify-between border-b border-border p-5">
              <h3 className="text-lg font-bold text-ink">
                Correction Requests ({corrections.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadToolsData(true)}
                className="text-sm font-bold text-royal hover:underline"
              >
                Refresh
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-bg font-semibold text-muted">
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-3 py-3">Type &amp; Date</th>
                    <th className="px-3 py-3">Reason</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {corrections.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-6 text-center text-muted"
                      >
                        No correction requests submitted yet.
                      </td>
                    </tr>
                  ) : (
                    corrections.map((c) => (
                      <tr key={c.id} className="hover:bg-bg/60">
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-ink">
                            {c.employee.firstName} {c.employee.lastName}
                          </p>
                          <p className="text-xs text-muted">
                            {c.employee.employeeCode}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="font-semibold text-ink">
                            {c.correctionType.replace(/_/g, ' ')}
                          </p>
                          <p className="text-xs tabular-nums text-muted">
                            {formatDateOnly(c.workDate)}
                          </p>
                        </td>
                        <td className="max-w-xs px-3 py-3.5 text-muted">
                          {c.reason}
                        </td>
                        <td className="px-3 py-3.5">
                          <span className="rounded-full bg-bg px-2.5 py-0.5 text-xs font-bold text-ink">
                            {c.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {c.status === 'PENDING' ? (
                            <div className="inline-flex gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewCorrection(c.id, 'APPROVED')
                                }
                                className="font-bold text-royal hover:underline"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewCorrection(c.id, 'REJECTED')
                                }
                                className="font-bold text-error-fg hover:underline"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted">Reviewed</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Payroll Period Cutoff Locking */}
          <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
            <div className="border-b border-border p-5">
              <h3 className="text-lg font-bold text-ink">
                Payroll Period Cutoff Locking ({periods.length})
              </h3>
              <p className="text-sm text-muted">
                Lock attendance totals at cutoff to block further edits unless
                HR reopens with an audit log entry.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-bg font-semibold text-muted">
                    <th className="px-5 py-3">Period</th>
                    <th className="px-3 py-3">Dates</th>
                    <th className="px-3 py-3">Lock Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {periods.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-5 py-6 text-center text-muted"
                      >
                        No payroll periods found in database yet.
                      </td>
                    </tr>
                  ) : (
                    periods.map((p) => {
                      const locked = Boolean(p.attendanceLockedAt);
                      return (
                        <tr key={p.id} className="hover:bg-bg/60">
                          <td className="px-5 py-3.5 font-bold text-ink">
                            {p.code}
                          </td>
                          <td className="px-3 py-3.5 tabular-nums text-muted">
                            {formatDateOnly(p.startDate)} –{' '}
                            {formatDateOnly(p.endDate)}
                          </td>
                          <td className="px-3 py-3.5">
                            <span
                              className={`inline-flex rounded-full px-3 py-0.5 text-xs font-bold ${
                                locked
                                  ? 'bg-error-bg text-error-fg'
                                  : 'bg-paid-bg text-paid-fg'
                              }`}
                            >
                              {locked ? 'Locked' : 'Open'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleTogglePeriodLock(p)}
                              className={`rounded-btn px-3.5 py-1.5 text-xs font-bold ${
                                locked
                                  ? 'border border-border bg-bg text-ink'
                                  : 'bg-navy text-white'
                              }`}
                            >
                              {locked ? 'Reopen Period' : 'Lock Cutoff'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {/* Delete Account Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          onClick={() => setDeleteTarget(null)}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-[#0f2544]/60 px-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[95vw] max-w-lg rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-2xl"
          >
            <h3
              id="delete-account-modal-title"
              className="text-xl font-extrabold text-ink"
            >
              Delete Staff Account?
            </h3>
            <p className="mt-2 text-sm text-muted">
              You are about to permanently delete{' '}
              <strong className="text-ink">
                {deleteTarget.employee
                  ? `${deleteTarget.employee.firstName} ${deleteTarget.employee.lastName} (${deleteTarget.employee.employeeCode})`
                  : deleteTarget.email}
              </strong>{' '}
              ({deleteTarget.email}). This action cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-11 rounded-btn border border-border bg-bg px-4 text-sm font-bold text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => void handleConfirmDeleteAccount()}
                className="h-11 rounded-btn bg-rose-600 px-5 text-sm font-extrabold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingAccount ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Staff Time Manipulation Modal */}
      {editTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-time-edit-title"
          onClick={() => setEditTarget(null)}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-[#0f2544]/60 px-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-[95vw] max-w-2xl overflow-y-auto rounded-2xl border border-[#dce6f2] bg-white p-6 shadow-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-royal">
                  Manipulate Staff Time (Asia/Manila)
                </p>
                <h3
                  id="admin-time-edit-title"
                  className="mt-0.5 text-xl font-extrabold text-ink"
                >
                  {editTarget.fullName} ({editTarget.employeeCode})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-sm font-bold text-muted hover:text-ink"
              >
                Close
              </button>
            </div>

            {/* Quick Test Presets */}
            <div className="mt-4">
              <p className="text-xs font-bold text-muted">Quick Test Presets</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditTarget({
                      ...editTarget,
                      timeIn: '08:00',
                      timeOut: '17:00',
                      approvedOvertimeMinutes: 0,
                      statusOverride: 'AUTO',
                    })
                  }
                  className="rounded-btn bg-paid-bg px-3 py-1.5 text-xs font-bold text-paid-fg"
                >
                  Full 8h (Turns Green)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditTarget({
                      ...editTarget,
                      timeIn: '08:00',
                      timeOut: '',
                      approvedOvertimeMinutes: 0,
                      statusOverride: 'AUTO',
                    })
                  }
                  className="rounded-btn border border-border bg-bg px-3 py-1.5 text-xs font-bold text-ink"
                >
                  Timed In Only (Test QR Out)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditTarget({
                      ...editTarget,
                      timeIn: '08:30',
                      timeOut: '17:00',
                      approvedOvertimeMinutes: 0,
                      statusOverride: 'AUTO',
                    })
                  }
                  className="rounded-btn bg-pending-bg px-3 py-1.5 text-xs font-bold text-pending-fg"
                >
                  Late (30m)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditTarget({
                      ...editTarget,
                      timeIn: '08:00',
                      timeOut: '15:30',
                      approvedOvertimeMinutes: 0,
                      statusOverride: 'AUTO',
                    })
                  }
                  className="rounded-btn bg-pending-bg px-3 py-1.5 text-xs font-bold text-pending-fg"
                >
                  Early Out (Flagged)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditTarget({
                      ...editTarget,
                      timeIn: '08:00',
                      timeOut: '19:00',
                      approvedOvertimeMinutes: 120,
                      statusOverride: 'AUTO',
                    })
                  }
                  className="rounded-btn bg-violet/20 px-3 py-1.5 text-xs font-bold text-ink"
                >
                  Overtime (+2h)
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleSaveTimeOverride(e)}
              className="mt-5 space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-ink">
                    Work Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editTarget.workDate}
                    onChange={(e) =>
                      setEditTarget({ ...editTarget, workDate: e.target.value })
                    }
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink">
                    Time In (HH:mm)
                  </label>
                  <input
                    type="time"
                    value={editTarget.timeIn}
                    onChange={(e) =>
                      setEditTarget({ ...editTarget, timeIn: e.target.value })
                    }
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-ink">
                      Time Out (HH:mm)
                    </label>
                    {editTarget.timeOut && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditTarget({ ...editTarget, timeOut: '' })
                        }
                        className="text-xs font-bold text-royal hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="time"
                    value={editTarget.timeOut}
                    onChange={(e) =>
                      setEditTarget({ ...editTarget, timeOut: e.target.value })
                    }
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-ink">
                    Approved OT (minutes)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={editTarget.approvedOvertimeMinutes}
                    onChange={(e) =>
                      setEditTarget({
                        ...editTarget,
                        approvedOvertimeMinutes: Number(e.target.value),
                      })
                    }
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-ink">
                    Record Status
                  </label>
                  <select
                    value={editTarget.statusOverride}
                    onChange={(e) =>
                      setEditTarget({
                        ...editTarget,
                        statusOverride: e.target.value,
                      })
                    }
                    className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                  >
                    <option value="AUTO">Auto-compute from shift rules</option>
                    <option value="COMPLETE">COMPLETE</option>
                    <option value="APPROVED">APPROVED</option>
                    <option value="INCOMPLETE">INCOMPLETE</option>
                    <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                    <option value="ABSENT">ABSENT</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink">
                  Audit Reason
                </label>
                <input
                  type="text"
                  required
                  value={editTarget.reason}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, reason: e.target.value })
                  }
                  className="mt-1 h-11 w-full rounded-input border border-border bg-bg px-3 text-sm text-ink"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="h-11 rounded-btn border border-border bg-bg px-4 text-sm font-bold text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTimeEdit}
                  className="h-11 rounded-btn bg-violet px-6 text-sm font-extrabold text-violet-ink hover:brightness-95 disabled:opacity-60"
                >
                  {savingTimeEdit ? 'Saving...' : 'Save Staff Time'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
