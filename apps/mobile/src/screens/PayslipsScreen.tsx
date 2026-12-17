export function PayslipsScreen() {
  return (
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
          Semi-monthly payslips with exact centavo breakdowns (SSS, PhilHealth,
          Pag-IBIG, and BIR withholding tax) appear here once finalized by the
          Accountant.
        </p>
      </section>
    </div>
  );
}
