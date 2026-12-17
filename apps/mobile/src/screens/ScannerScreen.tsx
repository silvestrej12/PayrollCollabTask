import { useCallback, useEffect, useState } from 'react';
import {
  ScreenStateBanner,
  resolveErrorStatus,
  type ScreenStatus,
} from '../components/ScreenState.tsx';
import { formatDateTimePipe } from '../lib/dateFormat.ts';
import { useServices } from '../state/servicesContext.tsx';
import type { AttendanceRecord, ScanPayload } from '../types/payroll.ts';

export function ScannerScreen() {
  const { services, simulationConfig, dataVersion } = useServices();
  const [status, setStatus] = useState<ScreenStatus>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [payloadInput, setPayloadInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const loadToday = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await services.attendance.getTodayStatus();
      setTodayRecord(res.record);
      setStatus(simulationConfig.mode === 'empty' ? 'empty' : 'ready');
    } catch (err) {
      const resolved = resolveErrorStatus(err);
      setStatus(resolved.status);
      setErrorMessage(resolved.message);
    }
  }, [services.attendance, simulationConfig.mode]);

  useEffect(() => {
    void loadToday();
  }, [loadToday, dataVersion]);

  const handleSubmitPayload = async () => {
    const trimmed = payloadInput.trim();
    if (!trimmed) {
      setScanFeedback({
        kind: 'error',
        text: 'Paste a ScanPayload JSON from Test Tools first.',
      });
      return;
    }

    let parsed: ScanPayload;
    try {
      parsed = JSON.parse(trimmed) as ScanPayload;
    } catch {
      setScanFeedback({
        kind: 'error',
        text: 'Invalid JSON payload.',
      });
      return;
    }

    setSubmitting(true);
    setScanFeedback(null);
    try {
      const result = await services.attendance.scanQr(parsed);
      setTodayRecord(result.record);
      setPayloadInput('');
      setScanFeedback({
        kind: 'ok',
        text: `${result.message} (Server time: ${formatDateTimePipe(result.serverTimestamp)})`,
      });
    } catch (err) {
      const resolved = resolveErrorStatus(err);
      setScanFeedback({
        kind: 'error',
        text: resolved.message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'loading') {
    return (
      <ScreenStateBanner
        status="loading"
        message="Checking today's attendance status…"
      />
    );
  }

  if (status === 'error' || status === 'offline') {
    return (
      <ScreenStateBanner
        status={status}
        message={errorMessage}
        onRetry={() => void loadToday()}
      />
    );
  }

  return (
    <div className="space-y-5">
      {status === 'empty' && (
        <ScreenStateBanner
          status="empty"
          title="No scan recorded today"
          message="Scan the branch QR code to clock in for your shift."
        />
      )}

      <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
        <p className="text-sm font-semibold text-white/80">Today&apos;s shift</p>
        <p className="mt-2 text-2xl font-extrabold">
          {todayRecord?.timeOut
            ? 'Clocked out'
            : todayRecord?.timeIn
              ? 'Clocked in'
              : 'Not clocked in'}
        </p>
        <p className="mt-1 text-sm text-white/75">
          {todayRecord?.timeIn
            ? `In: ${formatDateTimePipe(todayRecord.timeIn)}${todayRecord.timeOut ? ` • Out: ${formatDateTimePipe(todayRecord.timeOut)}` : ''}`
            : 'Ready to scan branch QR code (camera scanner arrives in Phase 2).'}
        </p>
      </section>

      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h2 className="text-lg font-bold text-ink">QR payload test input</h2>
        <p className="mt-1 text-sm text-muted">
          Paste a <code className="text-ink">ScanPayload</code> JSON generated in
          Test Tools to exercise clock-in / clock-out.
        </p>

        <textarea
          rows={4}
          value={payloadInput}
          onChange={(e) => setPayloadInput(e.target.value)}
          placeholder='{"siteId":"BRANCH-MAIN-01","token":"...","expiresAt":"..."}'
          className="mt-3 w-full rounded-input border border-border bg-bg p-3 text-sm text-ink placeholder:text-muted/60 focus:border-royal focus:outline-none"
        />

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmitPayload()}
          className="mt-3 h-[48px] w-full rounded-btn bg-violet px-4 text-base font-bold text-violet-ink transition active:scale-[0.98] disabled:opacity-60"
        >
          {submitting ? 'Submitting scan…' : 'Submit QR scan'}
        </button>

        {scanFeedback && (
          <p
            role={scanFeedback.kind === 'error' ? 'alert' : 'status'}
            className={`mt-3 rounded-input px-3.5 py-2.5 text-sm font-semibold ${
              scanFeedback.kind === 'error'
                ? 'bg-error-bg text-error-fg'
                : 'bg-paid-bg text-paid-fg'
            }`}
          >
            {scanFeedback.text}
          </p>
        )}
      </section>
    </div>
  );
}
