import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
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
  challengeId: string;
  qrPayload: string;
  expiresAt: number;
  source: 'supabase' | 'local-demo';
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

function createFallbackChallenge(
  _autoClockIn: boolean,
  durationSeconds: number,
): QrChallengeState {
  const challengeId = crypto.randomUUID().replace(/-/g, '');
  const expiresAt = Date.now() + durationSeconds * 1000;
  return {
    challengeId,
    expiresAt,
    source: 'local-demo',
    qrPayload: `PAYLO:${challengeId}`,
  };
}

export function ClockInOutCard({ onSignedIn }: SignInPageProps) {
  const [now, setNow] = useState(() => new Date());
  const [viewOnlyOffShift, setViewOnlyOffShift] = useState(false);
  const [employeeCode, setEmployeeCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [qrDuration, setQrDuration] = useState<QrDurationSeconds>(60);
  const [qrChallenge, setQrChallenge] = useState<QrChallengeState>(() =>
    createFallbackChallenge(true, 60),
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(60);

  const completeSignIn = useCallback(
    (
      token: string | null,
      code: string,
      autoClockedIn: boolean,
      meta?: { email?: string; role?: StaffRole },
    ) => {
      const timestamp = new Date().toISOString();
      const log: AttendanceLogItem | undefined = autoClockedIn
        ? {
            id: crypto.randomUUID(),
            eventType: 'CLOCK_IN',
            occurredAt: timestamp,
          }
        : undefined;

      onSignedIn(
        {
          accessToken: token,
          employeeCode: code || 'STAFF',
          email: meta?.email,
          role: meta?.role,
          isClockedIn: autoClockedIn,
          clockInAt: autoClockedIn ? timestamp : null,
        },
        log,
      );
    },
    [onSignedIn],
  );

  const requestNewQrChallenge = useCallback(
    async (offShift: boolean, durationSeconds: number) => {
      try {
        const res = await fetch(`${API_BASE}/auth/qr-challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            autoClockIn: !offShift,
            ttlSeconds: durationSeconds,
          }),
        });

        if (!res.ok) {
          throw new Error('Backend QR endpoint unavailable');
        }

        const data = (await res.json()) as {
          challengeId: string;
          qrPayload: string;
          expiresAt: string;
          ttlSeconds?: number;
        };

        setQrChallenge({
          challengeId: data.challengeId,
          qrPayload: data.qrPayload,
          expiresAt: new Date(data.expiresAt).getTime(),
          source: 'supabase',
        });
        setSecondsLeft(data.ttlSeconds ?? durationSeconds);
      } catch {
        setQrChallenge(createFallbackChallenge(!offShift, durationSeconds));
        setSecondsLeft(durationSeconds);
      }
    },
    [],
  );

  useEffect(() => {
    void requestNewQrChallenge(viewOnlyOffShift, qrDuration);
  }, [viewOnlyOffShift, qrDuration, requestNewQrChallenge]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void requestNewQrChallenge(viewOnlyOffShift, qrDuration);
          return qrDuration;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [viewOnlyOffShift, qrDuration, requestNewQrChallenge]);

  // Listen for instant Supabase Realtime approval + polling fallback
  useEffect(() => {
    if (qrChallenge.source !== 'supabase') {
      return;
    }

    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/auth/qr-challenge/${qrChallenge.challengeId}`,
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          status: 'PENDING' | 'APPROVED' | 'EXPIRED';
          accessToken?: string;
          user?: {
            email?: string;
            role?: StaffRole;
            employee?: { employeeCode?: string };
          };
          attendance?: { autoClockInApplied?: boolean };
        };

        if (data.status === 'APPROVED' && !cancelled) {
          completeSignIn(
            data.accessToken ?? null,
            data.user?.employee?.employeeCode ?? 'STAFF',
            !viewOnlyOffShift || Boolean(data.attendance?.autoClockInApplied),
            {
              email: data.user?.email,
              role: data.user?.role,
            },
          );
        }
      } catch {
        // Ignore transient network errors while polling
      }
    };

    const pollTimer = window.setInterval(() => {
      void pollOnce();
    }, 1500);

    const channel = supabase
      ? supabase
          .channel(`qr-challenge-${qrChallenge.challengeId}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'qr_login_challenges',
              filter: `challengeId=eq.${qrChallenge.challengeId}`,
            },
            (payload) => {
              const nextStatus = (payload.new as { status?: string })?.status;
              if (nextStatus === 'APPROVED') {
                void pollOnce();
              }
            },
          )
          .subscribe()
      : null;

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      if (channel && supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [
    qrChallenge.challengeId,
    qrChallenge.source,
    viewOnlyOffShift,
    completeSignIn,
  ]);

  const handlePinSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!employeeCode.trim()) {
      setError('Please enter your employee code (e.g. EMP-001).');
      return;
    }

    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError(
        'Please enter the 6-digit refreshing PIN shown in your mobile companion app.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/auth/pin-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeCode: employeeCode.trim(),
          totpCode: totpCode.trim(),
          autoClockIn: !viewOnlyOffShift,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          accessToken?: string;
          user?: {
            email?: string;
            role?: StaffRole;
            employee?: { employeeCode?: string };
          };
          attendance?: { autoClockInApplied?: boolean };
        };
        completeSignIn(
          data.accessToken ?? null,
          data.user?.employee?.employeeCode ?? employeeCode.trim(),
          !viewOnlyOffShift || Boolean(data.attendance?.autoClockInApplied),
          {
            email: data.user?.email,
            role: data.user?.role,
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
              Scan with mobile app to sign in
            </p>
            <div className="mt-4 rounded-xl bg-white p-2">
              <QRCodeSVG
                value={qrChallenge.qrPayload}
                size={240}
                level="L"
                marginSize={4}
                bgColor="#FFFFFF"
                fgColor="#000000"
              />
            </div>

            {/* Reference Code (Challenge ID) with 1-click Copy */}
            <div className="mt-4 flex w-full items-center justify-between gap-2 rounded-input border border-border bg-bg px-3.5 py-2.5 text-left">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-muted">
                  Reference code (
                  {qrChallenge.source === 'supabase' ? 'Supabase' : 'Demo'})
                </p>
                <p className="truncate font-mono text-sm font-bold text-ink">
                  {qrChallenge.challengeId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(qrChallenge.challengeId)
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
                onClick={() =>
                  void requestNewQrChallenge(viewOnlyOffShift, qrDuration)
                }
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
          Signing in starts your shift automatically. Logging out clocks you out
          automatically.
        </p>
      </section>

      {/* Right Half: Full-Height Spacious Refreshing PIN Sign-In Form */}
      <section className="flex flex-col justify-center bg-surface px-8 py-12 sm:px-14 lg:px-20 lg:py-16">
        <div className="mx-auto w-full max-w-xl">
          <p className="text-base font-bold text-royal">
            Passwordless staff sign-in
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            Sign in and start shift
          </h1>
          <p className="mt-3 text-lg leading-relaxed text-muted">
            No email or password needed. Scan the QR code on the left with your
            Paylo mobile app, or enter your employee code and 6-digit refreshing
            PIN below.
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
                Employee code
              </label>
              <input
                id="staff-emp-code"
                type="text"
                autoComplete="username"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="e.g. EMP-001"
                className="mt-2 w-full rounded-input border border-border bg-bg px-4 py-3.5 text-lg text-ink placeholder:text-muted/70 focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
              />
            </div>

            <div>
              <label
                htmlFor="refreshing-pin"
                className="block text-base font-bold text-ink"
              >
                6-digit refreshing PIN (from mobile app)
              </label>
              <input
                id="refreshing-pin"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="000000"
                className="mt-2 w-full rounded-input border border-border bg-bg px-4 py-4 text-2xl font-bold tabular-nums tracking-[0.35em] text-ink placeholder:tracking-[0.35em] placeholder:text-muted/60 focus:border-royal focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-royal/30"
              />
              <p className="mt-2 text-base text-muted">
                Codes rotate every 30 seconds and are single-use per account.
              </p>
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-input border border-border bg-bg px-4 py-3.5 text-base font-semibold text-ink">
              <input
                type="checkbox"
                checked={viewOnlyOffShift}
                onChange={(e) => {
                  setViewOnlyOffShift(e.target.checked);
                }}
                className="h-5 w-5 rounded border-border text-royal focus:ring-royal"
              />
              Off-shift view only (sign in without clocking in)
            </label>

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
              {submitting
                ? 'Verifying PIN...'
                : viewOnlyOffShift
                  ? 'Sign in (view only)'
                  : 'Sign in and clock in'}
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
