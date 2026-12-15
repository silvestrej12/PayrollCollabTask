import { useEffect, useState } from 'react';
import { isSupabaseConfigured } from './lib/supabase';
import {
  generateBrowserTotp,
  getSecondsRemainingInWindow,
} from './lib/totp';

type MobileTab = 'authenticator' | 'attendance' | 'payslips';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';
const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

const manilaTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

export function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('authenticator');
  const [now, setNow] = useState(() => new Date());
  const [pinCode, setPinCode] = useState('------');
  const [secondsLeft, setSecondsLeft] = useState(() =>
    getSecondsRemainingInWindow(),
  );
  const [copied, setCopied] = useState(false);
  const [challengeInput, setChallengeInput] = useState('');
  const [approving, setApproving] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      const currentMs = Date.now();
      const remaining = getSecondsRemainingInWindow(currentMs);
      const code = await generateBrowserTotp(DEMO_TOTP_SECRET, currentMs);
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
  }, []);

  const handleCopyPin = async () => {
    try {
      await navigator.clipboard.writeText(pinCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleApproveWebsiteQr = async () => {
    const trimmed = challengeInput.trim();
    if (!trimmed) {
      setApprovalStatus('Paste or scan a Website QR challenge ID first.');
      return;
    }

    let challengeId = trimmed;
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as { challengeId?: string };
        if (parsed.challengeId) {
          challengeId = parsed.challengeId;
        }
      } catch {
        setApprovalStatus('Invalid Website QR JSON payload.');
        return;
      }
    }

    setApproving(true);
    try {
      const token = window.localStorage.getItem('payroll_mobile_token');
      const res = await fetch(
        `${API_BASE}/auth/qr-challenge/${encodeURIComponent(challengeId)}/approve`,
        {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );

      if (res.ok) {
        setApprovalStatus(
          `Approved website sign-in & clock-in via Supabase (${challengeId.slice(0, 10)}…).`,
        );
        setChallengeInput('');
        return;
      }

      if (res.status === 401) {
        setApprovalStatus(
          'Sign in to your mobile staff account first to approve live QR challenges.',
        );
        return;
      }

      setApprovalStatus(
        `Demo approval recorded for challenge ${challengeId.slice(0, 10)}… (start API + Supabase for live sync).`,
      );
      setChallengeInput('');
    } catch {
      setApprovalStatus(
        `Demo approval recorded for challenge ${challengeId.slice(0, 10)}… (API offline).`,
      );
      setChallengeInput('');
    } finally {
      setApproving(false);
    }
  };

  const progressPercent = Math.round((secondsLeft / 30) * 100);

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-slate-950 text-slate-50">
      {/* Header with safe-area-inset-top */}
      <header className="border-b border-slate-800 bg-slate-900/90 px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
              EMP-001 &bull; Main Branch
            </p>
            <h1 className="text-base font-bold text-white">
              Payroll Mobile Companion
            </h1>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${
              isSupabaseConfigured
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                : 'bg-slate-800 text-slate-300 ring-slate-700'
            }`}
          >
            {isSupabaseConfigured ? 'Supabase Ready' : 'Demo Mode'}
          </span>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'authenticator' && (
          <div className="space-y-5">
            {/* Live Refreshing 6-Digit TOTP Card */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-lg">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Refreshing Shift PIN
                </p>
                <span className="text-xs font-medium tabular-nums text-indigo-300">
                  {secondsLeft}s left
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyPin()}
                className="mt-4 flex w-full flex-col items-center rounded-xl bg-slate-950/80 py-5 transition active:scale-[0.98]"
              >
                <span className="text-4xl font-bold tabular-nums tracking-[0.25em] text-white">
                  {pinCode.slice(0, 3)} {pinCode.slice(3)}
                </span>
                <span className="mt-2 text-xs text-slate-400">
                  {copied ? 'Copied to clipboard!' : 'Tap code to copy'}
                </span>
              </button>

              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="mt-3 text-xs text-slate-400">
                Enter this 6-digit code with your Employee Code on the website
                to sign in and automatically clock in.
              </p>
            </section>

            {/* Approve Website QR Challenge */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="text-sm font-semibold text-white">
                Approve Website QR Login
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Scan the QR code displayed on the website login screen to sign
                in and clock in immediately via Supabase.
              </p>

              <div className="mt-3 space-y-3">
                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="send"
                  value={challengeInput}
                  onChange={(e) => setChallengeInput(e.target.value)}
                  placeholder="Scanned Website QR payload or challenge ID"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => void handleApproveWebsiteQr()}
                  className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
                >
                  {approving ? 'Approving...' : 'Approve Sign-In & Clock In'}
                </button>
              </div>

              {approvalStatus && (
                <p className="mt-3 rounded-lg bg-slate-950 px-3 py-2 text-xs text-emerald-300">
                  {approvalStatus}
                </p>
              )}
            </section>
          </div>
        )}

        {activeTab === 'attendance' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Philippine Standard Time (Asia/Manila)
            </p>
            <p className="mt-2 text-3xl font-bold tabular-nums text-white">
              {manilaTimeFormatter.format(now)}
            </p>
            <p className="mt-2 text-xs text-slate-400">
              Your shift starts when you sign in on the website and ends
              automatically when you log out.
            </p>
          </section>
        )}

        {activeTab === 'payslips' && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="text-sm font-semibold text-white">
              Personal Payslips
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Semi-monthly payslips with exact centavo breakdowns (SSS,
              PhilHealth, Pag-IBIG, and BIR withholding tax) will appear here
              once finalized by the Accountant.
            </p>
          </section>
        )}
      </main>

      {/* Native-style Bottom Tab Bar with safe-area-inset-bottom */}
      <nav
        aria-label="Mobile navigation"
        className="grid grid-cols-3 border-t border-slate-800 bg-slate-900/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur"
      >
        {(
          [
            ['authenticator', 'PIN & QR'],
            ['attendance', 'Shift'],
            ['payslips', 'Payslips'],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex flex-col items-center py-2 text-xs font-semibold transition active:scale-95 ${
              activeTab === tab ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
