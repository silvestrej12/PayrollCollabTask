# Architecture & Payroll Policy Decisions (`docs/decisions.md`)

> **Status:** Proposed for Accountant & Team Sign-Off  
> These decisions define the shared technical contracts between **Track A (People, Branches & Time)** and **Track B (Rates, Tax, Payroll & Accounting)**.

---

## ADR-001: Semi-Monthly Cutoff-to-Month Attribution (Dev A)

- **Context:** Semi-monthly payroll cutoffs often cross calendar month boundaries (e.g., Cutoff 1: **26th of previous month to 10th of current month**, paid on the **15th**; Cutoff 2: **11th to 25th**, paid on the **30th/end-of-month**).
- **Decision:** Every `PayrollPeriod` is explicitly attributed to the **calendar month and year of its `pay_date`** (payday), stored as `attribution_year` and `attribution_month` in `payroll_periods`.
  - Example: Cutoff `Dec 26 – Jan 10` paid on `Jan 15` belongs to **January** for BIR 1601-C, SSS, PhilHealth, and Pag-IBIG monthly reporting.
  - Cutoff dates and paydays are **100% configurable** in `client_settings` (never hardcoded).

---

## ADR-002: Semi-Monthly Statutory Contribution Split & Rounding Rules (Dev B)

- **Context:** SSS, PhilHealth, and Pag-IBIG schedules are published on a monthly basis, while the initial payroll frequency is semi-monthly.
- **Decision:**
  1. **Default Split Policy:** **50/50 split across the two semi-monthly paydays** (configurable in `client_settings` to support `END_OF_MONTH_FULL` if an Accountant prefers full deduction on the 2nd cutoff).
     - Example (Employee B, ₱20,000/payday = ₱40,000/month): Monthly salary exceeds the ₱35,000 SSS MSC cap → Monthly EE SSS = `₱35,000 × 5% = ₱1,750.00` → Semi-monthly EE SSS = `₱1,750.00 / 2 = ₱875.00`.
  2. **Arithmetic & Rounding Policy:**
     - All monetary calculations use **`Decimal.js` / `Prisma.Decimal`** (arbitrary-precision decimal arithmetic). Native JavaScript `number` (IEEE-754 float) is **prohibited** for money.
     - Intermediate hourly rates retain full precision (e.g., `₱755 / 8 = ₱94.375/hr`) and are **not rounded prematurely**.
     - Each line item (regular pay, OT pay, NSD pay, holiday pay, deduction, contribution, net pay) is rounded to **2 decimal places (centavos)** using **HALF_UP** (`Decimal.ROUND_HALF_UP`) at the line-item boundary.
     - Example check: `8h ordinary (₱755.00) + 2h OT (2 × 94.375 × 1.25 = 235.9375 → ₱235.94) = ₱990.94`.

---

## ADR-003: Multi-Branch Isolation & 5-Role RBAC Guardrails

- **Roles:** `OWNER`, `ACCOUNTANT`, `PAYROLL_OFFICER`, `BRANCH_MANAGER`, `EMPLOYEE`.
- **Universal Self-Service:** All 5 roles can clock in, clock out, view their own attendance history and payslips, and submit personal attendance/leave correction requests.
- **Strict Guardrails:**
  1. **Branch Manager:** Strictly scoped to `home_branch_id` via `BranchScopeGuard` — cannot view or modify employees, attendance, or payroll of other branches.
  2. **Employee:** Strictly scoped to own `user_id` — cannot view anyone else's attendance or pay.
  3. **Accountant:** Blocked from editing attendance records or adjustments.
  4. **Owner:** Blocked from editing any `APPROVED` / `FINALIZED` payroll (must use adjustment-in-next-payroll or reversal flow).
  5. **Maker-Checker (Payroll):** A `PAYROLL_OFFICER` (or any user) cannot approve a payroll run where `prepared_by_id === current_user_id`. Only an `ACCOUNTANT` (different user) approves payroll.
  6. **No Self-Approval (Attendance/Leave/OT):** No user of any role may approve their own attendance correction, OT, or leave request.

---

## ADR-004: Payroll Idempotency & Balanced Journal Entry Invariant

- **Idempotency Key:** Enforce a PostgreSQL **partial unique index** on `payroll (employee_id, payroll_period_id) WHERE status NOT IN ('REVERSED', 'VOIDED')` (plus service-level upsert/conflict guard) so running the same cutoff twice can never double-pay an employee.
- **Double-Entry Invariant:** Inside the payroll approval database transaction, compute `totalDebits` and `totalCredits` across all `JournalEntryLine` rows. If `!totalDebits.equals(totalCredits)`, **throw an error and roll back the entire transaction**.

---

## ADR-005: Effective-Dated Rate Lookups

- Track B exposes a single canonical lookup helper:
  `getActiveRate(type, region, targetDate)`
- All statutory tables (`minimum_wage_rates`, `labor_rules`, `tax_tables`, `contribution_tables`, `holiday_calendar`) are effective-dated (`effective_date`, optional `end_date`).
- Historical payroll runs always resolve rates active on the target work date / payday and **never** recalculate using newer rates.

---

## ADR-006: Track A → Track B Handoff Contract (Sync 3)

Track A delivers an approved attendance summary per `(employeeId, payrollPeriodId)` with:
- `regularMinutes`
- `overtimeMinutes` (segmented by day type: ordinary, rest day, special non-working, regular holiday, and combinations)
- `nightDiffMinutes` (regular night vs. OT night per day type)
- `lateMinutes`, `undertimeMinutes`, `absentDays`
- `paidLeaveDays`, `unpaidLeaveDays`
- `isApproved: true` (unapproved or `INCOMPLETE` days block clean payroll finalization or trigger warnings).

---

## ADR-007: UI Layout & Typography Standards (No Cramped Containers or Tiny Text)

- **Full-Viewport Auth & Workspace Layouts:** The Sign-In page must occupy the full viewport (`min-h-screen w-full`) using a spacious split layout—never boxed inside a cramped card.
- **Readable Typography:** Primary body text, form labels, inputs, and helper text must use at least `16px` (`text-base`); headings should use `text-2xl` to `text-5xl`; buttons and inputs must have generous touch/click padding (`py-3.5 px-4` or larger). Avoid `text-[11px]` or `text-xs` for any primary UI copy.
- **Generous Spacing:** Prefer wide padding (`p-8 lg:p-14`), comfortable grid gaps (`gap-8 lg:gap-12`), and large scannable QR codes (`220px+`) so branch staff can read and interact quickly without eye strain.
