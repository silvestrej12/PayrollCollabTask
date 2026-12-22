import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured } from './lib/supabase';
import {
  generateBrowserTotp,
  getSecondsRemainingInWindow,
} from './lib/totp';

const AttendanceCalendar = lazy(() =>
  import('./components/AttendanceCalendar').then((m) => ({
    default: m.AttendanceCalendar,
  })),
);
const MobilePayslipsPanel = lazy(() =>
  import('./components/MobilePayslipsPanel').then((m) => ({
    default: m.MobilePayslipsPanel,
  })),
);
const QrScannerPanel = lazy(() =>
  import('./components/QrScannerPanel').then((m) => ({
    default: m.QrScannerPanel,
  })),
);

interface MobileNotificationDto {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

type MobileTab = 'authenticator' | 'attendance' | 'payslips' | 'account';

interface MobileProfile {
  id: string;
  email: string;
  role: string;
  homeBranch: { id: string; code: string; name: string } | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
  } | null;
  totpSecret: string;
}

type FeedbackModalState =
  | {
    kind: 'time_in';
    occurredAt: string;
    lateMinutes?: number;
  }
  | {
    kind: 'time_out';
    occurredAt: string;
    isEarlyOut?: boolean;
    workedMinutes?: number;
  }
  | {
    kind: 'web_signin';
    challengeId: string;
  }
  | {
    kind: 'cooldown';
    cooldownMinutes: number;
    retryAfterSeconds?: number;
  }
  | {
    kind: 'registered';
    employeeCode: string;
    email: string;
  }
  | {
    kind: 'error';
    title: string;
    message: string;
  };

const DEFAULT_API_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api'
).replace(/\/+$/, '');
const TOKEN_STORAGE_KEY = 'payroll_mobile_token';
const PROFILE_CACHE_KEY = 'payroll_mobile_profile_cache_v1';
const API_BASE_STORAGE_KEY = 'payroll_mobile_api_base';
const DEVICE_ID_STORAGE_KEY = 'payroll_mobile_device_id';

function loadCachedMobileProfile(): MobileProfile | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MobileProfile;
    return parsed && typeof parsed.id === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function getOrCreateDeviceId(): string {
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing) return existing;
  const created = `dev-${crypto.randomUUID()}`;
  window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
  return created;
}

function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_API_BASE;
  if (trimmed.endsWith('/api')) return trimmed;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `${trimmed}/api`;
  }
  return trimmed;
}

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const manilaDateFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function formatWorkedDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

function extractChallengeId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('PAYLO:')) {
    return trimmed.slice('PAYLO:'.length).trim() || null;
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { challengeId?: string };
      return parsed.challengeId?.trim() || null;
    } catch {
      return null;
    }
  }

  return trimmed;
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url.trim());
}

function getInitialApiBase(): string {
  const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
  if (!saved) return DEFAULT_API_BASE;
  const normalized = normalizeApiBase(saved);
  // If a previous build cached localhost on a phone, prefer the new LAN/HTTPS default
  if (isLocalhostUrl(normalized) && !isLocalhostUrl(DEFAULT_API_BASE)) {
    window.localStorage.setItem(API_BASE_STORAGE_KEY, DEFAULT_API_BASE);
    return DEFAULT_API_BASE;
  }
  return normalized;
}

export function App() {
  const [apiBase, setApiBase] = useState<string>(() => getInitialApiBase());
  const [apiBaseDraft, setApiBaseDraft] = useState<string>(() =>
    getInitialApiBase(),
  );
  const [showServerConfig, setShowServerConfig] = useState(false);

  const [token, setToken] = useState<string | null>(() =>
    window.localStorage.getItem(TOKEN_STORAGE_KEY),
  );
  const [profile, setProfile] = useState<MobileProfile | null>(() =>
    window.localStorage.getItem(TOKEN_STORAGE_KEY)
      ? loadCachedMobileProfile()
      : null,
  );
  const [loadingProfile, setLoadingProfile] = useState<boolean>(
    () =>
      Boolean(window.localStorage.getItem(TOKEN_STORAGE_KEY)) &&
      !loadCachedMobileProfile(),
  );

  // Mobile account login & registration form state
  const [authScreenMode, setAuthScreenMode] = useState<'login' | 'register'>(
    'login',
  );
  const [email, setEmail] = useState('owner@paylo.ph');
  const [password, setPassword] = useState('');
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmployeeCode, setRegEmployeeCode] = useState('');
  const [regContactNumber, setRegContactNumber] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Authenticated mobile app state
  const [activeTab, setActiveTab] = useState<MobileTab>('authenticator');
  const [qrScanPageOpen, setQrScanPageOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [pinCode, setPinCode] = useState('------');
  const [secondsLeft, setSecondsLeft] = useState(() =>
    getSecondsRemainingInWindow(),
  );
  const [copied, setCopied] = useState(false);
  const [challengeInput, setChallengeInput] = useState('');
  const [approving, setApproving] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<FeedbackModalState | null>(
    null,
  );
  const [notifications, setNotifications] = useState<MobileNotificationDto[]>(
    [],
  );
  const [showNotifications, setShowNotifications] = useState(false);

  const loadNotifications = useCallback(
    async (authToken: string) => {
      try {
        const res = await fetch(`${apiBase}/attendance/notifications`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as MobileNotificationDto[];
        setNotifications(Array.isArray(data) ? data : []);
      } catch {
        // Ignore offline notification errors
      }
    },
    [apiBase],
  );

  const handleMarkNotificationRead = async (id: string) => {
    if (!token) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    await fetch(`${apiBase}/attendance/notifications/${id}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  };

  const showErrorModal = useCallback((title: string, message: string) => {
    setApprovalStatus({ kind: 'error', text: message });
    setFeedbackModal({ kind: 'error', title, message });
  }, []);

  const handleSaveApiBase = () => {
    const next = normalizeApiBase(apiBaseDraft);
    window.localStorage.setItem(API_BASE_STORAGE_KEY, next);
    setApiBase(next);
    setApiBaseDraft(next);
    setLoginError(null);
    setShowServerConfig(false);
  };

  const loadMobileProfile = useCallback(
    async (authToken: string) => {
      setLoadingProfile(true);
      try {
        const res = await fetch(`${apiBase}/auth/mobile-profile`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });

        if (!res.ok) {
          window.localStorage.removeItem(TOKEN_STORAGE_KEY);
          window.localStorage.removeItem(PROFILE_CACHE_KEY);
          setToken(null);
          setProfile(null);
          return;
        }

        const data = (await res.json()) as MobileProfile;
        setProfile(data);
        try {
          window.localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(data));
        } catch {
          // Ignore storage quota errors
        }
      } catch {
        const msg = `Cannot reach API server at ${apiBase}. Make sure your phone and PC are on the same Wi-Fi and \`npm run dev:api\` is running.`;
        setLoginError(msg);
        setFeedbackModal({
          kind: 'error',
          title: 'Connection Error',
          message: msg,
        });
      } finally {
        setLoadingProfile(false);
      }
    },
    [apiBase],
  );

  useEffect(() => {
    if (token) {
      void loadMobileProfile(token);
      void loadNotifications(token);
    }
  }, [token, loadMobileProfile, loadNotifications]);

  // Live 30-second refreshing OTP derived from this account's real Supabase TOTP secret
  useEffect(() => {
    if (!profile?.totpSecret) return;
    let active = true;

    const refresh = async () => {
      const currentMs = Date.now();
      const remaining = getSecondsRemainingInWindow(currentMs);
      const code = await generateBrowserTotp(profile.totpSecret, currentMs);
      if (active) {
        setNow(new Date(currentMs));
        setSecondsLeft(remaining);
        setPinCode(code);
      }
    };

    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refresh();
    }, 1000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [profile?.totpSecret]);

  const handleMobileSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);

    try {
      const res = await fetch(`${apiBase}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          autoClockIn: false, // Signing into mobile authenticator does NOT clock in
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        const msg = Array.isArray(body?.message)
          ? body?.message.join(', ')
          : body?.message;
        const errText = msg ?? 'Invalid email or password.';
        setLoginError(errText);
        setFeedbackModal({
          kind: 'error',
          title: 'Sign-In Failed',
          message: errText,
        });
        return;
      }

      const data = (await res.json()) as { accessToken: string };
      window.localStorage.setItem(TOKEN_STORAGE_KEY, data.accessToken);
      setToken(data.accessToken);
      setPassword('');
    } catch {
      const errText = `Cannot reach API server at ${apiBase}. Check Wi-Fi and tap "Server URL" below if your PC IP changed.`;
      setLoginError(errText);
      setFeedbackModal({
        kind: 'error',
        title: 'Connection Error',
        message: errText,
      });
    } finally {
      setLoginBusy(false);
    }
  };

  const handleMobileRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!regFirstName.trim() || !regLastName.trim()) {
      const msg = 'Please enter your first name and last name.';
      setLoginError(msg);
      setFeedbackModal({ kind: 'error', title: 'Missing Details', message: msg });
      return;
    }
    if (!email.trim() || password.length < 6) {
      const msg = 'Enter a valid email and a password of at least 6 characters.';
      setLoginError(msg);
      setFeedbackModal({ kind: 'error', title: 'Invalid Input', message: msg });
      return;
    }

    setLoginBusy(true);
    try {
      const res = await fetch(`${apiBase}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          firstName: regFirstName.trim(),
          lastName: regLastName.trim(),
          employeeCode: regEmployeeCode.trim() || undefined,
          contactNumber: regContactNumber.trim() || undefined,
        }),
      });

      const body = (await res.json().catch(() => null)) as {
        registered?: boolean;
        user?: { employeeCode?: string; email?: string };
        message?: string | string[];
      } | null;

      if (!res.ok) {
        const msg = Array.isArray(body?.message)
          ? body.message.join(', ')
          : body?.message;
        const errText = msg ?? 'Could not register account.';
        setLoginError(errText);
        setFeedbackModal({
          kind: 'error',
          title: 'Registration Failed',
          message: errText,
        });
        return;
      }

      const assignedCode = body?.user?.employeeCode ?? 'EMP';
      const registeredEmail = body?.user?.email ?? email.trim();
      setRegFirstName('');
      setRegLastName('');
      setRegEmployeeCode('');
      setRegContactNumber('');
      setPassword('');
      setAuthScreenMode('login');
      setFeedbackModal({
        kind: 'registered',
        employeeCode: assignedCode,
        email: registeredEmail,
      });
    } catch {
      const errText = `Cannot reach API server at ${apiBase}. Check Wi-Fi and Server URL.`;
      setLoginError(errText);
      setFeedbackModal({
        kind: 'error',
        title: 'Connection Error',
        message: errText,
      });
    } finally {
      setLoginBusy(false);
    }
  };

  const handleMobileSignOut = () => {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(PROFILE_CACHE_KEY);
    setToken(null);
    setProfile(null);
    setApprovalStatus(null);
    setPinCode('------');
  };

  const handleCopyPin = async () => {
    try {
      await navigator.clipboard.writeText(pinCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const approveChallengeById = async (challengeId: string) => {
    if (!token) {
      showErrorModal('Not Signed In', 'Sign in to your mobile account first.');
      return;
    }

    setApproving(true);
    setApprovalStatus(null);
    try {
      const res = await fetch(
        `${apiBase}/auth/qr-challenge/${encodeURIComponent(challengeId)}/approve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (res.ok) {
        setApprovalStatus({
          kind: 'ok',
          text: `Matched & approved web sign-in (${challengeId.slice(0, 12)}…). Your web screen will sign in automatically.`,
        });
        setFeedbackModal({ kind: 'web_signin', challengeId });
        setChallengeInput('');
        setQrScanPageOpen(false);
        return;
      }

      const body = (await res.json().catch(() => null)) as {
        message?: string | string[];
      } | null;
      const msg = Array.isArray(body?.message)
        ? body?.message.join(', ')
        : body?.message;
      showErrorModal(
        'QR Sign-In Failed',
        msg ?? 'QR reference code not found or expired.',
      );
    } catch {
      showErrorModal(
        'Connection Error',
        `Could not connect to API server at ${apiBase}.`,
      );
    } finally {
      setApproving(false);
    }
  };

  const handleApproveWebsiteQr = async () => {
    const trimmed = challengeInput.trim();
    if (trimmed.toUpperCase().startsWith('PAYLO-ATT:')) {
      await submitAttendanceQrScan(trimmed);
      return;
    }

    const challengeId = extractChallengeId(trimmed);
    if (!challengeId) {
      showErrorModal(
        'Missing QR Code',
        'Paste the reference code from the website or upload a QR image first.',
      );
      return;
    }
    await approveChallengeById(challengeId);
  };

  const submitAttendanceQrScan = async (qrPayload: string) => {
    if (!token) {
      showErrorModal('Not Signed In', 'Sign in to your mobile account first.');
      return;
    }

    setApproving(true);
    setApprovalStatus(null);
    try {
      const res = await fetch(`${apiBase}/attendance/qr-scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          qrPayload,
          deviceId: getOrCreateDeviceId(),
        }),
      });

      const body = (await res.json().catch(() => null)) as {
        ignored?: boolean;
        reason?: string;
        cooldownMinutes?: number;
        retryAfterSeconds?: number;
        action?: 'CLOCK_IN' | 'CLOCK_OUT';
        event?: { occurredAt?: string };
        evaluation?: {
          isEarlyOut?: boolean;
          lateMinutes?: number;
          workedMinutes?: number;
        };
        message?: string | string[];
      } | null;

      if (res.ok && body) {
        if (body.ignored) {
          const mins = body.cooldownMinutes ?? 3;
          setApprovalStatus({
            kind: 'ok',
            text: `Duplicate scan ignored (within ${mins}-minute cooldown).`,
          });
          setFeedbackModal({
            kind: 'cooldown',
            cooldownMinutes: mins,
            retryAfterSeconds: body.retryAfterSeconds,
          });
        } else if (body.action === 'CLOCK_IN') {
          setApprovalStatus({
            kind: 'ok',
            text: 'Time In recorded via QR scan.',
          });
          setFeedbackModal({
            kind: 'time_in',
            occurredAt: body.event?.occurredAt ?? new Date().toISOString(),
            lateMinutes: body.evaluation?.lateMinutes,
          });
        } else if (body.action === 'CLOCK_OUT') {
          setApprovalStatus({
            kind: 'ok',
            text: body.evaluation?.isEarlyOut
              ? 'Time Out recorded (flagged as early out — pending supervisor review).'
              : 'Time Out recorded via QR scan.',
          });
          setFeedbackModal({
            kind: 'time_out',
            occurredAt: body.event?.occurredAt ?? new Date().toISOString(),
            isEarlyOut: body.evaluation?.isEarlyOut,
            workedMinutes: body.evaluation?.workedMinutes,
          });
        }
        setChallengeInput('');
        setQrScanPageOpen(false);
        return;
      }

      const msg = Array.isArray(body?.message)
        ? body.message.join(', ')
        : body?.message;
      showErrorModal(
        'Attendance QR Rejected',
        msg ?? 'Attendance QR code is invalid, expired, or already used.',
      );
    } catch {
      showErrorModal(
        'Connection Error',
        `Could not connect to API server at ${apiBase}.`,
      );
    } finally {
      setApproving(false);
    }
  };

  const handleDecodedQr = (rawPayload: string) => {
    const trimmed = rawPayload.trim();
    if (trimmed.toUpperCase().startsWith('PAYLO-ATT:')) {
      void submitAttendanceQrScan(trimmed);
      return;
    }

    const challengeId = extractChallengeId(trimmed);
    if (!challengeId) {
      showErrorModal(
        'Invalid QR Code',
        'Scanned QR is not a valid Paylo attendance or sign-in code.',
      );
      return;
    }
    setChallengeInput(challengeId);
    void approveChallengeById(challengeId);
  };

  const handleCardImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const { decodeQrFromImageFile } = await import(
        './components/QrScannerPanel'
      );
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        showErrorModal(
          'QR Not Detected',
          'No QR code found in that image. Try cropping closer to the QR square or pasting the Reference code.',
        );
        return;
      }
      handleDecodedQr(decoded);
    } catch {
      showErrorModal(
        'Image Decode Failed',
        'Could not decode that image. Try a clear PNG/JPG screenshot or paste the Reference code.',
      );
    }
  };

  const empCode = profile?.employee?.employeeCode ?? 'STAFF';
  const branchName = profile?.homeBranch?.name ?? 'Main branch';

  const feedbackModalElement = feedbackModal ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={() => setFeedbackModal(null)}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-5 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-card border border-border bg-surface p-6 text-center text-ink shadow-2xl"
      >
        {feedbackModal.kind === 'error' ? (
          <>
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-error-bg text-error-fg"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2
              id="feedback-modal-title"
              className="mt-4 text-xl font-extrabold text-ink"
            >
              {feedbackModal.title}
            </h2>
            <p className="mt-2 rounded-input bg-error-bg px-4 py-3 text-sm font-semibold text-error-fg">
              {feedbackModal.message}
            </p>
            <button
              type="button"
              onClick={() => setFeedbackModal(null)}
              className="mt-5 h-[46px] w-full rounded-btn bg-navy px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
            >
              Close
            </button>
          </>
        ) : feedbackModal.kind === 'cooldown' ? (
          <>
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-pending-bg text-pending-fg"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <h2
              id="feedback-modal-title"
              className="mt-4 text-xl font-extrabold text-ink"
            >
              Duplicate Scan Ignored
            </h2>
            <p className="mt-2 text-sm text-muted">
              You already scanned within the last{' '}
              <strong className="text-ink">
                {feedbackModal.cooldownMinutes} minutes
              </strong>
              .
              {typeof feedbackModal.retryAfterSeconds === 'number'
                ? ` Please wait ${feedbackModal.retryAfterSeconds}s before scanning again.`
                : ''}
            </p>
            <button
              type="button"
              onClick={() => setFeedbackModal(null)}
              className="mt-5 h-[46px] w-full rounded-btn bg-royal px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
            >
              OK
            </button>
          </>
        ) : feedbackModal.kind === 'web_signin' ? (
          <>
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-paid-bg text-paid-fg"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <h2
              id="feedback-modal-title"
              className="mt-4 text-xl font-extrabold text-ink"
            >
              Web Sign-In Approved
            </h2>
            <p className="mt-1 text-sm text-muted">
              {empCode} &bull; {branchName}
            </p>
            <p className="mt-3 rounded-input border border-border bg-bg px-4 py-3 text-xs leading-relaxed text-muted">
              Your browser will sign in automatically. Note: signing in does not
              time you in — scan the rotating{' '}
              <strong className="text-ink">Attendance QR</strong> on the Time
              page to Time In or Time Out.
            </p>
            <button
              type="button"
              onClick={() => setFeedbackModal(null)}
              className="mt-5 h-[46px] w-full rounded-btn bg-royal px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
            >
              Done
            </button>
          </>
        ) : feedbackModal.kind === 'registered' ? (
          <>
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-pending-bg text-pending-fg"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <h2
              id="feedback-modal-title"
              className="mt-4 text-xl font-extrabold text-ink"
            >
              Registration Submitted
            </h2>
            <p className="mt-1 text-sm font-bold text-royal">
              {feedbackModal.employeeCode} &bull; {feedbackModal.email}
            </p>
            <p className="mt-3 rounded-input border border-border bg-bg px-4 py-3 text-xs leading-relaxed text-muted">
              Your account is{' '}
              <strong className="text-ink">pending Admin approval</strong>. Once
              an administrator approves your registration on the web Admin
              Console, you can sign in here.
            </p>
            <button
              type="button"
              onClick={() => setFeedbackModal(null)}
              className="mt-5 h-[46px] w-full rounded-btn bg-royal px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
            >
              Back to Sign In
            </button>
          </>
        ) : (
          <>
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${feedbackModal.kind === 'time_in'
                  ? 'bg-paid-bg text-paid-fg'
                  : feedbackModal.isEarlyOut
                    ? 'bg-pending-bg text-pending-fg'
                    : 'bg-violet-100 text-violet-strong'
                }`}
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>

            <h2
              id="feedback-modal-title"
              className="mt-4 text-xl font-extrabold text-ink"
            >
              {feedbackModal.kind === 'time_in'
                ? 'Time In Successful'
                : 'Time Out Successful'}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {empCode} &bull; {branchName}
            </p>

            <div className="mt-5 rounded-input border border-border bg-bg px-4 py-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                {feedbackModal.kind === 'time_in'
                  ? 'Timed In At'
                  : 'Timed Out At'}
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                {manilaTimeFormatter.format(new Date(feedbackModal.occurredAt))}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {manilaDateFormatter.format(new Date(feedbackModal.occurredAt))}{' '}
                (Asia/Manila)
              </p>
            </div>

            {feedbackModal.kind === 'time_in' &&
              (feedbackModal.lateMinutes ?? 0) > 0 && (
                <p className="mt-3 rounded-input bg-pending-bg px-3.5 py-2 text-xs font-semibold text-pending-fg">
                  Recorded {feedbackModal.lateMinutes} min late
                </p>
              )}

            {feedbackModal.kind === 'time_out' && (
              <div className="mt-3 space-y-2">
                {typeof feedbackModal.workedMinutes === 'number' &&
                  feedbackModal.workedMinutes > 0 && (
                    <div className="flex items-center justify-between rounded-input bg-navy px-4 py-2.5 text-white">
                      <span className="text-xs font-semibold text-white/80">
                        Worked duration
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-sky-200">
                        {formatWorkedDuration(feedbackModal.workedMinutes)}
                      </span>
                    </div>
                  )}
                {feedbackModal.isEarlyOut && (
                  <p className="rounded-input bg-pending-bg px-3.5 py-2 text-xs font-semibold text-pending-fg">
                    Flagged as early out — pending supervisor review
                  </p>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setFeedbackModal(null)}
                className="h-[46px] w-full rounded-btn bg-royal px-4 text-sm font-extrabold text-white transition active:scale-[0.98]"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  setFeedbackModal(null);
                  setActiveTab('attendance');
                }}
                className="h-[42px] w-full rounded-btn border border-border bg-bg px-4 text-xs font-bold text-ink transition active:scale-[0.98]"
              >
                View Shift Calendar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  ) : null;

  // Mobile Account Sign-In Screen (Paylo PH v2.1 Ice-Blue Canvas + Deep Navy Header)
  if (!token || !profile) {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col bg-bg text-ink">
        {/* Deep Navy Brand Top Banner */}
        <header className="bg-navy px-6 pb-8 pt-[max(2.25rem,env(safe-area-inset-top))] text-white">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                Paylo PH
              </h1>
              <p className="mt-0.5 text-sm text-sky-200">
                Philippine Payroll System &bull; Mobile Companion
              </p>
            </div>
            <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
              {isSupabaseConfigured ? 'Live sync' : 'Local API'}
            </span>
          </div>
        </header>

        <div className="-mt-4 flex-1 px-5 pb-10">
          <form
            onSubmit={(e) =>
              void (authScreenMode === 'login'
                ? handleMobileSignIn(e)
                : handleMobileRegister(e))
            }
            className="space-y-4 rounded-card border border-border bg-surface p-6 text-ink shadow-paylo"
          >
            {/* Sign In / Register Switcher */}
            <div className="grid grid-cols-2 rounded-input border border-border bg-bg p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthScreenMode('login');
                  setLoginError(null);
                }}
                className={`h-9 rounded-[8px] text-sm font-bold transition ${authScreenMode === 'login'
                    ? 'bg-royal text-white shadow-sm'
                    : 'text-muted hover:text-ink'
                  }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthScreenMode('register');
                  setEmail('');
                  setPassword('');
                  setLoginError(null);
                }}
                className={`h-9 rounded-[8px] text-sm font-bold transition ${authScreenMode === 'register'
                    ? 'bg-royal text-white shadow-sm'
                    : 'text-muted hover:text-ink'
                  }`}
              >
                Register
              </button>
            </div>

            <div>
              <h2 className="text-xl font-extrabold text-ink">
                {authScreenMode === 'login'
                  ? 'Sign in to pair your device'
                  : 'Register staff account'}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {authScreenMode === 'login'
                  ? "Sign in once to load your account's refreshing 6-digit OTP and scan Attendance QR codes."
                  : 'Submit your details for Admin approval. Once approved, sign in to use QR attendance.'}
              </p>
            </div>

            {authScreenMode === 'register' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reg-first-name"
                    className="block text-sm font-bold text-ink"
                  >
                    First name
                  </label>
                  <input
                    id="reg-first-name"
                    type="text"
                    required
                    value={regFirstName}
                    onChange={(e) => setRegFirstName(e.target.value)}
                    placeholder="Juan"
                    className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-3.5 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-last-name"
                    className="block text-sm font-bold text-ink"
                  >
                    Last name
                  </label>
                  <input
                    id="reg-last-name"
                    type="text"
                    required
                    value={regLastName}
                    onChange={(e) => setRegLastName(e.target.value)}
                    placeholder="Dela Cruz"
                    className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-3.5 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="mobile-email"
                className="block text-sm font-bold text-ink"
              >
                Staff email
              </label>
              <input
                id="mobile-email"
                type="email"
                required
                autoCapitalize="none"
                autoCorrect="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  authScreenMode === 'login'
                    ? 'owner@paylo.ph'
                    : 'you@paylo.ph'
                }
                className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/25"
              />
            </div>

            <div>
              <label
                htmlFor="mobile-password"
                className="block text-sm font-bold text-ink"
              >
                Password
              </label>
              <input
                id="mobile-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  authScreenMode === 'login'
                    ? 'Enter your account password'
                    : 'Create password (min 6 chars)'
                }
                className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/25"
              />
            </div>

            {authScreenMode === 'register' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reg-emp-code"
                    className="block text-sm font-bold text-ink"
                  >
                    Employee code (opt)
                  </label>
                  <input
                    id="reg-emp-code"
                    type="text"
                    value={regEmployeeCode}
                    onChange={(e) => setRegEmployeeCode(e.target.value)}
                    placeholder="Auto (EMP-XXXX)"
                    className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink focus:border-royal focus:bg-surface focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-contact"
                    className="block text-sm font-bold text-ink"
                  >
                    Phone (optional)
                  </label>
                  <input
                    id="reg-contact"
                    type="tel"
                    value={regContactNumber}
                    onChange={(e) => setRegContactNumber(e.target.value)}
                    placeholder="0917..."
                    className="mt-1 h-[46px] w-full rounded-input border border-border bg-bg px-3.5 text-sm text-ink focus:border-royal focus:bg-surface focus:outline-none"
                  />
                </div>
              </div>
            )}

            {loginError && (
              <p
                role="alert"
                className="rounded-input bg-error-bg px-4 py-3 text-sm font-semibold text-error-fg"
              >
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loginBusy || loadingProfile}
              className="h-[50px] w-full rounded-btn bg-royal px-5 text-base font-extrabold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-60"
            >
              {loginBusy || loadingProfile
                ? authScreenMode === 'login'
                  ? 'Loading account...'
                  : 'Submitting registration...'
                : authScreenMode === 'login'
                  ? 'Sign in to mobile app'
                  : 'Register account'}
            </button>

            {authScreenMode === 'login' && (
              <p className="text-xs text-muted">
                Test account:{' '}
                <strong className="text-ink">test@paylo.ph</strong> /{' '}
                <strong className="text-ink">TestPaylo123!</strong> (or{' '}
                <strong className="text-ink">owner@paylo.ph</strong> /{' '}
                <strong className="text-ink">PayloOwner123!</strong>)
              </p>
            )}

            <div className="border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2 text-xs text-muted">
                <span className="truncate font-mono">API: {apiBase}</span>
                <button
                  type="button"
                  onClick={() => setShowServerConfig((prev) => !prev)}
                  className="shrink-0 font-bold text-royal"
                >
                  {showServerConfig ? 'Hide' : 'Server URL'}
                </button>
              </div>
              {showServerConfig && (
                <div className="mt-2.5 flex gap-2">
                  <input
                    type="url"
                    value={apiBaseDraft}
                    onChange={(e) => setApiBaseDraft(e.target.value)}
                    placeholder="http://192.168.20.83:3001/api"
                    className="h-[42px] min-w-0 flex-1 rounded-input border border-border bg-bg px-3 font-mono text-xs text-ink focus:border-royal focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveApiBase}
                    className="h-[42px] shrink-0 rounded-btn bg-navy px-3.5 text-xs font-bold text-white"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
        {feedbackModalElement}
      </div>
    );
  }

  const progressPercent = Math.round((secondsLeft / 30) * 100);

  // Dedicated Full-Screen QR Scanning Page opened by the bottom-center circle button
  if (qrScanPageOpen) {
    return (
      <>
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black text-sm font-bold text-white">
              Opening QR scanner...
            </div>
          }
        >
          <QrScannerPanel
            onClose={() => setQrScanPageOpen(false)}
            onDecoded={handleDecodedQr}
            onError={(text) => showErrorModal('Scanner Error', text)}
            challengeInput={challengeInput}
            onChallengeInputChange={setChallengeInput}
            onApproveManual={() => void handleApproveWebsiteQr()}
            approving={approving}
            approvalStatus={approvalStatus}
          />
        </Suspense>
        {feedbackModalElement}
      </>
    );
  }

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-bg text-ink">
      {/* Deep Navy Header (Paylo PH v2.1) with safe-area-inset-top */}
      <header className="bg-navy px-5 pb-3.5 pt-[max(1rem,env(safe-area-inset-top))] shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold leading-tight tracking-tight text-white">
              Paylo PH
            </h1>
            <p className="text-xs font-medium text-sky-200">
              {empCode} &bull; {branchName}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => {
                setShowNotifications(true);
                if (token) void loadNotifications(token);
              }}
              className="relative flex h-8 w-8 items-center justify-center rounded-btn bg-white/15 text-white transition active:scale-95"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {notifications.filter((n) => !n.isRead).length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-error-fg px-1 text-[10px] font-extrabold text-white">
                  {notifications.filter((n) => !n.isRead).length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleMobileSignOut}
              className="rounded-btn bg-white px-3.5 py-1.5 text-xs font-bold text-navy shadow-sm transition active:scale-95"
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'authenticator' && (
          <div className="space-y-5">
            {/* Hero Deep Navy Card: Live Refreshing 6-Digit TOTP */}
            <section className="rounded-card bg-navy p-[22px] text-white shadow-paylo">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-sky-100">
                  Refreshing shift OTP ({empCode})
                </p>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold tabular-nums text-sky-200">
                  {secondsLeft}s left
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyPin()}
                className="mt-4 flex w-full flex-col items-center rounded-[12px] border border-white/15 bg-white/10 py-5 transition active:scale-[0.98]"
              >
                <span className="text-[40px] font-extrabold leading-[48px] tabular-nums tracking-[0.22em] text-white">
                  {pinCode.slice(0, 3)} {pinCode.slice(3)}
                </span>
                <span className="mt-2 text-xs font-semibold text-sky-200">
                  {copied ? 'Copied to clipboard' : 'Tap code to copy'}
                </span>
              </button>

              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-sky-300 transition-all duration-500"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="mt-3 text-xs leading-5 text-sky-100/85">
                Enter <strong className="text-white">{empCode}</strong> and this
                6-digit code on the website to sign in. Tap the center{' '}
                <strong className="text-white">Scan</strong> button for QR Time
                In / Time Out.
              </p>
            </section>

            {/* Match Website QR or Reference Code */}
            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <h2 className="text-lg font-bold text-ink">
                Match website QR or reference code
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Upload a screenshot of the website QR code, or paste the
                reference code displayed beneath it to approve sign-in.
              </p>

              <div className="mt-4 space-y-3">
                <label className="flex h-[48px] w-full cursor-pointer items-center justify-center rounded-btn border border-dashed border-royal bg-violet-50 px-3 text-center text-sm font-bold text-violet-strong transition active:scale-[0.98]">
                  <span>Upload QR image</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={approving}
                    onChange={(e) => void handleCardImageUpload(e)}
                    className="sr-only"
                  />
                </label>

                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="send"
                  value={challengeInput}
                  onChange={(e) => setChallengeInput(e.target.value)}
                  placeholder="Or paste Reference code from web QR"
                  className="h-[48px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink placeholder:text-muted/75 focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/25"
                />

                <button
                  type="button"
                  disabled={approving}
                  onClick={() => void handleApproveWebsiteQr()}
                  className="h-[48px] w-full rounded-btn bg-royal px-4 text-base font-extrabold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-60"
                >
                  {approving
                    ? 'Matching with Supabase...'
                    : 'Approve web sign-in'}
                </button>
              </div>

              {approvalStatus && (
                <p
                  role={approvalStatus.kind === 'error' ? 'alert' : 'status'}
                  className={`mt-3 rounded-input px-3.5 py-2.5 text-sm font-semibold ${approvalStatus.kind === 'error'
                      ? 'bg-error-bg text-error-fg'
                      : 'bg-paid-bg text-paid-fg'
                    }`}
                >
                  {approvalStatus.text}
                </p>
              )}
            </section>
          </div>
        )}

        {activeTab === 'attendance' && (
          <div className="space-y-4">
            <section className="rounded-card bg-navy px-5 py-4 text-white shadow-paylo">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-sky-200">
                    Philippine Standard Time (Asia/Manila)
                  </p>
                  <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-white">
                    {manilaTimeFormatter.format(now)}
                  </p>
                </div>
                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                  {empCode}
                </span>
              </div>
            </section>

            <Suspense
              fallback={
                <div className="rounded-card border border-border bg-surface p-6 text-center text-sm font-semibold text-muted">
                  Loading shift calendar...
                </div>
              }
            >
              <AttendanceCalendar apiBase={apiBase} token={token} />
            </Suspense>
          </div>
        )}

        {activeTab === 'payslips' && (
          <Suspense
            fallback={
              <div className="rounded-card border border-border bg-surface p-6 text-center text-sm font-semibold text-muted">
                Loading payslips...
              </div>
            }
          >
            <MobilePayslipsPanel apiBase={apiBase} token={token} />
          </Suspense>
        )}
        {activeTab === 'account' && (
          <div className="space-y-4">
            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-ink">Paired account</h2>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {profile.email}
                  </p>
                  <p className="mt-0.5 text-sm text-muted">
                    {empCode} &bull; {branchName}
                  </p>
                </div>
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-strong">
                  {profile.role}
                </span>
              </div>

              <div className="mt-4 border-t border-border pt-4">
                <label
                  htmlFor="account-api-url"
                  className="block text-xs font-bold text-muted"
                >
                  API Server URL
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="account-api-url"
                    type="url"
                    value={apiBaseDraft}
                    onChange={(e) => setApiBaseDraft(e.target.value)}
                    placeholder="http://192.168.20.83:3001/api"
                    className="h-[42px] min-w-0 flex-1 rounded-input border border-border bg-bg px-3 font-mono text-xs text-ink focus:border-royal focus:bg-surface focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveApiBase}
                    className="h-[42px] shrink-0 rounded-btn bg-navy px-3.5 text-xs font-bold text-white"
                  >
                    Save
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleMobileSignOut}
                className="mt-5 h-[48px] w-full rounded-btn bg-error-bg px-4 text-sm font-bold text-error-fg transition active:scale-[0.98]"
              >
                Switch / Log out
              </button>
            </section>
          </div>
        )}
      </main>

      {/* Bottom Tab Bar with Raised Center Circle Royal Blue QR Scan Button */}
      <nav
        aria-label="Mobile navigation"
        className="relative grid grid-cols-5 items-center border-t border-border bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-2px_10px_rgba(13,53,107,0.05)]"
      >
        {(
          [
            ['authenticator', 'OTP'],
            ['attendance', 'Shift'],
          ] as const
        ).map(([tab, label]) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(tab)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-xs font-bold transition active:scale-95 ${isActive ? 'text-royal' : 'text-muted'
                }`}
            >
              <span>{label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-1 w-5 rounded-full bg-royal"
                />
              )}
            </button>
          );
        })}

        {/* Center Circle QR Scan Button */}
        <div className="flex flex-col items-center justify-center">
          <button
            type="button"
            aria-label="Scan QR code"
            onClick={() => {
              setApprovalStatus(null);
              setQrScanPageOpen(true);
            }}
            className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full bg-royal text-white shadow-lg ring-4 ring-bg transition active:scale-95"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-7 w-7"
            >
              <path d="M4 7V5a1 1 0 0 1 1-1h2" />
              <path d="M17 4h2a1 1 0 0 1 1 1v2" />
              <path d="M20 17v2a1 1 0 0 1-1 1h-2" />
              <path d="M7 20H5a1 1 0 0 1-1-1v-2" />
              <rect x="7" y="7" width="3.5" height="3.5" rx="0.5" />
              <rect x="13.5" y="7" width="3.5" height="3.5" rx="0.5" />
              <rect x="7" y="13.5" width="3.5" height="3.5" rx="0.5" />
              <path d="M13.5 13.5h3.5v3.5h-3.5z" />
            </svg>
          </button>
          <span className="mt-0.5 text-[11px] font-bold text-royal">Scan</span>
        </div>

        {(
          [
            ['payslips', 'Payslips'],
            ['account', 'Account'],
          ] as const
        ).map(([tab, label]) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(tab)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-xs font-bold transition active:scale-95 ${isActive ? 'text-royal' : 'text-muted'
                }`}
            >
              <span>{label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-1 w-5 rounded-full bg-royal"
                />
              )}
            </button>
          );
        })}
      </nav>

      {showNotifications && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Notifications"
          onClick={() => setShowNotifications(false)}
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:px-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78dvh] w-full max-w-md overflow-y-auto rounded-t-card border border-border bg-surface p-5 text-ink shadow-2xl sm:rounded-card"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="text-base font-extrabold text-ink">
                Notifications
              </h2>
              <button
                type="button"
                onClick={() => setShowNotifications(false)}
                className="text-xs font-bold text-royal"
              >
                Close
              </button>
            </div>

            {notifications.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">
                No notifications yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleMarkNotificationRead(item.id)}
                    className={`w-full rounded-input border p-3 text-left transition ${item.isRead
                        ? 'border-border bg-bg opacity-80'
                        : 'border-royal bg-violet-50'
                      }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-ink">
                        {item.title}
                      </p>
                      {!item.isRead && (
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-royal" />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted">{item.message}</p>
                    <p className="mt-1 text-[10px] font-semibold text-muted">
                      {manilaDateFormatter.format(new Date(item.createdAt))}{' '}
                      &middot;{' '}
                      {manilaTimeFormatter.format(new Date(item.createdAt))}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {feedbackModalElement}
    </div>
  );
}
