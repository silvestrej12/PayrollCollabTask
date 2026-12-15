# Small Business Payroll & Basic Accounting Management System

Multi-branch web-based Payroll and Basic Accounting Management System designed for small businesses in the Philippines (semi-monthly payroll frequency).

## Documentation & Phase 0 Sign-Off Gate

- [docs/legal-notes.md](docs/legal-notes.md) — Philippine labor, statutory contribution, BIR tax, and Data Privacy Act research (requires **Accountant Sign-Off** before payroll computation goes live).
- [docs/decisions.md](docs/decisions.md) — Architecture & payroll policy ADRs (cutoff attribution, 50/50 contribution split, Decimal HALF_UP rounding, maker-checker, idempotency, Track A → B handoff contract).
- [docs/SRS.md](docs/SRS.md) — Software Requirements Specification (v1.2, 5-role multi-branch alignment).

## Architecture (Track A & Track B Modular Monolith)

- `apps/api` — NestJS + TypeScript + Prisma ORM + PostgreSQL + `decimal.js`
  - **Track A (People, Branches & Time):** `auth`, `users`, `branches`, `employees`, `attendance`, `overtime`, `leave`
  - **Track B (Settings, Payroll, Accounting & Audit):** `settings`, `rates`, `payroll`, `payslips`, `accounting`, `reports`, `audit`
- `apps/web` — React + TypeScript + Vite + Tailwind CSS (Desktop / Store Web App, port `5173`)
- `apps/mobile` — React + TypeScript + Vite + Tailwind CSS (Mobile Authenticator & Staff Companion App, port `5174`)

## 5-Role RBAC & System Guardrails

All 5 roles (`OWNER`, `ACCOUNTANT`, `PAYROLL_OFFICER`, `BRANCH_MANAGER`, `EMPLOYEE`) have personal self-service access (clock in/out, own attendance history & payslips, submit personal correction/OT/leave requests), subject to:

1. **Branch Manager:** Strictly scoped to `home_branch_id`.
2. **Employee:** Strictly scoped to own `user_id`.
3. **Accountant:** Blocked from editing attendance records or adjustments.
4. **Owner:** Blocked from editing any `APPROVED` / `FINALIZED` payroll.
5. **Payroll Officer:** Blocked from approving any payroll where `preparedById === currentUser.id`.
6. **System Invariants:** No self-approval on attendance/OT/leave; Journal Entry approval rolls back if `totalDebits != totalCredits`; non-voided payroll rows enforce idempotency on `(employeeId, payrollPeriodId)`.

## Local Setup

1. Start PostgreSQL:
   ```powershell
   docker compose up -d
   ```
2. Copy environment templates:
   - `apps/api/.env.example` -> `apps/api/.env`
   - `apps/web/.env.example` -> `apps/web/.env`
3. Install dependencies and generate the Prisma client:
   ```powershell
   npm install
   npm run prisma:generate
   npm run prisma:migrate
   ```
4. Run development servers:
   ```powershell
   npm run dev:api
   npm run dev:web
   ```
