import { useEffect, useState } from 'react';
import { AttendanceLogItem, STAFF_ROLE_LABELS, StaffRole } from '../types/auth';

interface ClockInOutCardProps {
  role: StaffRole;
}

type AuthInputMode = 'REFRESHING_PIN' | 'QR_SCAN';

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

export function ClockInOutCard({ role }: ClockInOutCardProps) {
  const [now, setNow] = useState(() => new Date());
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [authMode, setAuthMode] = useState<AuthInputMode>('REFRESHING_PIN');
  const [viewOnlyOffShift, setViewOnlyOffShift] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [qrPayload, setQrPayload] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AttendanceLogItem[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSignInAndClockIn = () => {
    setError(null);

    if (authMode === 'QR_SCAN') {
      if (!/^[^:\s]+:\d{6}$/.test(qrPayload.trim())) {
        setError(
          'Scan or paste a valid Mobile Authenticator QR payload (e.g. EMP-001:482910).',
        );
        return;
      }
    } else {
      if (!email.trim() || password.length < 6) {
        setError('Enter your staff email and password.');
        return;
      }
      if (!viewOnlyOffShift && !/^\d{6}$/.test(totpCode.trim())) {
        setError(
          'Enter the 6-digit refreshing PIN from your mobile authenticator app.',
        );
        return;
      }
    }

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

    setPassword('');
    setTotpCode('');
    setQrPayload('');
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
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            Unified Shift Session &bull; {STAFF_ROLE_LABELS[role]}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">
            Sign In (= Clock In) &amp; Log Out (= Auto Clock Out)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Match the 30-second refreshing PIN or QR from your mobile
            authenticator app on sign-in to start your shift. Logging out
            automatically clocks you out (Asia/Manila).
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

      <div className="mt-6 rounded-lg bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-3xl font-bold tabular-nums text-slate-900">
              {manilaTimeFormatter.format(now)}
            </p>
            <p className="text-sm text-slate-600">
              {manilaDateFormatter.format(now)} (PST)
            </p>
          </div>

          {!isSignedIn ? (
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Mobile authenticator mode"
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium"
              >
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('REFRESHING_PIN');
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 transition ${
                    authMode === 'REFRESHING_PIN'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Refreshing PIN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('QR_SCAN');
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 transition ${
                    authMode === 'QR_SCAN'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mobile QR
                </button>
              </div>

              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={viewOnlyOffShift}
                  onChange={(e) => setViewOnlyOffShift(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Off-shift view only (no clock-in)
              </label>
            </div>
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
          <div className="mt-4 grid gap-3 sm:grid-cols-4 sm:items-end">
            {authMode === 'QR_SCAN' ? (
              <div className="sm:col-span-3">
                <label
                  htmlFor="mobile-qr-payload"
                  className="block text-xs font-medium text-slate-700"
                >
                  Scanned Mobile Authenticator QR Payload
                </label>
                <input
                  id="mobile-qr-payload"
                  type="text"
                  value={qrPayload}
                  onChange={(e) => setQrPayload(e.target.value)}
                  placeholder="EMP-001:482910"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="staff-email"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Staff Email
                  </label>
                  <input
                    id="staff-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@company.ph"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="staff-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <input
                    id="staff-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="totp-code"
                    className="block text-xs font-medium text-slate-700"
                  >
                    6-Digit Refreshing PIN
                  </label>
                  <input
                    id="totp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={viewOnlyOffShift}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder={
                      viewOnlyOffShift ? 'Skipped (view only)' : 'e.g. 482910'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </>
            )}

            <button
              type="button"
              onClick={handleSignInAndClockIn}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              {viewOnlyOffShift ? 'Sign In (View Only)' : 'Sign In & Clock In'}
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-600">
            {error}
          </p>
        )}
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Each 6-digit code refreshes every 30 seconds and is single-use to
        prevent code sharing. Accidental tab closes do not auto-clock-out—use
        Log Out at shift end or submit an attendance correction request.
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
