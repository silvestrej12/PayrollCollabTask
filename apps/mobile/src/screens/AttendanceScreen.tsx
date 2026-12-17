import { useCallback, useEffect, useState } from 'react';
import {
  ScreenStateBanner,
  resolveErrorStatus,
  type ScreenStatus,
} from '../components/ScreenState.tsx';
import { formatMonthKey } from '../services/mock/mockData.ts';
import { useServices } from '../state/servicesContext.tsx';
import type { MonthlyAttendanceResult } from '../types/payroll.ts';

export function AttendanceScreen() {
  const { services, dataVersion } = useServices();
  const [month] = useState(() => formatMonthKey(new Date()));
  const [status, setStatus] = useState<ScreenStatus>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [data, setData] = useState<MonthlyAttendanceResult | null>(null);

  const loadMonth = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await services.records.getMonthlyAttendance(month);
      setData(res);
      setStatus(res.records.length === 0 ? 'empty' : 'ready');
    } catch (err) {
      const resolved = resolveErrorStatus(err);
      setStatus(resolved.status);
      setErrorMessage(resolved.message);
    }
  }, [month, services.records]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth, dataVersion]);

  if (status === 'loading') {
    return (
      <ScreenStateBanner
        status="loading"
        message={`Loading attendance records for ${month}…`}
      />
    );
  }

  if (status === 'error' || status === 'offline') {
    return (
      <ScreenStateBanner
        status={status}
        message={errorMessage}
        onRetry={() => void loadMonth()}
      />
    );
  }

  if (status === 'empty' || !data) {
    return (
      <ScreenStateBanner
        status="empty"
        title={`No attendance for ${month}`}
        message="Attendance records will appear here once you clock in."
        onRetry={() => void loadMonth()}
      />
    );
  }

  const presentCount = data.records.filter((r) => r.status === 'present').length;
  const absentCount = data.records.filter((r) => r.status === 'absent').length;

  return (
    <div className="space-y-5">
      <section className="rounded-card border border-border bg-navy p-[22px] text-white shadow-paylo">
        <p className="text-sm font-semibold text-white/80">
          Attendance summary ({data.month})
        </p>
        <div className="mt-3 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-input bg-bg/70 p-3">
            <p className="text-2xl font-extrabold text-paid-fg">
              {presentCount}
            </p>
            <p className="mt-0.5 text-xs text-white/75">Present</p>
          </div>
          <div className="rounded-input bg-bg/70 p-3">
            <p className="text-2xl font-extrabold text-error-fg">
              {absentCount}
            </p>
            <p className="mt-0.5 text-xs text-white/75">Absent</p>
          </div>
          <div className="rounded-input bg-bg/70 p-3">
            <p className="text-2xl font-extrabold text-violet">
              {data.holidays.length}
            </p>
            <p className="mt-0.5 text-xs text-white/75">Holidays</p>
          </div>
        </div>
        <p className="mt-3 text-xs text-white/65">
          Full interactive calendar grid arrives in Phase 3.
        </p>
      </section>

      <section className="rounded-card border border-border bg-surface p-[22px] shadow-paylo">
        <h2 className="text-base font-bold text-ink">Recent records</h2>
        <ul className="mt-3 space-y-2">
          {data.records.slice(-5).reverse().map((rec) => (
            <li
              key={rec.date}
              className="flex items-center justify-between rounded-input border border-border bg-bg px-3.5 py-2.5 text-sm"
            >
              <span className="font-semibold tabular-nums text-ink">
                {rec.date}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  rec.status === 'present'
                    ? 'bg-paid-bg text-paid-fg'
                    : 'bg-error-bg text-error-fg'
                }`}
              >
                {rec.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
