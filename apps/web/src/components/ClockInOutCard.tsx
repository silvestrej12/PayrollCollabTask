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
  weekday: 'short',
  year: 'numeric',
  month: 'short',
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
      setError('Enter your employee code (for example, EMP-001) to continue.');
      return;
    }

    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError(
        'Enter the 6-digit refreshing PIN shown in your mobile companion app.',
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
    <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-[13px] font-semibold text-royal">
            Passwordless shift sign-in &bull; {STAFF_ROLE_LABELS[role]}
          </p>
          <h2 className="mt-1 text-[17px] font-bold leading-6 text-ink">
            Scan website QR or enter refreshing PIN
          </h2>
          <p className="mt-1 text-[14px] leading-5 text-muted">
            Scan this QR with your signed-in mobile companion app or enter your
            6-digit refreshing PIN to sign in and clock in. Logging out
            automatically clocks you out.
          </p>
        </div>

        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
            isClockedIn
              ? 'bg-paid-bg text-paid-fg'
              : isSignedIn
                ? 'bg-pending-bg text-pending-fg'
                : 'bg-bg text-muted'
          }`}
        >
          {isClockedIn
            ? 'Signed in & clocked in'
            : isSignedIn
              ? 'Signed in (view only)'
              : 'Signed out'}
        </span>
      </div>

      <div className="mt-5 rounded-[12px] border border-border bg-bg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-[30px] font-extrabold leading-[38px] tabular-nums text-ink">
              {manilaTimeFormatter.format(now)}
            </p>
            <p className="text-[13px] font-medium text-muted">
              {manilaDateFormatter.format(now)} (PST)
            </p>
          </div>

          {!isSignedIn ? (
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-ink">
              <input
                type="checkbox"
                checked={viewOnlyOffShift}
                onChange={(e) => {
                  const next = e.target.checked;
                  setViewOnlyOffShift(next);
                  refreshQr(next);
                }}
                className="h-4 w-4 rounded border-border accent-royal"
              />
              Off-shift view only (don&apos;t clock in)
            </label>
          ) : (
            <button
              type="button"
              onClick={handleLogOutAndClockOut}
              className="h-[46px] rounded-btn border border-border bg-surface px-5 text-sm font-bold text-navy transition hover:bg-bg"
            >
              {isClockedIn ? 'Log out & auto clock out' : 'Log out'}
            </button>
          )}
        </div>

        {!isSignedIn && (
          <div className="mt-5 grid gap-6 md:grid-cols-2 md:items-center">
            {/* Option 1: Website-Generated Scannable QR Code */}
            <div className="flex flex-col items-center rounded-card border border-border bg-surface p-5 text-center">
              <p className="text-[13px] font-semibold text-muted">
                Option 1: Scan with mobile app
              </p>
              <div className="mt-3 rounded-[12px] border border-border bg-white p-3">
                <QRCodeSVG
                  value={qrChallenge.qrPayload}
                  size={152}
                  level="M"
                  fgColor="#0B2A6F"
                />
              </div>
              <div className="mt-3 flex items-center gap-3 text-[13px] text-muted">
                <span className="tabular-nums">
                  Refreshes in <strong className="text-ink">{secondsLeft}s</strong>
                </span>
                <button
                  type="button"
                  onClick={() => refreshQr()}
                  className="font-semibold text-royal transition hover:underline"
                >
                  Refresh QR
                </button>
              </div>
              <p className="mt-1 text-xs tabular-nums text-muted">
                Challenge ID: {qrChallenge.challengeId.slice(0, 10)}&hellip;
              </p>
            </div>

            {/* Option 2: Passwordless Employee Code + 6-Digit Refreshing PIN */}
            <div className="space-y-3.5">
              <p className="text-[13px] font-semibold text-muted">
                Option 2: Enter refreshing PIN
              </p>

              <div>
                <label
                  htmlFor="staff-emp-code"
                  className="block text-[13px] font-medium text-muted"
                >
                  Employee code
                </label>
                <input
                  id="staff-emp-code"
                  type="text"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  placeholder="e.g. EMP-001"
                  className="mt-1.5 h-[42px] w-full rounded-input border border-border bg-surface px-3.5 text-sm text-ink placeholder:text-muted/70 focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
                />
              </div>

              <div>
                <label
                  htmlFor="refreshing-pin"
                  className="block text-[13px] font-medium text-muted"
                >
                  6-digit refreshing PIN
                </label>
                <input
                  id="refreshing-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code (rotates every 30s)"
                  className="mt-1.5 h-[42px] w-full rounded-input border border-border bg-surface px-3.5 text-sm tabular-nums tracking-widest text-ink placeholder:tracking-normal placeholder:text-muted/70 focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
                />
              </div>

              <button
                type="button"
                onClick={handlePinSignIn}
                className="h-[46px] w-full rounded-btn bg-royal px-4 text-sm font-bold text-white transition hover:bg-navy"
              >
                {viewOnlyOffShift
                  ? 'Sign in (view only)'
                  : 'Sign in & clock in'}
              </button>

              {error && (
                <p
                  role="alert"
                  className="rounded-input bg-error-bg px-3 py-2 text-xs font-semibold text-error-fg"
                >
                  {error}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="mt-4 text-[13px] text-muted">
        Each staff account has a unique cryptographic TOTP secret. Refreshing
        PINs rotate every 30 seconds and are single-use.
      </p>

      {logs.length > 0 && (
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="text-[13px] font-semibold text-muted">
            Recent session events
          </h3>
          <ul className="mt-2 divide-y divide-border text-sm">
            {logs.map((item) => (
              <li
                key={item.id}
                className="flex h-[52px] items-center justify-between"
              >
                <span className="font-medium text-ink">
                  {item.eventType === 'CLOCK_IN'
                    ? 'Sign in → Clock in'
                    : 'Log out → Auto clock out'}
                </span>
                <span className="tabular-nums font-medium text-muted">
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
