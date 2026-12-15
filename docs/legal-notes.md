# Philippine Payroll & Labor Legal Notes (Phase 0 Sign-Off Gate)

> **Status:** Pending Accountant Sign-Off  
> **Gate Rule:** Payroll computation logic must not be finalized in production until the designated Accountant reviews and signs off on all rules, rates, and interpretations below.

| Sign-Off Role | Name | Date | Status |
|---|---|---|---|
| Dev A (People, Branches & Time) | | | Drafted |
| Dev B (Rates, Tax & Accounting) | | | Drafted |
| Accountant (Approver) | | | **PENDING** |

---

## Part A — People, Branches & Time (Dev A)

### 1. Coverage & Store Headcount Rules (Labor Code Book III)
- **General Coverage (Art. 82):** Applies to all employees in all establishments, except managerial employees, officers/members of managerial staff, field personnel, domestic workers (covered by Kasambahay Law), and workers paid by results whose hours cannot be determined with reasonable certainty.
- **Retail & Service Establishments Employing Fewer Than 10 Workers:**
  - **Exempt** from **unworked Regular Holiday Pay** (Art. 94) and **Service Incentive Leave (SIL)** (Art. 95) if the establishment *regularly* employs fewer than 10 workers.
  - **Still covered** by **13th-Month Pay** (PD 851), **Overtime**, **Night Shift Differential** (note: Art. 86 also exempts retail/service establishments regularly employing **not more than 5 workers** from NSD), **SSS, PhilHealth, and Pag-IBIG**.
  - **Multi-branch note:** Headcount eligibility must be configurable per business/branch policy (and verified by the Accountant whether headcount is assessed at the enterprise level vs. standalone establishment level). Company policy may always grant more favorable benefits than the statutory floor.

### 2. Holidays — Paid vs. Unpaid Rules
- **Regular Holidays (Art. 94):**
  - *Unworked:* Paid **100%** of daily basic wage, provided the employee is present (or on paid leave) on the workday immediately preceding the regular holiday (if the preceding day is a non-working day or rest day, presence on the last working day prior applies).
  - *Worked (first 8 hours):* **200%** of daily basic wage.
  - *Worked on Scheduled Rest Day (first 8 hours):* **260%** (`200% × 130%`).
- **Special Non-Working Days (DOLE Handbook on Workers' Statutory Monetary Benefits):**
  - *Unworked:* **"No work, no pay"** principle applies unless there is a favorable company policy, practice, or CBA.
  - *Worked (first 8 hours):* **130%** of daily basic wage.
  - *Worked on Scheduled Rest Day (first 8 hours):* **150%** of daily basic wage.
- **Special Working Days:**
  - Treated as an ordinary working day (**100%** if worked; no premium unless company policy states otherwise).

### 3. Combined Pay Rates (Overtime + Night Shift Differential + Holiday + Rest Day)
All multipliers below are stored as **effective-dated configurable rules** (never hardcoded) and follow standard DOLE stacking rules:
- **Hourly Rate Formula:** `Hourly Rate = Daily Rate / 8` (exact decimal; no premature rounding before summing pay components).
- **Ordinary Day:**
  - Regular (first 8h): `1.00 × hourly`
  - Overtime (>8h): `1.25 × hourly`
  - Night Shift Differential (10:00 PM – 6:00 AM, regular hours): `+10%` (`1.10 × hourly`)
  - Night Shift OT: `1.25 × 1.10 = 1.375 × hourly`
- **Rest Day / Special Non-Working Day:**
  - First 8h: `1.30 × hourly`
  - OT (>8h): `1.30 × 1.30 = 1.69 × hourly`
  - Night Shift (first 8h): `1.30 × 1.10 = 1.43 × hourly`
  - Night Shift OT: `1.30 × 1.30 × 1.10 = 1.859 × hourly`
- **Special Non-Working Day Falling on Rest Day:**
  - First 8h: `1.50 × hourly`
  - OT (>8h): `1.50 × 1.30 = 1.95 × hourly`
  - Night Shift OT: `1.50 × 1.30 × 1.10 = 2.145 × hourly`
- **Regular Holiday:**
  - First 8h: `2.00 × hourly`
  - OT (>8h): `2.00 × 1.30 = 2.60 × hourly`
  - Night Shift (first 8h): `2.00 × 1.10 = 2.20 × hourly`
  - Night Shift OT: `2.00 × 1.30 × 1.10 = 2.86 × hourly`
- **Regular Holiday Falling on Rest Day:**
  - First 8h: `2.60 × hourly`
  - OT (>8h): `2.60 × 1.30 = 3.38 × hourly`
  - Night Shift (first 8h): `2.60 × 1.10 = 2.86 × hourly`
  - Night Shift OT: `2.60 × 1.30 × 1.10 = 3.718 × hourly`
- **No Offsetting Rule (Art. 88):** Undertime on any particular day shall **not** be offset by overtime on any other day.

### 4. Employee Data Privacy (Data Privacy Act of 2012 — RA 10173)
- Employee records (TIN, SSS, PhilHealth, Pag-IBIG numbers, home address, bank details, compensation, attendance) constitute **Personal Information** and **Sensitive Personal Information**.
- **System Controls Required:**
  - Strict Role-Based Access Control (RBAC) + Branch Scope isolation (`Branch Manager` restricted to `home_branch_id`; `Employee` restricted to own `user_id`).
  - Encryption in transit (TLS) and secure password hashing (Argon2/bcrypt).
  - Immutable `AuditLog` tracking who accessed/modified sensitive payroll or employee records, when, and previous values.
  - Defined data retention policy and privacy notice at onboarding.

### 5. Additional Legal Requirements (Track A)
- **Service Incentive Leave (SIL — Art. 95):** Employees with at least 1 year of service (in non-exempt establishments) earn **5 paid SIL days per year**, convertible to cash at year-end if unused.
- **Expanded Maternity Leave (RA 11210), Paternity Leave (RA 8187), & Solo Parent Leave (RA 11861):**
  - Maternity: 105 days paid (plus 15 days for solo mothers), SSS-reimbursed with employer salary differential where applicable.
  - Paternity: 7 days paid for eligible married male employees (first 4 deliveries).
  - Solo Parent: 7 days paid parental leave per year for qualified solo parents with ≥ 6 months of service.
- **No Self-Approval:** All 5 roles can clock in/out and file attendance corrections or leave requests, but no user may approve their own request.

---

## Part B — Rates, Tax & Accounting (Dev B)

### 1. Regional Minimum Wage & Mid-Cutoff Wage Order Changes (NWPC)
- Minimum wage is governed by **Regional Tripartite Wages and Productivity Board (RTWPB / NWPC)** Wage Orders, stored in `wage_orders` and `minimum_wage_rates` with explicit `effective_date` and region/geographical classification.
- **Example (Region VII – Central Visayas, Wage Order ROVII-27):** Class A (e.g., Consolacion, Cebu) ₱582/day; Class B ₱542/day (effective Oct 14, 2026) — stored as database rows, never hardcoded.
- **Mid-Cutoff Changes:** If a new Wage Order or employee salary adjustment takes effect in the middle of a payroll cutoff, the Payroll Engine must evaluate rates **per work date** (days before effective date use the old rate; days on/after effective date use the new rate).
- **Below-Minimum Warning:** Payroll runs must flag a warning if any non-exempt employee's effective daily rate falls below the active regional minimum wage for their branch.

### 2. Deductions from Wages & Cash Shortages (Art. 113–115, DOLE Labor Advisory No. 11, s. 2014)
- **General Rule (Art. 113):** Employers may not make deductions from employee wages except:
  1. Statutory deductions (SSS, PhilHealth, Pag-IBIG, BIR withholding tax).
  2. Insurance premiums/union dues with written employee authorization.
  3. Deductions explicitly authorized by law or DOLE regulations.
- **Cash Shortages / Loss or Damage (Art. 114–115):**
  - Strictly prohibited **unless** all of the following are met: (a) the employee is clearly shown to be responsible, (b) the employee is given ample opportunity to show cause why the deduction should not be made, (c) the deduction is fair and reasonable and does not exceed actual loss, and (d) the deduction does **not exceed 20%** of the employee's wages in a week.
  - **Net Pay Floor Warning:** The system must warn (and block finalization without explicit review) if total deductions would drive `net_pay < 0`.

### 3. Statutory Contributions (SSS, PhilHealth, Pag-IBIG) — Bases, Caps & Due Dates
All schedules are stored as effective-dated tables in `contribution_tables` and retrieved via `getActiveRate(...)`.

| Agency | Current Total Rate | Employee / Employer Split | Salary Base & Cap | Monthly Remittance Due Date |
|---|---|---|---|---|
| **SSS** (2025/2026 schedule) | **15%** (+ EC ₱10 or ₱30 ER-only) | **5% EE** / **10% ER** (+ EC) | MSC Floor: ₱5,000; **MSC Cap: ₱35,000** (Max EE: ₱1,750/mo = **₱875/payday**; Max ER: ₱3,530/mo incl. ₱30 EC) | Staggered by last digit of SSS Employer ID (following month) |
| **PhilHealth** | **5%** | **2.5% EE** / **2.5% ER** | Monthly basic salary; Floor: ₱10,000 (₱250 EE/mo); Ceiling: ₱100,000 (₱2,500 EE/mo) | 11th–20th of the following month (per PEN schedule) |
| **Pag-IBIG (HDMF)** | **4%** | **2% EE** / **2% ER** (1% EE if ≤ ₱1,500) | Maximum Fund Salary (MFS) Cap: **₱10,000** (Max EE: ₱200/mo; Max ER: ₱200/mo) | eSRS batch window (1st–15th of following month per company name / Virtual Pag-IBIG schedule) |

### 4. BIR Withholding Tax (TRAIN Law — RA 10963, RR No. 11-2018)
- **Minimum Wage Earners (MWE):** Statutory MWEs are **exempt from income tax** on their basic minimum wage, holiday pay, overtime pay, night shift differential pay, and hazard pay.
- **Taxable Compensation Formula:** `Taxable Pay = Gross Compensation - Non-Taxable Benefits (De Minimis / ₱90,000 13th-month cap) - Mandatory EE Contributions (SSS + PhilHealth + Pag-IBIG)`.
- **BIR Revised Withholding Tax Table (effective Jan 1, 2023 onward):** Stored in `tax_tables` per `PayrollFrequency` (`SEMI_MONTHLY`, `MONTHLY`, `WEEKLY`) with effective dates.
- **Reporting Support:** BIR Form 1601-C (monthly remittance), BIR Form 2316 (employee certificate), and annual alphalist/summary exports.

### 5. 13th-Month Pay (Presidential Decree No. 851)
- **Eligibility:** All rank-and-file employees who have worked for at least **1 month** during the calendar year.
- **Formula:** `13th-Month Pay = Total Basic Salary Earned During the Calendar Year / 12`.
- **Basic Salary Definition:** Includes remunerations/earnings paid for services rendered (basic pay), **excluding** allowances, monetary benefits not integrated into basic salary, overtime pay, night differential, holiday/rest-day premiums, and profit-sharing.
- **Tax Exemption:** Exempt from income tax up to the **₱90,000** aggregate ceiling (combined with other bonuses/benefits) under TRAIN.
- **Deadline:** Must be paid not later than **December 24** of each year (or prorated upon separation).

### 6. Additional Legal Requirements (Track B)
- **De Minimis Benefits (BIR RR No. 11-2018 & amendments):** Small-value non-taxable benefits (e.g., rice subsidy, uniform/clothing allowance, medical cash allowance, laundry allowance, monetized unused vacation leave up to 10 days) are exempt up to BIR ceilings; any excess rolls into the ₱90,000 "Other Benefits" ceiling.
- **Separation Pay & Final Pay (DOLE Labor Advisory No. 06, s. 2020):** Final pay (unpaid wages, prorated 13th-month pay, unused convertible SIL, separation pay if applicable) must be released within **30 days** from the date of separation.
