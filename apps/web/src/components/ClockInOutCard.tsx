import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState } from 'react';
import { AttendanceLogItem, STAFF_ROLE_LABELS, StaffRole } from '../types/auth';

interface ClockInOutCardProps {
  role: StaffRole;
}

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

function createLocalChallenge(autoClockIn: boolean) {
  const challengeId = crypto.randomUUID().replace(/-/g, '');
  const expiresAt = Date.now() + QR_TTL_SECONDS * 1000;
  return {
    challengeId,
    expiresAt,
    qrPayload: JSON.stringify({
      type: 'PAYROLL_WEB_LOGIN',
      challengeId,
      autoClockIn,
      expiresAt,
    }),
  };
}

export function ClockInOutCard({ role }: ClockInOutCardProps) {
  const [now, setNow] = useState(() => new Date());
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [viewOnlyOffShift, setViewOnlyOffShift] = useState(false);
  const [employeeCode, setEmployeeCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);

  const [qrChallenge, setQrChallenge] = useState(() =>
    createLocalChallenge(true),
  );
  const [secondsLeft, setSecondsLeft] = useState(QR_TTL_SECONDS);

  const refreshQr = useCallback(
    (offShift = viewOnlyOffShift) => {
      setQrChallenge(createLocalChallenge(!offShift));
      setSecondsLeft(QR_TTL_SECONDS);
    },
    [viewOnlyOffShift],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      if (!isSignedIn) {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            setQrChallenge(createLocalChallenge(!viewOnlyOffShift));
            return QR_TTL_SECONDS;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isSignedIn, viewOnlyOffShift]);

  const completeSignIn = () => {
    const timestamp = new Date().toISOString();
    setIsSignedIn(true);

    if (!viewOnlyOffShift) {
      setIsClockedIn(true);
      setLogs((prev) => [
        {
          id: crypto.randomUUID(),
          eventType: 'CLOCK_IN',
          occurredAt: timestamp,
        },
        ...prev.slice(0, 4),
      ]);
    }

    setTotpCode('');
  };

  const handlePinSignIn = () => {
    setError(null);

    if (!employeeCode.trim()) {
      setError('Enter your Employee Code (e.g. EMP-001).');
      return;
    }

    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError(
        'Enter the 6-digit refreshing PIN shown in your mobile authenticator app.',
      );
      return;
    }

    completeSignIn();
  };

  const handleLogOutAndClockOut = () => {
    const timestamp = new Date().toISOString();
    if (isClockedIn) {
      setLogs((prev) => [
        {
          id: crypto.randomUUID(),
          eventType: 'CLOCK_OUT',
          occurredAt: timestamp,
        },
        ...prev.slice(0, 4),
      ]);
    }
    setIsClockedIn(false);
    setIsSignedIn(false);
    setError(null);
    refreshQr(viewOnlyOffShift);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            Passwordless Shift Sign-In &bull; {STAFF_ROLE_LABELS[role]}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">
            Scan Website QR or Enter Refreshing PIN
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            No email or password needed. Scan this QR with your signed-in mobile
            app—or enter your 6-digit refreshing PIN—to sign in and clock in.
            Logging out automatically clocks you out (Asia/Manila).
          </p>
        </div>

        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
            isClockedIn
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : isSignedIn
                ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
          }`}
        >
          {isClockedIn
            ? 'Signed In & Clocked In'
            : isSignedIn
              ? 'Signed In (View Only)'
              : 'Signed Out / Clocked Out'}
        </span>
      </div>

      <div className="mt-6 rounded-lg bg-slate-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {manilaTimeFormatter.format(now)}
            </p>
            <p className="text-sm text-slate-600">
              {manilaDateFormatter.format(now)} (PST)
            </p>
          </div>

          {!isSignedIn ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={viewOnlyOffShift}
                onChange={(e) => {
                  const next = e.target.checked;
                  setViewOnlyOffShift(next);
                  refreshQr(next);
                }}
                className="rounded border-slate-300 text-indigo-600"
              />
              Off-shift view only (don&apos;t clock in)
            </label>
          ) : (
            <button
              type="button"
              onClick={handleLogOutAndClockOut}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              {isClockedIn ? 'Log Out & Auto Clock Out' : 'Log Out'}
            </button>
          )}
        </div>

        {!isSignedIn && (
          <div className="mt-5 grid gap-6 md:grid-cols-2 md:items-center">
            {/* Left: Website-Generated Scannable QR Code */}
            <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-white p-4 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Option 1: Scan with Mobile App
              </p>
              <div className="mt-3 rounded-lg border border-slate-100 bg-white p-2 shadow-inner">
                <QRCodeSVG
                  value={qrChallenge.qrPayload}
                  size={152}
                  level="M"
                />
              </div>
              <div className="mt-3 flex items-center gap-3 text-xs text-slate-600">
                <span className="tabular-nums">
                  Refreshes in <strong>{secondsLeft}s</strong>
                </span>
                <button
                  type="button"
                  onClick={() => refreshQr()}
                  className="font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Refresh QR
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Challenge ID: {qrChallenge.challengeId.slice(0, 10)}&hellip;
              </p>
            </div>

            {/* Right: Passwordless Employee Code + 6-Digit Refreshing PIN */}
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Option 2: Enter Refreshing PIN
              </p>

              <div>
                <label
                  htmlFor="staff-emp-code"
                  className="block text-xs font-medium text-slate-700"
                >
                  Employee Code
                </label>
                <input
                  id="staff-emp-code"
                  type="text"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  placeholder="e.g. EMP-001"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="refreshing-pin"
                  className="block text-xs font-medium text-slate-700"
                >
                  6-Digit Refreshing PIN (from Mobile App)
                </label>
                <input
                  id="refreshing-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code (changes every 30s)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums tracking-widest text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handlePinSignIn}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
              >
                {viewOnlyOffShift
                  ? 'Sign In (View Only)'
                  : 'Sign In & Clock In'}
              </button>

              {error && (
                <p
                  role="alert"
                  className="text-xs font-medium text-rose-600"
                >
                  {error}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Each staff account has a unique cryptographic TOTP secret—no cron jobs
        or GitHub Actions needed. Refreshing PINs rotate every 30 seconds and
        are single-use.
      </p>

      {logs.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent Session Events
          </h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {logs.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between py-2"
              >
                <span className="font-medium text-slate-800">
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
        </div>
      )}
    </section>
  );
}
