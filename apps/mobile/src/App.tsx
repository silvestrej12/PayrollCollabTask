import { useCallback, useEffect, useState } from 'react';
import { AttendanceCalendar } from './components/AttendanceCalendar';
import {
  decodeQrFromImageFile,
  QrScannerPanel,
} from './components/QrScannerPanel';
import { isSupabaseConfigured } from './lib/supabase';
import {
  generateBrowserTotp,
  getSecondsRemainingInWindow,
} from './lib/totp';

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

const DEFAULT_API_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api'
).replace(/\/+$/, '');
const TOKEN_STORAGE_KEY = 'payroll_mobile_token';
const API_BASE_STORAGE_KEY = 'payroll_mobile_api_base';
const DEVICE_ID_STORAGE_KEY = 'payroll_mobile_device_id';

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

export function App() {
  const [apiBase, setApiBase] = useState<string>(() => {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    return saved ? normalizeApiBase(saved) : DEFAULT_API_BASE;
  });
  const [apiBaseDraft, setApiBaseDraft] = useState<string>(() => {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    return saved ? normalizeApiBase(saved) : DEFAULT_API_BASE;
  });
  const [showServerConfig, setShowServerConfig] = useState(false);

  const [token, setToken] = useState<string | null>(() =>
    window.localStorage.getItem(TOKEN_STORAGE_KEY),
  );
  const [profile, setProfile] = useState<MobileProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState<boolean>(() =>
    Boolean(window.localStorage.getItem(TOKEN_STORAGE_KEY)),
  );

  // Mobile account login form state
  const [email, setEmail] = useState('owner@paylo.ph');
  const [password, setPassword] = useState('');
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
          setToken(null);
          setProfile(null);
          return;
        }

        const data = (await res.json()) as MobileProfile;
        setProfile(data);
      } catch {
        setLoginError(
          `Cannot reach API server at ${apiBase}. Make sure your phone and PC are on the same Wi-Fi and \`npm run dev:api\` is running.`,
        );
      } finally {
        setLoadingProfile(false);
      }
    },
    [apiBase],
  );

  useEffect(() => {
    if (token) {
      void loadMobileProfile(token);
    }
  }, [token, loadMobileProfile]);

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
      void refresh();
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(timer);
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
        setLoginError(msg ?? 'Invalid email or password.');
        return;
      }

      const data = (await res.json()) as { accessToken: string };
      window.localStorage.setItem(TOKEN_STORAGE_KEY, data.accessToken);
      setToken(data.accessToken);
      setPassword('');
    } catch {
      setLoginError(
        `Cannot reach API server at ${apiBase}. Check Wi-Fi and tap "Server URL" below if your PC IP changed.`,
      );
    } finally {
      setLoginBusy(false);
    }
  };

  const handleMobileSignOut = () => {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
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
      setApprovalStatus({
        kind: 'error',
        text: 'Sign in to your mobile account first.',
      });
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
      setApprovalStatus({
        kind: 'error',
        text: msg ?? 'QR reference code not found or expired.',
      });
    } catch {
      setApprovalStatus({
        kind: 'error',
        text: `Could not connect to API server at ${apiBase}.`,
      });
    } finally {
      setApproving(false);
    }
  };

  const handleApproveWebsiteQr = async () => {
    const challengeId = extractChallengeId(challengeInput);
    if (!challengeId) {
      setApprovalStatus({
        kind: 'error',
        text: 'Paste the reference code from the website or upload a QR image first.',
      });
      return;
    }
    await approveChallengeById(challengeId);
  };

  const submitAttendanceQrScan = async (qrPayload: string) => {
    if (!token) {
      setApprovalStatus({
        kind: 'error',
        text: 'Sign in to your mobile account first.',
      });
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
        action?: 'CLOCK_IN' | 'CLOCK_OUT';
        evaluation?: { isEarlyOut?: boolean };
        message?: string | string[];
      } | null;

      if (res.ok && body) {
        if (body.ignored) {
          setApprovalStatus({
            kind: 'ok',
            text: `Duplicate scan ignored (within ${body.cooldownMinutes ?? 3}-minute cooldown).`,
          });
        } else if (body.action === 'CLOCK_IN') {
          setApprovalStatus({
            kind: 'ok',
            text: 'Time In recorded via QR scan.',
          });
        } else {
          setApprovalStatus({
            kind: 'ok',
            text: body.evaluation?.isEarlyOut
              ? 'Time Out recorded (flagged as early out — pending supervisor review).'
              : 'Time Out recorded via QR scan.',
          });
        }
        setChallengeInput('');
        setQrScanPageOpen(false);
        return;
      }

      const msg = Array.isArray(body?.message)
        ? body.message.join(', ')
        : body?.message;
      setApprovalStatus({
        kind: 'error',
        text: msg ?? 'Attendance QR code is invalid, expired, or already used.',
      });
    } catch {
      setApprovalStatus({
        kind: 'error',
        text: `Could not connect to API server at ${apiBase}.`,
      });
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
      setApprovalStatus({
        kind: 'error',
        text: 'Scanned QR is not a valid Paylo code.',
      });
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
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setApprovalStatus({
          kind: 'error',
          text: 'No QR code found in that image. Try cropping closer to the QR square or pasting the Reference code.',
        });
        return;
      }
      handleDecodedQr(decoded);
    } catch {
      setApprovalStatus({
        kind: 'error',
        text: 'Could not decode that image. Try a clear PNG/JPG screenshot or paste the Reference code.',
      });
    }
  };

  // Mobile Account Sign-In Screen (fetches real per-account TOTP secret from Supabase)
  if (!token || !profile) {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center bg-navy px-6 py-10 text-white">
        <div className="flex items-center gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-violet text-xl font-extrabold text-violet-ink"
            aria-hidden="true"
          >
            P
          </div>
          <div>
            <h1 className="text-xl font-extrabold leading-tight text-white">
              Paylo mobile companion
            </h1>
            <p className="text-sm text-white/75">
              {isSupabaseConfigured ? 'Supabase connected' : 'Local API mode'}
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleMobileSignIn(e)}
          className="mt-8 space-y-5 rounded-card bg-surface p-6 text-ink shadow-paylo"
        >
          <div>
            <h2 className="text-xl font-extrabold text-ink">
              Sign in to pair your device
            </h2>
            <p className="mt-1 text-base text-muted">
              Sign in once to load your account&apos;s refreshing 6-digit OTP
              and approve website QR logins.
            </p>
          </div>

          <div>
            <label
              htmlFor="mobile-email"
              className="block text-base font-bold text-ink"
            >
              Staff email
            </label>
            <input
              id="mobile-email"
              type="email"
              autoCapitalize="none"
              autoCorrect="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@paylo.ph"
              className="mt-1.5 h-[48px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
            />
          </div>

          <div>
            <label
              htmlFor="mobile-password"
              className="block text-base font-bold text-ink"
            >
              Password
            </label>
            <input
              id="mobile-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your account password"
              className="mt-1.5 h-[48px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
            />
          </div>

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
            className="h-[50px] w-full rounded-btn bg-violet px-5 text-base font-extrabold text-violet-ink transition active:scale-[0.98] disabled:opacity-60"
          >
            {loginBusy || loadingProfile
              ? 'Loading account...'
              : 'Sign in to mobile app'}
          </button>

          <p className="text-sm text-muted">
            Test account: <strong>test@paylo.ph</strong> /{' '}
            <strong>TestPaylo123!</strong> (or <strong>owner@paylo.ph</strong> /{' '}
            <strong>PayloOwner123!</strong>)
          </p>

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
    );
  }

  const progressPercent = Math.round((secondsLeft / 30) * 100);
  const empCode = profile.employee?.employeeCode ?? 'STAFF';
  const branchName = profile.homeBranch?.name ?? 'Main branch';

  // Dedicated Full-Screen QR Scanning Page opened by the bottom-center circle button
  if (qrScanPageOpen) {
    return (
      <QrScannerPanel
        onClose={() => setQrScanPageOpen(false)}
        onDecoded={handleDecodedQr}
        onError={(text) => setApprovalStatus({ kind: 'error', text })}
        challengeInput={challengeInput}
        onChallengeInputChange={setChallengeInput}
        onApproveManual={() => void handleApproveWebsiteQr()}
        approving={approving}
        approvalStatus={approvalStatus}
      />
    );
  }

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-bg text-ink">
      {/* Header with Navy structure & safe-area-inset-top */}
      <header className="border-b border-border bg-navy px-5 pb-3.5 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-violet text-base font-extrabold text-violet-ink"
              aria-hidden="true"
            >
              P
            </div>
            <div>
              <p className="text-sm font-semibold text-white/80">
                {empCode} &bull; {branchName}
              </p>
              <h1 className="text-base font-extrabold leading-tight text-white">
                Paylo companion
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleMobileSignOut}
            className="rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-bold text-white transition active:scale-95"
          >
            Switch
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'authenticator' && (
          <div className="space-y-5">
            {/* Hero Navy Card: Live Refreshing 6-Digit TOTP from Supabase account */}
            <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold text-white/90">
                  Refreshing shift OTP ({empCode})
                </p>
                <span className="text-sm font-bold tabular-nums text-violet">
                  {secondsLeft}s left
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyPin()}
                className="mt-4 flex w-full flex-col items-center rounded-[12px] bg-bg/70 py-5 transition active:scale-[0.98]"
              >
                <span className="text-[40px] font-extrabold leading-[48px] tabular-nums tracking-[0.22em] text-white">
                  {pinCode.slice(0, 3)} {pinCode.slice(3)}
                </span>
                <span className="mt-2 text-sm font-medium text-muted">
                  {copied ? 'Copied to clipboard' : 'Tap code to copy'}
                </span>
              </button>

              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-violet transition-all duration-500"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="mt-3 text-sm leading-6 text-white/80">
                Matches your account&apos;s Supabase OTP secret. Enter{' '}
                <strong>{empCode}</strong> and this 6-digit code on the website
                to sign in. Use the Scan button for QR Time In / Time Out.
              </p>
            </section>

            {/* Match Website QR or Reference Code (Upload QR Image or Paste Reference Code) */}
            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <h2 className="text-lg font-bold text-ink">
                Match website QR or reference code
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Upload a screenshot of the website QR code, or paste the
                reference code displayed beneath it to approve sign-in via
                Supabase.
              </p>

              <div className="mt-4 space-y-3">
                <label className="flex h-[48px] w-full cursor-pointer items-center justify-center rounded-btn border border-dashed border-royal bg-paid-bg/70 px-3 text-center text-sm font-bold text-royal transition active:scale-[0.98]">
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
                  className="h-[48px] w-full rounded-input border border-border bg-bg px-4 text-base text-ink placeholder:text-muted/70 focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
                />

                <button
                  type="button"
                  disabled={approving}
                  onClick={() => void handleApproveWebsiteQr()}
                  className="h-[48px] w-full rounded-btn bg-violet px-4 text-base font-extrabold text-violet-ink transition active:scale-[0.98] disabled:opacity-60"
                >
                  {approving
                    ? 'Matching with Supabase...'
                    : 'Approve web sign-in'}
                </button>
              </div>

              {approvalStatus && (
                <p
                  role={approvalStatus.kind === 'error' ? 'alert' : 'status'}
                  className={`mt-3 rounded-input px-3.5 py-2.5 text-sm font-semibold ${
                    approvalStatus.kind === 'error'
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
            <section className="rounded-card border border-border bg-navy px-5 py-4 text-white shadow-paylo">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white/75">
                    Philippine Standard Time (Asia/Manila)
                  </p>
                  <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-white">
                    {manilaTimeFormatter.format(now)}
                  </p>
                </div>
                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-violet">
                  {empCode}
                </span>
              </div>
            </section>

            <AttendanceCalendar apiBase={apiBase} token={token} />
          </div>
        )}

        {activeTab === 'payslips' && (
          <div className="space-y-4">
            <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white/80">
                  Latest net pay
                </span>
                <span className="rounded-full bg-paid-bg px-3 py-0.5 text-xs font-bold text-paid-fg">
                  Paid
                </span>
              </div>
              <p className="mt-2 text-[36px] font-extrabold leading-[44px] tabular-nums text-white">
                ₱18,450.00
              </p>
              <p className="mt-1 text-sm text-white/75">
                Dec 1 – 15, 2026 &middot; Semi-monthly
              </p>
              <button
                type="button"
                className="mt-4 h-[48px] w-full rounded-btn bg-violet px-4 text-base font-bold text-violet-ink transition active:scale-[0.98]"
              >
                Download payslip
              </button>
            </section>

            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <h2 className="text-lg font-bold text-ink">Personal payslips</h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Semi-monthly payslips with exact centavo breakdowns (SSS,
                PhilHealth, Pag-IBIG, and BIR withholding tax) appear here once
                finalized by the Accountant.
              </p>
            </section>
          </div>
        )}
        {activeTab === 'account' && (
          <div className="space-y-4">
            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <h2 className="text-lg font-bold text-ink">Paired account</h2>
              <p className="mt-1 text-sm text-muted">
                <strong>{profile.email}</strong> &bull; {profile.role}
              </p>
              <p className="mt-1 text-sm text-muted">
                {empCode} &bull; {branchName}
              </p>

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
              </div>

              <button
                type="button"
                onClick={handleMobileSignOut}
                className="mt-5 h-[48px] w-full rounded-btn bg-error-bg px-4 text-sm font-bold text-error-fg transition active:scale-[0.98]"
              >
                Switch / Sign out
              </button>
            </section>
          </div>
        )}
      </main>

      {/* Bottom Tab Bar with Raised Center Circle QR Scan Button */}
      <nav
        aria-label="Mobile navigation"
        className="relative grid grid-cols-5 items-center border-t border-border bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5"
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
              onClick={() => setActiveTab(tab)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-xs font-semibold transition active:scale-95 ${
                isActive ? 'text-violet' : 'text-muted'
              }`}
            >
              <span>{label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-1 w-5 rounded-full bg-violet"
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
            className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full bg-violet text-violet-ink shadow-paylo ring-4 ring-bg transition active:scale-95"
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
          <span className="mt-0.5 text-[11px] font-bold text-violet">Scan</span>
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
              onClick={() => setActiveTab(tab)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-xs font-semibold transition active:scale-95 ${
                isActive ? 'text-violet' : 'text-muted'
              }`}
            >
              <span>{label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="mt-1 h-1 w-5 rounded-full bg-violet"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
