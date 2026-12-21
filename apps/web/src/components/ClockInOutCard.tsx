import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../lib/supabase';
import { AttendanceLogItem, StaffRole } from '../types/auth';

export interface SignedInSession {
  accessToken: string | null;
  employeeCode: string;
  email?: string;
  role?: StaffRole;
  isClockedIn: boolean;
  clockInAt: string | null;
}

interface SignInPageProps {
  onSignedIn: (session: SignedInSession, initialLog?: AttendanceLogItem) => void;
}

interface QrChallengeState {
  tokenId: string;
  qrPayload: string;
  expiresAt: number;
  source: 'api' | 'local-demo';
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';
const QR_DURATION_OPTIONS = [30, 60, 120] as const;
type QrDurationSeconds = (typeof QR_DURATION_OPTIONS)[number];

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const manilaDateFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

function createFallbackChallenge(durationSeconds: number): QrChallengeState {
  const tokenId = crypto.randomUUID().replace(/-/g, '');
  const expiresAt = Date.now() + durationSeconds * 1000;
  return {
    tokenId,
    expiresAt,
    source: 'local-demo',
    qrPayload: `PAYLO-ATT:${tokenId}:${Math.floor(expiresAt / 1000)}:offline`,
  };
}

export function ClockInOutCard({ onSignedIn }: SignInPageProps) {
  const [now, setNow] = useState(() => new Date());
  const [signInMode, setSignInMode] = useState<'staff' | 'admin'>('staff');
  const [employeeCode, setEmployeeCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [justScanned, setJustScanned] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [qrDuration, setQrDuration] = useState<QrDurationSeconds>(60);
  const [qrChallenge, setQrChallenge] = useState<QrChallengeState>(() =>
    createFallbackChallenge(60),
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(60);

  const completeSignIn = useCallback(
    (
      token: string | null,
      code: string,
      isTimedIn: boolean,
      meta?: { email?: string; role?: StaffRole; timeIn?: string | null },
    ) => {
      onSignedIn({
        accessToken: token,
        employeeCode: code || 'STAFF',
        email: meta?.email,
        role: meta?.role,
        isClockedIn: isTimedIn,
        clockInAt: meta?.timeIn ?? null,
      });
    },
    [onSignedIn],
  );

  const requestNewAttendanceQr = useCallback(
    async (durationSeconds: number) => {
      try {
        const res = await fetch(`${API_BASE}/attendance/kiosk-qr`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttlSeconds: durationSeconds }),
        });

        if (!res.ok) {
          throw new Error('Backend Attendance QR endpoint unavailable');
        }

        const data = (await res.json()) as {
          tokenId: string;
          qrPayload: string;
          expiresAt: string;
          ttlSeconds?: number;
        };

        setQrChallenge({
          tokenId: data.tokenId,
          qrPayload: data.qrPayload,
          expiresAt: new Date(data.expiresAt).getTime(),
          source: 'api',
        });
        setSecondsLeft(data.ttlSeconds ?? durationSeconds);
      } catch {
        setQrChallenge(createFallbackChallenge(durationSeconds));
        setSecondsLeft(durationSeconds);
      }
    },
    [],
  );

  useEffect(() => {
    void requestNewAttendanceQr(qrDuration);
  }, [qrDuration, requestNewAttendanceQr]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void requestNewAttendanceQr(qrDuration);
          return qrDuration;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [qrDuration, requestNewAttendanceQr]);

  // Rotate immediately when a staff member scans the Attendance QR on their mobile app
  useEffect(() => {
    if (qrChallenge.source !== 'api') {
      return;
    }

    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/attendance/kiosk-qr/${qrChallenge.tokenId}`,
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          status: 'ACTIVE' | 'CONSUMED' | 'EXPIRED';
          consumed: boolean;
        };

        if (data.consumed && !cancelled) {
          setJustScanned(true);
          window.setTimeout(() => setJustScanned(false), 3000);
          void requestNewAttendanceQr(qrDuration);
        }
      } catch {
        // Ignore transient network errors while polling
      }
    };

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void pollOnce();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [qrChallenge.tokenId, qrChallenge.source, qrDuration, requestNewAttendanceQr]);

  const handlePinSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!employeeCode.trim()) {
      setError(
        signInMode === 'admin'
          ? 'Please enter your Admin code (e.g. ADM-001).'
          : 'Please enter your employee code (e.g. EMP-001).',
      );
      return;
    }

    if (
      signInMode === 'admin'
        ? !/^\d{4,6}$/.test(totpCode.trim())
        : !/^\d{6}$/.test(totpCode.trim())
    ) {
      setError(
        signInMode === 'admin'
          ? 'Please enter your 4–6 digit Admin PIN (e.g. 102030).'
          : 'Please enter the 6-digit refreshing PIN shown in your mobile companion app.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        signInMode === 'admin'
          ? `${API_BASE}/auth/admin-pin-login`
          : `${API_BASE}/auth/pin-login`;

      const payload =
        signInMode === 'admin'
          ? {
              adminCode: employeeCode.trim(),
              pin: totpCode.trim(),
            }
          : {
              employeeCode: employeeCode.trim(),
              totpCode: totpCode.trim(),
              autoClockIn: false,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          accessToken?: string;
          user?: {
            email?: string;
            role?: StaffRole;
            employee?: { employeeCode?: string };
          };
          attendance?: {
            isTimedIn?: boolean;
            timeIn?: string | null;
          };
        };
        completeSignIn(
          data.accessToken ?? null,
          data.user?.employee?.employeeCode ?? employeeCode.trim(),
          Boolean(data.attendance?.isTimedIn),
          {
            email: data.user?.email,
            role: data.user?.role,
            timeIn: data.attendance?.timeIn ?? null,
          },
        );
        return;
      }

      if (res.status === 401 || res.status === 400) {
        const errBody = (await res.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        const msg = Array.isArray(errBody?.message)
          ? errBody?.message.join(', ')
          : errBody?.message;
        setError(msg ?? 'Invalid employee code or expired refreshing PIN.');
        return;
      }

      setError(
        `Authentication server returned an error (HTTP ${res.status}). Make sure the API server is running.`,
      );
    } catch {
      setError(
        'Cannot reach the authentication API server. Make sure `npm run dev:api` is running.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((secondsLeft / qrDuration) * 100)),
  );

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      {/* Left Half: Paylo Deep Navy Brand, Live PST Clock & Scannable Website QR */}
      <section className="flex flex-col justify-between bg-navy px-8 py-12 text-white sm:px-14 lg:px-16 lg:py-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-violet text-xl font-extrabold text-violet-ink"
              aria-hidden="true"
            >
              P
            </div>
            <div>
              <p className="text-xl font-extrabold leading-tight tracking-tight text-white">
                Paylo
              </p>
              <p className="text-base text-white/75">
                Payroll &amp; basic accounting
              </p>
            </div>
          </div>

          <span className="inline-flex items-center rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold text-white">
            {isSupabaseConfigured ? 'Supabase Realtime ready' : 'Local demo mode'}
          </span>
        </div>

        <div className="my-12 flex flex-col items-center text-center">
          <p className="text-base font-semibold text-violet">
            Philippine Standard Time (Asia/Manila)
          </p>
          <p className="mt-2 text-5xl font-extrabold tabular-nums tracking-tight text-white xl:text-6xl">
            {manilaTimeFormatter.format(now)}
          </p>
          <p className="mt-2 text-lg text-white/80">
            {manilaDateFormatter.format(now)}
          </p>

          <div className="mt-10 flex w-full max-w-sm flex-col items-center rounded-card bg-surface p-7 text-ink shadow-paylo">
            <p className="text-base font-bold text-ink">
              Scan with mobile app to Time In / Time Out
            </p>
            <p className="mt-1 text-xs text-muted">
              1st scan of the day = Time In &middot; 2nd scan = Time Out
            </p>
            {justScanned && (
              <p className="mt-3 w-full rounded-input bg-paid-bg px-3 py-2 text-xs font-bold text-paid-fg">
                Attendance QR scanned! Generated fresh code.
              </p>
            )}
            <div className="mt-4 rounded-xl bg-white p-2">
              <QRCodeSVG
                value={qrChallenge.qrPayload}
                size={240}
                level="M"
                marginSize={4}
                bgColor="#FFFFFF"
                fgColor="#000000"
              />
            </div>

            {/* Attendance QR Payload with 1-click Copy */}
            <div className="mt-4 flex w-full items-center justify-between gap-2 rounded-input border border-border bg-bg px-3.5 py-2.5 text-left">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-muted">
                  Attendance QR (
                  {qrChallenge.source === 'api' ? 'Live' : 'Offline'})
                </p>
                <p className="truncate font-mono text-sm font-bold text-ink">
                  {qrChallenge.qrPayload}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(qrChallenge.qrPayload)
                    .then(() => {
                      setCopiedChallenge(true);
                      window.setTimeout(() => setCopiedChallenge(false), 1500);
                    })
                    .catch(() => undefined);
                }}
                className="shrink-0 rounded-[8px] border border-border bg-surface px-3 py-1.5 text-sm font-bold text-royal transition hover:bg-paid-bg"
              >
                {copiedChallenge ? 'Copied' : 'Copy'}
              </button>
            </div>

            {/* Smooth QR Refresh Duration Progress Bar */}
            <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-bg">
              <div
                className="h-full rounded-full bg-violet-strong transition-all duration-700 ease-linear"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-4 flex w-full items-center justify-between gap-4 text-base text-ink">
              <span className="tabular-nums">
                Refreshes in <strong>{secondsLeft}s</strong> / {qrDuration}s
              </span>
              <button
                type="button"
                onClick={() => void requestNewAttendanceQr(qrDuration)}
                className="font-bold text-royal underline-offset-4 hover:underline"
              >
                Refresh now
              </button>
            </div>

            <div className="mt-4 flex w-full items-center justify-between border-t border-border pt-4 text-base text-muted">
              <span className="font-semibold">QR duration</span>
              <div
                role="group"
                aria-label="QR refresh duration"
                className="inline-flex rounded-input border border-border bg-bg p-1"
              >
                {QR_DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setQrDuration(opt);
                    }}
                    className={`rounded-[8px] px-3 py-1 text-sm font-bold transition ${
                      qrDuration === opt
                        ? 'bg-navy text-white'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt}s
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="text-center text-base text-white/75 lg:text-left">
          Sign-in and log-out are decoupled from attendance. Use the rotating
          Attendance QR code to Time In and Time Out.
        </p>
      </section>

      {/* Right Half: Full-Height Spacious Refreshing PIN Sign-In Form */}
      <section className="flex flex-col justify-center bg-surface px-8 py-12 sm:px-14 lg:px-20 lg:py-16">
        <div className="mx-auto w-full max-w-xl">
          <div className="mb-5 inline-flex rounded-input border border-border bg-bg p-1">
            <button
              type="button"
              onClick={() => {
                setSignInMode('staff');
                setError(null);
              }}
              className={`rounded-[8px] px-4 py-2 text-sm font-bold transition ${
                signInMode === 'staff'
                  ? 'bg-navy text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Staff Sign-In
            </button>
            <button
              type="button"
              onClick={() => {
                setSignInMode('admin');
                setEmployeeCode('ADM-001');
                setTotpCode('');
                setError(null);
              }}
              className={`rounded-[8px] px-4 py-2 text-sm font-bold transition ${
                signInMode === 'admin'
                  ? 'bg-navy text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Admin Portal (PIN)
            </button>
          </div>

          <p className="text-base font-bold text-royal">
            {signInMode === 'admin'
              ? 'Admin Console Sign-In'
              : 'Passwordless staff sign-in'}
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            {signInMode === 'admin'
              ? 'Sign in to Admin Portal'
              : 'Sign in to Paylo'}
          </h1>
          <p className="mt-3 text-lg leading-relaxed text-muted">
            {signInMode === 'admin'
              ? 'Enter your Admin code (e.g. ADM-001) and static Admin PIN to manage active staff, attendance records, and custom policies.'
              : 'No email or password needed. Scan the QR code on the left with your Paylo mobile app, or enter your employee code and 6-digit refreshing PIN below.'}
          </p>

          <form
            onSubmit={(e) => void handlePinSignIn(e)}
            className="mt-10 space-y-6"
          >
            <div>
              <label
                htmlFor="staff-emp-code"
                className="block text-base font-bold text-ink"
              >
                {signInMode === 'admin' ? 'Admin code' : 'Employee code'}
              </label>
              <input
                id="staff-emp-code"
                type="text"
                autoComplete="username"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder={
                  signInMode === 'admin' ? 'e.g. ADM-001' : 'e.g. EMP-001'
                }
                className="mt-2 w-full rounded-input border border-border bg-bg px-4 py-3.5 text-lg text-ink placeholder:text-muted/70 focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
              />
            </div>

            <div>
              <label
                htmlFor="refreshing-pin"
                className="block text-base font-bold text-ink"
              >
                {signInMode === 'admin'
                  ? 'Admin PIN'
                  : '6-digit refreshing PIN (from mobile app)'}
              </label>
              <input
                id="refreshing-pin"
                type={signInMode === 'admin' ? 'password' : 'text'}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder={signInMode === 'admin' ? '102030' : '000000'}
                className="mt-2 w-full rounded-input border border-border bg-bg px-4 py-4 text-2xl font-bold tabular-nums tracking-[0.35em] text-ink placeholder:tracking-[0.35em] placeholder:text-muted/60 focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
              />
              <p className="mt-2 text-base text-muted">
                {signInMode === 'admin'
                  ? 'Uses your configured Admin PIN (default seed: ADM-001 / 102030).'
                  : 'Codes rotate every 30 seconds and are single-use per account.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-input bg-error-bg px-4 py-3.5 text-base font-semibold text-error-fg"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-btn bg-violet px-6 py-4 text-lg font-extrabold text-violet-ink shadow-paylo transition hover:brightness-95 focus:outline-none focus:ring-[3px] focus:ring-royal/40 disabled:opacity-60"
            >
              {submitting ? 'Verifying PIN...' : 'Sign in'}
            </button>
          </form>

          <p className="mt-8 text-base leading-relaxed text-muted">
            All five staff roles (Owner, Accountant, Payroll Officer, Branch
            Manager, and Employee) use this shift sign-in. Accounts and QR
            challenges are backed by Supabase PostgreSQL with Row Level
            Security.
          </p>
        </div>
      </section>
    </div>
  );
}
