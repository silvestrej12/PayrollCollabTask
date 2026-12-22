# Paylo PH — Team Task Split

**Updated:** Dec 22, 2026  
**Baseline commit:** `62351a7`  
**Goal:** Finish wiring empty API modules, replace remaining mock UI data, and prepare for production—split evenly across **2 developers** by vertical slice to minimize merge conflicts.

---

## Already Finished (Live DB)

- [x] **QR Attendance Pipeline** — rotating signed QR, scan cooldown, late/early-out evaluation (`Asia/Manila`), raw events + daily records, admin overrides, corrections review, exceptions, auto-close missing timeouts, period locking (`apps/api/src/attendance/`, `apps/web/src/pages/AdminPage.tsx`, `apps/web/src/pages/TimePage.tsx` QR display, `apps/mobile/src/components/AttendanceCalendar.tsx` read-only view, `apps/mobile/src/components/QrScannerPanel.tsx`)
- [x] **Auth, Device Pairing & Admin PIN** — mobile login/register/profile, live 30s TOTP, web QR login challenges, admin PIN login (`apps/api/src/auth/`, `apps/api/src/users/`)
- [x] **Payroll Engine, Accounting & Payslip Reads** — `decimal.js` PH calculator, double-entry journal posting, `GET /api/employees/me/payslips` + signed downloads, payroll run list/view/submit/approve (`apps/api/src/payroll/engine/`, `apps/api/src/accounting/`, `apps/api/src/payslips/`, `apps/api/src/payroll/payroll-runs.controller.ts`)
- [x] **Attendance Settings API** — `GET/PATCH /api/settings/attendance` with `AuditService` logging & 60s cache (`apps/api/src/settings/`)
- [x] **Audit Write Helper** — `AuditService.log()` (`apps/api/src/audit/audit.service.ts`)
- [x] **Base Seed** — roles, `MAIN` branch, default `ClientSetting`, starter owner/test/admin accounts (`apps/api/prisma/seed.ts`)
- [x] **Official Report Sources UI (Static)** — source viewing & update request modal (`apps/web/src/pages/ReportsPage.tsx`)

---

## Dev A — Admin, People, Settings & Payroll Core

**Owned API modules:** `settings/`, `audit/`, `branches/`, `employees/`, `payroll/`, `rates/`, `common/enums/role.enum.ts`  
**Owned UI:** `apps/web/src/pages/SettingsPage.tsx`, `PeoplePage.tsx`, `PayrollPage.tsx`, `AdminPage.tsx`  
**Shared/config:** `apps/api/prisma/seed.ts`, `apps/api/src/main.ts`

### A1. 2-Role Guard & Dev Bypass *(Small — do first)*
- [ ] Simplify `approveRun` and settings role guards so `OWNER` (Admin) can prepare, approve, and lock payroll runs without requiring a separate `ACCOUNTANT` role (`apps/api/src/payroll/payroll-runs.controller.ts`, `apps/api/src/settings/settings.controller.ts`)
- [ ] Replace hardcoded `REQUIRE_SIGN_IN = false` in `apps/web/src/App.tsx` with an environment flag (e.g., `VITE_REQUIRE_SIGN_IN`)
- **Done when:** Admin can approve a payroll run and toggle sign-in via `.env`.

### A2. Persist Web Settings & Expose Audit Log API *(Medium)*
- [ ] Extend `apps/api/src/settings/` to read/write general `ClientSetting` fields (company name, cutoffs, 50/50 split) and log every change via `AuditService`
- [ ] Wire `apps/web/src/pages/SettingsPage.tsx` to the live settings API (no local-only state)
- [ ] Add `GET /api/audit-logs` (filterable by module, user, date) in `apps/api/src/audit/`
- **Done when:** Settings persist across reloads and changes appear in `GET /api/audit-logs`.

### A3. Branches, Employees CRUD & Seed Data *(Large)*
- [ ] Implement `apps/api/src/branches/` (list/create/update branches)
- [ ] Implement `apps/api/src/employees/` (list/create/update employees, `WorkSchedule`, effective-dated `SalaryHistory` for Monthly/Daily/Hourly + allowances—preserving full rate & schedule history)
- [ ] Replace `INITIAL_BRANCHES` / `INITIAL_STAFF` in `apps/web/src/pages/PeoplePage.tsx` with live API calls
- [ ] Add "Edit Salary & Schedule" modal and employee change history timeline in `PeoplePage.tsx`
- [ ] Seed default `WorkSchedule` (e.g., 8:00–17:00), starter employee salary records, and current PH statutory rate tables (SSS, PhilHealth, Pag-IBIG, BIR withholding tax, holidays) in `apps/api/prisma/seed.ts`
- **Done when:** People page reads/writes PostgreSQL with full salary/schedule history and `seed.ts` loads statutory tables cleanly.

### A4. Payroll Run Generator, Draft Edits & Payouts *(Large)*
- [ ] Add `POST /api/payroll-runs` — accepts cutoff dates + optional branch, pulls locked `AttendancePeriodSummary` + active salaries/allowances, runs `payroll-engine.ts`, stores `DRAFT` lines
- [ ] Add `PATCH /api/payroll-runs/:runId/lines/:lineId` for one-off bonuses/deductions (e.g., cash advance, incentives) prior to approval
- [ ] Add endpoint to mark finalized payslips as `PAID` (Cash / Bank / GCash + reference number) via `PaymentRecord`
- [ ] Wire create/preview/edit/approve/payout flows and run history in `apps/web/src/pages/PayrollPage.tsx`
- **Done when:** Admin can generate a run from locked attendance, adjust a draft line, approve, and mark payslips as `PAID`.

### A5. Automation & Security Hardening *(Small)*
- [ ] Schedule `autoCloseMissingTimeOuts()` to run daily
- [ ] Harden CORS, JWT secrets, and production env validation in `apps/api/src/main.ts`
- **Done when:** Auto-close runs on schedule and production env checks are strict.

---

## Dev B — Mobile Self-Service, Leave/OT & Reports

**Owned API modules:** `leave/`, `overtime/`, `reports/` (plus read integration with `payslips/` and `attendance/`)  
**Owned UI:** `apps/mobile/` (`App.tsx`, `AttendanceCalendar.tsx`, `QrScannerPanel.tsx`), `apps/web/src/pages/TimePage.tsx`, `ReportsPage.tsx`, Dashboard `RECENT_PAYSLIPS` / summary in `apps/web/src/App.tsx`

### B1. Mobile Correction Request Flow *(Small)*
- [ ] Add a "Request Correction" button inside `apps/mobile/src/components/AttendanceCalendar.tsx` calling existing `POST /api/attendance/corrections`
- [ ] Show request status (`PENDING` / `APPROVED` / `REJECTED`) and reviewer remarks history on the calendar/detail view
- **Done when:** Staff can submit a missed-punch correction from Mobile and Admin sees it in `AdminPage.tsx`.

### B2. Mobile Payslips, Notifications & Personal History *(Medium)*
- [ ] Replace hardcoded `₱18,450.00` in `apps/mobile/src/App.tsx` with `GET /api/employees/me/payslips` + signed downloads
- [ ] Surface `GET /api/attendance/notifications` (unread badge + notification list)
- [ ] Show personal attendance, QR scan, and correction request history in Mobile
- **Done when:** Mobile Payslips tab, notifications, and personal history display live DB records.

### B3. Leave & Overtime Modules + UI *(Large)*
- [ ] Implement `apps/api/src/leave/` (submit / list / approve / reject + remarks history)
- [ ] Implement `apps/api/src/overtime/` (submit / list / approve / reject + remarks history)
- [ ] Replace `INITIAL_REQUESTS` in `apps/web/src/pages/TimePage.tsx` with live API data and approval controls
- [ ] Add Leave & OT request forms + status/remarks history in `apps/mobile`
- **Done when:** Staff can file Leave/OT from Mobile and Admin can approve/reject from Web with full history.

### B4. Reports API, Dashboard Summary & Exports *(Large)*
- [ ] Implement `apps/api/src/reports/` with:
  - `GET /api/reports/dashboard-summary`
  - `GET /api/reports/journal-entries`
  - CSV exports (Payroll Register & gov't statutory remittance summary: SSS / PhilHealth / Pag-IBIG / Tax)
- [ ] Replace `JOURNAL_LINES` / `BRANCH_SUMMARIES` in `apps/web/src/pages/ReportsPage.tsx` with live API data
- [ ] Replace `RECENT_PAYSLIPS` in `apps/web/src/App.tsx` with live dashboard summary data
- [ ] Add printable/shareable PDF payslip view and CSV export UI for `GET /api/audit-logs` (from Dev A2)
- **Done when:** Dashboard and Reports reflect real payroll runs and CSV/PDF exports download cleanly.

### B5. Mobile Release & Kiosk Polish *(Small)*
- [ ] Build production Android APK (Capacitor) pointing to the HTTPS API URL
- [ ] Add dedicated `/kiosk` full-screen rotating Attendance QR view (cleanly separated from admin login)
- **Done when:** APK installs and connects to the live HTTPS API; `/kiosk` works standalone on a tablet.

---

## Sync Gates & Merge Order

| Gate | Trigger | Verify Together |
| :--- | :--- | :--- |
| **Gate 0** | After **A1** (do first) | Both devs pull `main` to get 2-role behavior + `VITE_REQUIRE_SIGN_IN`. |
| **Gate 1** | After **A2** + **B1** + **B2** | Settings persist, `GET /api/audit-logs` works, Mobile payslips & corrections are live. |
| **Gate 2** | After **A3** + **B3** | Real branches, employees, salaries, schedules, statutory rates, and Leave/OT persist in DB. |
| **Gate 3** | After **A4** + **B4** | Full end-to-end test: **Attendance → Lock → Create Run → Draft Edit → Approve → Payslip → Mark Paid → Export CSV**. |
| **Gate 4** | After **A5** + **B5** | Production hardening + Android APK + `/kiosk` check. |

---

## Shared Files Watchlist (Coordinate Before Editing)

Only one person should edit these at a time (use small, quick PRs):
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/seed.ts`
- `apps/api/src/app.module.ts`
- `apps/web/src/App.tsx`
- `package.json` / lockfile

---

## Git Workflow

1. Branch off `main` per task: `feat/a1-roles-env`, `feat/b1-mobile-corrections`, `feat/a3-employees-crud`, `feat/b3-leave-ot`, etc.
2. Keep PRs focused on a single numbered task.
3. Run workspace typecheck and API unit tests before merging to `main`.
4. Pull `main` after each Sync Gate before starting the next group.
