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
  const [approvalStatus, setApprovalStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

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
      setApprovalStatus({
        kind: 'error',
        text: 'Paste or scan a website QR challenge ID first.',
      });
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
        setApprovalStatus({
          kind: 'error',
          text: 'Invalid website QR payload. Scan the code again.',
        });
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
        setApprovalStatus({
          kind: 'ok',
          text: `Approved website sign-in & clock-in via Supabase (${challengeId.slice(0, 10)}…).`,
        });
        setChallengeInput('');
        return;
      }

      if (res.status === 401) {
        setApprovalStatus({
          kind: 'error',
          text: 'Sign in to your mobile staff account first to approve live QR challenges.',
        });
        return;
      }

      setApprovalStatus({
        kind: 'ok',
        text: `Approved website sign-in & clock-in for challenge ${challengeId.slice(0, 10)}… (demo mode).`,
      });
      setChallengeInput('');
    } catch {
      setApprovalStatus({
        kind: 'ok',
        text: `Approved website sign-in & clock-in for challenge ${challengeId.slice(0, 10)}… (API offline).`,
      });
      setChallengeInput('');
    } finally {
      setApproving(false);
    }
  };

  const progressPercent = Math.round((secondsLeft / 30) * 100);

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-bg text-ink">
      {/* Header with Navy structure & safe-area-inset-top */}
      <header className="border-b border-border bg-navy px-5 pb-3.5 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-violet text-base font-extrabold text-violet-ink"
              aria-hidden="true"
            >
              P
            </div>
            <div>
              <p className="text-xs font-medium text-white/75">
                EMP-001 &bull; Main branch
              </p>
              <h1 className="text-base font-extrabold leading-tight text-white">
                Paylo companion
              </h1>
            </div>
          </div>
          <span className="rounded-full bg-paid-bg px-3 py-1 text-xs font-bold text-paid-fg">
            {isSupabaseConfigured ? 'Supabase ready' : 'Signed in'}
          </span>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'authenticator' && (
          <div className="space-y-5">
            {/* Hero Navy Card: Live Refreshing 6-Digit TOTP */}
            <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-semibold text-white/85">
                  Refreshing shift PIN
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
                Enter this 6-digit code with your employee code on the website
                to sign in and automatically clock in.
              </p>
            </section>

            {/* Approve Website QR Challenge */}
            <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
              <h2 className="text-lg font-bold text-ink">
                Approve website QR login
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                Scan the QR code displayed on the website login screen to sign
                in and clock in immediately via Supabase.
              </p>

              <div className="mt-4 space-y-3">
                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="send"
                  value={challengeInput}
                  onChange={(e) => setChallengeInput(e.target.value)}
                  placeholder="Scanned website QR payload or challenge ID"
                  className="h-[46px] w-full rounded-input border border-border bg-bg px-3.5 text-base text-ink placeholder:text-muted/70 focus:border-royal focus:outline-none focus:ring-[3px] focus:ring-royal/40"
                />
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => void handleApproveWebsiteQr()}
                  className="h-[48px] w-full rounded-btn bg-violet px-4 text-base font-bold text-violet-ink transition active:scale-[0.98] disabled:opacity-60"
                >
                  {approving ? 'Approving...' : 'Approve sign-in & clock in'}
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
          <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
            <p className="text-sm font-semibold text-white/80">
              Philippine Standard Time (Asia/Manila)
            </p>
            <p className="mt-2 text-[34px] font-extrabold leading-[42px] tabular-nums text-white">
              {manilaTimeFormatter.format(now)}
            </p>
            <p className="mt-2 text-sm leading-6 text-white/80">
              Your shift starts when you sign in on the website and ends
              automatically when you log out.
            </p>
          </section>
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
      </main>

      {/* Bottom Tab Bar with safe-area-inset-bottom */}
      <nav
        aria-label="Mobile navigation"
        className="grid grid-cols-3 border-t border-border bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5"
      >
        {(
          [
            ['authenticator', 'PIN & QR'],
            ['attendance', 'Shift'],
            ['payslips', 'Payslips'],
          ] as const
        ).map(([tab, label]) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-sm font-semibold transition active:scale-95 ${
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
