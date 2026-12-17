import { useCallback, useEffect, useState } from 'react';
import {
  ScreenStateBanner,
  resolveErrorStatus,
  type ScreenStatus,
} from '../components/ScreenState.tsx';
import { useServices } from '../state/servicesContext.tsx';

export function AuthenticatorScreen() {
  const { services, simulationConfig, dataVersion } = useServices();
  const [status, setStatus] = useState<ScreenStatus>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [enrolled, setEnrolled] = useState(false);
  const [pinCode, setPinCode] = useState('------');
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [copied, setCopied] = useState(false);

  const loadCode = useCallback(async () => {
    if (simulationConfig.mode === 'loading') {
      setStatus('loading');
    }
    try {
      const isEnrolled = await services.totp.isEnrolled();
      setEnrolled(isEnrolled);

      if (!isEnrolled || simulationConfig.mode === 'empty') {
        setStatus('empty');
        return;
      }

      if (simulationConfig.mode === 'error') {
        setStatus('error');
        setErrorMessage('Simulated authenticator error. Please retry.');
        return;
      }

      const snapshot = await services.totp.getCurrentCode();
      setPinCode(snapshot.code);
      setSecondsLeft(snapshot.secondsRemaining);
      setStatus('ready');
    } catch (err) {
      const resolved = resolveErrorStatus(err);
      setStatus(resolved.status);
      setErrorMessage(resolved.message);
    }
  }, [services.totp, simulationConfig.mode]);

  useEffect(() => {
    void loadCode();
    const timer = window.setInterval(() => {
      void loadCode();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loadCode, dataVersion]);

  const handleEnroll = async () => {
    setStatus('loading');
    try {
      await services.totp.setup('EMP-001');
      await loadCode();
    } catch (err) {
      const resolved = resolveErrorStatus(err);
      setStatus(resolved.status);
      setErrorMessage(resolved.message);
    }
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

  if (status === 'loading') {
    return (
      <ScreenStateBanner
        status="loading"
        message="Loading authenticator state from secure storage…"
      />
    );
  }

  if (status === 'error' || status === 'offline') {
    return (
      <ScreenStateBanner
        status={status}
        message={errorMessage}
        onRetry={() => void loadCode()}
      />
    );
  }

  if (status === 'empty' || !enrolled) {
    return (
      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h2 className="text-lg font-bold text-ink">Set up authenticator</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          No TOTP secret is stored on this device yet. Set up your 6-digit
          rotating shift PIN to sign in at branch kiosks.
        </p>
        <button
          type="button"
          onClick={() => void handleEnroll()}
          className="mt-4 h-[48px] w-full rounded-btn bg-violet px-4 text-base font-bold text-violet-ink transition active:scale-[0.98]"
        >
          Enable authenticator
        </button>
      </section>
    );
  }

  const progressPercent = Math.round((secondsLeft / 30) * 100);

  return (
    <div className="space-y-5">
      {simulationConfig.offline && (
        <ScreenStateBanner
          status="offline"
          title="Offline — local PIN active"
          message="Your 6-digit TOTP PIN continues to work offline. Server verification requires a connection."
        />
      )}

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
          Enter this 6-digit code on the web app to verify your shift identity.
        </p>
      </section>
    </div>
  );
}
