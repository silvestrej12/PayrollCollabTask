import { useState } from 'react';
import { createTestQrPayload } from '../services/mock/mockData.ts';
import { useServices } from '../state/servicesContext.tsx';
import type { SimulationMode } from '../types/payroll.ts';

const MODES: Array<{ value: SimulationMode; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'loading', label: 'Loading' },
  { value: 'empty', label: 'Empty' },
  { value: 'error', label: 'Error' },
];

export function TestToolsScreen() {
  const { simulationConfig, updateSimulation, resetAllData } = useServices();
  const [generatedQr, setGeneratedQr] = useState<string>('');
  const [qrLabel, setQrLabel] = useState<'valid' | 'expired' | null>(null);
  const [copied, setCopied] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const handleGenerateQr = (expired: boolean) => {
    const payload = createTestQrPayload({ expired });
    setGeneratedQr(JSON.stringify(payload, null, 2));
    setQrLabel(expired ? 'expired' : 'valid');
    setCopied(false);
  };

  const handleCopyQr = async () => {
    if (!generatedQr) return;
    try {
      await navigator.clipboard.writeText(generatedQr);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleReset = async () => {
    await resetAllData();
    setGeneratedQr('');
    setQrLabel(null);
    setResetNotice('Mock data, TOTP enrollment, and simulation flags reset.');
    window.setTimeout(() => setResetNotice(null), 2500);
  };

  return (
    <div className="space-y-5">
      <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Dev test tools</h2>
          <span className="rounded-full bg-pending-bg px-3 py-1 text-xs font-bold text-pending-fg">
            DEV ONLY
          </span>
        </div>
        <p className="mt-1 text-sm leading-6 text-white/80">
          Hidden in production builds. Simulate network states, generate test QR
          payloads, and reset persisted mock data.
        </p>
      </section>

      {/* Network & Screen State Toggles */}
      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h3 className="text-base font-bold text-ink">State simulation</h3>

        <div className="mt-4 flex items-center justify-between rounded-input border border-border bg-bg px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-ink">Offline mode</p>
            <p className="text-xs text-muted">
              Simulates unreachable backend APIs
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={simulationConfig.offline}
            onClick={() =>
              updateSimulation({ offline: !simulationConfig.offline })
            }
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
              simulationConfig.offline
                ? 'bg-pending-bg text-pending-fg'
                : 'bg-paid-bg text-paid-fg'
            }`}
          >
            {simulationConfig.offline ? 'Offline ON' : 'Online'}
          </button>
        </div>

        <div className="mt-4">
          <p className="text-sm font-semibold text-ink">Screen state</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {MODES.map((m) => {
              const active = simulationConfig.mode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => updateSimulation({ mode: m.value })}
                  className={`h-[42px] rounded-btn border text-sm font-bold transition ${
                    active
                      ? 'border-violet bg-violet text-violet-ink'
                      : 'border-border bg-bg text-muted'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Test QR Generator */}
      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h3 className="text-base font-bold text-ink">Test QR generator</h3>
        <p className="mt-1 text-sm text-muted">
          Generate a valid or expired <code className="text-ink">ScanPayload</code>{' '}
          JSON to test scanning without the web app.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleGenerateQr(false)}
            className="h-[46px] rounded-btn bg-violet px-3 text-sm font-bold text-violet-ink transition active:scale-[0.98]"
          >
            Valid QR (+5m)
          </button>
          <button
            type="button"
            onClick={() => handleGenerateQr(true)}
            className="h-[46px] rounded-btn border border-border bg-bg px-3 text-sm font-bold text-ink transition active:scale-[0.98]"
          >
            Expired QR (-5m)
          </button>
        </div>

        {generatedQr && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  qrLabel === 'expired'
                    ? 'bg-error-bg text-error-fg'
                    : 'bg-paid-bg text-paid-fg'
                }`}
              >
                {qrLabel === 'expired' ? 'Expired payload' : 'Valid payload'}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyQr()}
                className="text-xs font-bold text-violet"
              >
                {copied ? 'Copied!' : 'Copy JSON'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-input border border-border bg-bg p-3 text-xs text-ink">
              {generatedQr}
            </pre>
          </div>
        )}
      </section>

      {/* Reset Mock Data */}
      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h3 className="text-base font-bold text-ink">Mock storage</h3>
        <p className="mt-1 text-sm text-muted">
          Restores the default realistic month of attendance records and clears
          TOTP enrollment.
        </p>
        <button
          type="button"
          onClick={() => void handleReset()}
          className="mt-4 h-[46px] w-full rounded-btn bg-error-bg px-4 text-sm font-bold text-error-fg transition active:scale-[0.98]"
        >
          Reset mock data
        </button>
        {resetNotice && (
          <p
            role="status"
            className="mt-3 rounded-input bg-paid-bg px-3.5 py-2.5 text-sm font-semibold text-paid-fg"
          >
            {resetNotice}
          </p>
        )}
      </section>
    </div>
  );
}
