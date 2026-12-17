import { useState } from 'react';
import { AttendanceScreen } from './screens/AttendanceScreen.tsx';
import { AuthenticatorScreen } from './screens/AuthenticatorScreen.tsx';
import { PayslipsScreen } from './screens/PayslipsScreen.tsx';
import { ScannerScreen } from './screens/ScannerScreen.tsx';
import { TestToolsScreen } from './screens/TestToolsScreen.tsx';
import { ServicesProvider, useServices } from './state/servicesContext.tsx';

type MobileTab =
  | 'authenticator'
  | 'scanner'
  | 'attendance'
  | 'payslips'
  | 'test-tools';

const BASE_TABS: Array<{ id: MobileTab; label: string }> = [
  { id: 'authenticator', label: 'PIN' },
  { id: 'scanner', label: 'Scan' },
  { id: 'attendance', label: 'Calendar' },
  { id: 'payslips', label: 'Payslips' },
];

const NAV_TABS: Array<{ id: MobileTab; label: string }> = import.meta.env.DEV
  ? [...BASE_TABS, { id: 'test-tools', label: 'Tools' }]
  : BASE_TABS;

function MobileShell() {
  const [activeTab, setActiveTab] = useState<MobileTab>('authenticator');
  const { simulationConfig } = useServices();

  const statusBadge = simulationConfig.offline
    ? { label: 'Offline (sim)', cls: 'bg-pending-bg text-pending-fg' }
    : simulationConfig.mode !== 'normal'
      ? {
          label: `Sim: ${simulationConfig.mode}`,
          cls: 'bg-pending-bg text-pending-fg',
        }
      : { label: 'Mock mode', cls: 'bg-paid-bg text-paid-fg' };

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-bg text-ink">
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
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'authenticator' && <AuthenticatorScreen />}
        {activeTab === 'scanner' && <ScannerScreen />}
        {activeTab === 'attendance' && <AttendanceScreen />}
        {activeTab === 'payslips' && <PayslipsScreen />}
        {import.meta.env.DEV && activeTab === 'test-tools' && (
          <TestToolsScreen />
        )}
      </main>

      <nav
        aria-label="Mobile navigation"
        style={{
          gridTemplateColumns: `repeat(${NAV_TABS.length}, minmax(0, 1fr))`,
        }}
        className="grid border-t border-border bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5"
      >
        {NAV_TABS.map(({ id, label }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex min-h-[46px] flex-col items-center justify-center text-xs font-semibold transition active:scale-95 ${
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

export function App() {
  return (
    <ServicesProvider>
      <MobileShell />
    </ServicesProvider>
  );
}
