import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { AttendanceLogItem } from '../types/auth';

export interface SignedInSession {
  accessToken: string | null;
  employeeCode: string;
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
const QR_TTL_SECONDS = 60;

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

function createFallbackChallenge(autoClockIn: boolean): QrChallengeState {
  const challengeId = crypto.randomUUID().replace(/-/g, '');
  const expiresAt = Date.now() + QR_TTL_SECONDS * 1000;
  return {
    challengeId,
    expiresAt,
    source: 'local-demo',
    qrPayload: JSON.stringify({
      type: 'PAYROLL_WEB_LOGIN',
      challengeId,
      autoClockIn,
      expiresAt,
    }),
  };
}

export function ClockInOutCard({ onSignedIn }: SignInPageProps) {
  const [now, setNow] = useState(() => new Date());
  const [viewOnlyOffShift, setViewOnlyOffShift] = useState(false);
  const [employeeCode, setEmployeeCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [qrChallenge, setQrChallenge] = useState<QrChallengeState>(() =>
    createFallbackChallenge(true),
  );
  const [secondsLeft, setSecondsLeft] = useState(QR_TTL_SECONDS);

  const completeSignIn = useCallback(
    (token: string | null, code: string, autoClockedIn: boolean) => {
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
          isClockedIn: autoClockedIn,
          clockInAt: autoClockedIn ? timestamp : null,
        },
        log,
      );
    },
    [onSignedIn],
  );

  const requestNewQrChallenge = useCallback(
    async (offShift = viewOnlyOffShift) => {
      try {
        const res = await fetch(`${API_BASE}/auth/qr-challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ autoClockIn: !offShift }),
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
        setSecondsLeft(data.ttlSeconds ?? QR_TTL_SECONDS);
      } catch {
        setQrChallenge(createFallbackChallenge(!offShift));
        setSecondsLeft(QR_TTL_SECONDS);
      }
    },
    [viewOnlyOffShift],
  );

  useEffect(() => {
    void requestNewQrChallenge(false);
  }, [requestNewQrChallenge]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void requestNewQrChallenge(viewOnlyOffShift);
          return QR_TTL_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [viewOnlyOffShift, requestNewQrChallenge]);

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
          user?: { employee?: { employeeCode?: string } };
          attendance?: { autoClockInApplied?: boolean };
        };

        if (data.status === 'APPROVED' && !cancelled) {
          completeSignIn(
            data.accessToken ?? null,
            data.user?.employee?.employeeCode ?? 'STAFF',
            Boolean(data.attendance?.autoClockInApplied ?? !viewOnlyOffShift),
          );
        }
      } catch {
        // Ignore transient network errors while polling
      }
    };

    const pollTimer = window.setInterval(() => {
      void pollOnce();
    }, 2500);

    const channel = supabase
      ? supabase
          .channel(`qr-challenge-${qrChallenge.challengeId}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'qr_login_challenges',
              filter: `challenge_id=eq.${qrChallenge.challengeId}`,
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
      setError('Please enter your Employee Code (e.g. EMP-001).');
      return;
    }

    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError(
        'Please enter the 6-digit refreshing PIN shown in your mobile authenticator app.',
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
          attendance?: { autoClockInApplied?: boolean };
        };
        completeSignIn(
          data.accessToken ?? null,
          employeeCode.trim(),
          Boolean(data.attendance?.autoClockInApplied ?? !viewOnlyOffShift),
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

      completeSignIn(null, employeeCode.trim(), !viewOnlyOffShift);
    } catch {
      completeSignIn(null, employeeCode.trim(), !viewOnlyOffShift);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      {/* Left Half: Full-Height Brand, Live PST Clock & Scannable Website QR */}
      <section className="flex flex-col justify-between bg-slate-900 px-8 py-12 text-white sm:px-14 lg:px-16 lg:py-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-indigo-400">
              Payroll &amp; Basic Accounting
            </p>
            <p className="mt-1 text-base text-slate-300">
              Multi-Branch Philippine Small Business System
            </p>
          </div>

          <span
            className={`inline-flex items-center rounded-full px-4 py-1.5 text-sm font-medium ${
              isSupabaseConfigured
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                : 'bg-slate-800 text-slate-300 ring-1 ring-slate-700'
            }`}
          >
            {isSupabaseConfigured ? 'Supabase Realtime Connected' : 'Local Demo Mode'}
          </span>
        </div>

        <div className="my-12 flex flex-col items-center text-center">
          <p className="text-base font-medium text-indigo-300">
            Philippine Standard Time (Asia/Manila)
          </p>
          <p className="mt-2 text-5xl font-bold tabular-nums tracking-tight text-white xl:text-6xl">
            {manilaTimeFormatter.format(now)}
          </p>
          <p className="mt-2 text-lg text-slate-300">
            {manilaDateFormatter.format(now)}
          </p>

          <div className="mt-10 flex flex-col items-center rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
            <p className="text-sm font-semibold uppercase tracking-wider text-slate-600">
              Scan with Mobile App to Sign In
            </p>
            <div className="mt-4">
              <QRCodeSVG value={qrChallenge.qrPayload} size={224} level="M" />
            </div>
            <div className="mt-5 flex items-center gap-5 text-base text-slate-700">
              <span className="tabular-nums">
                Refreshes in <strong>{secondsLeft}s</strong>
              </span>
              <button
                type="button"
                onClick={() => void requestNewQrChallenge()}
                className="font-semibold text-indigo-600 underline-offset-4 hover:text-indigo-700 hover:underline"
              >
                Refresh QR
              </button>
            </div>
          </div>
        </div>

        <p className="text-center text-base text-slate-400 lg:text-left">
          Signing in starts your shift automatically. Logging out clocks you out
          automatically.
        </p>
      </section>

      {/* Right Half: Full-Height Spacious Refreshing PIN Sign-In Form */}
      <section className="flex flex-col justify-center bg-white px-8 py-12 sm:px-14 lg:px-20 lg:py-16">
        <div className="mx-auto w-full max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600">
            Passwordless Staff Sign-In
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Sign In &amp; Start Shift
          </h1>
          <p className="mt-3 text-lg leading-relaxed text-slate-600">
            No email or password required. Scan the QR code on the left with
            your mobile app, or enter your Employee Code and 6-digit refreshing
            PIN below.
          </p>

          <form onSubmit={(e) => void handlePinSignIn(e)} className="mt-10 space-y-6">
            <div>
              <label
                htmlFor="staff-emp-code"
                className="block text-base font-semibold text-slate-800"
              >
                Employee Code
              </label>
              <input
                id="staff-emp-code"
                type="text"
                autoComplete="username"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="e.g. EMP-001"
                className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3.5 text-lg text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="refreshing-pin"
                className="block text-base font-semibold text-slate-800"
              >
                6-Digit Refreshing PIN (from Mobile App)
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
                className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-4 text-2xl font-semibold tabular-nums tracking-[0.35em] text-slate-900 placeholder:tracking-[0.35em] placeholder:text-slate-400 focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
              <p className="mt-2 text-sm text-slate-500">
                Codes rotate every 30 seconds and are single-use per account.
              </p>
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-base font-medium text-slate-700">
              <input
                type="checkbox"
                checked={viewOnlyOffShift}
                onChange={(e) => {
                  const next = e.target.checked;
                  setViewOnlyOffShift(next);
                  void requestNewQrChallenge(next);
                }}
                className="h-5 w-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
              />
              Off-shift view only (sign in without clocking in)
            </label>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-base font-medium text-rose-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-indigo-600 px-6 py-4 text-lg font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:ring-offset-2 disabled:bg-slate-400"
            >
              {submitting
                ? 'Verifying PIN...'
                : viewOnlyOffShift
                  ? 'Sign In (View Only)'
                  : 'Sign In & Clock In'}
            </button>
          </form>

          <p className="mt-8 text-sm leading-relaxed text-slate-500">
            All 5 staff roles (Owner, Accountant, Payroll Officer, Branch
            Manager, and Employee) use this shift sign-in. Accounts and QR
            challenges are backed by Supabase PostgreSQL with Row Level
            Security.
          </p>
        </div>
      </section>
    </div>
  );
}
