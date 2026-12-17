import { useState } from 'react';
import { StaffRole } from '../types/auth';

interface SettingsPageProps {
  activeRole: StaffRole;
}

export function SettingsPage({ activeRole }: SettingsPageProps) {
  const [companyName, setCompanyName] = useState('Paylo Demo Small Business');
  const [firstCutoff, setFirstCutoff] = useState('26th – 10th (Payday: 15th)');
  const [secondCutoff, setSecondCutoff] = useState(
    '11th – 25th (Payday: 30th)',
  );
  const [splitPolicy, setSplitPolicy] = useState<
    'SPLIT_50_50' | 'END_OF_MONTH_FULL'
  >('SPLIT_50_50');
  const [saved, setSaved] = useState(false);

  const canEdit = activeRole === 'OWNER' || activeRole === 'ACCOUNTANT';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
    window.setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="space-y-7">
      {/* Configurable Client Settings (Zero Hardcoded Cutoffs) */}
      <section className="rounded-card border border-border bg-surface p-7 shadow-paylo">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-ink">
              Client payroll settings
            </h2>
            <p className="mt-1 text-base text-muted">
              Cutoff dates, paydays, and statutory contribution split policies
              are configurable per business (ADR-001 &amp; ADR-002).
            </p>
          </div>
          {!canEdit && (
            <span className="rounded-full bg-pending-bg px-4 py-1.5 text-sm font-bold text-pending-fg">
              Read-only ({activeRole})
            </span>
          )}
        </div>

        <form onSubmit={handleSave} className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label
              htmlFor="cfg-company"
              className="block text-base font-bold text-ink"
            >
              Company name
            </label>
            <input
              id="cfg-company"
              type="text"
              disabled={!canEdit}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="cfg-split"
              className="block text-base font-bold text-ink"
            >
              Statutory contribution split
            </label>
            <select
              id="cfg-split"
              disabled={!canEdit}
              value={splitPolicy}
              onChange={(e) =>
                setSplitPolicy(
                  e.target.value as 'SPLIT_50_50' | 'END_OF_MONTH_FULL',
                )
              }
              className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink disabled:opacity-60"
            >
              <option value="SPLIT_50_50">
                50 / 50 split across semi-monthly paydays
              </option>
              <option value="END_OF_MONTH_FULL">
                Full deduction on 2nd (end-of-month) payday
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="cfg-cutoff-1"
              className="block text-base font-bold text-ink"
            >
              First semi-monthly cutoff
            </label>
            <input
              id="cfg-cutoff-1"
              type="text"
              disabled={!canEdit}
              value={firstCutoff}
              onChange={(e) => setFirstCutoff(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="cfg-cutoff-2"
              className="block text-base font-bold text-ink"
            >
              Second semi-monthly cutoff
            </label>
            <input
              id="cfg-cutoff-2"
              type="text"
              disabled={!canEdit}
              value={secondCutoff}
              onChange={(e) => setSecondCutoff(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-input border border-border bg-bg px-4 text-base text-ink disabled:opacity-60"
            />
          </div>

          {canEdit && (
            <div className="flex items-center justify-between gap-4 md:col-span-2">
              {saved ? (
                <span className="text-base font-bold text-paid-fg">
                  Settings saved (changes recorded in Audit Log).
                </span>
              ) : (
                <span />
              )}
              <button
                type="submit"
                className="h-12 rounded-btn bg-violet px-6 text-base font-extrabold text-violet-ink transition hover:brightness-95"
              >
                Save settings
              </button>
            </div>
          )}
        </form>
      </section>

      {/* Effective-Dated Statutory Rate Tables */}
      <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
        <div className="p-6">
          <h2 className="text-xl font-bold text-ink">
            Effective-dated statutory rate tables
          </h2>
          <p className="mt-1 text-base text-muted">
            Historical payrolls always resolve rates via{' '}
            <code className="rounded bg-bg px-2 py-0.5 font-mono text-sm text-ink">
              getActiveRate(type, region, targetDate)
            </code>{' '}
            so past runs never recalculate with newer rates.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                <th className="px-6 py-3.5">Rate schedule</th>
                <th className="px-4 py-3.5">Region / scope</th>
                <th className="px-4 py-3.5">Active value</th>
                <th className="px-6 py-3.5 text-right">Effective start date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-base">
              <tr>
                <td className="px-6 py-4 font-bold text-ink">
                  NWPC Wage Order ROVII-27 (Class A)
                </td>
                <td className="px-4 py-4 text-muted">
                  Region VII — Consolacion, Cebu
                </td>
                <td className="px-4 py-4 font-bold tabular-nums text-ink">
                  ₱582.00 / day
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-muted">
                  2026-10-14
                </td>
              </tr>
              <tr>
                <td className="px-6 py-4 font-bold text-ink">
                  NWPC Wage Order ROVII-27 (Class B)
                </td>
                <td className="px-4 py-4 text-muted">
                  Region VII — Carcar, Cebu
                </td>
                <td className="px-4 py-4 font-bold tabular-nums text-ink">
                  ₱542.00 / day
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-muted">
                  2026-10-14
                </td>
              </tr>
              <tr>
                <td className="px-6 py-4 font-bold text-ink">
                  SSS Contribution Schedule
                </td>
                <td className="px-4 py-4 text-muted">Nationwide</td>
                <td className="px-4 py-4 font-bold tabular-nums text-ink">
                  15% total (5% EE / 10% ER + EC) &middot; ₱35,000 MSC cap
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-muted">
                  2025-01-01
                </td>
              </tr>
              <tr>
                <td className="px-6 py-4 font-bold text-ink">
                  PhilHealth Premium Rate
                </td>
                <td className="px-4 py-4 text-muted">Nationwide</td>
                <td className="px-4 py-4 font-bold tabular-nums text-ink">
                  5% total (2.5% EE / 2.5% ER) &middot; ₱10k–₱100k bounds
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-muted">
                  2025-01-01
                </td>
              </tr>
              <tr>
                <td className="px-6 py-4 font-bold text-ink">
                  Pag-IBIG (HDMF) Contribution
                </td>
                <td className="px-4 py-4 text-muted">Nationwide</td>
                <td className="px-4 py-4 font-bold tabular-nums text-ink">
                  2% EE / 2% ER &middot; ₱10,000 MFS cap (₱200 max)
                </td>
                <td className="px-6 py-4 text-right tabular-nums text-muted">
                  2024-02-01
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
